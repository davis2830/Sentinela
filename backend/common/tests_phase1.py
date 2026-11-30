"""Regression tests for Phase 1 critical fixes across all 7 connectivity modules."""

from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient, APIRequestFactory

from alerts.evaluators import MetricEvaluators
from alerts.models import Alert, AlertRule
from api_checks.models import APICheckTarget
from api_checks.serializers import APICheckTargetSerializer
from common.authorization import required_permissions
from common.dashboard.classifier import classify_organization_resources
from dns_monitor.models import DNSChangeHistory, DNSRecord
from dns_monitor.services import DNSMonitorService
from dns_monitor.views import DNSRecordAcceptReferenceView
from domain.services import DomainService
from monitoring.models import AgentProbe, MonitoringTarget
from monitoring.serializers import MonitoringTargetSerializer
from monitoring.services import AgentProbeService, MonitoringService
from monitoring.tasks import check_sentinine_heartbeats
from organizations.models import Organization
from organizations.services import QuotaExceededException
from security_headers.models import SecurityHeaderTarget
from security_headers.services import SecurityHeadersService
from ssl_monitor.models import SSLCertificate
from ssl_monitor.services import SSLMonitorService

User = get_user_model()


class Phase1CriticalFixesTest(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name="Phase1 Org", slug="phase1-org", plan_tier="pro")
        self.admin = User.objects.create_user(
            email="admin@phase1.test",
            password="StrongPassword123!",
            organization=self.org,
            is_staff=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_ssl_evaluators_port_uniqueness_and_scan_failure(self):
        c443 = SSLMonitorService.create_certificate(self.org.id, "example.com", port=443)
        c8443 = SSLMonitorService.create_certificate(self.org.id, "example.com", port=8443)
        self.assertNotEqual(c443.id, c8443.id)
        self.assertEqual(SSLCertificate.objects.filter(organization=self.org, domain="example.com").count(), 2)

        # Failed scan must flip is_valid=False
        SSLMonitorService.update_certificate_scan(
            certificate_id=c443.id,
            issuer="Let's Encrypt",
            subject="example.com",
            expiration_date=timezone.now() - timedelta(days=2),
            algorithm="SHA-256",
            fingerprint="abc",
            days_remaining=-2,
            is_valid=False,
            error_message="Certificado vencido.",
            error_code="INVALID_CERTIFICATE",
            security_grade="F",
            port=443,
        )
        c443.refresh_from_db()
        self.assertFalse(c443.is_valid)
        self.assertEqual(c443.days_remaining, -2)

        # Evaluators must use security_grade and error_message without AttributeError
        c8443.is_valid = True
        c8443.security_grade = "C"
        c8443.error_message = ""
        c8443.save()

        rule_grade = AlertRule.objects.create(
            organization=self.org,
            name="SSL Grade",
            target_type="ssl",
            condition="ssl_grade_drop",
            threshold=0,
            severity="warning",
        )
        rule_inv = AlertRule.objects.create(
            organization=self.org,
            name="SSL Invalid",
            target_type="ssl",
            condition="ssl_invalid",
            threshold=0,
            severity="critical",
        )
        self.assertTrue(MetricEvaluators._check_ssl_grade(rule_grade, 0))
        self.assertTrue(MetricEvaluators._check_ssl_invalid(rule_inv))

    def test_guardian_paused_no_false_alert_and_reconnect_resolves(self):
        paused_probe = AgentProbe.objects.create(
            organization=self.org,
            name="Paused Guardian",
            token_hash="hash_paused_1",
            status=AgentProbe.ProbeStatus.ONLINE,
            enabled=False,
            last_heartbeat=timezone.now() - timedelta(minutes=5),
        )
        active_probe = AgentProbe.objects.create(
            organization=self.org,
            name="Active Guardian",
            token_hash="hash_active_1",
            status=AgentProbe.ProbeStatus.ONLINE,
            enabled=True,
            last_heartbeat=timezone.now() - timedelta(minutes=5),
        )
        MonitoringTarget.objects.create(
            organization=self.org,
            name="LAN DB",
            target_type="tcp",
            endpoint="10.0.0.10:5432",
            runner_type="agent",
            agent_probe=active_probe,
            enabled=True,
        )

        check_sentinine_heartbeats()
        self.assertFalse(Alert.objects.filter(target_type="agent_probe", target_id=paused_probe.id).exists())
        self.assertEqual(Alert.objects.filter(target_type="agent_probe", target_id=active_probe.id, status="active").count(), 1)

        # Reconnecting resolves the alert
        AgentProbeService.process_heartbeat(active_probe)
        self.assertFalse(Alert.objects.filter(target_type="agent_probe", target_id=active_probe.id, status="active").exists())

    def test_domain_quota_returns_403_and_syntax_validator_allows_no_a_record(self):
        DomainService._validate_public_domain_syntax("mail-only-suspended.example.com")
        with self.assertRaises(ValueError):
            DomainService._validate_public_domain_syntax("localhost")
        with self.assertRaises(ValueError):
            DomainService._validate_public_domain_syntax("192.168.1.1")

        with patch.object(
            DomainService,
            "create_domain",
            side_effect=QuotaExceededException("Límite alcanzado", "domains", 5, 5, "free"),
        ):
            resp = self.client.post("/api/v1/domains/", {"domain": "quota-test.com"}, format="json")
        self.assertEqual(resp.status_code, 403)

    def test_dns_dmarc_allowed_accept_reference_auth_and_rotation_no_history_spam(self):
        factory = APIRequestFactory()
        req = factory.post("/api/v1/dns-records/1/accept-reference/")
        perms = required_permissions(req, DNSRecordAcceptReferenceView())
        self.assertEqual(perms, ["dns_monitor.update"])

        # _dmarc TXT must NOT be blocked by SSRF before resolver query
        with patch.object(
            DNSMonitorService,
            "_query_single_resolver",
            return_value={
                "resolver": "1.1.1.1",
                "label": "Cloudflare",
                "success": True,
                "values": ['"v=DMARC1; p=reject"'],
                "ttl": 300,
                "latency_ms": 15.0,
                "error_type": None,
                "error_message": None,
            },
        ):
            res = DNSMonitorService.resolve_dns_query("_dmarc.example.com", "TXT")
        self.assertTrue(res["success"])

        # Intra-/24 rotation does not spam DNSChangeHistory even in exact mode
        rec = DNSRecord.objects.create(
            organization=self.org,
            domain="cdn.example.com",
            record_type="A",
            value="216.198.79.65",
            reference_mode="exact",
        )
        DNSMonitorService.update_record_scan(
            record_id=rec.id,
            new_value="216.198.79.1",
            ttl=300,
            response_time_ms=20.0,
        )
        self.assertEqual(DNSChangeHistory.objects.filter(record=rec).count(), 0)

    def test_security_headers_timeout_classified_down_and_skipped_by_score_alert(self):
        sec = SecurityHeaderTarget.objects.create(
            organization=self.org,
            name="Unreachable Site",
            url="https://unreachable.example.com",
            enabled=True,
        )
        SecurityHeadersService.record_result(
            target_id=sec.id,
            score=0,
            grade="",
            headers_found={},
            headers_missing=[],
            raw_headers={},
            error_message="Request timeout",
        )
        sec.refresh_from_db()
        self.assertIsNone(sec.last_score)
        self.assertEqual(sec.last_grade, "")

        classified = classify_organization_resources(self.org.id)
        sec_res = next(r for r in classified["resources"] if r.module == "security" and r.id == str(sec.id))
        self.assertEqual(sec_res.state, "down")

        rule = AlertRule.objects.create(
            organization=self.org,
            name="Low Score",
            target_type="security_headers",
            condition="security_score_below",
            threshold=70,
            severity="warning",
        )
        self.assertFalse(MetricEvaluators._check_security_score(rule, 70))

    def test_uptime_custom_headers_masked_and_preserved_and_https_test(self):
        target = MonitoringTarget.objects.create(
            organization=self.org,
            name="Auth Target",
            target_type="https",
            endpoint="https://api.example.com/health",
            custom_headers={"Authorization": "Bearer super-secret-token", "X-Custom": "plain"},
        )
        req = APIRequestFactory().get("/")
        req.user = self.admin
        data = MonitoringTargetSerializer(target, context={"request": req}).data
        self.assertNotIn("super-secret-token", str(data["custom_headers"]))
        self.assertIn("Bearer", data["custom_headers"]["Authorization"])

        # Updating with masked placeholder preserves real secret (encrypted at rest)
        from common.crypto import decrypt_secrets_dict

        MonitoringService.update_target(
            target.id,
            self.org.id,
            custom_headers=data["custom_headers"],
        )
        target.refresh_from_db()
        self.assertTrue(target.custom_headers["Authorization"].startswith("enc:"))
        self.assertNotIn("super-secret-token", target.custom_headers["Authorization"])
        self.assertEqual(decrypt_secrets_dict(target.custom_headers)["Authorization"], "Bearer super-secret-token")

        # Network error in TestConnectionView returns structured 200 status=down, not 500
        with patch("common.security.validate_safe_public_url"), patch(
            "monitoring.views.safe_http.request", side_effect=OSError("Connection refused")
        ):
            resp = self.client.post(
                "/api/v1/monitoring/test-connection/",
                {"target_type": "https", "endpoint": "example.com"},
                format="json",
            )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["data"]["status"], "down")

    def test_api_checks_serializer_preserves_headers_for_custom_updater(self):
        from users.models import Permission, Role, UserRole

        non_staff = User.objects.create_user(
            email="editor@phase1.test",
            password="StrongPassword123!",
            organization=self.org,
            is_staff=False,
            authorization_mode="custom",
        )
        perm, _ = Permission.objects.get_or_create(code="api_checks.update", defaults={"name": "Update API"})
        role = Role.objects.create(organization=self.org, name="API Editor")
        role.permissions.add(perm)
        UserRole.objects.create(user=non_staff, role=role)

        t = APICheckTarget.objects.create(
            organization=self.org,
            name="Payments API",
            url="https://api.example.com/pay",
            method="POST",
            request_headers={"Authorization": "Bearer secret-xyz"},
            request_body={"amount": 10},
        )
        req = APIRequestFactory().get("/")
        req.user = non_staff
        data = APICheckTargetSerializer(t, context={"request": req}).data
        self.assertIn("Authorization", data["request_headers"])
        self.assertNotIn("secret-xyz", data["request_headers"]["Authorization"])
        self.assertEqual(data["request_body"], {"amount": 10})
