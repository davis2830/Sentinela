"""Tests for cross-layer probable-cause correlation (#1) and automatic Postmortem draft (#12)."""

import uuid
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from alerts.models import AlertRule
from alerts.services import AlertService
from dns_monitor.models import DNSChangeHistory, DNSRecord
from domain.models import DomainChangeHistory, DomainInfo
from incidents.models import Incident, IncidentTimelineEvent
from incidents.services import IncidentService
from monitoring.models import AgentProbe, DeploymentMarker, MonitoringCheck, MonitoringTarget, TargetCoverage
from organizations.models import Organization, OrganizationPlanTier, OrganizationSubscriptionStatus
from ssl_monitor.models import SSLCertificate


class IncidentCorrelationAndPostmortemTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="SRE Org",
            slug=f"sre-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.PRO,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )
        self.user = User.objects.create_user(
            email="lead@sre.test",
            password="SecurePassword123!",
            organization=self.org,
            first_name="Ana",
            last_name="SRE",
            is_staff=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

        self.target = MonitoringTarget.objects.create(
            organization=self.org,
            name="Checkout Web",
            target_type=MonitoringTarget.TargetType.HTTPS,
            endpoint="https://checkout.sre.test/",
            interval=60,
            last_status="down",
        )
        self.ssl = SSLCertificate.objects.create(
            organization=self.org,
            domain="checkout.sre.test",
            port=443,
            is_valid=True,
            days_remaining=60,
        )
        self.dns_a = DNSRecord.objects.create(
            organization=self.org,
            domain="checkout.sre.test",
            record_type=DNSRecord.RecordType.A,
            value="198.51.100.10",
            matches_expected=True,
        )
        self.domain = DomainInfo.objects.create(
            organization=self.org,
            domain="sre.test",
            days_until_expiration=180,
            is_locked=True,
        )
        self.coverage = TargetCoverage.objects.create(
            target=self.target,
            ssl=self.ssl,
            domain=self.domain,
        )
        self.coverage.dns.add(self.dns_a)

    def test_no_evidence_returns_confidence_none(self):
        incident = IncidentService.create_incident(
            organization_id=self.org.id,
            title="Caída sin evidencia previa",
            priority="high",
            target_type="monitoring",
            target_id=self.target.id,
        )
        self.assertEqual(incident.probable_cause["confidence"], "none")
        self.assertEqual(incident.probable_cause["signals"], [])
        self.assertEqual(incident.probable_cause["summary"], "")

    def test_correlates_deployment_dns_ssl_domain_and_ignores_slash24_rotation(self):
        now = timezone.now()
        # 1. Recent deployment 6 min ago
        DeploymentMarker.objects.create(
            organization=self.org,
            target_type="monitoring",
            target_id=self.target.id,
            version="v4.2.0",
            commit_sha="99887766",
            environment="production",
            author="DeployBot",
            deployed_at=now - timedelta(minutes=6),
        )
        # 2. Pure /24 rotation should be ignored
        ch_rot = DNSChangeHistory.objects.create(
            record=self.dns_a,
            old_value="198.51.100.10",
            new_value="198.51.100.25",
        )
        DNSChangeHistory.objects.filter(id=ch_rot.id).update(changed_at=now - timedelta(minutes=15))
        # 3. Cross-prefix DNS change SHOULD be correlated
        ch_real = DNSChangeHistory.objects.create(
            record=self.dns_a,
            old_value="198.51.100.25",
            new_value="203.0.113.55",
        )
        DNSChangeHistory.objects.filter(id=ch_real.id).update(changed_at=now - timedelta(minutes=8))
        # 4. SSL broken
        self.ssl.is_valid = False
        self.ssl.error_message = "certificate has expired"
        self.ssl.save(update_fields=["is_valid", "error_message"])
        # 5. Domain nameserver change
        DomainChangeHistory.objects.create(
            domain_info=self.domain,
            field_name=DomainChangeHistory.FieldName.NAME_SERVERS,
            old_value="ns1.old.test",
            new_value="ns1.new.test",
        )

        incident = IncidentService.create_incident(
            organization_id=self.org.id,
            title="Checkout Web caído",
            priority="critical",
            impacted_service="Checkout Web",
            target_type="monitoring",
            target_id=self.target.id,
            assigned_to_id=self.user.id,
        )
        pc = incident.probable_cause
        self.assertEqual(pc["confidence"], "high")
        layers = [s["layer"] for s in pc["signals"]]
        self.assertIn("deployment", layers)
        self.assertIn("dns", layers)
        self.assertIn("ssl", layers)
        self.assertIn("domain", layers)
        # Only the real DNS change (not the /24 rotation) should appear
        dns_signals = [s for s in pc["signals"] if s["layer"] == "dns"]
        self.assertEqual(len(dns_signals), 1)
        self.assertIn("203.0.113.55", dns_signals[0]["detail"])

        # Re-correlate endpoint works via API
        recorr = self.client.post(f"/api/v1/incidents/{incident.id}/correlate/")
        self.assertEqual(recorr.status_code, 200)
        self.assertEqual(recorr.data["data"]["probable_cause"]["confidence"], "high")

        # Postmortem draft endpoint returns chronological timeline, participants, and Markdown
        IncidentService.add_note(incident.id, self.org.id, "Revertimos v4.2.0", actor_name="Ana SRE")
        patch_resp = self.client.patch(
            f"/api/v1/incidents/{incident.id}/",
            {
                "status": "resolved",
                "resolution_summary": "Rollback completado y SSL renovado",
            },
            format="json",
        )
        self.assertEqual(patch_resp.status_code, 200, patch_resp.data)
        # Free and Pro plans enforce rca_postmortem feature gate (403); Business unlocks draft (200)
        self.org.plan_tier = OrganizationPlanTier.FREE
        self.org.save(update_fields=["plan_tier"])
        blocked_resp = self.client.get(f"/api/v1/incidents/{incident.id}/postmortem-draft/")
        self.assertEqual(blocked_resp.status_code, 403)
        self.assertEqual(blocked_resp.data["errors"]["feature"], "rca_postmortem")
        self.assertIn("Business", blocked_resp.data["message"])

        self.org.plan_tier = OrganizationPlanTier.PRO
        self.org.save(update_fields=["plan_tier"])
        pro_blocked = self.client.get(f"/api/v1/incidents/{incident.id}/postmortem-draft/")
        self.assertEqual(pro_blocked.status_code, 403)
        self.assertIn("Business", pro_blocked.data["message"])

        # Verify dynamic upgrade message on Pro for Business-only features never suggests Pro
        from organizations.services import FeatureNotAllowedException, QuotaService

        with self.assertRaises(FeatureNotAllowedException) as ctx:
            QuotaService.check_feature_access(self.org, "maintenance_windows")
        self.assertIn("Business", str(ctx.exception))
        self.assertNotIn("a Pro", str(ctx.exception))

        self.org.plan_tier = OrganizationPlanTier.BUSINESS
        self.org.save(update_fields=["plan_tier"])

        draft_resp = self.client.get(f"/api/v1/incidents/{incident.id}/postmortem-draft/")
        self.assertEqual(draft_resp.status_code, 200, draft_resp.data)
        draft = draft_resp.data["data"]
        self.assertIn("Ana SRE", draft["participants"])
        self.assertIn("v4.2.0", draft["markdown"])
        self.assertIn("Rollback completado y SSL renovado", draft["suggested_resolution_summary"])
        self.assertIn("# Postmortem: Checkout Web caído", draft["markdown"])
        self.assertGreaterEqual(len(draft["timeline"]), 3)

    def test_correlates_senti9_offline_and_includes_probable_cause_in_alert_notification(self):
        now = timezone.now()
        probe = AgentProbe.objects.create(
            organization=self.org,
            name="Senti9 Sucursal Central",
            status=AgentProbe.ProbeStatus.OFFLINE,
            last_heartbeat=now - timedelta(minutes=12),
        )
        private_target = MonitoringTarget.objects.create(
            organization=self.org,
            name="ERP Interno",
            target_type=MonitoringTarget.TargetType.HTTPS,
            endpoint="https://erp.local/health",
            runner_type="agent",
            agent_probe=probe,
            interval=60,
            last_status="down",
        )
        MonitoringCheck.objects.create(
            target=private_target,
            status="down",
            checked_at=now - timedelta(minutes=1),
            details={"error": "Connection timed out"},
        )
        rule = AlertRule.objects.create(
            organization=self.org,
            name="ERP Down",
            target_type="monitoring",
            condition="status_down",
            severity="critical",
            target_id=private_target.id,
        )

        with patch("notifications.services.NotificationService.send_to_all_channels") as mock_send:
            AlertService.create_alert(
                organization_id=self.org.id,
                rule_id=rule.id,
                title="Recurso caído: ERP Interno",
                message="ERP Interno no responde.",
                severity="critical",
                target_type="monitoring",
                target_id=private_target.id,
            )
            mock_send.assert_called_once()
            sent_msg = mock_send.call_args.kwargs["message"]
            self.assertIn("Causa probable", sent_msg)
            self.assertIn("Senti9 Sucursal Central", sent_msg)

        inc = Incident.objects.filter(organization=self.org, target_id=private_target.id).first()
        self.assertIsNotNone(inc)
        self.assertEqual(inc.probable_cause["confidence"], "high")
        self.assertEqual(inc.probable_cause["signals"][0]["layer"], "senti9")
