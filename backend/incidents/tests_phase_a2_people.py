"""Phase A2 verification tests: IncidentResponder, single-commander invariant, acknowledge, people_activity & postmortem."""

import uuid
from datetime import timedelta

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from incidents.models import Incident, IncidentResponder
from incidents.postmortem import build_postmortem_draft
from incidents.services import IncidentService
from organizations.models import Organization, OrganizationPlanTier, OrganizationSubscriptionStatus


class IncidentPhaseA2PeopleTests(TestCase):
    def setUp(self):
        cache.clear()
        self.org = Organization.objects.create(
            name="People Org",
            slug=f"ppl-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.BUSINESS,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )
        self.other_org = Organization.objects.create(
            name="Other Org",
            slug=f"oth-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.PRO,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )
        self.alice = User.objects.create_user(
            email="alice@ppl.test",
            password="SecurePassword123!",
            organization=self.org,
            first_name="Alice",
            last_name="Lead",
            is_staff=True,
        )
        self.bob = User.objects.create_user(
            email="bob@ppl.test",
            password="SecurePassword123!",
            organization=self.org,
            first_name="Bob",
            last_name="SRE",
            is_staff=True,
        )
        self.carol = User.objects.create_user(
            email="carol@ppl.test",
            password="SecurePassword123!",
            organization=self.org,
            first_name="Carol",
            last_name="Ops",
            is_staff=True,
        )
        self.outsider = User.objects.create_user(
            email="outsider@oth.test",
            password="SecurePassword123!",
            organization=self.other_org,
            first_name="Eve",
            last_name="External",
            is_staff=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.alice)

    def test_priority_and_assign_do_not_count_as_response_but_acknowledge_does(self):
        inc = IncidentService.create_incident(self.org.id, "Degradación DB", priority="high", actor=self.alice)
        # Priority change and assignment must NOT set acknowledged_at
        inc = IncidentService.update_priority(inc.id, self.org.id, "critical", actor=self.alice)
        inc = IncidentService.assign_incident(inc.id, self.org.id, user_id=self.bob.id, actor=self.alice)
        self.assertIsNone(inc.acknowledged_at)
        self.assertIsNone(inc.acknowledged_by_id)

        # Explicit acknowledge by Bob moves open -> investigating and sets MTTA + individual ack
        bob_client = APIClient()
        bob_client.force_authenticate(self.bob)
        resp = bob_client.post(f"/api/v1/incidents/{inc.id}/acknowledge/")
        self.assertEqual(resp.status_code, 200)
        data = resp.data["data"]
        self.assertEqual(data["status"], "investigating")
        self.assertEqual(str(data["acknowledged_by"]), str(self.bob.id))
        self.assertIsNotNone(data["acknowledged_at"])
        bob_resp = next(r for r in data["responders"] if str(r["user"]) == str(self.bob.id))
        self.assertIsNotNone(bob_resp["acknowledged_at"])

    def test_single_commander_invariant_and_cross_org_rejection(self):
        inc = IncidentService.create_incident(
            self.org.id, "Caída API", assigned_to_id=self.alice.id, actor=self.alice
        )
        self.assertEqual(
            IncidentResponder.objects.filter(incident=inc, role="commander").count(),
            1,
        )
        # Add Bob as responder, Carol as observer
        r1 = self.client.post(
            f"/api/v1/incidents/{inc.id}/responders/",
            {"user_id": str(self.bob.id), "role": "responder"},
            format="json",
        )
        self.assertEqual(r1.status_code, 201)
        r2 = self.client.post(
            f"/api/v1/incidents/{inc.id}/responders/",
            {"user_id": str(self.carol.id), "role": "observer"},
            format="json",
        )
        self.assertEqual(r2.status_code, 201)

        # Promote Bob to commander -> Alice automatically demoted to responder, assigned_to synced to Bob
        r3 = self.client.patch(
            f"/api/v1/incidents/{inc.id}/responders/{self.bob.id}/",
            {"role": "commander"},
            format="json",
        )
        self.assertEqual(r3.status_code, 200)
        inc.refresh_from_db()
        self.assertEqual(inc.assigned_to_id, self.bob.id)
        commanders = list(IncidentResponder.objects.filter(incident=inc, role="commander"))
        self.assertEqual(len(commanders), 1)
        self.assertEqual(commanders[0].user_id, self.bob.id)

        # Reject outsider from another organization
        bad = self.client.post(
            f"/api/v1/incidents/{inc.id}/responders/",
            {"user_id": str(self.outsider.id), "role": "responder"},
            format="json",
        )
        self.assertEqual(bad.status_code, 400)

        # Removing commander clears assigned_to
        rm = self.client.delete(f"/api/v1/incidents/{inc.id}/responders/{self.bob.id}/")
        self.assertEqual(rm.status_code, 200)
        inc.refresh_from_db()
        self.assertIsNone(inc.assigned_to_id)

    def test_people_activity_individual_response_time_vs_mtta_and_postmortem(self):
        now = timezone.now()
        inc = IncidentService.create_incident(
            self.org.id, "Error 500 Checkout", priority="critical", assigned_to_id=self.alice.id, actor=self.alice
        )
        Incident.objects.filter(id=inc.id).update(opened_at=now - timedelta(minutes=30))
        inc = IncidentService.add_responder(inc.id, self.org.id, self.bob.id, role="responder", actor=self.alice)
        # Bob was assigned 10 minutes ago, and adds a note now -> individual response ~10m vs incident MTTA ~30m
        IncidentResponder.objects.filter(incident=inc, user=self.bob).update(
            assigned_at=now - timedelta(minutes=10)
        )
        IncidentService.add_note(inc.id, self.org.id, "Reinicié pool de conexiones", actor=self.bob)
        IncidentService.update_status(inc.id, self.org.id, Incident.Status.RESOLVED, actor=self.alice)

        detail = self.client.get(f"/api/v1/incidents/{inc.id}/")
        self.assertEqual(detail.status_code, 200)
        people = {p["user_id"]: p for p in detail.data["data"]["people_activity"]}
        self.assertIn(str(self.bob.id), people)
        bob_act = people[str(self.bob.id)]
        self.assertEqual(bob_act["notes_count"], 1)
        self.assertAlmostEqual(bob_act["response_minutes"], 10.0, delta=1.0)

        # Postmortem markdown includes SLA verdict and team participation table
        inc = IncidentService.get_incident(inc.id, self.org.id)
        draft = build_postmortem_draft(inc)
        self.assertIn("## Equipo y participación", draft["markdown"])
        self.assertIn("Veredicto SLA:", draft["markdown"])
        self.assertIn("Bob SRE", draft["markdown"])

    def test_deleted_user_falls_back_gracefully_in_people_activity(self):
        temp_user = User.objects.create_user(
            email="temp@ppl.test",
            password="SecurePassword123!",
            organization=self.org,
            first_name="",
            last_name="",
            is_staff=True,
        )
        inc = IncidentService.create_incident(self.org.id, "Incidente con usuario borrado", actor=self.alice)
        IncidentService.add_responder(inc.id, self.org.id, temp_user.id, role="responder", actor=self.alice)
        IncidentResponder.objects.filter(incident=inc, user=temp_user).update(user_name="")
        temp_user.delete()

        inc = IncidentService.get_incident(inc.id, self.org.id)
        people = IncidentService.get_people_activity(inc)
        deleted_entries = [p for p in people if p["is_deleted_user"]]
        self.assertEqual(len(deleted_entries), 1)
        self.assertEqual(deleted_entries[0]["name"], "Usuario eliminado")

    def test_self_acknowledge_unassigned_incident_measures_from_opening_with_rounded_mtta(self):
        now = timezone.now()
        inc = IncidentService.create_incident(self.org.id, "Límite 429 API", priority="critical")
        Incident.objects.filter(id=inc.id).update(opened_at=now - timedelta(minutes=6, seconds=18))

        resp = self.client.post(f"/api/v1/incidents/{inc.id}/acknowledge/")
        self.assertEqual(resp.status_code, 200)

        detail = self.client.get(f"/api/v1/incidents/{inc.id}/")
        people = {p["user_id"]: p for p in detail.data["data"]["people_activity"]}
        alice_act = people[str(self.alice.id)]
        self.assertEqual(alice_act["response_basis"], "opened")
        self.assertAlmostEqual(alice_act["response_minutes"], 6.3, delta=0.5)

        ack_event = inc.timeline_events.filter(event_type="acknowledged").first()
        self.assertIsNotNone(ack_event)
        self.assertIn("(6 min desde apertura)", ack_event.description)

    def test_list_500_incidents_with_3_responders_each_constant_queries(self):
        now = timezone.now()
        incidents = Incident.objects.bulk_create(
            [
                Incident(
                    organization=self.org,
                    title=f"Escala #{i}",
                    priority="medium",
                    status=Incident.Status.OPEN,
                    assigned_to=self.alice,
                    assigned_to_name="Alice Lead",
                    sla_response_target_minutes=60,
                    sla_resolution_target_minutes=480,
                    sla_response_due_at=now + timedelta(minutes=60),
                    sla_resolution_due_at=now + timedelta(minutes=480),
                )
                for i in range(500)
            ]
        )
        responders = []
        for inc in incidents:
            responders.append(
                IncidentResponder(incident=inc, user=self.alice, user_name="Alice Lead", role="commander")
            )
            responders.append(
                IncidentResponder(incident=inc, user=self.bob, user_name="Bob SRE", role="responder")
            )
            responders.append(
                IncidentResponder(incident=inc, user=self.carol, user_name="Carol Ops", role="observer")
            )
        IncidentResponder.objects.bulk_create(responders)

        # 3 queries total: incidents + prefetch responders + maintenance windows
        with self.assertNumQueries(3):
            resp = self.client.get("/api/v1/incidents/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data["data"]), 500)
        self.assertEqual(len(resp.data["data"][0]["responders"]), 3)
