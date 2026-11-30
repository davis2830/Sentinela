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
