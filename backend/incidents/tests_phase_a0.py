"""Phase A0 verification tests: bug fixes without model migrations."""

import uuid

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User
from alerts.models import Alert
from alerts.services import AlertService
from common.authorization import required_permissions
from incidents.models import Incident
from incidents.services import IncidentService
from incidents.views import IncidentCorrelateView
from monitoring.models import AgentProbe, MonitoringTarget
from organizations.models import Organization, OrganizationPlanTier, OrganizationSubscriptionStatus
from users.models import Team


class IncidentPhaseA0Tests(TestCase):
    def setUp(self):
        cache.clear()
        self.org = Organization.objects.create(
            name="A0 Org",
            slug=f"a0-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.PRO,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )
        self.user = User.objects.create_user(
            email="ops@a0.test",
            password="SecurePassword123!",
            organization=self.org,
            first_name="Carlos",
            last_name="Ops",
            is_staff=True,
        )
        self.team = Team.objects.create(
            organization=self.org,
            name="Infra Core",
        )
        self.target = MonitoringTarget.objects.create(
            organization=self.org,
            name="Portal Pagos",
            target_type=MonitoringTarget.TargetType.HTTPS,
            endpoint="https://pagos.a0.test/",
            interval=60,
            owner_team=self.team,
        )
        self.probe = AgentProbe.objects.create(
            organization=self.org,
            name="Senti9 Bodega",
            token_hash=uuid.uuid4().hex,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_assign_endpoint_can_assign_and_unassign_user_and_team(self):
        inc = IncidentService.create_incident(
            self.org.id,
            "Latencia alta en pagos",
            assigned_to_id=self.user.id,
            assigned_team_id=self.team.id,
        )
        self.assertEqual(inc.assigned_to_id, self.user.id)
        self.assertEqual(inc.assigned_team_id, self.team.id)

        # Unassign user only via POST /assign/
        resp = self.client.post(
            f"/api/v1/incidents/{inc.id}/assign/",
            {"user_id": None},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        inc.refresh_from_db()
        self.assertIsNone(inc.assigned_to_id)
        self.assertEqual(inc.assigned_to_name, "")
        self.assertEqual(inc.assigned_team_id, self.team.id)

        # Unassign team via POST /assign/
        resp = self.client.post(
            f"/api/v1/incidents/{inc.id}/assign/",
            {"team_id": None},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        inc.refresh_from_db()
        self.assertIsNone(inc.assigned_team_id)
        self.assertEqual(inc.assigned_team_name, "")

    def test_resolved_does_not_set_closed_at_and_reopen_clears_terminal_timestamps(self):
        inc = IncidentService.create_incident(self.org.id, "Error 502 en API")
        inc = IncidentService.update_status(inc.id, self.org.id, Incident.Status.RESOLVED, actor_name="Carlos Ops")
        self.assertIsNotNone(inc.resolved_at)
        self.assertIsNone(inc.closed_at)
        # Resolved without prior ack sets acknowledged_at = resolved_at
        self.assertEqual(inc.acknowledged_at, inc.resolved_at)

        # Reopen clears resolved_at and closed_at
        inc = IncidentService.update_status(inc.id, self.org.id, Incident.Status.INVESTIGATING, actor_name="Carlos Ops")
        self.assertIsNone(inc.resolved_at)
        self.assertIsNone(inc.closed_at)
        self.assertEqual(inc.status, Incident.Status.INVESTIGATING)

    def test_stats_cache_invalidated_on_mutations(self):
        s1 = IncidentService.get_stats(self.org.id)
        self.assertEqual(s1["total"], 0)
        inc = IncidentService.create_incident(self.org.id, "Caída DNS")
        s2 = IncidentService.get_stats(self.org.id)
        self.assertEqual(s2["total"], 1)
        self.assertEqual(s2["open_count"], 1)
        IncidentService.update_status(inc.id, self.org.id, Incident.Status.RESOLVED, actor_name="Carlos Ops")
        s3 = IncidentService.get_stats(self.org.id)
        self.assertEqual(s3["open_count"], 0)
        self.assertEqual(s3["resolved_count"], 1)

    def test_linked_alerts_avoids_n_times_5_queries(self):
        inc = IncidentService.create_incident(self.org.id, "Caída múltiple")
        for idx in range(5):
            al = Alert.objects.create(
                organization=self.org,
                title=f"Alerta crítica #{idx}",
                message="Fallo de prueba",
                severity="critical",
                target_type="monitoring",
                target_id=self.target.id,
            )
            IncidentService.add_alert(inc.id, al.id, organization_id=self.org.id)

        # Verify timeline recorded alert title rather than raw UUID
        ev = inc.timeline_events.filter(event_type="alert_added").first()
        self.assertIn("Alerta crítica #", ev.description)

        # Batch fetch: should take very few queries (not 25+)
        with self.assertNumQueries(3):
            resp = self.client.get(f"/api/v1/incidents/{inc.id}/alerts/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data["data"]), 5)

    def test_correlate_view_requires_update_capability(self):
        class FakeRequest:
            method = "POST"
            data = {}

        perms = required_permissions(FakeRequest(), IncidentCorrelateView())
        self.assertEqual(perms, ["incidents.update"])

    def test_alert_escalation_propagates_target_service_and_owner_team(self):
        alert = Alert.objects.create(
            organization=self.org,
            title="Alerta: Sitio caído en Portal Pagos",
            message="HTTP 503",
            severity="warning",
            target_type="monitoring",
            target_id=self.target.id,
        )
        inc = AlertService.create_incident_for_alert(alert.id, self.org.id)
        self.assertEqual(inc.target_type, "monitoring")
        self.assertEqual(inc.target_id, self.target.id)
        self.assertEqual(inc.impacted_service, "Portal Pagos")
        self.assertEqual(inc.assigned_team_id, self.team.id)
        self.assertFalse(inc.title.startswith("Incidente:"))

        # Also works for agent_probe (Guardianes Senti9)
        probe_alert = Alert.objects.create(
            organization=self.org,
            title="Guardián desconectado",
            message="Sin heartbeat",
            severity="critical",
            target_type="agent_probe",
            target_id=self.probe.id,
        )
        inc2 = AlertService.create_incident_for_alert(probe_alert.id, self.org.id)
        self.assertEqual(inc2.target_type, "agent_probe")
        self.assertEqual(inc2.target_id, self.probe.id)
        self.assertEqual(inc2.impacted_service, "Senti9 Bodega")

    def test_patch_incident_validates_target_id_belonging_to_org(self):
        inc = IncidentService.create_incident(self.org.id, "Incidente manual")
        resp = self.client.patch(
            f"/api/v1/incidents/{inc.id}/",
            {"target_type": "monitoring", "target_id": str(self.target.id)},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        inc.refresh_from_db()
        self.assertEqual(inc.target_id, self.target.id)

        # Foreign/unknown target_id rejected
        bad = self.client.patch(
            f"/api/v1/incidents/{inc.id}/",
            {"target_type": "monitoring", "target_id": str(uuid.uuid4())},
            format="json",
        )
        self.assertEqual(bad.status_code, 400)
