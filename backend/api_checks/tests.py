from unittest.mock import Mock, patch

from django.test import TestCase
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from accounts.models import User
from organizations.models import Organization

from .models import APICheckTarget
from .schema import differences, validate_contract
from .services import APICheckService, REDACTED_HEADER_VALUE


class APICheckContractSchemaTests(TestCase):
    def test_supports_json_names_legacy_aliases_nested_optional_and_nullable(self):
        contract = {
            "status": "string",
            "count": "integer",
            "score": "number",
            "legacy_float": "float",
            "active": "boolean",
            "items": "array",
            "legacy_list": "list",
            "meta": "object",
            "legacy_dict": "dict",
            "data.user.id": "integer",
            "data.user.nickname": "string|null",
            "data.user.middle_name": "string?",
            "data.user.bio": "string|null?",
        }
        self.assertEqual(validate_contract(contract), contract)

        valid_payload = {
            "status": "ok",
            "count": 3,
            "score": 99.5,
            "legacy_float": 1.5,
            "active": True,
            "items": [1, 2],
            "legacy_list": [],
            "meta": {"v": 1},
            "legacy_dict": {},
            "data": {
                "user": {
                    "id": 42,
                    "nickname": None,
                }
            },
        }
        self.assertEqual(differences(valid_payload, contract), [])

    def test_rejects_invalid_paths_and_types(self):
        for invalid in [
            {"": "string"},
            {"data..id": "integer"},
            {".id": "integer"},
            {"id.": "integer"},
            {"id": "unknown"},
            {"id": {}},
            {"id": None},
        ]:
            with self.subTest(invalid=invalid), self.assertRaises(ValidationError):
                validate_contract(invalid)

    def test_reports_missing_nested_and_unexpected_null(self):
        contract = {
            "data.user.id": "integer",
            "data.user.name": "string",
        }
        diffs = differences({"data": {"user": {"name": None}}}, contract)
        by_field = {d["field"]: d for d in diffs}
        self.assertEqual(by_field["data.user.id"]["received"], "missing")
        self.assertEqual(by_field["data.user.name"]["received"], "null")


