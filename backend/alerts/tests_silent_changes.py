"""Tests for Silent Changes Guard (#5) alert evaluators, simulation, and Domain auto_renew history."""

import uuid
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone

from alerts.evaluators import evaluate
from alerts.models import Alert, AlertRule
from alerts.services import AlertRuleService
from dns_monitor.models import DNSRecord
from domain.models import DomainChangeHistory, DomainInfo
from domain.services import DomainService
from organizations.models import Organization, OrganizationPlanTier, OrganizationSubscriptionStatus
from security_headers.models import SecurityHeaderTarget


class SilentChangesGuardTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="SecOps Org",
            slug=f"secops-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.PRO,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )

    def test_security_critical_header_missing_triggers_and_auto_resolves(self):
        now = timezone.now()
        target = SecurityHeaderTarget.objects.create(
            organization=self.org,
            name="Portal Clientes",
            url="https://portal.secops.test",
            enabled=True,
            last_checked_at=now,
            last_score=85,
            last_grade="B",
            has_hsts=True,
            has_csp=False,
        )
        rule = AlertRuleService.create_rule(
            organization_id=self.org.id,
            name="Cabeceras críticas",
            target_type="security_headers",
            condition="security_critical_header_missing",
            severity="warning",
            target_id=target.id,
        )

        # Simulation detects missing CSP even though score is 85 (grade B)
        sim = AlertRuleService.simulate_rule(
            self.org.id,
            "security_headers",
            "security_critical_header_missing",
            0,
            target_id=target.id,
        )
        self.assertEqual(sim["would_trigger_count"], 1)
        self.assertIn("Content-Security-Policy", sim["matching_targets"][0]["current_value"])

        with patch("notifications.services.NotificationService.send_to_all_channels"):
            res = evaluate(rule)
            self.assertTrue(res.triggered)
            self.assertEqual(
                Alert.objects.filter(rule=rule, target_id=target.id, status=Alert.Status.ACTIVE).count(),
                1,
            )

            # Fix CSP -> auto-resolves
            target.has_csp = True
            target.save(update_fields=["has_csp"])
            res2 = evaluate(rule)
            self.assertFalse(res2.triggered)
            self.assertEqual(
                Alert.objects.filter(rule=rule, target_id=target.id, status=Alert.Status.RESOLVED).count(),
                1,
            )

    def test_dns_critical_record_changed_only_targets_critical_types(self):
        now = timezone.now()
        rec_a = DNSRecord.objects.create(
            organization=self.org,
            domain="secops.test",
            record_type=DNSRecord.RecordType.A,
            value="198.51.100.1",
            ttl=60,
            last_change_at=now - timedelta(minutes=10),
        )
        rec_mx = DNSRecord.objects.create(
            organization=self.org,
            domain="secops.test",
            record_type=DNSRecord.RecordType.MX,
            value="10 mail.secops.test",
            ttl=60,
            expected_values=["10 mx-expected.secops.test"],
            matches_expected=False,
            last_change_at=now - timedelta(minutes=10),
        )
        rule = AlertRuleService.create_rule(
            organization_id=self.org.id,
            name="DNS críticos",
            target_type="dns",
            condition="dns_critical_record_changed",
            severity="critical",
        )

        with patch("notifications.services.NotificationService.send_to_all_channels"):
            res = evaluate(rule)
            self.assertTrue(res.triggered)
            self.assertTrue(
                Alert.objects.filter(rule=rule, target_id=rec_mx.id, status=Alert.Status.ACTIVE).exists()
            )
            self.assertFalse(
                Alert.objects.filter(rule=rule, target_id=rec_a.id).exists()
            )

            # Restore expected match -> auto-resolves
            rec_mx.matches_expected = True
            rec_mx.save(update_fields=["matches_expected"])
            evaluate(rule)
            self.assertTrue(
                Alert.objects.filter(rule=rule, target_id=rec_mx.id, status=Alert.Status.RESOLVED).exists()
            )

    def test_domain_auto_renew_disabled_and_epp_changed_rules(self):
        dom = DomainInfo.objects.create(
            organization=self.org,
            domain="secops.test",
            auto_renew=True,
            is_locked=True,
            status="clientTransferProhibited",
        )

        # Disabling auto_renew via DomainService logs DomainChangeHistory(field_name='auto_renew')
        DomainService.update_domain_record(
            domain_id=dom.id,
            organization_id=self.org.id,
            auto_renew=False,
            trigger_scan=False,
        )
        self.assertTrue(
            DomainChangeHistory.objects.filter(
                domain_info=dom,
                field_name=DomainChangeHistory.FieldName.AUTO_RENEW,
            ).exists()
        )

        rule_ar = AlertRuleService.create_rule(
            organization_id=self.org.id,
            name="Auto-renew desactivado",
            target_type="domain",
            condition="domain_auto_renew_disabled",
            severity="warning",
            target_id=dom.id,
        )
        rule_epp = AlertRuleService.create_rule(
            organization_id=self.org.id,
            name="Cambios EPP dominio",
            target_type="domain",
            condition="domain_epp_changed",
            severity="warning",
            target_id=dom.id,
        )

        with patch("notifications.services.NotificationService.send_to_all_channels"):
            self.assertTrue(evaluate(rule_ar).triggered)
            self.assertTrue(evaluate(rule_epp).triggered)

            # Acknowledge domain changes resolves domain_epp_changed
            DomainService.acknowledge_changes(dom.id, self.org.id)
            self.assertFalse(evaluate(rule_epp).triggered)
            self.assertTrue(
                Alert.objects.filter(rule=rule_epp, target_id=dom.id, status=Alert.Status.RESOLVED).exists()
            )

            # Re-enabling auto_renew resolves domain_auto_renew_disabled
            DomainService.update_domain_record(
                domain_id=dom.id,
                organization_id=self.org.id,
                auto_renew=True,
                trigger_scan=False,
            )
            self.assertFalse(evaluate(rule_ar).triggered)
            self.assertTrue(
                Alert.objects.filter(rule=rule_ar, target_id=dom.id, status=Alert.Status.RESOLVED).exists()
            )
