from rest_framework import serializers
from common.scan_serializers import ScanAvailabilitySerializer, AvailabilityListSerializer

from .models import SecurityHeaderResult, SecurityHeaderTarget


class SecurityHeaderTargetSerializer(ScanAvailabilitySerializer):
    """Serializer for SecurityHeaderTarget model with prefetched scan telemetry and alert context."""

    last_error_message = serializers.SerializerMethodField()
    headers_found_count = serializers.SerializerMethodField()
    headers_missing_count = serializers.SerializerMethodField()
    header_statuses = serializers.SerializerMethodField()
    linked_monitoring_target = serializers.SerializerMethodField()
    check_interval_seconds = serializers.SerializerMethodField()
    score_target = serializers.SerializerMethodField()
    recent_results = serializers.SerializerMethodField()
    alert_summary = serializers.SerializerMethodField()

    def _get_results_desc(self, instance: SecurityHeaderTarget) -> list[SecurityHeaderResult]:
        cached = getattr(instance, "_cached_header_results_desc", None)
        if cached is not None:
            return cached
        if hasattr(instance, "prefetched_recent_results"):
            rows = list(instance.prefetched_recent_results)[:12]
        else:
            rows = list(instance.results.order_by("-checked_at")[:12])
        instance._cached_header_results_desc = rows
        return rows

    def get_last_error_message(self, instance: SecurityHeaderTarget):
        rows = self._get_results_desc(instance)
        if not rows:
            return None
        msg = (rows[0].error_message or "").strip()
        return msg or None

    def get_headers_found_count(self, instance: SecurityHeaderTarget):
        rows = self._get_results_desc(instance)
        if not rows or rows[0].error_message:
            return None
        found = rows[0].headers_found
        return len(found) if isinstance(found, (dict, list)) else 0

    def get_headers_missing_count(self, instance: SecurityHeaderTarget):
        rows = self._get_results_desc(instance)
        if not rows or rows[0].error_message:
            return None
        missing = rows[0].headers_missing
        return len(missing) if isinstance(missing, (dict, list)) else 0

    def get_header_statuses(self, instance: SecurityHeaderTarget):
        """Return exact per-header directive status from the latest scan so list and drawer never diverge."""
        rows = self._get_results_desc(instance)
        if not rows or rows[0].error_message:
            return {}
        analysis = rows[0].directives_analysis
        if not isinstance(analysis, dict):
            return {}
        return {
            key: str(val.get("status", "missing"))
            for key, val in analysis.items()
            if isinstance(val, dict)
        }

    def get_linked_monitoring_target(self, instance: SecurityHeaderTarget):
        """Return linked Uptime MonitoringTarget when one covers this security header target."""
        coverages = getattr(instance, "prefetched_coverages", None)
        if coverages is None:
            from monitoring.models import TargetCoverage

            cov = (
                TargetCoverage.objects.filter(
                    security_id=instance.id,
                    target__organization_id=instance.organization_id,
                )
                .select_related("target")
                .only("id", "target__id", "target__name", "target__organization_id")
                .first()
            )
            coverages = [cov] if cov else []
        for cov in coverages:
            if cov and cov.target and cov.target.organization_id == instance.organization_id:
                return {"id": str(cov.target.id), "name": cov.target.name}
        return None

    def get_check_interval_seconds(self, instance: SecurityHeaderTarget) -> int:
        from django.conf import settings

        schedule = getattr(settings, "CELERY_BEAT_SCHEDULE", {})
        for entry in schedule.values():
            if entry.get("task") == "security_headers.scan_all":
                val = entry.get("schedule")
                if isinstance(val, (int, float)) and val > 0:
                    return int(val)
        return 21600

    def get_score_target(self, instance: SecurityHeaderTarget) -> int:
        from .services import SCORE_HEALTHY_THRESHOLD

        return SCORE_HEALTHY_THRESHOLD

    def get_recent_results(self, instance: SecurityHeaderTarget):
        rows = self._get_results_desc(instance)[:12]
        return [
            {
                "id": str(r.id),
                "score": r.score,
                "grade": r.grade,
                "response_time_ms": r.response_time_ms,
                "error_message": (r.error_message or "").strip() or None,
                "leaks_count": len(r.info_leaks) if isinstance(r.info_leaks, dict) else 0,
                "checked_at": r.checked_at.isoformat() if r.checked_at else None,
            }
            for r in reversed(rows)
        ]

    def get_alert_summary(self, instance: SecurityHeaderTarget):
        from alerts.models import AlertRule
        from common.alert_summary import get_target_alert_summary

        return get_target_alert_summary(instance, AlertRule.TargetType.SECURITY_HEADERS, self.context)

    class Meta:
        list_serializer_class = AvailabilityListSerializer
        model = SecurityHeaderTarget
        fields = (
            "scan_availability",
            "id",
            "organization",
            "name",
            "url",
            "enabled",
            "last_checked_at",
            "last_score",
            "last_grade",
            "last_response_time_ms",
            "has_hsts",
            "has_csp",
            "has_xfo",
            "info_leak_detected",
            "server_header",
            "powered_by_header",
            "last_error_message",
            "headers_found_count",
            "headers_missing_count",
            "header_statuses",
            "linked_monitoring_target",
            "check_interval_seconds",
            "score_target",
            "recent_results",
            "alert_summary",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "organization",
            "last_checked_at",
            "last_score",
            "last_grade",
            "last_response_time_ms",
            "has_hsts",
            "has_csp",
            "has_xfo",
            "info_leak_detected",
            "server_header",
            "powered_by_header",
            "last_error_message",
            "headers_found_count",
            "headers_missing_count",
            "header_statuses",
            "linked_monitoring_target",
            "check_interval_seconds",
            "score_target",
            "recent_results",
            "alert_summary",
            "created_at",
            "updated_at",
        )


class SecurityHeaderTargetCreateSerializer(serializers.Serializer):
    """Serializer for target creation."""

    name = serializers.CharField(max_length=255)
    url = serializers.CharField(max_length=500)
    enabled = serializers.BooleanField(default=True)

    def validate(self, attrs):
        url = attrs.get("url")
        if url:
            from common.security import validate_safe_public_url

            validate_safe_public_url(url)
        return attrs


class SecurityHeaderTargetUpdateSerializer(serializers.Serializer):
    """Serializer for target updates; revalidates SSRF whenever URL changes."""

    name = serializers.CharField(max_length=255, required=False)
    url = serializers.CharField(max_length=500, required=False)
    enabled = serializers.BooleanField(required=False)

    def validate(self, attrs):
        url = attrs.get("url")
        existing_url = self.context.get("existing_url")
        if url and (not existing_url or url.strip() != existing_url.strip()):
            from common.security import validate_safe_public_url

            validate_safe_public_url(url)
        return attrs


class SecurityHeaderResultSerializer(serializers.ModelSerializer):
    """Serializer for SecurityHeaderResult model."""

    class Meta:
        model = SecurityHeaderResult
        fields = (
            "id",
            "target",
            "score",
            "grade",
            "response_time_ms",
            "headers_found",
            "headers_missing",
            "directives_analysis",
            "info_leaks",
            "raw_headers",
            "error_message",
            "checked_at",
            "created_at",
        )
        read_only_fields = ("id", "target", "created_at")
