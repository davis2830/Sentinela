from datetime import timedelta
import math
from django.utils import timezone
from rest_framework import serializers
from .schema import validate_contract
from common.scan_serializers import ScanAvailabilitySerializer, AvailabilityListSerializer

from .models import APICheckResult, APICheckTarget
from .services import MAX_EXPECTED_RESPONSE_TIME_MS, REDIRECT_STATUS_CODES


def _extract_redirect_location(headers: dict | None) -> str | None:
    if not isinstance(headers, dict):
        return None
    for key, value in headers.items():
        if str(key).lower() == "location" and value:
            return str(value).strip()[:200]
    return None


def _describe_failure_reason(target: APICheckTarget, latest: APICheckResult | None) -> str | None:
    """Return a concise, factual Spanish reason for non-passing API check states."""
    if not target.enabled or latest is None or latest.status == "pass":
        return None
    if latest.status == "rate_limited" or (latest.http_status == 429 and target.expected_status != 429):
        return "429 · límite de velocidad"
    if latest.status == "error" or latest.http_status is None:
        msg = (latest.error_message or "").strip()
        low = msg.lower()
        if "timeout" in low or "tiempo" in low:
            return "sin respuesta · tiempo agotado"
        if "host" in low or "resuelve" in low or "dns" in low:
            return "sin respuesta · host no resuelve"
        if "política" in low or "bloqueado" in low:
            return "destino bloqueado por seguridad"
        return "sin respuesta · error de conexión"
    if latest.http_status != target.expected_status:
        if latest.http_status in REDIRECT_STATUS_CODES:
            location = _extract_redirect_location(latest.response_headers)
            if location:
                return f"{latest.http_status} ≠ {target.expected_status} · redirige a {location}"
        return f"{latest.http_status} ≠ {target.expected_status}"
    if latest.schema_valid is False:
        failures = latest.schema_failures or []
        if failures:
            first = failures[0]
            if first.get("code") == "INVALID_JSON_OBJECT":
                return "respuesta no es JSON válido"
            field = first.get("field", "campo")
            if first.get("received") == "missing":
                extra = f" (+{len(failures) - 1})" if len(failures) > 1 else ""
                return f'schema: falta "{field}"{extra}'
            return f'schema: "{field}" ≠ {first.get("expected", "tipo")}'
        return "schema JSON inválido"
    if latest.headers_valid is False:
        return "headers esperados no coinciden"
    if latest.status == "slow" and latest.response_time_ms is not None:
        return f"{round(latest.response_time_ms)} ms > {target.expected_response_time_ms} ms"
    return None


def _percentile_95(values: list[float]) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    idx = max(0, min(len(ordered) - 1, math.ceil(0.95 * len(ordered)) - 1))
    return round(ordered[idx], 1)


