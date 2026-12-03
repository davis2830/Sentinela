"""Phase A3 verification tests: Analytics API (JWT + snt_ token, retention clamp) & HMAC structured webhooks."""

import hashlib
import hmac
import json
import uuid
from datetime import timedelta
from unittest.mock import MagicMock, patch

from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import APIToken, User
from incidents.models import Incident, IncidentResponder
from incidents.services import IncidentService
from incidents.tasks import evaluate_sla_breaches
from incidents.webhooks import emit_incident_webhook
from notifications.models import Notification, NotificationChannel
from notifications.services import NotificationChannelService, WebhookDeliveryHandler
from organizations.models import Organization, OrganizationPlanTier, OrganizationSubscriptionStatus
from users.models import Team


class IncidentPhaseA3IntegrationsTests(TestCase):
    def setUp(self):
        cache.clear()
        self.org = Organization.objects.create(
            name="Integrations Org",
            slug=f"int-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.PRO,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )
        self.user = User.objects.create_user(
            email="api@int.test",
            password="SecurePassword123!",
            organization=self.org,
            first_name="Lucia",
            last_name="Ops",
            is_staff=True,
        )
        self.team = Team.objects.create(organization=self.org, name="SRE Core")
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_analytics_endpoint_with_api_token_and_plan_retention_clamping(self):
        now = timezone.now()
        inc = IncidentService.create_incident(
            self.org.id,
            "Caída API Pagos",
            priority="critical",
            target_type="api_check",
            assigned_to_id=self.user.id,
            assigned_team_id=self.team.id,
            actor=self.user,
        )
        Incident.objects.filter(id=inc.id).update(
            opened_at=now - timedelta(minutes=30),
            acknowledged_at=now - timedelta(minutes=25),
            resolved_at=now - timedelta(minutes=5),
            status=Incident.Status.RESOLVED,
        )
        IncidentResponder.objects.filter(incident=inc, user=self.user).update(
            assigned_at=now - timedelta(minutes=30),
            acknowledged_at=now - timedelta(minutes=25),
        )
        IncidentService.add_note(inc.id, self.org.id, "Hotfix aplicado", actor=self.user)

        # Authenticate strictly with Sentinel API Token (snt_...)
        _, raw_token = APIToken.issue(user=self.user, name="BI PowerBI", scope="read")
        token_client = APIClient()
        token_client.credentials(HTTP_AUTHORIZATION=f"Bearer {raw_token}")

        # Request 120 days on PRO (30d retention) -> clamped to 30 days
        from_120d = (now - timedelta(days=120)).strftime("%Y-%m-%d")
        resp = token_client.get(f"/api/v1/incidents/analytics/?from={from_120d}")
        self.assertEqual(resp.status_code, 200)
        data = resp.data["data"]
        self.assertTrue(data["window"]["range_clamped"])
        self.assertEqual(data["window"]["retention_days"], 30)
        self.assertEqual(data["summary"]["total"], 1)
        self.assertEqual(data["summary"]["within_sla"], 1)
        self.assertEqual(data["summary"]["sla_compliance_rate"], 100.0)
        self.assertEqual(len(data["by_module"]), 1)
        self.assertEqual(data["by_module"][0]["module"], "api_check")
        self.assertEqual(len(data["by_team"]), 1)
        self.assertEqual(data["by_team"][0]["team_name"], "SRE Core")
        self.assertEqual(len(data["by_responder"]), 1)
        self.assertEqual(data["by_responder"][0]["notes_count"], 1)
        self.assertAlmostEqual(data["by_responder"][0]["avg_individual_response_minutes"], 5.0, delta=0.5)

    def test_webhook_secret_encrypted_at_rest_and_never_returned_on_get(self):
        ch = NotificationChannelService.create_channel(
            organization_id=self.org.id,
            name="n8n Incidentes",
            channel_type="webhook",
            config={"webhook_url": "https://hooks.example.com/sentinel", "secret": "super-secret-key"},
            subscribed_events=["incident_opened", "incident_resolved"],
        )
        ch.refresh_from_db()
        self.assertTrue(ch.config["secret"].startswith("enc:"))
        self.assertNotIn("super-secret-key", ch.config["secret"])

        resp = self.client.get("/api/v1/notifications/channels/")
        self.assertEqual(resp.status_code, 200)
        item = next(c for c in resp.data["data"] if str(c["id"]) == str(ch.id))
        self.assertNotIn("secret", item["config"])
        self.assertTrue(item["config"]["has_secret"])

    @patch("notifications.services.safe_http.post")
    def test_structured_webhook_payload_and_hmac_timestamp_signature(self, mock_post):
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.raise_for_status.return_value = None
        mock_post.return_value = fake_resp

        ch = NotificationChannelService.create_channel(
            organization_id=self.org.id,
            name="Automation Hook",
            channel_type="webhook",
            config={"webhook_url": "https://hooks.example.com/incidents", "secret": "my-hmac-secret"},
            subscribed_events=["incident_resolved"],
        )
        inc = IncidentService.create_incident(
            self.org.id, "Latencia elevada", priority="high", assigned_to_id=self.user.id, actor=self.user
        )
        inc = IncidentService.update_status(inc.id, self.org.id, Incident.Status.RESOLVED, actor=self.user)

        queued = emit_incident_webhook(inc, "incident_resolved")
        self.assertEqual(queued, 1)
        notif = Notification.objects.filter(channel=ch, event_type="incident_resolved").order_by("-created_at").first()
        self.assertIsNotNone(notif)
        self.assertIn("sla_summary", notif.payload)
        self.assertIn("responders", notif.payload)
        self.assertIn("people_activity", notif.payload)

        WebhookDeliveryHandler.send(ch, notif)
        self.assertTrue(mock_post.called)
        _, kwargs = mock_post.call_args
        self.assertEqual(kwargs["timeout"], 5)
        headers = kwargs["headers"]
        raw_body = kwargs["data"].decode("utf-8")
        ts = headers["X-Sentinel-Timestamp"]
        expected_sig = "sha256=" + hmac.new(
            b"my-hmac-secret", f"{ts}.{raw_body}".encode("utf-8"), hashlib.sha256
        ).hexdigest()
        self.assertEqual(headers["X-Sentinel-Signature"], expected_sig)
        self.assertEqual(headers["X-Sentinel-Event"], "incident_resolved")
        self.assertEqual(headers["X-Sentinel-Event-Id"], str(notif.id))
        parsed = json.loads(raw_body)
        self.assertEqual(parsed["event_id"], str(notif.id))
        self.assertEqual(parsed["data"]["incident"]["status"], "resolved")

    def test_safe_mode_sla_breach_does_not_flood_webhooks(self):
        now = timezone.now()
        ch = NotificationChannelService.create_channel(
            organization_id=self.org.id,
            name="SLA Hook",
            channel_type="webhook",
            config={"webhook_url": "https://hooks.example.com/sla"},
            subscribed_events=["incident_sla_breached"],
        )
        inc = IncidentService.create_incident(self.org.id, "SLA Breach Safe", priority="critical")
        Incident.objects.filter(id=inc.id).update(
            opened_at=now - timedelta(minutes=25),
            sla_response_due_at=now - timedelta(minutes=10),
        )

        # Safe mode marks breach without queueing webhook notifications
        self.assertEqual(evaluate_sla_breaches(safe_mode=True), 1)
        self.assertEqual(Notification.objects.filter(channel=ch, event_type="incident_sla_breached").count(), 0)

        # Live mode (safe_mode=False) queues webhook when a fresh breach occurs
        inc2 = IncidentService.create_incident(self.org.id, "SLA Breach Live", priority="critical")
        Incident.objects.filter(id=inc2.id).update(
            opened_at=now - timedelta(minutes=25),
            sla_response_due_at=now - timedelta(minutes=10),
        )
        self.assertEqual(evaluate_sla_breaches(safe_mode=False), 1)
        self.assertEqual(Notification.objects.filter(channel=ch, event_type="incident_sla_breached").count(), 1)
