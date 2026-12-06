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


class PlanCatalogAndRequestsTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="Plan Test Org",
            slug="plan-test-org",
            beta_managed=False,
            plan_tier="pro",
        )
        self.admin = User.objects.create_user(
            "plan-admin@example.test",
            organization=self.org,
            is_staff=True,
            email_verified_at=timezone.now(),
        )
        self.member = User.objects.create_user(
            "plan-member@example.test",
            organization=self.org,
            is_staff=False,
            email_verified_at=timezone.now(),
        )
        self.client = APIClient()

    def test_subscription_catalog_exposes_three_public_plans_with_clean_copy(self):
        self.client.force_authenticate(self.admin)
        sub_resp = self.client.get("/api/v1/organizations/current/subscription/")
        self.assertEqual(sub_resp.status_code, 200)
        sub_plans = sub_resp.data["data"]["all_plans"]
        self.assertEqual([p["tier"] for p in sub_plans], ["free", "pro", "business"])
        sub_by_tier = {p["tier"]: p for p in sub_plans}
        self.assertNotIn("enterprise", sub_by_tier)
        self.assertFalse(sub_by_tier["pro"]["rca_postmortem"])
        self.assertTrue(sub_by_tier["business"]["rca_postmortem"])
        self.assertEqual(sub_by_tier["pro"]["max_monitoring_targets"], 20)
        self.assertEqual(sub_by_tier["pro"]["max_team_members"], 3)
        self.assertEqual(sub_by_tier["pro"]["max_status_pages"], 2)
        self.assertEqual(sub_by_tier["business"]["metrics_retention_days"], 60)

        cat_resp = self.client.get("/api/v1/organizations/current/plans/")
        self.assertEqual(cat_resp.status_code, 200)
        catalog = cat_resp.data["data"]
        self.assertEqual([p["tier"] for p in catalog], ["free", "pro", "business"])
        cat_by_tier = {p["tier"]: p for p in catalog}

        starter_features = cat_by_tier["free"]["features"]
        pro_features = cat_by_tier["pro"]["features"]
        business_features = cat_by_tier["business"]["features"]

        self.assertIn("1 integrante", starter_features)
        self.assertIn("Sin Guardianes", cat_by_tier["free"]["notIncluded"])
        self.assertFalse(any("0 Agentes" in f or "Guardian" in f for f in starter_features))
        self.assertIn("1 Guardián", pro_features)
        self.assertIn("3 Guardianes", business_features)

    def test_plan_request_records_audit_log_and_surfaces_in_subscription(self):
        self.client.force_authenticate(self.member)
        forbidden = self.client.post(
            "/api/v1/organizations/current/plan-request/",
            {"plan_tier": "business"},
            format="json",
        )
        self.assertEqual(forbidden.status_code, 403)

        self.client.force_authenticate(self.admin)
        same_tier = self.client.post(
            "/api/v1/organizations/current/plan-request/",
            {"plan_tier": "pro"},
            format="json",
        )
        self.assertEqual(same_tier.status_code, 400)

        ok = self.client.post(
            "/api/v1/organizations/current/plan-request/",
            {"plan_tier": "business", "note": "Necesitamos 3 Guardianes"},
            format="json",
        )
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.data["data"]["requested_tier"], "business")

        sub = self.client.get("/api/v1/organizations/current/subscription/")
        pending = sub.data["data"]["pending_plan_request"]
        self.assertIsNotNone(pending)
        self.assertEqual(pending["requested_tier"], "business")
        self.assertEqual(pending["requested_by"], self.admin.email)

        # Duplicate request for same tier is prevented with 409
        dup = self.client.post(
            "/api/v1/organizations/current/plan-request/",
            {"plan_tier": "business"},
            format="json",
        )
        self.assertEqual(dup.status_code, 409)

        # Cancelling clears pending_plan_request without mutating audit history
        cancel = self.client.delete("/api/v1/organizations/current/plan-request/")
        self.assertEqual(cancel.status_code, 200)
        self.assertTrue(cancel.data["data"]["cancelled"])
        sub_after_cancel = self.client.get("/api/v1/organizations/current/subscription/")
        self.assertIsNone(sub_after_cancel.data["data"]["pending_plan_request"])

        # During trial, activating the current tier (Pro) is allowed
        self.org.subscription_status = "trialing"
        self.org.trial_ends_at = timezone.now() + timedelta(days=3)
        self.org.save(update_fields=["subscription_status", "trial_ends_at"])
        trial_act = self.client.post(
            "/api/v1/organizations/current/plan-request/",
            {"plan_tier": "pro", "note": "Activar antes del vencimiento"},
            format="json",
        )
        self.assertEqual(trial_act.status_code, 200)
        sub_trial = self.client.get("/api/v1/organizations/current/subscription/")
        self.assertEqual(sub_trial.data["data"]["pending_plan_request"]["requested_tier"], "pro")

        # Custom request also accepted
        custom = self.client.post(
            "/api/v1/organizations/current/plan-request/",
            {"plan_tier": "custom", "note": "100 monitores"},
            format="json",
        )
        self.assertEqual(custom.status_code, 200)
        self.assertEqual(custom.data["data"]["requested_tier"], "custom")

    def test_downgrade_to_starter_blocked_when_exceeding_limits_and_allowed_when_within(self):
        # SetUp already created 2 users (admin + member), exceeding Starter limit of 1 member.
        for i in range(6):
            MonitoringTarget.objects.create(
                organization=self.org,
                name=f"Target {i}",
                endpoint=f"https://t{i}.example.test",
                enabled=True,
            )

        self.client.force_authenticate(self.admin)
        blocked = self.client.post(
            "/api/v1/organizations/current/change-plan/",
            {"plan_tier": "free"},
            format="json",
        )
        self.assertEqual(blocked.status_code, 400)
        self.assertIn("6 monitores", blocked.data["message"])
        self.assertIn("2 integrantes", blocked.data["message"])
        self.org.refresh_from_db()
        self.assertEqual(self.org.plan_tier, "pro")

        # Bring resources within Starter limits (<= 5 targets, <= 1 member)
        MonitoringTarget.objects.filter(organization=self.org).delete()
        self.member.delete()

        allowed = self.client.post(
            "/api/v1/organizations/current/change-plan/",
            {"plan_tier": "free"},
            format="json",
        )
        self.assertEqual(allowed.status_code, 200)
        self.org.refresh_from_db()
        self.assertEqual(self.org.plan_tier, "free")

