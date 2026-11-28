from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from alerts.models import Alert
from api_checks.models import APICheckResult, APICheckTarget
from common.dashboard.service import build_dashboard_payload, invalidate_dashboard_cache
from common.models import ResourceStateTransition
from dns_monitor.models import DNSRecord
from domain.models import DomainInfo
from maintenance.models import MaintenanceWindow, MaintenanceWindowTarget
from monitoring.models import AgentProbe, MonitoringCheck, MonitoringTarget
from organizations.models import Organization
from security_headers.models import SecurityHeaderTarget
from ssl_monitor.models import SSLCertificate


class UnifiedDashboardTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="Dashboard Org",
            slug="dashboard-org",
            plan_tier="pro",
            subscription_status="active",
        )
        self.user = User.objects.create_user(
            email="ops@example.com",
            password="test-password-123!",
            organization=self.org,
            is_staff=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        invalidate_dashboard_cache(self.org.id)

    def test_closed_severity_rules_and_stale_detection(self):
        now = timezone.now()

        # 1. Security Headers F -> degraded (NEVER down)
        SecurityHeaderTarget.objects.create(
            organization=self.org,
            name="Portal F",
            url="https://portal.example.com",
            enabled=True,
            last_checked_at=now - timedelta(minutes=10),
            last_score=15,
            last_grade="F",
        )

        # 2. DNS out of reference -> degraded (NEVER down)
        DNSRecord.objects.create(
            organization=self.org,
            domain="api.example.com",
            record_type="A",
            value="1.2.3.4",
            last_attempt_status="ok",
            matches_expected=False,
            last_scanned_at=now - timedelta(minutes=2),
        )

        # 3. Domain .gt without RDAP date -> no_data (NEVER down)
        DomainInfo.objects.create(
            organization=self.org,
            domain="micoopeenlinea.com.gt",
            error_message="no RDAP for .gt",
            last_scanned_at=now - timedelta(hours=1),
        )

        # 4. Disconnected Guardian with 0 monitors -> no_data ("no afecta monitores")
        AgentProbe.objects.create(
            organization=self.org,
            name="Guardian Idle",
            token_hash="hash_idle_1",
            status=AgentProbe.ProbeStatus.OFFLINE,
            last_heartbeat=now - timedelta(minutes=5),
        )

        # 5. Disconnected Guardian WITH 1 active monitor -> Guardian is down, monitor is no_data!
        busy_probe = AgentProbe.objects.create(
            organization=self.org,
            name="Guardian Busy",
            token_hash="hash_busy_2",
            status=AgentProbe.ProbeStatus.OFFLINE,
            last_heartbeat=now - timedelta(minutes=5),
        )
        MonitoringTarget.objects.create(
            organization=self.org,
            name="DB Interna",
            target_type="tcp",
            endpoint="10.0.0.5:5432",
            runner_type="agent",
            agent_probe=busy_probe,
            last_status="up",
            last_checked_at=now - timedelta(minutes=5),
            enabled=True,
        )

        # 6. Stale Uptime target (> 3 * interval) -> no_data ("sin actualizar")
        MonitoringTarget.objects.create(
            organization=self.org,
            name="Stale Web",
            target_type="https",
            endpoint="https://stale.example.com",
            interval=60,
            last_status="up",
            last_checked_at=now - timedelta(minutes=10),
            enabled=True,
        )

        data = build_dashboard_payload(self.org.id, range_key="6h", bypass_cache=True)
        by_name = {item["name"]: item for item in data["attention"]}

        self.assertEqual(by_name["Portal F"]["state"], "degraded")
        self.assertEqual(by_name["api.example.com (A)"]["state"], "degraded")
        self.assertEqual(by_name["micoopeenlinea.com.gt"]["state"], "no_data")
        self.assertEqual(by_name["Guardian Idle"]["state"], "no_data")
        self.assertIn("no afecta monitores", by_name["Guardian Idle"]["state_reason"])
        self.assertEqual(by_name["Guardian Busy"]["state"], "down")
        self.assertIn("afecta 1 monitor", by_name["Guardian Busy"]["state_reason"])
        self.assertEqual(by_name["DB Interna"]["state"], "no_data")
        self.assertEqual(by_name["DB Interna"]["state_reason"], "guardián desconectado")
        self.assertEqual(by_name["Stale Web"]["state"], "no_data")
        self.assertIn("sin actualizar", by_name["Stale Web"]["state_reason"])

    def test_latency_excludes_failed_checks_and_maintenance_is_excluded(self):
        now = timezone.now()
        api_t = APICheckTarget.objects.create(
            organization=self.org,
            name="Checkout API",
            url="https://api.example.com/checkout",
            check_interval=60,
            last_status="pass",
            last_checked_at=now - timedelta(seconds=10),
            enabled=True,
        )
        # Fast 500 error (10ms) must NOT pull down p50/p95!
        APICheckResult.objects.create(
            target=api_t,
            status="fail",
            http_status=500,
            response_time_ms=10.0,
            checked_at=now - timedelta(minutes=4),
        )
        APICheckResult.objects.create(
            target=api_t,
            status="pass",
            http_status=200,
            response_time_ms=200.0,
            checked_at=now - timedelta(minutes=3),
        )
        APICheckResult.objects.create(
            target=api_t,
            status="pass",
            http_status=200,
            response_time_ms=400.0,
            checked_at=now - timedelta(minutes=2),
        )

        # Target in active maintenance window excluded from Health denominator
        maint_t = MonitoringTarget.objects.create(
            organization=self.org,
            name="En Mantenimiento",
            target_type="https",
            endpoint="https://maint.example.com",
            last_status="down",
            last_checked_at=now - timedelta(seconds=20),
            enabled=True,
        )
        win = MaintenanceWindow.objects.create(
            organization=self.org,
            title="Ventana planificada",
            status=MaintenanceWindow.Status.IN_PROGRESS,
            start_time=now - timedelta(minutes=30),
            end_time=now + timedelta(minutes=30),
            exclude_from_sla=True,
        )
        MaintenanceWindowTarget.objects.create(
            maintenance_window=win,
            target_type="monitoring",
            target_id=maint_t.id,
            target_name=maint_t.name,
        )

        resp = self.client.get("/api/v1/dashboard/?range=6h&refresh=1")
        self.assertEqual(resp.status_code, 200)
        payload = resp.json()["data"]

        # Only successful checks (200ms, 400ms) counted in latency -> p50=300, n=2
        self.assertEqual(payload["kpis"]["latency_n"], 2)
        self.assertEqual(payload["kpis"]["p50_ms"], 300.0)
        self.assertGreaterEqual(payload["kpis"]["p95_ms"], 380.0)
        # Maintenance target excluded from total active (only Checkout API = 1)
        self.assertEqual(payload["kpis"]["total"], 1)
        self.assertEqual(payload["kpis"]["maintenance"], 1)
        # Series points must carry UTC epoch ms `ts` and no pre-formatted `time`
        self.assertIn("ts", payload["series"][0])
        self.assertNotIn("time", payload["series"][0])

    def test_acknowledge_endpoint_updates_alert_and_clears_pending(self):
        now = timezone.now()
        t = MonitoringTarget.objects.create(
            organization=self.org,
            name="Web Caida",
            target_type="https",
            endpoint="https://down.example.com",
            last_status="down",
            last_checked_at=now - timedelta(seconds=15),
            enabled=True,
        )
        alert = Alert.objects.create(
            organization=self.org,
            title="Web Caida down",
            message="500 error",
            severity="critical",
            status=Alert.Status.ACTIVE,
            target_type="monitoring",
            target_id=t.id,
        )
        ResourceStateTransition.objects.create(
            organization=self.org,
            module="uptime",
            resource_id=t.id,
            resource_name=t.name,
            from_state="healthy",
            to_state="down",
            reason="500 ≠ 200",
            transitioned_at=now - timedelta(minutes=12),
        )

        before = self.client.get("/api/v1/dashboard/?range=6h&refresh=1").json()["data"]
        self.assertEqual(before["kpis"]["pending"], 1)
        self.assertIsNotNone(before["attention"][0]["state_since"])

        ack = self.client.post(
            "/api/v1/dashboard/acknowledge/",
            {"module": "uptime", "resource_id": str(t.id), "alert_id": str(alert.id)},
            format="json",
        )
        self.assertEqual(ack.status_code, 200)

        after = self.client.get("/api/v1/dashboard/?range=6h&refresh=1").json()["data"]
        self.assertEqual(after["kpis"]["pending"], 0)
        self.assertTrue(after["attention"][0]["acknowledged"])

    def test_paused_incident_autoclose_dns_rotating_humanized_changes_and_duplicate_headers(self):
        from dns_monitor.models import DNSRecord
        from incidents.models import Incident
        from monitoring.services import MonitoringService
        from security_headers.services import SecurityHeadersService

        now = timezone.now()
        t = MonitoringTarget.objects.create(
            organization=self.org,
            name="test",
            target_type="https",
            endpoint="https://www.gctorque.com/health",
            last_status="down",
            last_checked_at=now - timedelta(seconds=20),
            enabled=True,
        )
        inc = Incident.objects.create(
            organization=self.org,
            title="Incidente: [FLAPPING] Slow response time: test",
            status=Incident.Status.OPEN,
            priority=Incident.Priority.HIGH,
            impacted_service="test",
            target_type="monitoring",
            target_id=t.id,
        )

        # Pausing target auto-closes its open incident
        MonitoringService.update_target(t.id, self.org.id, enabled=False)
        inc.refresh_from_db()
        self.assertEqual(inc.status, Incident.Status.CLOSED)
        self.assertIsNotNone(inc.resolved_at)

        # DNS record rotating within the same /24 should classify as healthy, not degraded
        DNSRecord.objects.create(
            organization=self.org,
            domain="gctorque.com",
            record_type="A",
            value="216.198.79.1\n64.29.17.1",
            expected_values=["216.198.79.65", "64.29.17.65"],
            reference_mode="exact",
            matches_expected=False,
            propagation_status="rotating",
            last_attempt_status="success",
            last_scanned_at=now - timedelta(seconds=30),
        )

        # Security headers duplicate normalized URL is rejected
        SecurityHeadersService.create_target(self.org.id, "gctorque", "https://gctorque.com/")
        with self.assertRaises(ValueError) as ctx:
            SecurityHeadersService.create_target(self.org.id, "gctorque dup", "https://gctorque.com")
        self.assertIn("Ya existe este sitio", str(ctx.exception))

        payload = self.client.get("/api/v1/dashboard/?range=6h&refresh=1").json()["data"]
        # Paused resource incident must NOT inflate pending
        self.assertEqual(payload["kpis"]["pending"], 0)
        # DNS rotating record is healthy (1/1)
        dns_mod = next(m for m in payload["modules"] if m["key"] == "dns")
        self.assertEqual(dns_mod["healthy"], 1)
        self.assertEqual(dns_mod["degraded"], 0)
        # Changes contain humanized Spanish incident open + close with badge "Inestable"
        inc_events = [c for c in payload["changes"] if c["module"] == "incidents"]
        self.assertGreaterEqual(len(inc_events), 2)
        self.assertTrue(any(e["badge"] == "Inestable" and "respuesta lenta" in e["label"] for e in inc_events))
        self.assertTrue(any("incidente cerrado" in e["label"] for e in inc_events))