class APICheckSecretRedactionTests(TestCase):
    def setUp(self):
        self.org = Organization.objects.create(
            name="Redaction Org",
            slug="redaction-org",
            beta_managed=False,
            plan_tier="business",
        )
        self.admin = User.objects.create_user(
            "admin-redact@example.test",
            organization=self.org,
            is_staff=True,
            email_verified_at=timezone.now(),
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def test_get_never_exposes_secret_headers_even_for_staff_and_patch_preserves_them(self):
        target = APICheckTarget.objects.create(
            organization=self.org,
            name="Payments API",
            url="https://api.example.com/v1/health",
            request_headers={
                "Authorization": "Bearer super-secret-jwt-12345",
                "X-API-Key": "secret-key-999",
                "X-Tenant-Id": "tenant-gt",
            },
        )

        get_resp = self.client.get(f"/api/v1/api-checks/{target.pk}/")
        self.assertEqual(get_resp.status_code, 200)
        headers = get_resp.data["data"]["request_headers"]
        self.assertEqual(headers["Authorization"], f"Bearer {REDACTED_HEADER_VALUE}")
        self.assertEqual(headers["X-API-Key"], REDACTED_HEADER_VALUE)
        self.assertEqual(headers["X-Tenant-Id"], "tenant-gt")
        self.assertNotIn("super-secret-jwt-12345", str(get_resp.data))
        self.assertNotIn("secret-key-999", str(get_resp.data))

        # Updating with masked headers must preserve original secrets in DB
        with patch("common.executions.initial_scan"):
            updated = APICheckService.update_target(
                target.pk,
                self.org.pk,
                name="Payments API v2",
                request_headers={
                    "Authorization": f"Bearer {REDACTED_HEADER_VALUE}",
                    "X-API-Key": REDACTED_HEADER_VALUE,
                    "X-Tenant-Id": "tenant-mx",
                    "Accept": "application/json",
                },
            )
        from common.crypto import decrypt_secrets_dict

        self.assertEqual(updated.name, "Payments API v2")
        self.assertTrue(updated.request_headers["Authorization"].startswith("enc:"))
        self.assertNotIn("super-secret-jwt-12345", updated.request_headers["Authorization"])
        self.assertTrue(updated.request_headers["X-API-Key"].startswith("enc:"))
        self.assertNotIn("secret-key-999", updated.request_headers["X-API-Key"])
        decrypted = decrypt_secrets_dict(updated.request_headers)
        self.assertEqual(decrypted["Authorization"], "Bearer super-secret-jwt-12345")
        self.assertEqual(decrypted["X-API-Key"], "secret-key-999")
        self.assertEqual(updated.request_headers["X-Tenant-Id"], "tenant-mx")
        self.assertEqual(updated.request_headers["Accept"], "application/json")

    def test_test_request_resolves_masked_headers_using_target_id(self):
        target = APICheckTarget.objects.create(
            organization=self.org,
            name="Auth Test API",
            url="https://api.example.com/v1/ping",
            request_headers={"Authorization": "Bearer real-token-xyz"},
        )
        mock_response = Mock(
            status_code=200,
            headers={"Content-Type": "application/json", "Set-Cookie": "sid=secret"},
            is_redirect=False,
            content=b'{"ok": true, "meta": {"version": 1}}',
        )
        mock_response.json.return_value = {"ok": True, "meta": {"version": 1}}

        with patch("common.security.validate_safe_public_url"), patch(
            "api_checks.services.safe_http.request", return_value=mock_response
        ) as mocked_req:
            resp = self.client.post(
                "/api/v1/api-checks/test-request/",
                data={
                    "target_id": str(target.pk),
                    "url": "https://api.example.com/v1/ping",
                    "method": "GET",
                    "headers": {"Authorization": f"Bearer {REDACTED_HEADER_VALUE}"},
                },
                format="json",
            )

        self.assertEqual(resp.status_code, 200)
        sent_headers = mocked_req.call_args.kwargs["headers"]
        self.assertEqual(sent_headers["Authorization"], "Bearer real-token-xyz")
        self.assertNotIn("Set-Cookie", resp.data["data"]["headers"])
        self.assertEqual(
            resp.data["data"]["schema_inferred"],
            {"ok": "boolean", "meta.version": "integer"},
        )

    def test_results_endpoint_filters_by_time_range(self):
        from datetime import timedelta
        from .models import APICheckResult

        target = APICheckTarget.objects.create(
            organization=self.org,
            name="Range API",
            url="https://api.example.com/v1/range",
        )
        now = timezone.now()
        APICheckResult.objects.create(
            target=target, status="pass", http_status=200, response_time_ms=120, checked_at=now - timedelta(minutes=15)
        )
        APICheckResult.objects.create(
            target=target, status="pass", http_status=200, response_time_ms=180, checked_at=now - timedelta(hours=4)
        )
        APICheckResult.objects.create(
            target=target, status="fail", http_status=500, response_time_ms=400, checked_at=now - timedelta(days=3)
        )

        r1h = self.client.get(f"/api/v1/api-checks/{target.pk}/results/?range=1h")
        r24h = self.client.get(f"/api/v1/api-checks/{target.pk}/results/?range=24h")
        r7d = self.client.get(f"/api/v1/api-checks/{target.pk}/results/?range=7d")

        self.assertEqual(r1h.status_code, 200)
        self.assertEqual(len(r1h.data["data"]), 1)
        self.assertEqual(len(r24h.data["data"]), 2)
        self.assertEqual(len(r7d.data["data"]), 3)

    def test_expected_response_time_ms_capped_at_timeout_limit(self):
        with patch("common.security.validate_safe_public_url"), patch("common.executions.initial_scan"):
            too_high = self.client.post(
                "/api/v1/api-checks/",
                {
                    "name": "Slow Threshold",
                    "url": "https://api.example.com/v1/slow",
                    "expected_response_time_ms": 20000,
                },
                format="json",
            )
            self.assertEqual(too_high.status_code, 400)

            valid = self.client.post(
                "/api/v1/api-checks/",
                {
                    "name": "Valid Threshold",
                    "url": "https://api.example.com/v1/ok",
                    "expected_response_time_ms": 15000,
                },
                format="json",
            )
            self.assertEqual(valid.status_code, 201)

    def test_live_test_sanitizes_internal_errors(self):
        import requests

        with patch("common.security.validate_safe_public_url"), patch(
            "api_checks.services.safe_http.request",
            side_effect=requests.exceptions.ConnectionError("HTTPSConnectionPool(host='10.0.0.5', port=443): secret internal"),
        ):
            resp = self.client.post(
                "/api/v1/api-checks/test-request/",
                {"url": "https://api.example.com/v1/down", "method": "GET"},
                format="json",
            )
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(resp.data["data"]["success"])
        self.assertEqual(resp.data["data"]["error"], "No se pudo conectar con el endpoint")
        self.assertNotIn("10.0.0.5", resp.data["data"]["error"])

    def test_consecutive_failures_excludes_rate_limited_and_redirect_reason_includes_location(self):
        from datetime import timedelta
        from .models import APICheckResult

        now = timezone.now()
        t_rl = APICheckTarget.objects.create(
            organization=self.org,
            name="Rate Limited API",
            url="https://api.example.com/v1/rl",
            last_status="rate_limited",
            last_http_status=429,
            last_checked_at=now,
        )
        APICheckResult.objects.create(
            target=t_rl, status="rate_limited", http_status=429, response_time_ms=80, checked_at=now
        )
        resp_rl = self.client.get(f"/api/v1/api-checks/{t_rl.pk}/")
        self.assertEqual(resp_rl.data["data"]["consecutive_failures"], 0)
        self.assertIsNone(resp_rl.data["data"]["failing_since"])

        t_redir = APICheckTarget.objects.create(
            organization=self.org,
            name="Redirect API",
            url="https://api.example.com/v1/old",
            expected_status=200,
            last_status="fail",
            last_http_status=301,
            last_checked_at=now,
        )
        APICheckResult.objects.create(
            target=t_redir,
            status="fail",
            http_status=301,
            response_time_ms=50,
            response_headers={"Location": "https://api.example.com/v2/new"},
            checked_at=now - timedelta(minutes=1),
        )
        APICheckResult.objects.create(
            target=t_redir,
            status="fail",
            http_status=301,
            response_time_ms=45,
            response_headers={"Location": "https://api.example.com/v2/new"},
            checked_at=now,
        )
        resp_redir = self.client.get(f"/api/v1/api-checks/{t_redir.pk}/")
        self.assertEqual(resp_redir.data["data"]["consecutive_failures"], 2)
        self.assertIn("redirige a https://api.example.com/v2/new", resp_redir.data["data"]["failure_reason"])

    def test_stats_stale_hosts_and_server_filters_ordering(self):
        from datetime import timedelta

        now = timezone.now()
        APICheckTarget.objects.create(
            organization=self.org,
            name="Fast Alpha",
            url="https://alpha.example.com/health",
            method="GET",
            expected_schema={"ok": "boolean"},
            check_interval=60,
            last_status="pass",
            last_response_time_ms=50.0,
            last_checked_at=now - timedelta(seconds=20),
        )
        APICheckTarget.objects.create(
            organization=self.org,
            name="Stale Beta",
            url="https://beta.example.com/orders",
            method="POST",
            expected_schema={},
            check_interval=60,
            last_status="pass",
            last_response_time_ms=300.0,
            last_checked_at=now - timedelta(minutes=10),
        )
        APICheckTarget.objects.create(
            organization=self.org,
            name="Failing Beta",
            url="https://beta.example.com/pay",
            method="POST",
            expected_schema={},
            check_interval=60,
            last_status="fail",
            last_response_time_ms=120.0,
            last_checked_at=now - timedelta(seconds=15),
        )

        stats = self.client.get("/api/v1/api-checks/stats/").data["data"]
        self.assertEqual(stats["total"], 3)
        self.assertEqual(stats["pass_count"], 1)
        self.assertEqual(stats["stale_count"], 1)
        self.assertEqual(stats["fail_count"], 1)
        self.assertEqual(stats["hosts"], ["alpha.example.com", "beta.example.com"])

        by_host = self.client.get("/api/v1/api-checks/?page=1&host=beta.example.com").data["data"]
        self.assertEqual(len(by_host), 2)

        by_schema = self.client.get("/api/v1/api-checks/?page=1&schema=with_schema").data["data"]
        self.assertEqual([item["name"] for item in by_schema], ["Fast Alpha"])

        by_stale = self.client.get("/api/v1/api-checks/?page=1&status=stale").data["data"]
        self.assertEqual([item["name"] for item in by_stale], ["Stale Beta"])

        by_pass = self.client.get("/api/v1/api-checks/?page=1&status=pass").data["data"]
        self.assertEqual([item["name"] for item in by_pass], ["Fast Alpha"])

        ordered_lat = self.client.get("/api/v1/api-checks/?page=1&ordering=-last_response_time_ms").data["data"]
        self.assertEqual(
            [item["name"] for item in ordered_lat],
            ["Stale Beta", "Failing Beta", "Fast Alpha"],
        )

        ordered_status = self.client.get("/api/v1/api-checks/?page=1&ordering=last_status").data["data"]
        self.assertEqual(ordered_status[0]["name"], "Failing Beta")

