"""Tests for Endpoint 360 overview, cursor check history, sustained auto-close, and permissions."""

from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from alerts.models import Alert
from audit.models import AuditLog
from dns_monitor.models import DNSChangeHistory, DNSRecord
from incidents.models import Incident, IncidentAlert, IncidentTimelineEvent
from organizations.models import Organization, OrganizationPlanTier
from security_headers.models import SecurityHeaderResult, SecurityHeaderTarget

from .models import MonitoringCheck, MonitoringTarget, TargetCoverage


class EndpointOverviewTests(TestCase):
    def setUp(self):
        cache.clear()
        self.org = Organization.objects.create(
            name="Org Principal",
            slug="org-principal",
            plan_tier=OrganizationPlanTier.PRO,
        )
        self.other_org = Organization.objects.create(
            name="Otra Org",
            slug="otra-org",
            plan_tier=OrganizationPlanTier.PRO,
        )
        self.admin = User.objects.create_user(
            email="admin@vista360.test",
            password="StrongPassword123!",
            organization=self.org,
            is_staff=True,
            email_verified_at=timezone.now(),
        )
        self.other_admin = User.objects.create_user(
            email="other@vista360.test",
            password="StrongPassword123!",
            organization=self.other_org,
            is_staff=True,
            email_verified_at=timezone.now(),
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

        self.target = MonitoringTarget.objects.create(
            organization=self.org,
            name="servixcloud",
            endpoint="https://servixcloud.example.com/",
            target_type="https",
            http_method="GET",
            interval=60,
            max_latency_ms=500,
            enabled=True,
        )

    def _create_check(self, status, latency, minutes_ago, http_status=200, error_message=""):
        ts = timezone.now() - timedelta(minutes=minutes_ago)
        details = {
            "status_code": http_status,
            "expected_status": self.target.expected_status,
            "evaluation_policy": {
                "max_latency_ms": self.target.max_latency_ms,
                "expected_status": self.target.expected_status,
            },
        }
        if error_message:
            details["error"] = error_message
        chk = MonitoringCheck.objects.create(
            target=self.target,
            status=status,
            latency=latency,
            checked_at=ts,
            details=details,
        )
        return chk

    def test_auto_close_recovered_incidents_enforces_sustained_window_and_alerts(self):
        from incidents.services import IncidentService

        now = timezone.now()
        # Opened 3 hours ago; active alert initially blocks closing
        alert = Alert.objects.create(
            organization=self.org,
            title="[FLAPPING] Slow response time: servixcloud",
            message="Slow response time",
            severity="warning",
            status=Alert.Status.ACTIVE,
            target_type="monitoring",
            target_id=self.target.pk,
        )
        inc = Incident.objects.create(
            organization=self.org,
            title="Incidente: [FLAPPING] Slow response time: servixcloud",
            description="Test",
            priority=Incident.Priority.MEDIUM,
            status=Incident.Status.OPEN,
            target_type="monitoring",
            target_id=self.target.pk,
        )
        Incident.objects.filter(pk=inc.pk).update(opened_at=now - timedelta(hours=1))
        IncidentAlert.objects.create(incident=inc, alert_id=alert.pk)

        # Even with 15 min of UP checks, active alert blocks auto-close
        for m in (15, 10, 5, 1):
            self._create_check("up", 110, minutes_ago=m)
        MonitoringTarget.objects.filter(pk=self.target.pk).update(
            last_status="up", last_checked_at=now - timedelta(minutes=1)
        )
        self.target.refresh_from_db()

        closed = IncidentService.auto_close_recovered_incidents(self.org.pk, now=now)
        self.assertEqual(closed, 0)
        inc.refresh_from_db()
        self.assertEqual(inc.status, Incident.Status.OPEN)

        # Resolving alert with only 5 min since alert resolution -> still < 10 min threshold
        Alert.objects.filter(pk=alert.pk).update(
            status=Alert.Status.RESOLVED,
            resolved_at=now - timedelta(minutes=4),
        )
        closed = IncidentService.auto_close_recovered_incidents(self.org.pk, now=now)
        self.assertEqual(closed, 0)

        # Alert resolved 15 min ago with continuous UP checks -> sustained recovery closes incident
        Alert.objects.filter(pk=alert.pk).update(
            resolved_at=now - timedelta(minutes=15),
        )
        closed = IncidentService.auto_close_recovered_incidents(self.org.pk, now=now)
        self.assertEqual(closed, 1)
        inc.refresh_from_db()
        self.assertEqual(inc.status, Incident.Status.RESOLVED)
        self.assertTrue(
            IncidentTimelineEvent.objects.filter(
                incident=inc, event_type=IncidentTimelineEvent.EventType.RESOLVED
            ).exists()
        )

    def test_overview_low_coverage_returns_dash_and_amber_verdict_when_open_incident(self):
        # 4 healthy checks in last 24h => << 50% coverage
        for m in (12, 8, 4, 1):
            self._create_check("up", 120 + m, minutes_ago=m)
        MonitoringTarget.objects.filter(pk=self.target.pk).update(
            last_status="up", last_checked_at=timezone.now()
        )
        self.target.refresh_from_db()

        # Open stale incident -> verdict must be amber ("Responde con normalidad · incidente abierto...")
        Incident.objects.create(
            organization=self.org,
            title="Incidente: [FLAPPING] Slow response time: servixcloud",
            description="Stale",
            priority=Incident.Priority.MEDIUM,
            status=Incident.Status.OPEN,
            target_type="monitoring",
            target_id=self.target.pk,
        )

        res = self.client.get(f"/api/v1/endpoints/{self.target.pk}/overview/?range=24h")
        self.assertEqual(res.status_code, 200)
        payload = res.data["data"]

        self.assertEqual(payload["kpis"]["availability"]["status"], "insufficient")
        self.assertIsNone(payload["kpis"]["availability"]["pct"])
        self.assertIn("Cobertura", payload["kpis"]["availability"]["reason"])

        self.assertEqual(payload["verdict"]["level"], "warning")
        self.assertIn("Responde con normalidad", payload["verdict"]["headline"])
        self.assertEqual(payload["kpis"]["latency_n"], 4)

    def test_overview_security_headers_30d_strip_and_humanized_timeline(self):
        now = timezone.now()
        sec_target = SecurityHeaderTarget.objects.create(
            organization=self.org,
            name="servixcloud",
            url="https://servixcloud.example.com/",
            last_checked_at=now,
            last_grade="F",
            last_score=20,
            has_csp=False,
        )
        SecurityHeaderResult.objects.create(
            target=sec_target,
            grade="F",
            score=20,
            headers_missing=["Content-Security-Policy", "Strict-Transport-Security"],
            checked_at=now,
        )
        dns_rec = DNSRecord.objects.create(
            organization=self.org,
            domain="servixcloud.example.com",
            record_type="A",
            value="1.1.1.1",
            matches_expected=True,
        )
        DNSChangeHistory.objects.create(
            record=dns_rec,
            old_value="1.1.1.1",
            new_value="2.2.2.2",
        )
        TargetCoverage.objects.create(target=self.target, security=sec_target)
        cov = TargetCoverage.objects.get(target=self.target)
        cov.dns.add(dns_rec)

        Alert.objects.create(
            organization=self.org,
            title="[FLAPPING] Slow response time: servixcloud",
            message="Slow response time",
            severity="warning",
            status=Alert.Status.ACTIVE,
            target_type="monitoring",
            target_id=self.target.pk,
        )

        # Seed dense checks inside last 1h so 1h coverage >= 50% and p95 excludes down check
        for i in range(1, 45):
            self._create_check("up", 100 + (i % 5) * 10, minutes_ago=i)
        self._create_check("down", 9500, minutes_ago=46, http_status=503, error_message="503")
        MonitoringTarget.objects.filter(pk=self.target.pk).update(
            last_status="up", last_checked_at=now
        )
        self.target.refresh_from_db()

        res = self.client.get(f"/api/v1/endpoints/{self.target.pk}/overview/?range=1h")
        self.assertEqual(res.status_code, 200)
        payload = res.data["data"]

        # Availability is partial/complete, never "insufficient" for dense 1h window
        self.assertIn(payload["kpis"]["availability"]["status"], ("partial", "complete"))
        self.assertIsNotNone(payload["kpis"]["availability"]["pct"])
        # Latency p95 only counts ok/slow responses, not the 9500ms down failure
        self.assertLess(payload["kpis"]["latency_p95_ms"], 500)

        # 30-day strip counts only days with data
        self.assertEqual(payload["daily_30d"]["days_with_data"], 1)
        self.assertIsNotNone(payload["daily_30d"]["uptime_pct"])
        empty_days = [d for d in payload["daily_30d"]["days"] if d["status"] == "no_data"]
        self.assertEqual(len(empty_days), payload["daily_30d"]["total_days"] - 1)

        # Security headers KPI & coverage row match backend fields
        self.assertEqual(payload["kpis"]["headers"]["grade"], "F")
        sec_row = next(r for r in payload["coverage"] if r["module"] == "security")
        self.assertEqual(sec_row["state"], "degraded")
        self.assertIn("Content-Security-Policy", sec_row["detail"]["headers_missing"])

        # Humanized timeline never exposes raw [FLAPPING] prefix
        titles = [item["title"] for item in payload["activity"]["timeline"]]
        self.assertFalse(any("[FLAPPING]" in t for t in titles))

    def test_checks_cursor_pagination_filter_and_cross_tenant_404(self):
        self._create_check("up", 100, minutes_ago=10)
        self._create_check("slow", 750, minutes_ago=8)
        self._create_check("down", None, minutes_ago=5, http_status=502, error_message="Bad gateway")
        self._create_check("up", 95, minutes_ago=2)

        page1 = self.client.get(
            f"/api/v1/endpoints/{self.target.pk}/checks/?range=24h&status=all&limit=2"
        )
        self.assertEqual(page1.status_code, 200)
        p1 = page1.data["data"]
        self.assertEqual(p1["counts"], {"all": 4, "ok": 2, "slow": 1, "fail": 1})
        self.assertTrue(p1["has_more"])
        self.assertEqual(len(p1["items"]), 2)

        page2 = self.client.get(
            f"/api/v1/endpoints/{self.target.pk}/checks/?range=24h&status=all&limit=2&cursor={p1['next_cursor']}"
        )
        self.assertEqual(page2.status_code, 200)
        p2 = page2.data["data"]
        self.assertFalse(p2["has_more"])
        self.assertEqual(len(p2["items"]), 2)
        ids_p1 = {item["id"] for item in p1["items"]}
        ids_p2 = {item["id"] for item in p2["items"]}
        self.assertTrue(ids_p1.isdisjoint(ids_p2))

        fail_only = self.client.get(
            f"/api/v1/endpoints/{self.target.pk}/checks/?range=24h&status=fail"
        )
        self.assertEqual(fail_only.status_code, 200)
        self.assertEqual(len(fail_only.data["data"]["items"]), 1)
        self.assertEqual(fail_only.data["data"]["items"][0]["http_status"], 502)
        self.assertEqual(
            fail_only.data["data"]["items"][0]["diagnostic"], "HTTP 502 · esperado 200"
        )

        # Cross-tenant isolation -> 404
        other_client = APIClient()
        other_client.force_authenticate(self.other_admin)
        denied = other_client.get(f"/api/v1/endpoints/{self.target.pk}/overview/")
        self.assertEqual(denied.status_code, 404)
        denied_checks = other_client.get(f"/api/v1/endpoints/{self.target.pk}/checks/")
        self.assertEqual(denied_checks.status_code, 404)

    def test_backend_source_of_truth_csp_degraded_intervals_gaps_and_audit(self):
        now = timezone.now()
        # 4 checks inside 24h -> insufficient coverage (<50%), with gap before last checks
        for m in (10, 8, 5, 1):
            self._create_check("up", 115, minutes_ago=m)
        MonitoringTarget.objects.filter(pk=self.target.pk).update(
            last_status="up", last_checked_at=now
        )
        self.target.refresh_from_db()

        # Security headers grade B WITHOUT CSP -> MUST be degraded in both coverage & verdict (Decision B)
        sec_b = SecurityHeaderTarget.objects.create(
            organization=self.org,
            name="servixcloud-b",
            url="https://servixcloud.example.com/",
            last_checked_at=now,
            last_grade="B",
            last_score=80,
            has_csp=False,
        )
        SecurityHeaderResult.objects.create(
            target=sec_b,
            grade="B",
            score=80,
            headers_missing=["content-security-policy"],
            checked_at=now,
        )
        TargetCoverage.objects.create(target=self.target, security=sec_b)

        # Legacy coverage audit entry with generic text should resolve cleanly to linked target name
        AuditLog.objects.create(
            organization_id=self.org.pk,
            user_id=self.admin.pk,
            user_email=self.admin.email,
            action="update",
            module="monitoring",
            description="Cobertura del endpoint actualizada.",
            metadata={"target_id": str(self.target.pk), "coverage": {"security": [str(sec_b.pk)]}},
        )

        res = self.client.get(f"/api/v1/endpoints/{self.target.pk}/overview/?range=24h")
        self.assertEqual(res.status_code, 200)
        payload = res.data["data"]

        # 1. Coverage < 50% marks uptime coverage row cleanly as Sin datos suficientes & state.since_prefix='datos desde'
        uptime_row = next(r for r in payload["coverage"] if r["module"] == "uptime")
        self.assertEqual(uptime_row["state"], "no_data")
        self.assertEqual(uptime_row["state_label"], "Sin datos suficientes")
        self.assertEqual(payload["state"]["since_prefix"], "datos desde")
        self.assertTrue(payload["kpis"]["latency_sample_warning"])
        self.assertIn("Cobertura", payload["kpis"]["availability"]["coverage_summary"])

        # 2. Grade B missing CSP -> degraded in both coverage AND verdict, with 1 concise action
        sec_row = next(r for r in payload["coverage"] if r["module"] == "security")
        self.assertEqual(sec_row["state"], "degraded")
        self.assertEqual(sec_row["key_value"], "B · 80")
        self.assertEqual(payload["verdict"]["level"], "warning")
        sec_causes = [c for c in payload["verdict"]["causes"] if c["module"] == "security"]
        self.assertEqual(len(sec_causes), 1)
        self.assertEqual(len(sec_causes[0]["actions"]), 1)
        self.assertEqual(sec_causes[0]["actions"][0]["label"], "Qué hacer")

        # 3. Canonical intervals grounded in Pro plan (30s locked, 1m & 5m unlocked)
        intervals = {opt["seconds"]: opt for opt in payload["endpoint"]["allowed_intervals"]}
        self.assertEqual(set(intervals.keys()), {30, 60, 300})
        self.assertFalse(intervals[30]["allowed"])
        self.assertTrue(intervals[60]["allowed"])
        self.assertTrue(intervals[300]["allowed"])
        self.assertEqual(payload["endpoint"]["total_checks_count"], 4)

        # 4. Resolved legacy AuditLog coverage change & daily_30d enriched metadata
        self.assertEqual(len(payload["activity"]["config_changes"]), 1)
        self.assertIn("Se vinculó Cabeceras de seguridad", payload["activity"]["config_changes"][0]["description"])
        today_item = [d for d in payload["daily_30d"]["days"] if d["status"] != "no_data"][0]
        self.assertIn("coverage_pct", today_item)
        self.assertIn("downtime_min", today_item)
        self.assertIn("slow_checks", today_item)
