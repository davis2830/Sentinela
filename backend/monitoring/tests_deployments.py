"""Tests for Deployment Markers (#8): ingestion, APIToken scopes, tenant isolation, and Endpoint 360 events."""

import uuid
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import APIToken, User
from monitoring.models import DeploymentMarker, MonitoringCheck, MonitoringTarget
from organizations.models import Organization, OrganizationPlanTier, OrganizationSubscriptionStatus


class DeploymentMarkerTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="Deploy Org",
            slug=f"deploy-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.PRO,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )
        self.other_org = Organization.objects.create(
            name="Other Org",
            slug=f"other-{uuid.uuid4().hex[:6]}",
            plan_tier=OrganizationPlanTier.PRO,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE,
        )
        self.user = User.objects.create_user(
            email="admin@deploy.test",
            password="SecurePassword123!",
            organization=self.org,
            is_staff=True,
        )
        self.other_user = User.objects.create_user(
            email="admin@other.test",
            password="SecurePassword123!",
            organization=self.other_org,
            is_staff=True,
        )
        self.target = MonitoringTarget.objects.create(
            organization=self.org,
            name="API Producción",
            target_type=MonitoringTarget.TargetType.HTTPS,
            endpoint="https://api.deploy.test/health",
            interval=60,
        )
        self.other_target = MonitoringTarget.objects.create(
            organization=self.other_org,
            name="Other Target",
            target_type=MonitoringTarget.TargetType.HTTPS,
            endpoint="https://other.test/health",
            interval=60,
        )

    def test_ingest_with_api_token_scopes_and_tenant_validation(self):
        _, full_token = APIToken.issue(user=self.user, name="CI Deploy", scope="full")
        _, read_token = APIToken.issue(user=self.user, name="CI Read", scope="read")

        # Read-only token cannot POST
        ro_client = APIClient()
        ro_client.credentials(HTTP_AUTHORIZATION=f"Bearer {read_token}")
        blocked = ro_client.post(
            "/api/v1/deployments/",
            {"version": "v1.0.0", "environment": "production"},
            format="json",
        )
        self.assertEqual(blocked.status_code, 403)

        # Full-scope token creates marker linked to target
        ci_client = APIClient()
        ci_client.credentials(HTTP_AUTHORIZATION=f"Bearer {full_token}")
        created = ci_client.post(
            "/api/v1/deployments/",
            {
                "version": "v2.4.1",
                "target_type": "monitoring",
                "target_id": str(self.target.id),
                "commit_sha": "abcdef1234567890",
                "environment": "production",
                "summary": "Despliegue de pagos",
                "source": "ci",
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.data)
        data = created.data["data"]
        self.assertEqual(data["version"], "v2.4.1")
        self.assertEqual(data["service_name"], "API Producción")
        self.assertEqual(data["target_id"], str(self.target.id))

        # Cross-tenant target_id rejected with 400
        cross = ci_client.post(
            "/api/v1/deployments/",
            {
                "version": "v2.4.2",
                "target_type": "monitoring",
                "target_id": str(self.other_target.id),
            },
            format="json",
        )
        self.assertEqual(cross.status_code, 400)

        # Read-only token can list markers of its org only
        listed = ro_client.get("/api/v1/deployments/")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(len(listed.data["data"]), 1)

        # Other org sees 0 markers and gets 404 deleting ours
        other_client = APIClient()
        other_client.force_authenticate(self.other_user)
        self.assertEqual(len(other_client.get("/api/v1/deployments/").data["data"]), 0)
        self.assertEqual(
            other_client.delete(f"/api/v1/deployments/{data['id']}/").status_code,
            404,
        )

        # Owner deletes cleanly
        deleted = ci_client.delete(f"/api/v1/deployments/{data['id']}/")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(DeploymentMarker.objects.filter(id=data["id"]).count(), 0)

    def test_deployment_marker_appears_in_endpoint_overview_events(self):
        now = timezone.now()
        MonitoringCheck.objects.create(
            target=self.target,
            status="up",
            latency=110.0,
            checked_at=now - timedelta(minutes=20),
        )
        MonitoringCheck.objects.create(
            target=self.target,
            status="up",
            latency=125.0,
            checked_at=now - timedelta(minutes=2),
        )
        marker = DeploymentMarker.objects.create(
            organization=self.org,
            target_type="monitoring",
            target_id=self.target.id,
            service_name=self.target.name,
            version="v3.1.0",
            commit_sha="1234567abcdef",
            environment="production",
            author="CI Bot",
            deployed_at=now - timedelta(minutes=10),
        )

        client = APIClient()
        client.force_authenticate(self.user)
        resp = client.get(f"/api/v1/endpoints/{self.target.id}/overview/?range=24h")
        self.assertEqual(resp.status_code, 200, resp.data)
        payload = resp.data["data"]
        timeline_ids = [ev["id"] for ev in payload["activity"]["timeline"]]
        chart_ids = [ev["id"] for ev in payload["series"]["events"]]
        self.assertIn(f"deploy:{marker.id}", timeline_ids)
        self.assertIn(f"deploy:{marker.id}", chart_ids)