class APICheckTargetSerializer(ScanAvailabilitySerializer):
    """Serializer for APICheckTarget model with real 24h telemetry and alert context."""

    failure_reason = serializers.SerializerMethodField()
    consecutive_failures = serializers.SerializerMethodField()
    failing_since = serializers.SerializerMethodField()
    last_schema_valid = serializers.SerializerMethodField()
    last_schema_failures = serializers.SerializerMethodField()
    recent_results = serializers.SerializerMethodField()
    uptime_24h = serializers.SerializerMethodField()
    p95_latency_24h = serializers.SerializerMethodField()
    failures_24h = serializers.SerializerMethodField()
    checks_24h = serializers.SerializerMethodField()
    alert_summary = serializers.SerializerMethodField()

    def _get_results_desc(self, instance: APICheckTarget) -> list[APICheckResult]:
        cached = getattr(instance, "_cached_api_results_desc", None)
        if cached is not None:
            return cached
        if hasattr(instance, "prefetched_recent_results"):
            rows = list(instance.prefetched_recent_results)[:50]
        else:
            rows = list(
                instance.results.only(
                    "id",
                    "target_id",
                    "status",
                    "http_status",
                    "response_time_ms",
                    "schema_valid",
                    "schema_failures",
                    "headers_valid",
                    "response_headers",
                    "error_message",
                    "checked_at",
                ).order_by("-checked_at")[:50]
            )
        instance._cached_api_results_desc = rows
        return rows

    def _get_24h_counts(self, instance: APICheckTarget) -> tuple[int, int, int]:
        if (
            hasattr(instance, "checks_24h_total")
            and hasattr(instance, "checks_24h_ok")
            and hasattr(instance, "checks_24h_fail")
        ):
            return (
                int(instance.checks_24h_total or 0),
                int(instance.checks_24h_ok or 0),
                int(instance.checks_24h_fail or 0),
            )
        ctx_counts = self.context.get("api_counts_24h")
        if isinstance(ctx_counts, dict) and instance.pk in ctx_counts:
            row = ctx_counts[instance.pk]
            return int(row["total"] or 0), int(row["ok"] or 0), int(row["fail"] or 0)
        cached = getattr(instance, "_cached_api_24h_counts", None)
        if cached is not None:
            return cached
        from django.db.models import Count, Q

        since_24h = timezone.now() - timedelta(hours=24)
        agg = instance.results.filter(checked_at__gte=since_24h).aggregate(
            total=Count("id"),
            ok=Count("id", filter=Q(status__in=["pass", "slow"])),
            fail=Count("id", filter=Q(status__in=["fail", "error"])),
        )
        res = (int(agg["total"] or 0), int(agg["ok"] or 0), int(agg["fail"] or 0))
        instance._cached_api_24h_counts = res
        return res

    def get_failure_reason(self, instance: APICheckTarget):
        rows = self._get_results_desc(instance)
        return _describe_failure_reason(instance, rows[0] if rows else None)

    def get_consecutive_failures(self, instance: APICheckTarget) -> int:
        if not instance.enabled:
            return 0
        count = 0
        for row in self._get_results_desc(instance):
            if row.status in ("fail", "error"):
                count += 1
            else:
                break
        return count

    def get_failing_since(self, instance: APICheckTarget):
        if not instance.enabled:
            return None
        rows = self._get_results_desc(instance)
        if not rows or rows[0].status not in ("fail", "error"):
            return None
        earliest = rows[0].checked_at
        for row in rows[1:]:
            if row.status in ("fail", "error"):
                earliest = row.checked_at
            else:
                break
        return earliest.isoformat() if earliest else None

    def get_last_schema_valid(self, instance: APICheckTarget):
        rows = self._get_results_desc(instance)
        return rows[0].schema_valid if rows else None

    def get_last_schema_failures(self, instance: APICheckTarget):
        rows = self._get_results_desc(instance)
        return (rows[0].schema_failures or []) if rows else []

    def get_recent_results(self, instance: APICheckTarget):
        rows = self._get_results_desc(instance)[:12]
        return [
            {
                "id": str(r.id),
                "status": r.status,
                "http_status": r.http_status,
                "response_time_ms": r.response_time_ms,
                "schema_valid": r.schema_valid,
                "headers_valid": r.headers_valid,
                "reason": _describe_failure_reason(instance, r),
                "checked_at": r.checked_at.isoformat() if r.checked_at else None,
            }
            for r in reversed(rows)
        ]

    def get_checks_24h(self, instance: APICheckTarget) -> int:
        total, _, _ = self._get_24h_counts(instance)
        return total

    def get_failures_24h(self, instance: APICheckTarget) -> int:
        _, _, fail = self._get_24h_counts(instance)
        return fail

    def get_uptime_24h(self, instance: APICheckTarget):
        total, ok, _ = self._get_24h_counts(instance)
        if total <= 0:
            return None
        return round((ok / total) * 100, 1)

    def get_p95_latency_24h(self, instance: APICheckTarget):
        ctx_lats = self.context.get("api_latencies_24h")
        if isinstance(ctx_lats, dict) and instance.pk in ctx_lats:
            return _percentile_95(ctx_lats[instance.pk])
        if isinstance(ctx_lats, dict):
            return None
        since_24h = timezone.now() - timedelta(hours=24)
        latencies = [
            float(v)
            for v in instance.results.filter(
                checked_at__gte=since_24h,
                response_time_ms__isnull=False,
            ).values_list("response_time_ms", flat=True)
        ]
        return _percentile_95(latencies)

    def get_alert_summary(self, instance: APICheckTarget):
        from alerts.models import AlertRule
        from common.alert_summary import get_target_alert_summary

        return get_target_alert_summary(instance, AlertRule.TargetType.API_CHECK, self.context)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get("request")
        user = getattr(request, "user", None)
        is_read_token = getattr(getattr(request, "auth", None), "scope", None) == "read"
        can_edit = False
        if user and not is_read_token:
            if user.is_staff or user.is_superuser:
                can_edit = True
            else:
                from common.authorization import effective_permissions

                can_edit = "api_checks.update" in effective_permissions(user)
        if not can_edit:
            data["request_headers"] = {}
            data["request_body"] = {}
        else:
            from .services import mask_request_headers

            data["request_headers"] = mask_request_headers(data.get("request_headers") or {})
        return data

    class Meta:
        list_serializer_class = AvailabilityListSerializer
        model = APICheckTarget
        fields = (
            "scan_availability",
            "id",
            "organization",
            "name",
            "url",
            "method",
            "expected_status",
            "expected_response_time_ms",
            "expected_headers",
            "expected_schema",
            "request_headers",
            "request_body",
            "check_interval",
            "alert_after_failures",
            "enabled",
            "last_checked_at",
            "last_status",
            "last_response_time_ms",
            "last_http_status",
            "failure_reason",
            "consecutive_failures",
            "failing_since",
            "last_schema_valid",
            "last_schema_failures",
            "recent_results",
            "uptime_24h",
            "p95_latency_24h",
            "failures_24h",
            "checks_24h",
            "alert_summary",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "organization",
            "last_checked_at",
            "last_status",
            "last_response_time_ms",
            "last_http_status",
            "failure_reason",
            "consecutive_failures",
            "failing_since",
            "last_schema_valid",
            "last_schema_failures",
            "recent_results",
            "uptime_24h",
            "p95_latency_24h",
            "failures_24h",
            "checks_24h",
            "alert_summary",
            "created_at",
            "updated_at",
        )


