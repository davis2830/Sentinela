import logging
import re
from django.db import transaction
from common.beta_quota import beta_creation
from django.utils import timezone

from common import safe_http

from .models import APICheckResult, APICheckTarget

logger = logging.getLogger(__name__)

REDACTED_HEADER_VALUE = "••••••••"
_SENSITIVE_HEADER_RE = re.compile(
    r"(authorization|proxy-authorization|cookie|set-cookie|token|api[-_]?key|secret|password|passwd|credential|auth)",
    re.IGNORECASE,
)


def is_sensitive_header(header_name: str) -> bool:
    return bool(_SENSITIVE_HEADER_RE.search(str(header_name or "")))


def is_redacted_header_value(value) -> bool:
    text = str(value or "").strip()
    return REDACTED_HEADER_VALUE in text or text == "<CREDENCIAL>"


def mask_request_headers(headers: dict) -> dict:
    """Return a copy of request_headers with sensitive values masked.

    Preserves Bearer/Basic scheme prefixes on Authorization so the UI can
    recognize the auth type without ever exposing the stored secret.
    """
    if not isinstance(headers, dict):
        return {}
    masked = {}
    for k, v in headers.items():
        if is_sensitive_header(k):
            if str(k).lower() == "authorization":
                raw = str(v or "").strip()
                low = raw.lower()
                if low.startswith("bearer "):
                    masked[k] = f"Bearer {REDACTED_HEADER_VALUE}"
                elif low.startswith("basic "):
                    masked[k] = f"Basic {REDACTED_HEADER_VALUE}"
                else:
                    masked[k] = REDACTED_HEADER_VALUE
            else:
                masked[k] = REDACTED_HEADER_VALUE
        else:
            masked[k] = v
    return masked


def merge_redacted_headers(incoming_headers: dict, existing_headers: dict) -> dict:
    """Preserve stored secret header values when the client sends masked placeholders."""
    if not isinstance(incoming_headers, dict):
        return {}
    existing_by_lower = {
        str(k).lower(): v for k, v in (existing_headers or {}).items()
    }
    merged = {}
    for k, v in incoming_headers.items():
        if is_redacted_header_value(v):
            stored = existing_by_lower.get(str(k).lower())
            if stored is not None:
                merged[k] = stored
        else:
            merged[k] = v
    return merged


def _infer_schema(data, prefix="", depth=0):
    """Infers simplified contract types (with dot-paths up to depth 2) from a JSON response."""
    if isinstance(data, dict):
        schema = {}
        for k, v in data.items():
            key = f"{prefix}.{k}" if prefix else str(k)
            if v is None:
                schema[key] = "string|null"
            elif isinstance(v, bool):
                schema[key] = "boolean"
            elif isinstance(v, int):
                schema[key] = "integer"
            elif isinstance(v, float):
                schema[key] = "number"
            elif isinstance(v, str):
                schema[key] = "string"
            elif isinstance(v, list):
                schema[key] = "array"
            elif isinstance(v, dict):
                if depth < 1 and 0 < len(v) <= 6:
                    nested = _infer_schema(v, prefix=key, depth=depth + 1)
                    schema.update(nested)
                else:
                    schema[key] = "object"
            else:
                schema[key] = "string"
        return schema
    elif isinstance(data, list) and len(data) > 0 and isinstance(data[0], dict):
        return _infer_schema(data[0], prefix=prefix, depth=depth)
    return {}


