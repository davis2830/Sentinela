"""Regression tests for Phase 2 cross-module coherence (single source of truth)."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from common.models import ResourceStateTransition
from dns_monitor.models import DNSRecord
from dns_monitor.services import DNSMonitorService
from domain.models import DomainInfo
from domain.services import DomainService
from monitoring.models import AgentProbe, MonitoringTarget
from monitoring.services import MonitoringService
from organizations.models import Organization
from security_headers.models import SecurityHeaderTarget
from security_headers.services import SecurityHeadersService
from ssl_monitor.models import SSLCertificate
from ssl_monitor.services import SSLMonitorService

User = get_user_model()


class Phase2CoherenceTest(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(name="Phase2 Org", slug="phase2-org", plan_tier="pro")
        self.admin = User.objects.create_user(
            email="admin@phase2.test",
            password="StrongPassword123!",
            organization=self.org,
            is_staff=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def test_module_lists_expose_unified_state_matching_dashboard(self):
        now = timezone.now()
        t = MonitoringTarget.objects.create(
            organization=self.org,
            name="Stale Web",
            endpoint="https://stale.example.com",
            interval=60,
            last_status="up",
            last_checked_at=now - timedelta(minutes=10),
            enabled=True,
        )
        sec = SecurityHeaderTarget.objects.create(
            organization=self.org,
            name="Grade F Site",
            url="https://gradef.example.com",
            last_score=25,
            last_grade="F",
            last_checked_at=now - timedelta(minutes=10),
            enabled=True,
        )
        _, token_hash = AgentProbe.generate_token()
        probe = AgentProbe.objects.create(
            organization=self.org,
            name="Idle Guardian",
            token_hash=token_hash,
            enabled=True,
            last_heartbeat=now - timedelta(minutes=5),
        )

        # Uptime list must carry unified_state = no_data (is_stale=True) matching Dashboard
        mon_resp = self.client.get("/api/v1/monitoring/")
        self.assertEqual(mon_resp.status_code, 200)
        mon_item = next(x for x in mon_resp.json()["data"] if x["id"] == str(t.id))
        self.assertEqual(mon_item["unified_state"]["state"], "no_data")
        self.assertTrue(mon_item["unified_state"]["is_stale"])

        # Security headers list must carry unified_state = degraded for grade F (never down)
        sec_resp = self.client.get("/api/v1/security-headers/")
        self.assertEqual(sec_resp.status_code, 200)
        sec_item = next(x for x in sec_resp.json()["data"] if x["id"] == str(sec.id))
        self.assertEqual(sec_item["unified_state"]["state"], "degraded")

        # Guardian list must carry unified_state = no_data when offline with 0 monitors
        probe_resp = self.client.get("/api/v1/agent-probes/")
        self.assertEqual(probe_resp.status_code, 200)
        probe_item = next(x for x in probe_resp.json()["data"] if x["id"] == str(probe.id))
        self.assertEqual(probe_item["unified_state"]["state"], "no_data")

        # Nav summary must agree 100%: 0 critical for offline 0-monitor guardian, 1 warning for grade F
        nav = self.client.get("/api/v1/organizations/current/nav-summary/").json()["data"]
        self.assertNotIn("/senti9", nav["items"])
        self.assertEqual(nav["items"]["/security-headers"], {"critical": 0, "warning": 1})

    def test_ssl_dns_domain_record_state_transitions(self):
        now = timezone.now()

        cert = SSLCertificate.objects.create(organization=self.org, domain="cert.example.com", port=443)
        SSLMonitorService.update_certificate_scan(
            certificate_id=cert.id,
            issuer="Let's Encrypt",
            subject="cert.example.com",
            expiration_date=now + timedelta(days=5),
            algorithm="SHA-256",
            fingerprint="fp1",
            days_remaining=5,
            is_valid=True,
            security_grade="B",
            port=443,
        )
        self.assertTrue(
            ResourceStateTransition.objects.filter(
                organization=self.org, module="ssl", resource_id=cert.id, to_state="degraded"
            ).exists()
        )

        rec = DNSRecord.objects.create(
            organization=self.org,
            domain="dns.example.com",
            record_type="A",
            expected_values=["1.2.3.4"],
            reference_mode="exact",
        )
        DNSMonitorService.update_record_scan(
            record_id=rec.id,
            new_value="5.6.7.8",
            ttl=300,
            response_time_ms=15.0,
        )
        self.assertTrue(
            ResourceStateTransition.objects.filter(
                organization=self.org, module="dns", resource_id=rec.id, to_state="degraded"
            ).exists()
        )

        dom = DomainInfo.objects.create(organization=self.org, domain="dom.example.com")
        DomainService.update_domain_scan(
            domain_id=dom.id,
            registrar="Cloudflare, Inc.",
            creation_date=now - timedelta(days=300),
            expiration_date=now + timedelta(days=20),
            last_updated=now,
            status="clientTransferProhibited",
            name_servers="ns1.cloudflare.com",
            registrant_country="",
            days_until_expiration=20,
            is_locked=True,
            whois_server="",
            dnssec="unsigned",
        )
        self.assertTrue(
            ResourceStateTransition.objects.filter(
                organization=self.org, module="domain", resource_id=dom.id, to_state="degraded"
            ).exists()
        )

    def test_no_fabricated_zero_percentages_without_samples(self):
        t = MonitoringTarget.objects.create(
            organization=self.org,
            name="Unmeasured",
            endpoint="https://new.example.com",
            enabled=True,
        )
        stats = MonitoringService.get_uptime_stats(t.id, self.org.id)
        self.assertIsNone(stats["uptime_percentage"])

        sec_stats = SecurityHeadersService.get_security_header_stats(self.org.id)
        self.assertIsNone(sec_stats["avg_score"])
