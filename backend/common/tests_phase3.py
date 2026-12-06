"""Regression and contract tests for Connectivity Audit Phase 3 (performance & security)."""

from datetime import timedelta
from unittest.mock import Mock, patch
import socket

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from api_checks.models import APICheckResult, APICheckTarget
from api_checks.services import APICheckService, REDACTED_HEADER_VALUE
from common.crypto import decrypt_secrets_dict, encrypt_secrets_dict
from common.csv_utils import safe_csv_filename, sanitize_csv_cell
from dns_monitor.models import DNSChangeHistory, DNSRecord
from monitoring.models import AgentExecution, AgentProbe, MonitoringCheck, MonitoringTarget
from monitoring.runners import DNSCheckRunner, HTTPCheckRunner, TCPCheckRunner
from monitoring.services import AgentProbeService, MonitoringService
from notifications.models import Notification, NotificationChannel
from notifications.services import NotificationService
from organizations.models import Organization, OrganizationPlanTier
from security_headers.models import SecurityHeaderResult, SecurityHeaderTarget
from status_page.models import StatusPageConfig, StatusPageSubscriber
from users.models import Permission, Role, UserRole

User = get_user_model()


class Phase3PerformanceAndSecurityTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="Phase 3 Org",
            slug="phase-3-org",
            plan_tier=OrganizationPlanTier.PRO,
        )
        self.admin = User.objects.create_user(
            email="admin@phase3.test",
            password="StrongPassword123!",
            organization=self.org,
            is_staff=True,
            authorization_mode="custom",
            email_verified_at=timezone.now(),
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_parse_bounded_int_blocks_non_numeric_and_out_of_range_without_500(self):
        with patch("monitoring.tasks.run_monitoring_check.delay"), patch("api_checks.tasks.run_api_check.delay"):
            mt = MonitoringTarget.objects.create(
                organization=self.org, name="Mon1", target_type="https", endpoint="https://mon.example.com"
            )
            api_t = APICheckTarget.objects.create(
                organization=self.org, name="Api1", url="https://api.example.com/v1"
            )
            dns_r = DNSRecord.objects.create(organization=self.org, domain="example.com", record_type="A")
            sec_t = SecurityHeaderTarget.objects.create(
                organization=self.org, name="Sec1", url="https://sec.example.com"
            )

        endpoints = [
            f"/api/v1/security-headers/{sec_t.pk}/results/?limit=abc",
            f"/api/v1/security-headers/{sec_t.pk}/results/?limit=0",
            f"/api/v1/security-headers/{sec_t.pk}/results/?limit=9999",
            f"/api/v1/dns-records/{dns_r.pk}/history/?limit=abc",
            f"/api/v1/dns-records/{dns_r.pk}/history/?limit=-5",
            f"/api/v1/api-checks/{api_t.pk}/results/?limit=abc",
            f"/api/v1/api-checks/{api_t.pk}/results/?limit=501",
            f"/api/v1/monitoring/{mt.pk}/checks/?limit=abc",
            f"/api/v1/monitoring/{mt.pk}/uptime/?hours=abc",
            f"/api/v1/monitoring/{mt.pk}/uptime/?hours=99999",
            "/api/v1/domains/expiring/?days=abc",
            "/api/v1/ssl-certificates/expiring/?days=abc",
        ]
        for url in endpoints:
            with self.subTest(url=url):
                resp = self.client.get(url)
                self.assertEqual(resp.status_code, 400)

        diag_bad = self.client.post(
            "/api/v1/monitoring/test-connection/",
            {"target_type": "https", "endpoint": "example.com", "expected_status": "not_int"},
            format="json",
        )
        self.assertEqual(diag_bad.status_code, 400)

    def test_csv_formula_sanitization_unit_and_endpoints(self):
        for payload in ("=cmd|'/C calc'!A0", "+1+1", "-2+3", "@SUM(1,2)", "\t=1", "  =HYPERLINK()"):
            sanitized = sanitize_csv_cell(payload)
            self.assertTrue(sanitized.startswith("'"), f"Expected apostrophe prefix for {payload!r}")
        self.assertEqual(sanitize_csv_cell("normal-text"), "normal-text")
        self.assertEqual(sanitize_csv_cell(42), 42)
        self.assertEqual(safe_csv_filename("..\\../evil=name "), "evil_name")

        mt = MonitoringTarget.objects.create(
            organization=self.org,
            name="=CMD()",
            target_type="https",
            endpoint="https://csv.example.com",
        )
        MonitoringCheck.objects.create(
            target=mt, status="down", latency=None, checked_at=timezone.now(), details={"error": "=BAD()"}
        )

        dir_csv = self.client.get("/api/v1/monitoring/?export=csv")
        self.assertEqual(dir_csv.status_code, 200)
        self.assertIn("'=CMD()", dir_csv.content.decode("utf-8"))

        hist_csv = self.client.get(f"/api/v1/monitoring/{mt.pk}/export/")
        self.assertEqual(hist_csv.status_code, 200)
        body = hist_csv.content.decode("utf-8-sig")
        self.assertIn("'=BAD()", body)

        ch = NotificationChannel.objects.create(
            organization=self.org, name="=Slack()", channel_type="webhook", config={"url": "https://hooks.example.com"}
        )
        Notification.objects.create(
            organization=self.org,
            channel=ch,
            title="@SUM(A1)",
            message="msg",
            severity="warning",
            event_type="alert",
            status="sent",
            response="+1",
            error_message="-2",
        )
        notif_csv = NotificationService.export_csv(self.org.pk)
        self.assertIn("'=Slack()", notif_csv)
        self.assertIn("'@SUM(A1)", notif_csv)
        self.assertIn("'+1", notif_csv)
        self.assertIn("'-2", notif_csv)

        sp = StatusPageConfig.objects.create(organization=self.org, company_name="Public", slug="phase3-public")
        StatusPageSubscriber.objects.create(organization=self.org, status_page=sp, email="+evil=1@example.com")
        sub_csv = self.client.get("/api/v1/status-page/subscribers/export/")
        self.assertEqual(sub_csv.status_code, 200)
        self.assertIn("'+evil=1@example.com", sub_csv.content.decode("utf-8-sig"))

    def test_bounded_prefetches_and_probe_read_query_efficiency(self):
        now = timezone.now()
        # Security headers: > 15 results, serializer still receives exact latest & max 12 recent_results
        sec = SecurityHeaderTarget.objects.create(
            organization=self.org, name="SecBounded", url="https://sec-bounded.example.com"
        )
        SecurityHeaderResult.objects.bulk_create(
            [
                SecurityHeaderResult(
                    target=sec,
                    score=80 + (i % 10),
                    grade="A",
                    headers_found={"hsts": "1"},
                    headers_missing=[],
                    directives_analysis={},
                    info_leaks={},
                    raw_headers={"server": f"nginx-{i}"},
                    checked_at=now - timedelta(hours=i),
                )
                for i in range(18)
            ]
        )
        sec_resp = self.client.get("/api/v1/security-headers/?page=1")
        self.assertEqual(sec_resp.status_code, 200)
        sec_row = sec_resp.data["data"][0]
        self.assertEqual(len(sec_row["recent_results"]), 12)

        # API checks: > 60 results in 24h; serializer checks_24h must reflect ALL 65 checks (not capped at 50)
        api_t = APICheckTarget.objects.create(
            organization=self.org, name="ApiBounded", url="https://api-bounded.example.com"
        )
        APICheckResult.objects.bulk_create(
            [
                APICheckResult(
                    target=api_t,
                    status="fail" if i == 0 else "pass",
                    http_status=500 if i == 0 else 200,
                    response_time_ms=100 + i,
                    checked_at=now - timedelta(minutes=i + 1),
                )
                for i in range(65)
            ]
        )
        api_resp = self.client.get("/api/v1/api-checks/?page=1")
        self.assertEqual(api_resp.status_code, 200)
        api_row = api_resp.data["data"][0]
        self.assertEqual(api_row["checks_24h"], 65)
        self.assertEqual(api_row["failures_24h"], 1)
        self.assertEqual(len(api_row["recent_results"]), 12)

        # Monitoring: two targets with 25 checks each -> both get their own 20 (no global [:20] starvation)
        with patch("monitoring.tasks.run_monitoring_check.delay"):
            mt_old = MonitoringService.create_target(
                self.org.pk, "Older Target", "https", "https://older.example.com"
            )
            mt_new = MonitoringService.create_target(
                self.org.pk, "Newer Target", "https", "https://newer.example.com"
            )
        MonitoringCheck.objects.bulk_create(
            [
                MonitoringCheck(target=mt_old, status="up", latency=50, checked_at=now - timedelta(hours=2, minutes=i))
                for i in range(25)
            ]
            + [
                MonitoringCheck(target=mt_new, status="up", latency=60, checked_at=now - timedelta(minutes=i))
                for i in range(25)
            ]
        )
        mon_resp = self.client.get("/api/v1/monitoring/?page=1")
        self.assertEqual(mon_resp.status_code, 200)
        rows_by_id = {row["id"]: row for row in mon_resp.data["data"]}
        self.assertEqual(len(rows_by_id[str(mt_old.pk)]["recent_checks"]), 20)
        self.assertEqual(len(rows_by_id[str(mt_new.pk)]["recent_checks"]), 20)

        # DNS record change history bounded
        dns_r = DNSRecord.objects.create(organization=self.org, domain="dns-bounded.example.com", record_type="A")
        DNSChangeHistory.objects.bulk_create(
            [DNSChangeHistory(record=dns_r, old_value=f"1.1.1.{i}", new_value=f"1.1.1.{i+1}") for i in range(5)]
        )
        dns_resp = self.client.get("/api/v1/dns-records/?page=1")
        self.assertEqual(dns_resp.status_code, 200)
        self.assertEqual(dns_resp.data["data"][0]["changes_last_hour"], 5)
        self.assertIsNotNone(dns_resp.data["data"][0]["latest_change"])

        # ProbeReadView uses annotated queryset (constant O(1) queries regardless of assigned targets)
        probe, _ = AgentProbeService.create_probe(self.org.pk, "Probe Query Check")
        with CaptureQueriesContext(connection) as ctx_0:
            probe_resp_0 = self.client.get(f"/api/v1/agent-probes/{probe.pk}/detail/")
        self.assertEqual(probe_resp_0.status_code, 200)
        self.assertEqual(probe_resp_0.data["data"]["assigned_targets_count"], 0)

        for idx in range(5):
            MonitoringTarget.objects.create(
                organization=self.org,
                name=f"Probe Child {idx}",
                target_type="https",
                endpoint=f"https://child-{idx}.internal/health",
                runner_type="agent",
                agent_probe=probe,
            )
        with CaptureQueriesContext(connection) as ctx_5:
            probe_resp_5 = self.client.get(f"/api/v1/agent-probes/{probe.pk}/detail/")
        self.assertEqual(probe_resp_5.status_code, 200)
        self.assertEqual(probe_resp_5.data["data"]["assigned_targets_count"], 5)
        self.assertEqual(len(ctx_5), len(ctx_0))

    def test_secret_headers_encrypted_at_rest_and_transparently_decrypted_on_execution(self):
        with patch("common.executions.initial_scan"), patch("common.security.validate_safe_public_url"):
            api_t = APICheckService.create_target(
                self.org.pk,
                "Encrypted API",
                "https://secret-api.example.com/v1",
                request_headers={
                    "Authorization": "Bearer top-secret-jwt-999",
                    "X-API-Key": "my-api-key-123",
                    "Cookie": "sid=supersecretcookie",
                    "Accept": "application/json",
                },
            )
            mt = MonitoringService.create_target(
                self.org.pk,
                "Encrypted Mon",
                "https",
                "https://secret-mon.example.com",
                custom_headers={
                    "Authorization": "Bearer mon-secret-abc",
                    "X-Custom": "plain-header",
                },
            )

        # At rest: sensitive values are encrypted, non-sensitive stay plaintext
        self.assertTrue(api_t.request_headers["Authorization"].startswith("enc:"))
        self.assertNotIn("top-secret-jwt-999", api_t.request_headers["Authorization"])
        self.assertTrue(api_t.request_headers["X-API-Key"].startswith("enc:"))
        self.assertTrue(api_t.request_headers["Cookie"].startswith("enc:"))
        self.assertEqual(api_t.request_headers["Accept"], "application/json")

        self.assertTrue(mt.custom_headers["Authorization"].startswith("enc:"))
        self.assertNotIn("mon-secret-abc", mt.custom_headers["Authorization"])
        self.assertEqual(mt.custom_headers["X-Custom"], "plain-header")

        # API serializer preserves 'Bearer ••••••••' scheme hint without leaking secret
        api_get = self.client.get(f"/api/v1/api-checks/{api_t.pk}/")
        self.assertEqual(api_get.status_code, 200)
        self.assertEqual(api_get.data["data"]["request_headers"]["Authorization"], f"Bearer {REDACTED_HEADER_VALUE}")
        self.assertEqual(api_get.data["data"]["request_headers"]["X-API-Key"], REDACTED_HEADER_VALUE)

        # Outbound execution decrypts transparently (APICheck & HTTPCheckRunner & TestConnectionView)
        mock_resp = Mock(status_code=200, headers={"Content-Type": "application/json"}, is_redirect=False, content=b"{}")
        mock_resp.json.return_value = {}
        with patch("api_checks.tasks.safe_http.request", return_value=mock_resp) as mocked_api_task:
            from api_checks.tasks import run_api_check

            run_api_check.apply(args=[str(api_t.pk)])
        self.assertEqual(mocked_api_task.call_args.kwargs["headers"]["Authorization"], "Bearer top-secret-jwt-999")
        self.assertEqual(mocked_api_task.call_args.kwargs["headers"]["Cookie"], "sid=supersecretcookie")

        with patch("monitoring.runners.safe_http.request", return_value=mock_resp) as mocked_mon_runner:
            HTTPCheckRunner.run(mt)
        self.assertEqual(mocked_mon_runner.call_args.kwargs["headers"]["Authorization"], "Bearer mon-secret-abc")

        with patch("common.security.validate_safe_public_url"), patch(
            "monitoring.views.safe_http.request", return_value=mock_resp
        ) as mocked_diag:
            diag_resp = self.client.post(
                "/api/v1/monitoring/test-connection/",
                {
                    "target_id": str(mt.pk),
                    "target_type": "https",
                    "endpoint": "secret-mon.example.com",
                    "custom_headers": {"Authorization": f"Bearer {REDACTED_HEADER_VALUE}"},
                },
                format="json",
            )
        self.assertEqual(diag_resp.status_code, 200)
        self.assertEqual(mocked_diag.call_args.kwargs["headers"]["Authorization"], "Bearer mon-secret-abc")

        # Guardian dispatch stores encrypted headers in AgentExecution.payload but delivers plaintext to probe
        probe, _ = AgentProbeService.create_probe(self.org.pk, "Sec Guardian")
        mt_agent = MonitoringTarget.objects.create(
            organization=self.org,
            name="Agent Target",
            target_type="https",
            endpoint="https://intranet.corp/health",
            runner_type="agent",
            agent_probe=probe,
            custom_headers=encrypt_secrets_dict({"Authorization": "Bearer lan-secret"}),
        )
        tasks = AgentProbeService.process_heartbeat(probe, delivery_protocol=2)
        self.assertEqual(len(tasks), 1)
        self.assertEqual(tasks[0]["custom_headers"]["Authorization"], "Bearer lan-secret")
        stored_exec = AgentExecution.objects.get(target=mt_agent)
        self.assertTrue(stored_exec.payload["custom_headers"]["Authorization"].startswith("enc:"))
        self.assertEqual(
            decrypt_secrets_dict(stored_exec.payload["custom_headers"])["Authorization"],
            "Bearer lan-secret",
        )

    def test_api_checks_metrics_non_truncated_and_plan_retention_caps(self):
        api_t = APICheckTarget.objects.create(
            organization=self.org, name="Metrics API", url="https://metrics.example.com/v1"
        )
        now = timezone.now()
        # Insert 280 results over 24h (> old 200/250 cap)
        APICheckResult.objects.bulk_create(
            [
                APICheckResult(
                    target=api_t,
                    status="fail" if i < 14 else ("slow" if i < 28 else "pass"),
                    http_status=500 if i < 14 else 200,
                    response_time_ms=100.0 + i,
                    checked_at=now - timedelta(minutes=i * 5),
                )
                for i in range(280)
            ]
        )

        # PRO plan (retention 30d) allows 30d, rejects 90d with 403
        r24 = self.client.get(f"/api/v1/api-checks/{api_t.pk}/metrics/?range=24h")
        self.assertEqual(r24.status_code, 200)
        d24 = r24.data["data"]
        self.assertEqual(d24["total_checks"], 280)
        self.assertEqual(d24["failed_checks"], 14)
        self.assertEqual(d24["degraded_checks"], 14)
        self.assertEqual(d24["passed_checks"], 252)
        self.assertEqual(d24["uptime_pct"], 95.0)
        self.assertEqual(d24["p95_ms"], 365.0)
        self.assertEqual(d24["retention_days"], 30)
        self.assertEqual(d24["allowed_ranges"], ["1h", "6h", "24h", "7d", "30d"])

        r90_pro = self.client.get(f"/api/v1/api-checks/{api_t.pk}/metrics/?range=90d")
        self.assertEqual(r90_pro.status_code, 403)
        self.assertEqual(r90_pro.data["errors"]["code"], "PLAN_RETENTION_EXCEEDED")

        # Starter/Free (7d) allows 7d, rejects 30d
        self.org.plan_tier = OrganizationPlanTier.FREE
        self.org.save(update_fields=["plan_tier"])
        self.assertEqual(self.client.get(f"/api/v1/api-checks/{api_t.pk}/metrics/?range=7d").status_code, 200)
        self.assertEqual(self.client.get(f"/api/v1/api-checks/{api_t.pk}/metrics/?range=30d").status_code, 403)

        # Business (60d) allows 60d, rejects 90d
        self.org.plan_tier = OrganizationPlanTier.BUSINESS
        self.org.save(update_fields=["plan_tier"])
        r60_biz = self.client.get(f"/api/v1/api-checks/{api_t.pk}/metrics/?range=60d")
        self.assertEqual(r60_biz.status_code, 200)
        self.assertEqual(r60_biz.data["data"]["total_checks"], 280)
        self.assertEqual(r60_biz.data["data"]["allowed_ranges"], ["1h", "6h", "24h", "7d", "30d", "60d"])
        self.assertEqual(self.client.get(f"/api/v1/api-checks/{api_t.pk}/metrics/?range=90d").status_code, 403)

        # Custom role with api_checks.read can query APICheckMetricsView
        reader = User.objects.create_user(
            email="reader@phase3.test",
            password="StrongPassword123!",
            organization=self.org,
            is_staff=False,
            authorization_mode="custom",
        )
        perm, _ = Permission.objects.get_or_create(
            code="api_checks.read", defaults={"name": "API Checks: Consultar", "module": "api_checks"}
        )
        role = Role.objects.create(organization=self.org, name="API Reader")
        role.permissions.add(perm)
        UserRole.objects.create(user=reader, role=role)
        rc = APIClient()
        rc.force_authenticate(reader)
        self.assertEqual(rc.get(f"/api/v1/api-checks/{api_t.pk}/metrics/?range=24h").status_code, 200)

    def test_monitoring_timeseries_plan_caps_and_ongoing_incidents(self):
        mt = MonitoringTarget.objects.create(
            organization=self.org, name="TS Mon", target_type="https", endpoint="https://ts.example.com"
        )
        now = timezone.now()
        MonitoringCheck.objects.create(
            target=mt,
            status="down",
            latency=None,
            checked_at=now - timedelta(minutes=10),
            details={"error": "Timeout"},
        )
        # Active ongoing incident must have resolved_at=None and ongoing=True
        r24 = self.client.get(f"/api/v1/monitoring/{mt.pk}/timeseries/?period=24h")
        self.assertEqual(r24.status_code, 200)
        d24 = r24.data["data"]
        self.assertEqual(len(d24["incidents"]), 1)
        self.assertIsNone(d24["incidents"][0]["resolved_at"])
        self.assertTrue(d24["incidents"][0]["ongoing"])
        self.assertEqual(d24["allowed_periods"], ["24h", "7d", "30d"])

        # PRO rejects 60d; BUSINESS allows 60d (and rejects 90d)
        self.assertEqual(self.client.get(f"/api/v1/monitoring/{mt.pk}/timeseries/?period=60d").status_code, 403)
        self.org.plan_tier = OrganizationPlanTier.BUSINESS
        self.org.save(update_fields=["plan_tier"])
        r60 = self.client.get(f"/api/v1/monitoring/{mt.pk}/timeseries/?period=60d")
        self.assertEqual(r60.status_code, 200)
        self.assertEqual(r60.data["data"]["allowed_periods"], ["24h", "7d", "30d", "60d"])
        self.assertEqual(self.client.get(f"/api/v1/monitoring/{mt.pk}/timeseries/?period=90d").status_code, 403)

    def test_tcp_dns_runner_hardening(self):
        tcp_t = MonitoringTarget.objects.create(
            organization=self.org, name="TCPFail", target_type="tcp", endpoint="missing.invalid:443", max_latency_ms=500
        )
        with patch(
            "monitoring.runners.resolve_safe_target_endpoint", side_effect=socket.gaierror("Name or service not known")
        ):
            tcp_res = TCPCheckRunner.run(tcp_t)
        self.assertEqual(tcp_res.status, "down")
        self.assertIsNone(tcp_res.latency)
        self.assertEqual(tcp_res.details["error"], "gaierror")

        dns_t = MonitoringTarget.objects.create(
            organization=self.org, name="DNSSlow", target_type="dns", endpoint="slow.example.com", max_latency_ms=50
        )
        with patch(
            "monitoring.runners.resolve_safe_target_endpoint", return_value=("http", "slow.example.com", 80, ["1.2.3.4"])
        ), patch("monitoring.runners.perf_counter", side_effect=[10.0, 10.12]):
            dns_res = DNSCheckRunner.run(dns_t)
        self.assertEqual(dns_res.status, "slow")
        self.assertGreater(dns_res.latency, 50)
