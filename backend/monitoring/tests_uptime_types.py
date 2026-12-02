"""Tests for cleaned Uptime target types, HTTP keyword verification, and Heartbeat/Cron monitors."""

from datetime import timedelta
from unittest.mock import Mock, patch

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from common.dashboard.classifier import classify_organization_resources
from organizations.models import Organization, OrganizationPlanTier

from .models import MonitoringCheck, MonitoringTarget
from .presentation import check_presentation
from .runners import HTTPCheckRunner
from .tasks import evaluate_heartbeat_targets


class UptimeTargetTypesTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="Org Uptime",
            slug="org-uptime",
            plan_tier=OrganizationPlanTier.PRO,
        )
        self.admin = User.objects.create_user(
            email="admin@uptime.test",
            password="StrongPassword123!",
            organization=self.org,
            is_staff=True,
            email_verified_at=timezone.now(),
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_deprecated_cloud_types_rejected_on_creation(self):
        cases = [
            {"name": "SSL Deprecated", "target_type": "ssl", "endpoint": "https://example.com"},
            {"name": "API Deprecated", "target_type": "api", "endpoint": "https://example.com/health"},
            {"name": "DNS Public Deprecated", "target_type": "dns", "endpoint": "example.com"},
        ]
        for body in cases:
            with self.subTest(target_type=body["target_type"]):
                res = self.client.post("/api/v1/monitoring/", body, format="json")
                self.assertEqual(res.status_code, 400)

        # Updating an existing HTTP monitor to deprecated ssl/api also fails
        web = MonitoringTarget.objects.create(
            organization=self.org,
            name="Web",
            target_type="https",
            endpoint="https://8.8.8.8/",
        )
        res_patch = self.client.patch(
            f"/api/v1/monitoring/{web.pk}/",
            {"target_type": "ssl"},
            format="json",
        )
        self.assertEqual(res_patch.status_code, 400)

    def test_http_keyword_contains_and_not_contains_runner_and_presentation(self):
        target = MonitoringTarget.objects.create(
            organization=self.org,
            name="Portal con Keyword",
            target_type="https",
            endpoint="https://8.8.8.8/status",
            expected_status=200,
            keyword_text="healthy",
            keyword_condition="contains",
        )

        def _mock_response(body_bytes: bytes, status_code: int = 200):
            resp = Mock()
            resp.status_code = status_code
            resp.iter_content.return_value = [body_bytes]
            ctx = Mock()
            ctx.__enter__ = Mock(return_value=resp)
            ctx.__exit__ = Mock(return_value=False)
            return ctx

        # 1. contains + match -> up
        with patch("common.safe_http.request", return_value=_mock_response(b'{"status": "HEALTHY"}')):
            res_ok = HTTPCheckRunner.run(target)
        self.assertEqual(res_ok.status, "up")
        self.assertTrue(res_ok.details["keyword_checked"])
        self.assertTrue(res_ok.details["keyword_matched"])

        # 2. contains + miss -> down + Spanish diagnostic
        with patch("common.safe_http.request", return_value=_mock_response(b"<html>Mantenimiento</html>")):
            res_miss = HTTPCheckRunner.run(target)
        self.assertEqual(res_miss.status, "down")
        self.assertFalse(res_miss.details["keyword_matched"])
        chk_miss = MonitoringCheck(target=target, status="down", details=res_miss.details, checked_at=timezone.now())
        self.assertEqual(check_presentation(chk_miss)["diagnostic"], "Texto esperado no encontrado")

        # 3. not_contains + forbidden match -> down + Spanish diagnostic
        target.keyword_condition = "not_contains"
        target.keyword_text = "fatal error"
        with patch("common.safe_http.request", return_value=_mock_response(b"Fatal Error in DB")):
            res_forbid = HTTPCheckRunner.run(target)
        self.assertEqual(res_forbid.status, "down")
        chk_forbid = MonitoringCheck(target=target, status="down", details=res_forbid.details, checked_at=timezone.now())
        self.assertEqual(check_presentation(chk_forbid)["diagnostic"], "Texto prohibido encontrado")

    def test_heartbeat_creation_ingest_timeout_and_overview(self):
        res_create = self.client.post(
            "/api/v1/monitoring/",
            {
                "name": "Backup Nocturno",
                "target_type": "heartbeat",
                "interval": 300,
                "heartbeat_grace_seconds": 60,
            },
            format="json",
        )
        self.assertEqual(res_create.status_code, 201)
        data = res_create.data["data"]
        hb_id = data["id"]
        hb_url = data["heartbeat_url"]
        self.assertIsNotNone(hb_url)
        self.assertEqual(data["scan_availability"]["status"], "passive")
        target = MonitoringTarget.objects.get(pk=hb_id)
        self.assertEqual(target.endpoint, "heartbeat://passive")
        self.assertTrue(target.heartbeat_token.startswith("hb_"))

        # Before first pulse -> classifier says no_data ("esperando primer pulso")
        cls_init = classify_organization_resources(self.org.pk)["resource_by_target_key"][("monitoring", hb_id)]
        self.assertEqual(cls_init.state, "no_data")
        self.assertIn("esperando primer pulso", cls_init.state_reason)
        self.assertFalse(cls_init.can_scan)

        # Public client (unauthenticated) calls pulse URL -> 200 & target becomes UP
        anon = APIClient()
        ping_path = f"/api/v1/heartbeat/{target.heartbeat_token}/"
        ping_ok = anon.get(ping_path + "?duration_ms=420")
        self.assertEqual(ping_ok.status_code, 200)
        self.assertEqual(ping_ok.data["status"], "up")
        target.refresh_from_db()
        self.assertEqual(target.last_status, "up")
        self.assertIsNotNone(target.last_heartbeat_at)

        # Unknown token -> 404
        self.assertEqual(anon.get("/api/v1/heartbeat/hb_nonexistent/").status_code, 404)

        # Explicit failure report -> down with readable diagnostic
        ping_fail = anon.post(ping_path, {"status": "fail", "message": "pg_dump exit 1"}, format="json")
        self.assertEqual(ping_fail.status_code, 200)
        self.assertEqual(ping_fail.data["status"], "down")
        latest_chk = target.checks.order_by("-checked_at").first()
        self.assertEqual(check_presentation(latest_chk)["diagnostic"], "Fallo reportado por el proceso")

        # Recover with healthy pulse, then simulate overdue past interval + grace
        anon.head(ping_path)
        now = timezone.now()
        MonitoringTarget.objects.filter(pk=target.pk).update(
            last_heartbeat_at=now - timedelta(seconds=400),
            last_checked_at=now - timedelta(seconds=400),
            last_status="up",
        )
        overdue_count = evaluate_heartbeat_targets(now=now)
        self.assertEqual(overdue_count, 1)
        target.refresh_from_db()
        self.assertEqual(target.last_status, "down")
        timeout_chk = target.checks.order_by("-checked_at").first()
        self.assertEqual(check_presentation(timeout_chk)["diagnostic"], "Pulso no recibido a tiempo")

        # Endpoint 360 overview reflects passive status, heartbeat_url, and long heartbeat periods
        ov_res = self.client.get(f"/api/v1/endpoints/{hb_id}/overview/?range=24h")
        self.assertEqual(ov_res.status_code, 200)
        ov_ep = ov_res.data["data"]["endpoint"]
        self.assertEqual(ov_ep["target_type"], "heartbeat")
        self.assertEqual(ov_ep["scan_availability"]["status"], "passive")
        self.assertIn(target.heartbeat_token, ov_ep["heartbeat_url"])
        period_secs = {opt["seconds"] for opt in ov_ep["allowed_intervals"]}
        self.assertIn(86400, period_secs)
        self.assertIn(604800, period_secs)