class APICheckTargetCreateSerializer(serializers.Serializer):
    """Serializer for API check target creation."""

    name = serializers.CharField(max_length=255)
    url = serializers.CharField(max_length=500)
    method = serializers.ChoiceField(choices=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"], default="GET")
    expected_status = serializers.IntegerField(default=200, min_value=100, max_value=599)
    expected_response_time_ms = serializers.IntegerField(
        default=2000, min_value=10, max_value=MAX_EXPECTED_RESPONSE_TIME_MS
    )
    expected_headers = serializers.DictField(required=False, default=dict)
    expected_schema = serializers.DictField(required=False, default=dict)
    request_headers = serializers.DictField(required=False, default=dict)
    request_body = serializers.DictField(required=False, default=dict)
    check_interval = serializers.IntegerField(required=False, min_value=10)
    alert_after_failures = serializers.IntegerField(required=False, default=2, min_value=1, max_value=10)
    enabled = serializers.BooleanField(default=True)

    def validate_expected_schema(self, value):
        return validate_contract(value)

    def validate(self, attrs):
        if "check_interval" not in attrs:
            request = self.context.get("request")
            organization = getattr(getattr(request, "user", None), "organization", None)
            attrs["check_interval"] = (
                organization.get_plan_limits()["min_check_interval_seconds"] if organization else 300
            )
        url = attrs.get("url")
        if url:
            from common.security import validate_safe_public_url

            validate_safe_public_url(url)
        return attrs


class APICheckTargetUpdateSerializer(serializers.Serializer):
    """Serializer for API check target updates."""

    name = serializers.CharField(max_length=255, required=False)
    url = serializers.CharField(max_length=500, required=False)
    method = serializers.ChoiceField(choices=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"], required=False)
    expected_status = serializers.IntegerField(required=False, min_value=100, max_value=599)
    expected_response_time_ms = serializers.IntegerField(
        required=False, min_value=10, max_value=MAX_EXPECTED_RESPONSE_TIME_MS
    )
    expected_headers = serializers.DictField(required=False)
    expected_schema = serializers.DictField(required=False)
    request_headers = serializers.DictField(required=False)
    request_body = serializers.DictField(required=False)
    check_interval = serializers.IntegerField(required=False, min_value=10)
    alert_after_failures = serializers.IntegerField(required=False, min_value=1, max_value=10)
    enabled = serializers.BooleanField(required=False)

    def validate_expected_schema(self, value):
        return validate_contract(value)

    def validate(self, attrs):
        url = attrs.get("url")
        existing_url = self.context.get("existing_url")
        if url and (not existing_url or url.strip() != existing_url.strip()):
            from common.security import validate_safe_public_url

            validate_safe_public_url(url)
        return attrs


class APICheckResultSerializer(serializers.ModelSerializer):
    """Serializer for APICheckResult model."""

    class Meta:
        model = APICheckResult
        fields = (
            "id",
            "target",
            "status",
            "http_status",
            "response_time_ms",
            "json_valid",
            "schema_valid",
            "schema_failures",
            "headers_valid",
            "response_headers",
            "response_preview",
            "error_message",
            "checked_at",
            "created_at",
        )
        read_only_fields = ("id", "target", "created_at")
