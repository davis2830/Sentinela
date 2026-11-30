from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from alerts.models import Alert
from api_checks.models import APICheckTarget
from domain.models import DomainInfo
from incidents.models import Incident
from monitoring.models import AgentProbe, MonitoringTarget
from organizations.models import Organization
from ssl_monitor.models import SSLCertificate


class OrganizationNavSummaryTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="Nav Org",
            slug="nav-org",
            beta_managed=False,
            plan_tier="business",
        )
        self.admin = User.objects.create_user(
            "nav-admin@example.test",
            organization=self.org,
            is_staff=True,
            email_verified_at=timezone.now(),
        )
        self.custom_viewer = User.objects.create_user(
            "nav-viewer@example.test",
            organization=self.org,
            authorization_mode="custom",
            email_verified_at=timezone.now(),
        )
        self.client = APIClient()

    def test_nav_summary_aggregates_real_critical_and_warning_counts(self):
        now = timezone.now()
        MonitoringTarget.objects.create(
            organization=self.org,
            name="Web Down",
            endpoint="https://down.example.test",
            enabled=True,
            last_status="down",
            last_checked_at=now - timedelta(seconds=15),
        )
        MonitoringTarget.objects.create(
            organization=self.org,
            name="Web Slow",
            endpoint="https://slow.example.test",
            enabled=True,
            last_status="slow",
            last_checked_at=now - timedelta(seconds=15),
        )
        SSLCertificate.objects.create(
            organization=self.org,
            domain="expiring.example.test",
            is_valid=True,
            days_remaining=12,
            expiration_date=now + timedelta(days=12),
            last_scanned_at=now,
        )
        DomainInfo.objects.create(
            organization=self.org,
            domain="expired.example.test",
            expiration_date=now - timedelta(days=1),
            days_until_expiration=-1,
            last_scanned_at=now,
        )
        APICheckTarget.objects.create(
            organization=self.org,
            name="API Fail",
            url="https://api.example.test/health",
            enabled=True,
            last_status="fail",
            last_checked_at=now - timedelta(seconds=15),
        )
        _, token_hash = AgentProbe.generate_token()
        offline_probe = AgentProbe.objects.create(
            organization=self.org,
            name="Offline Probe",
            token_hash=token_hash,
            enabled=True,
            last_heartbeat=now - timedelta(minutes=5),
        )
        # Offline guardian with >= 1 active monitor is down (critical); its target becomes no_data (not down)
        MonitoringTarget.objects.create(
            organization=self.org,
            name="LAN Service",
            endpoint="10.0.0.5:8080",
            target_type="tcp",
            runner_type="agent",
            agent_probe=offline_probe,
            enabled=True,
            last_status="up",
            last_checked_at=now - timedelta(seconds=20),
        )
        Incident.objects.create(
            organization=self.org,
            title="Outage",
            status=Incident.Status.OPEN,
            priority=Incident.Priority.CRITICAL,
        )
        Alert.objects.create(
            organization=self.org,
            title="High Latency",
            status=Alert.Status.ACTIVE,
            severity="warning",
        )

        self.client.force_authenticate(self.admin)
        resp = self.client.get("/api/v1/organizations/current/nav-summary/")
        self.assertEqual(resp.status_code, 200)
        data = resp.data["data"]
        self.assertEqual(data["items"]["/monitoring"], {"critical": 1, "warning": 1})
        self.assertEqual(data["items"]["/senti9"], {"critical": 1, "warning": 0})
        self.assertEqual(data["items"]["/ssl"], {"critical": 0, "warning": 1})
        self.assertEqual(data["items"]["/domains"], {"critical": 1, "warning": 0})
        self.assertEqual(data["items"]["/api-checks"], {"critical": 1, "warning": 0})
        self.assertEqual(data["items"]["/incidents"], {"critical": 1, "warning": 0})
        self.assertEqual(data["items"]["/alerts"], {"critical": 0, "warning": 1})
        self.assertEqual(data["groups"]["conectividad"], {"critical": 4, "warning": 2})
        self.assertEqual(data["groups"]["gestion"], {"critical": 1, "warning": 1})

    def test_nav_summary_respects_custom_user_permissions(self):
        Incident.objects.create(
            organization=self.org,
            title="Restricted Incident",
            status=Incident.Status.OPEN,
            priority=Incident.Priority.CRITICAL,
        )
        self.client.force_authenticate(self.custom_viewer)
        resp = self.client.get("/api/v1/organizations/current/nav-summary/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["data"]["items"], {})
        self.assertEqual(resp.data["data"]["groups"]["gestion"], {"critical": 0, "warning": 0})
