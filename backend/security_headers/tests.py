from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from monitoring.models import MonitoringTarget, TargetCoverage
from organizations.models import Organization

from .models import SecurityHeaderTarget
from .services import SecurityHeadersService


class SecurityHeadersScoringTests(TestCase):
    def test_csp_frame_ancestors_credits_x_frame_options_and_coop_corp_are_optional(self):
        headers = {
            "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'",
            "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "strict-origin-when-cross-origin",
            "Permissions-Policy": "geolocation=(), camera=()",
        }
        result = SecurityHeadersService.analyze_headers(headers, url="https://secure.example.com")
        self.assertEqual(result["score"], 100.0)
        self.assertEqual(result["grade"], "A+")
        self.assertEqual(result["headers_missing"], [])
        xfo = result["directives_analysis"]["x-frame-options"]
        self.assertEqual(xfo["status"], "optimal")
        self.assertTrue(xfo["covered_by_csp"])
        self.assertEqual(xfo["points_earned"], 15)
        self.assertEqual(result["directives_analysis"]["cross-origin-opener-policy"]["status"], "optional")
        self.assertEqual(result["directives_analysis"]["cross-origin-resource-policy"]["status"], "optional")

    def test_deprecated_xss_protection_is_flagged_when_nonzero_and_ignored_when_zero(self):
        bad = SecurityHeadersService.analyze_headers({"X-XSS-Protection": "1; mode=block"})
        self.assertIn("x-xss-protection", bad["directives_analysis"])
        self.assertEqual(bad["directives_analysis"]["x-xss-protection"]["status"], "warning")

        ok = SecurityHeadersService.analyze_headers({"X-XSS-Protection": "0"})
        self.assertNotIn("x-xss-protection", ok["directives_analysis"])

    def test_hsts_over_plain_http_does_not_earn_points(self):
        result = SecurityHeadersService.analyze_headers(
            {"Strict-Transport-Security": "max-age=31536000"},
            url="http://plain.example.com",
            final_url="http://plain.example.com",
        )
        hsts = result["directives_analysis"]["strict-transport-security"]
        self.assertEqual(hsts["status"], "warning")
        self.assertEqual(hsts["points_earned"], 0)
        self.assertEqual(hsts["points_potential"], 25)


class SecurityHeaderSerializerContractTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="Headers Org",
            slug="headers-org",
            beta_managed=False,
            plan_tier="business",
        )
        self.admin = User.objects.create_user(
            "headers-admin@example.test",
            organization=self.org,
            is_staff=True,
            email_verified_at=timezone.now(),
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_list_exposes_exact_header_statuses_and_linked_uptime_target(self):
        sec_target = SecurityHeaderTarget.objects.create(
            organization=self.org,
            name="Portal",
            url="https://portal.example.com",
        )
        uptime_target = MonitoringTarget.objects.create(
            organization=self.org,
            name="Portal Web",
            endpoint="https://portal.example.com",
        )
        TargetCoverage.objects.create(
            target=uptime_target,
            security=sec_target,
        )
        analysis = SecurityHeadersService.analyze_headers(
            {
                "Strict-Transport-Security": "max-age=86400",
                "Server": "Apache/2.4.58",
            },
            url="https://portal.example.com",
        )
        SecurityHeadersService.record_result(
            target_id=sec_target.id,
            score=analysis["score"],
            grade=analysis["grade"],
            headers_found=analysis["headers_found"],
            headers_missing=analysis["headers_missing"],
            directives_analysis=analysis["directives_analysis"],
            info_leaks=analysis["info_leaks"],
            raw_headers={"Strict-Transport-Security": "max-age=86400", "Server": "Apache/2.4.58"},
        )

        resp = self.client.get("/api/v1/security-headers/")
        self.assertEqual(resp.status_code, 200)
        item = resp.data["data"][0]
        self.assertEqual(item["header_statuses"]["strict-transport-security"], "warning")
        self.assertEqual(item["header_statuses"]["content-security-policy"], "missing")
        self.assertEqual(item["linked_monitoring_target"]["id"], str(uptime_target.id))
        self.assertEqual(item["linked_monitoring_target"]["name"], "Portal Web")
        self.assertEqual(item["check_interval_seconds"], 21600)
        self.assertEqual(item["score_target"], 70)