class APICheckService:
    """Service for API check management.

    Handles CRUD operations for API check targets, real-time live request testing,
    bulk operations and validation result recording.
    All business logic lives here, not in views.
    """

    @staticmethod
    def list_targets(organization_id):
        """Return all API check targets for an organization."""
        return APICheckTarget.objects.filter(organization_id=organization_id).order_by("-created_at")

    @staticmethod
    def get_target(target_id, organization_id):
        """Return a single API check target by ID within an organization."""
        return APICheckTarget.objects.get(id=target_id, organization_id=organization_id)

    @staticmethod
    @transaction.atomic
    @beta_creation("api_checks")
    def create_target(
        organization_id,
        name,
        url,
        method="GET",
        expected_status=200,
        expected_response_time_ms=2000,
        expected_headers=None,
        expected_schema=None,
        request_headers=None,
        request_body=None,
        check_interval=60,
        alert_after_failures=2,
        enabled=True,
    ):
        """Create a new API check target."""
        target = APICheckTarget.objects.create(
            organization_id=organization_id,
            name=name,
            url=url,
            method=method.upper(),
            expected_status=expected_status,
            expected_response_time_ms=expected_response_time_ms,
            expected_headers=expected_headers or {},
            expected_schema=expected_schema or {},
            request_headers=request_headers or {},
            request_body=request_body or {},
            check_interval=check_interval or 60,
            alert_after_failures=max(1, min(10, int(alert_after_failures or 2))),
            enabled=enabled,
        )
        from .tasks import run_api_check
        from common.executions import initial_scan

        initial_scan(target, run_api_check)
        return target

    @staticmethod
    @transaction.atomic
    @beta_creation("api_checks")
    def get_or_create_api_target(organization_id, name, url, method="GET"):
        """Get or auto-create API check target for monitoring targets."""
        if not url or url in ("http://localhost", "http://127.0.0.1"):
            return None
        target, created = APICheckTarget.objects.get_or_create(
            organization_id=organization_id,
            url=url,
            defaults={"name": name, "method": method.upper()},
        )
        if created:
            from .tasks import run_api_check
            from common.executions import initial_scan

            initial_scan(target, run_api_check)
        return target

    @staticmethod
    @transaction.atomic
    def update_target(target_id, organization_id, **fields):
        """Update an existing API check target."""
        target = APICheckTarget.objects.get(id=target_id, organization_id=organization_id)
        for field, value in fields.items():
            if value is not None:
                if field == "method":
                    value = str(value).upper()
                elif field == "request_headers":
                    value = merge_redacted_headers(value, target.request_headers or {})
                setattr(target, field, value)
        target.save()
        if not target.enabled:
            from incidents.services import IncidentService

            IncidentService.close_incidents_for_resource(
                organization_id=organization_id,
                target_type="api_check",
                target_id=target.id,
                reason="Recurso pausado",
            )
        from .tasks import run_api_check
        from common.executions import initial_scan

        initial_scan(target, run_api_check)
        return target

    @staticmethod
    def test_request(url, method="GET", headers=None, body=None):
        """Execute a live HTTP request to test an API endpoint in real time without saving."""
        clean_url = url.strip()
        method = method.strip().upper()
        req_headers = dict(headers or {})

        try:
            start = timezone.now()
            res = safe_http.request(
                method=method,
                url=clean_url,
                headers=req_headers,
                json=body if (body and method in ["POST", "PUT", "PATCH", "DELETE"]) else None,
                timeout=12,
            )
            elapsed_ms = round((timezone.now() - start).total_seconds() * 1000, 2)

            is_json = False
            parsed_body = None
            schema_inferred = {}

            try:
                parsed_body = res.json()
                is_json = True
                schema_inferred = _infer_schema(parsed_body)
            except Exception:
                is_json = False
                parsed_body = res.text[:2000]

            return {
                "success": True,
                "status_code": res.status_code,
                "response_time_ms": elapsed_ms,
                "headers": {
                    k: v
                    for k, v in dict(res.headers).items()
                    if not is_sensitive_header(k)
                },
                "redirect_location": res.headers.get("Location") if res.is_redirect else None,
                "body": parsed_body,
                "is_json": is_json,
                "size_bytes": len(res.content),
                "schema_inferred": schema_inferred,
                "error": None,
            }

        except Exception as exc:
            return {
                "success": False,
                "status_code": None,
                "response_time_ms": None,
                "headers": {},
                "body": None,
                "is_json": False,
                "size_bytes": 0,
                "schema_inferred": {},
                "error": str(exc),
            }

    @staticmethod
    def get_api_check_stats(organization_id):
        """Returns KPI summary statistics for API check targets (mutually exclusive buckets)."""
        targets = APICheckTarget.objects.filter(organization_id=organization_id)
        total = targets.count()
        active = targets.filter(enabled=True)
        paused_count = targets.filter(enabled=False).count()
        pending_count = active.filter(last_checked_at__isnull=True).count()
        measured = active.filter(last_checked_at__isnull=False)
        pass_count = measured.filter(last_status="pass").count()
        slow_count = measured.filter(last_status="slow").count()
        rate_limited_count = measured.filter(last_status="rate_limited").count()
        fail_count = measured.filter(last_status__in=["fail", "error"]).count()

        # Calculate average response time across recent results
        recent_results = APICheckResult.objects.filter(
            target__organization_id=organization_id,
            target__enabled=True,
            response_time_ms__isnull=False,
        ).order_by("-checked_at")[:100]

        times = list(recent_results.values_list("response_time_ms", flat=True))
        avg_latency = round(sum(times) / len(times), 1) if times else None

        return {
            "total": total,
            "pass_count": pass_count,
            "slow_count": slow_count,
            "fail_count": fail_count,
            "rate_limited_count": rate_limited_count,
            "paused_count": paused_count,
            "pending_count": pending_count,
            "avg_latency": avg_latency,
        }

    @staticmethod
    @transaction.atomic
    def delete_target(target_id, organization_id):
        """Delete an API check target."""
        target = APICheckTarget.objects.get(id=target_id, organization_id=organization_id)
        target.delete()

    @staticmethod
    def list_results(target_id, organization_id, limit=50, range_key=None):
        """Return recent check results for a target, optionally filtered by time range."""
        from datetime import timedelta

        target = APICheckTarget.objects.get(id=target_id, organization_id=organization_id)
        qs = target.results.all()
        range_hours = {"1h": 1, "6h": 6, "24h": 24, "7d": 168}.get(str(range_key or "").lower())
        if range_hours:
            since = timezone.now() - timedelta(hours=range_hours)
            qs = qs.filter(checked_at__gte=since)
        bounded_limit = max(1, min(int(limit or 50), 500))
        return qs[:bounded_limit]

    @staticmethod
    @transaction.atomic
    def record_result(
        target_id,
        status,
        http_status,
        response_time_ms,
        json_valid,
        schema_valid,
        headers_valid,
        response_headers,
        error_message="",
        schema_failures=None,
        response_preview="",
    ):
        """Record an API check result and update target state."""
        target = APICheckTarget.objects.get(id=target_id)
        from common.execution_context import matches

        changed = not matches(target)
        now = timezone.now()

        result = APICheckResult.objects.create(
            target=target,
            status=status,
            http_status=http_status,
            response_time_ms=response_time_ms,
            json_valid=json_valid,
            schema_valid=schema_valid,
            schema_failures=schema_failures or [],
            headers_valid=headers_valid,
            response_headers={
                k: v
                for k, v in (response_headers or {}).items()
                if k.lower()
                not in {"set-cookie", "cookie", "authorization", "proxy-authorization", "x-api-key", "x-auth-token"}
            },
            response_preview=(response_preview or "")[:2100],
            error_message=error_message,
            checked_at=now,
        )

        if changed:
            return result

        prev_status = target.last_status
        target.last_checked_at = now
        target.last_status = status
        target.last_response_time_ms = response_time_ms
        target.last_http_status = http_status
        target.save(
            update_fields=[
                "last_checked_at",
                "last_status",
                "last_response_time_ms",
                "last_http_status",
            ]
        )

        from common.state_transitions import normalize_api_state, record_state_transition

        reason = ""
        if status in ("fail", "error"):
            if http_status and target.expected_status and http_status != target.expected_status:
                reason = f"{http_status} ≠ {target.expected_status}"
            else:
                reason = (error_message or "sin respuesta")[:120]
        elif status == "rate_limited":
            reason = f"{http_status or 429} límite de tasa"
        elif status == "slow" and response_time_ms is not None:
            reason = f"{round(response_time_ms)} ms > {target.expected_response_time_ms} ms"
        record_state_transition(
            organization_id=target.organization_id,
            module="api",
            resource_id=target.id,
            resource_name=target.name,
            from_state=normalize_api_state(prev_status),
            to_state=normalize_api_state(status),
            reason=reason,
            at=now,
        )

        return result

    @staticmethod
    def bulk_action(organization_id, action, target_ids):
        from common.bulk import operate
        from .tasks import run_api_check

        return operate(APICheckTarget, organization_id, action, target_ids, run_api_check)
