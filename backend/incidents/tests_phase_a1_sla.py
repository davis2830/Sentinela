"""Phase A1 verification tests: Incident SLA policy, asymmetric verdict, maintenance pause, safe-mode breaches & query budget."""

import uuid
from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from common.authorization import required_permissions
from incidents.models import Incident, IncidentTimelineEvent
from incidents.services import IncidentService
from incidents.sla import evaluate_incident_sla
from incidents.tasks import evaluate_sla_breaches
from incidents.views import IncidentSLAPolicyView
from maintenance.models import MaintenanceWindow, MaintenanceWindowTarget
from monitoring.models import MonitoringTarget
from organizations.models import Organization, OrganizationPlanTier, OrganizationSubscriptionStatus


class IncidentPhaseA1SLATests(TestCase):
    def setUp(self):
        cache.clear()
        self.org = Organization.objects.create(
            name="SLA Org",
            slug=f"sla-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.PRO,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )
        self.user = User.objects.create_user(
            email="lead@sla.test",
            password="SecurePassword123!",
            organization=self.org,
            first_name="Elena",
            last_name="SRE",
            is_staff=True,
        )
        self.target = MonitoringTarget.objects.create(
            organization=self.org,
            name="API Core",
            target_type=MonitoringTarget.TargetType.HTTPS,
            endpoint="https://api.sla.test/",
            interval=60,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_default_policy_p4_is_72h_and_pro_gate_enforced(self):
        resp = self.client.get("/api/v1/incidents/sla-policy/")
        self.assertEqual(resp.status_code, 200)
        rules = {r["priority"]: r for r in resp.data["data"]["rules"]}
        self.assertEqual(rules["critical"]["response_target_minutes"], 15)
        self.assertEqual(rules["critical"]["resolution_target_minutes"], 60)
        self.assertEqual(rules["low"]["resolution_target_minutes"], 4320)
        self.assertEqual(rules["low"]["calendar"], "24x7")
        self.assertTrue(resp.data["data"]["can_edit_policy"])

        # Free plan can read, cannot edit (403 FEATURE_NOT_INCLUDED)
        self.org.plan_tier = OrganizationPlanTier.FREE
        self.org.save(update_fields=["plan_tier"])

        free_get = self.client.get("/api/v1/incidents/sla-policy/")
        self.assertEqual(free_get.status_code, 200)
        self.assertFalse(free_get.data["data"]["can_edit_policy"])

        free_put = self.client.put(
            "/api/v1/incidents/sla-policy/",
            {"rules": [{"priority": "critical", "response_target_minutes": 10, "resolution_target_minutes": 30}]},
            format="json",
        )
        self.assertEqual(free_put.status_code, 403)
        self.assertEqual(free_put.data["errors"]["code"], "FEATURE_NOT_INCLUDED")

    def test_policy_change_does_not_alter_already_open_incident(self):
        inc = IncidentService.create_incident(self.org.id, "P1 Abierto", priority="critical")
        self.assertEqual(inc.sla_response_target_minutes, 15)
        self.assertEqual(inc.sla_resolution_target_minutes, 60)

        resp = self.client.put(
            "/api/v1/incidents/sla-policy/",
            {"rules": [{"priority": "critical", "response_target_minutes": 5, "resolution_target_minutes": 20}]},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)

        inc.refresh_from_db()
        self.assertEqual(inc.sla_response_target_minutes, 15)
        self.assertEqual(inc.sla_resolution_target_minutes, 60)

        inc_new = IncidentService.create_incident(self.org.id, "P1 Nuevo", priority="critical")
        self.assertEqual(inc_new.sla_response_target_minutes, 5)
        self.assertEqual(inc_new.sla_resolution_target_minutes, 20)

    def test_asymmetric_verdict_met_partial_breached_and_at_risk_2min_rule(self):
        now = timezone.now()
        # 1. Resolved within both targets -> met
        inc_met = IncidentService.create_incident(self.org.id, "Met", priority="critical")
        Incident.objects.filter(id=inc_met.id).update(
            opened_at=now - timedelta(minutes=40),
            acknowledged_at=now - timedelta(minutes=30),  # 10 min <= 15
            resolved_at=now - timedelta(minutes=5),  # 35 min <= 60
            status=Incident.Status.RESOLVED,
        )
        inc_met.refresh_from_db()
        sla_met = evaluate_incident_sla(inc_met, now=now)
        self.assertEqual(sla_met["overall_status"], "met")
        self.assertTrue(sla_met["resolved_within_sla"])

        # 2. Resolution met, response late -> partial
        inc_partial = IncidentService.create_incident(self.org.id, "Partial", priority="critical")
        Incident.objects.filter(id=inc_partial.id).update(
            opened_at=now - timedelta(minutes=50),
            acknowledged_at=now - timedelta(minutes=29),  # 21 min > 15 (+6 min)
            resolved_at=now - timedelta(minutes=5),  # 45 min <= 60
            status=Incident.Status.RESOLVED,
        )
        inc_partial.refresh_from_db()
        sla_partial = evaluate_incident_sla(inc_partial, now=now)
        self.assertEqual(sla_partial["overall_status"], "partial")
        self.assertFalse(sla_partial["resolved_within_sla"])
        self.assertIn("+6 min", sla_partial["verdict_label"])

        # 3. Response met, resolution breached -> breached (asymmetric!)
        inc_breached = IncidentService.create_incident(self.org.id, "Breached", priority="critical")
        Incident.objects.filter(id=inc_breached.id).update(
            opened_at=now - timedelta(minutes=80),
            acknowledged_at=now - timedelta(minutes=75),  # 5 min <= 15
            resolved_at=now - timedelta(minutes=2),  # 78 min > 60 (+18 min)
            status=Incident.Status.RESOLVED,
        )
        inc_breached.refresh_from_db()
        sla_breached = evaluate_incident_sla(inc_breached, now=now)
        self.assertEqual(sla_breached["overall_status"], "breached")
        self.assertFalse(sla_breached["resolved_within_sla"])
        self.assertIn("+18 min", sla_breached["verdict_label"])

        # 4. At-risk triggered by 2-minute lead rule even before 80% on short/custom target
        inc_risk = IncidentService.create_incident(self.org.id, "AtRisk2m", priority="critical")
        Incident.objects.filter(id=inc_risk.id).update(
            opened_at=now - timedelta(minutes=13, seconds=30),
            sla_response_target_minutes=15,
            sla_at_risk_threshold_pct=95,  # 95% would be 14.25m, but 1.5m remaining <= 2m triggers at_risk!
        )
        inc_risk.refresh_from_db()
        sla_risk = evaluate_incident_sla(inc_risk, now=now)
        self.assertEqual(sla_risk["overall_status"], "at_risk")

    def test_maintenance_window_pauses_sla_clock_accurately(self):
        now = timezone.now()
        inc = IncidentService.create_incident(
            self.org.id,
            "Caída durante mantenimiento",
            priority="critical",
            target_type="monitoring",
            target_id=self.target.id,
        )
        opened = now - timedelta(minutes=25)
        Incident.objects.filter(id=inc.id).update(opened_at=opened)
        inc.refresh_from_db()

        # 20-minute active maintenance window covering 20 of the 25 elapsed minutes
        mw = MaintenanceWindow.objects.create(
            organization=self.org,
            title="Parche BD",
            status=MaintenanceWindow.Status.IN_PROGRESS,
            start_time=now - timedelta(minutes=20),
            end_time=now + timedelta(minutes=10),
            exclude_from_sla=True,
        )
        MaintenanceWindowTarget.objects.create(
            maintenance_window=mw,
            target_type="monitoring",
            target_id=self.target.id,
            target_name=self.target.name,
        )

        sla = evaluate_incident_sla(inc, now=now)
        self.assertTrue(sla["is_paused"])
        self.assertEqual(sla["overall_status"], "paused")
        # Effective elapsed = 25 - 20 = 5 min (well within 15 min response target)
        self.assertAlmostEqual(sla["response"]["actual_minutes"], 5.0, delta=0.2)
        self.assertEqual(sla["response"]["status"], "on_track")

    def test_priority_upgrade_with_already_expired_sla_and_reopen(self):
        now = timezone.now()
        inc = IncidentService.create_incident(self.org.id, "Baja que sube a P1", priority="low")
        Incident.objects.filter(id=inc.id).update(
            opened_at=now - timedelta(minutes=90),
            sla_response_due_at=now + timedelta(minutes=150),
            sla_resolution_due_at=now + timedelta(minutes=4230),
        )
        inc = IncidentService.update_priority(inc.id, self.org.id, "critical", actor_name="Elena SRE")
        self.assertEqual(inc.sla_response_target_minutes, 15)
        self.assertEqual(inc.sla_resolution_target_minutes, 60)
        self.assertIsNotNone(inc.sla_response_breached_at)
        self.assertIsNotNone(inc.sla_resolution_breached_at)

        # Resolve without explicit ack -> implicit ack metadata
        inc = IncidentService.update_status(inc.id, self.org.id, Incident.Status.RESOLVED, actor_name="Elena SRE")
        res_ev = inc.timeline_events.filter(event_type=IncidentTimelineEvent.EventType.RESOLVED).first()
        self.assertTrue(res_ev.metadata.get("acknowledged_implicitly"))

        # Reopen increments reopened_count and clears resolved_at
        inc = IncidentService.update_status(inc.id, self.org.id, Incident.Status.INVESTIGATING, actor_name="Elena SRE")
        self.assertEqual(inc.reopened_count, 1)
        self.assertIsNone(inc.resolved_at)
        self.assertTrue(inc.timeline_events.filter(event_type=IncidentTimelineEvent.EventType.REOPENED).exists())

    def test_evaluate_sla_breaches_safe_mode_and_idempotency(self):
        now = timezone.now()
        old_inc = IncidentService.create_incident(self.org.id, "Viejo 10 días", priority="critical")
        Incident.objects.filter(id=old_inc.id).update(
            opened_at=now - timedelta(days=10),
            sla_response_due_at=now - timedelta(days=10) + timedelta(minutes=15),
            sla_resolution_due_at=now - timedelta(days=10) + timedelta(minutes=60),
        )
        recent_inc = IncidentService.create_incident(self.org.id, "Reciente 20m", priority="critical")
        Incident.objects.filter(id=recent_inc.id).update(
            opened_at=now - timedelta(minutes=20),
            sla_response_due_at=now - timedelta(minutes=5),
            sla_resolution_due_at=now + timedelta(minutes=40),
        )

        # Safe mode skips >7d incident and marks only recent_inc
        count1 = evaluate_sla_breaches(safe_mode=True)
        self.assertEqual(count1, 1)
        old_inc.refresh_from_db()
        recent_inc.refresh_from_db()
        self.assertIsNone(old_inc.sla_response_breached_at)
        self.assertIsNotNone(recent_inc.sla_response_breached_at)

        # Second run is idempotent (0 new breaches)
        count2 = evaluate_sla_breaches(safe_mode=True)
        self.assertEqual(count2, 0)
        self.assertEqual(
            recent_inc.timeline_events.filter(event_type=IncidentTimelineEvent.EventType.SLA_BREACHED).count(),
            1,
        )

    def test_stats_no_fake_99_2_and_date_filter_utc(self):
        empty = IncidentService.get_stats(self.org.id)
        self.assertIsNone(empty["sla_compliance_rate"])
        self.assertIsNone(empty["avg_mtta_minutes"])
        self.assertIsNone(empty["avg_mttr_minutes"])

        now = timezone.now()
        inc = IncidentService.create_incident(self.org.id, "Resuelto real", priority="critical")
        Incident.objects.filter(id=inc.id).update(
            opened_at=now - timedelta(minutes=20),
            acknowledged_at=now - timedelta(minutes=15),
            resolved_at=now - timedelta(minutes=5),
            status=Incident.Status.RESOLVED,
        )
        IncidentService.invalidate_stats_cache(self.org.id)
        stats = IncidentService.get_stats(self.org.id)
        self.assertEqual(stats["sla_compliance_rate"], 100.0)
        self.assertEqual(stats["resolved_within_sla_count"], 1)

        # Future UTC range returns 0
        future_from = (now + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
        resp = self.client.get(f"/api/v1/incidents/stats/?from={future_from}")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["data"]["total"], 0)
        self.assertIsNone(resp.data["data"]["sla_compliance_rate"])

    def test_list_incidents_query_budget_at_scale(self):
        now = timezone.now()
        bulk = [
            Incident(
                organization=self.org,
                title=f"Incidente #{idx}",
                priority="medium",
                status=Incident.Status.OPEN,
                sla_response_target_minutes=60,
                sla_resolution_target_minutes=480,
                sla_response_due_at=now + timedelta(minutes=60),
                sla_resolution_due_at=now + timedelta(minutes=480),
            )
            for idx in range(500)
        ]
        Incident.objects.bulk_create(bulk)
        # Constant queries regardless of 500 incidents (list + prefetch responders + maintenance check)
        with self.assertNumQueries(3):
            resp = self.client.get("/api/v1/incidents/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data["data"]), 500)

    def test_sla_policy_rbac_read_vs_update(self):
        class FakeGet:
            method = "GET"
            data = {}

        class FakePut:
            method = "PUT"
            data = {"rules": []}

        self.assertEqual(required_permissions(FakeGet(), IncidentSLAPolicyView()), ["incidents.read"])
        self.assertEqual(required_permissions(FakePut(), IncidentSLAPolicyView()), ["incidents.update"])

    def test_p0_mtta_none_has_no_response_rate_and_mttr_median_resists_outlier(self):
        now = timezone.now()
        # 3 resolved incidents without explicit ack (one is a 9-day outlier!)
        for mins in (10, 20, 12960):
            inc = IncidentService.create_incident(self.org.id, f"Hist {mins}", priority="critical")
            Incident.objects.filter(id=inc.id).update(
                opened_at=now - timedelta(minutes=mins),
                acknowledged_at=None,
                resolved_at=now,
                status=Incident.Status.CLOSED,
            )
        IncidentService.invalidate_stats_cache(self.org.id)
        stats = IncidentService.get_stats(self.org.id)
        self.assertEqual(stats["mtta_sample_size"], 0)
        self.assertIsNone(stats["avg_mtta_minutes"])
        self.assertIsNone(stats["median_mtta_minutes"])
        self.assertIsNone(stats["response_sla_compliance_rate"])
        self.assertEqual(stats["mttr_sample_size"], 3)
        self.assertAlmostEqual(stats["median_mttr_minutes"], 20.0, delta=0.5)

        # Atomic resolve with resolution_summary via PATCH
        inc_live = IncidentService.create_incident(self.org.id, "Cierre con resumen", priority="high")
        resp = self.client.patch(
            f"/api/v1/incidents/{inc_live.id}/",
            {"status": "resolved", "resolution_summary": "Rollback aplicado en producción"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        inc_live.refresh_from_db()
        self.assertEqual(inc_live.status, Incident.Status.RESOLVED)
        self.assertEqual(inc_live.resolution_summary, "Rollback aplicado en producción")
        self.assertTrue(resp.data["data"]["sla_summary"]["response"]["is_implicit"])

