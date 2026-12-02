from rest_framework import serializers
from common.scan_serializers import ScanAvailabilitySerializer, AvailabilityListSerializer

from .models import AgentProbe, MaintenanceWindow, MonitoringCheck, MonitoringTarget


def validate_agent_binding(runner_type, probe_id, request):
    if probe_id and runner_type != "agent":
        raise serializers.ValidationError({"agent_probe": "El agente requiere runner_type=agent."})
    if runner_type == "agent" and request is not None:
        org_id = getattr(getattr(request, "user", None), "organization_id", None)
        if (
            not probe_id
            or not AgentProbe.objects.filter(pk=probe_id, organization_id=org_id, revoked_at__isnull=True).exists()
        ):
            raise serializers.ValidationError({"agent_probe": "Selecciona un agente de tu organización."})


def validate_agent_dns(endpoint):
    import ipaddress
    from urllib.parse import urlsplit

    parsed = urlsplit(endpoint if "://" in endpoint else "//" + endpoint)
    if parsed.port is not None:
        raise serializers.ValidationError(
            {"endpoint": "DNS resuelve un nombre; un puerto no selecciona el servidor DNS."}
        )
    try:
        ipaddress.ip_address(parsed.hostname or "")
    except ValueError:
        return
    raise serializers.ValidationError({"endpoint": "DNS requiere hostname; una IP literal no comprueba resolución."})


class AgentProbeSerializer(serializers.ModelSerializer):
    """Serializer for AgentProbe private satellite runners."""

    version = serializers.SerializerMethodField()

    def get_version(self, obj):
        return obj.version if obj.last_heartbeat else ""

    lifecycle = serializers.SerializerMethodField()

    def get_lifecycle(self, obj):
        return (
            "revoked"
            if obj.revoked_at
            else "pending_connection"
            if not obj.last_heartbeat
            else "connected"
            if obj.is_online
            else "disconnected"
        )

    is_online = serializers.BooleanField(read_only=True)
    assigned_targets_count = serializers.SerializerMethodField()
    active_targets_count = serializers.SerializerMethodField()
    down_targets_count = serializers.SerializerMethodField()
    latest_version = serializers.SerializerMethodField()
    delivery = serializers.SerializerMethodField()
    telemetry = serializers.SerializerMethodField()

    class Meta:
        model = AgentProbe
        fields = (
            "id",
            "name",
            "enabled",
            "status",
            "is_online",
            "last_heartbeat",
            "ip_address",
            "hostname",
            "version",
            "latest_version",
            "os_info",
            "assigned_targets_count",
            "active_targets_count",
            "down_targets_count",
            "delivery",
            "lifecycle",
            "revoked_at",
            "revocation_reason",
            "telemetry",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "status",
            "is_online",
            "last_heartbeat",
            "ip_address",
            "hostname",
            "version",
            "latest_version",
            "os_info",
            "assigned_targets_count",
            "active_targets_count",
            "down_targets_count",
            "revocation_reason",
            "created_at",
            "updated_at",
        )

    def get_assigned_targets_count(self, obj):
        return obj.assigned_count if hasattr(obj, "assigned_count") else obj.assigned_targets.count()

    def get_active_targets_count(self, obj):
        if hasattr(obj, "active_assigned_count"):
            return obj.active_assigned_count
        return obj.assigned_targets.filter(enabled=True).count()

    def get_down_targets_count(self, obj):
        if hasattr(obj, "down_assigned_count"):
            return obj.down_assigned_count
        return obj.assigned_targets.filter(enabled=True, last_status__in=["down", "error"]).count()

    def get_latest_version(self, obj):
        from .probe_installation import VERSION

        return VERSION

    def get_telemetry(self, obj):
        from .probe_telemetry import present_telemetry

        return present_telemetry(obj)

    def get_delivery(self, obj):
        from datetime import timedelta
        from django.db.models import Count, Max, Q
        from django.utils import timezone
        from .models import AgentExecution

        # Only server receipts are authoritative; never infer local queue health.
        summary = (
            {"pending": obj.receipt_pending, "overdue": obj.receipt_overdue, "last_received": obj.receipt_last}
            if hasattr(obj, "receipt_pending")
            else AgentExecution.objects.filter(
                probe_id=obj.pk,
                organization_id=obj.organization_id,
            ).aggregate(
                pending=Count("id", filter=Q(accepted_at__isnull=True)),
                overdue=Count(
                    "id", filter=Q(accepted_at__isnull=True, created_at__lte=timezone.now() - timedelta(minutes=10))
                ),
                last_received=Max("accepted_at"),
            )
        )
        state = (
            "offline"
            if not obj.is_online
            else "overdue"
            if summary["overdue"]
            else "pending"
            if summary["pending"]
            else "received"
            if summary["last_received"]
            else "unknown"
        )
        return {
            "state": state,
            "pending": summary["pending"],
            "overdue": summary["overdue"],
            "last_received_at": serializers.DateTimeField().to_representation(summary["last_received"])
            if summary["last_received"]
            else None,
            "source": "server_execution_ledger",
        }

    def to_representation(self, instance):
        data = super().to_representation(instance)
        from common.scan_serializers import resolve_unified_state

        unified = resolve_unified_state(instance, self.context)
        if unified is not None:
            data["unified_state"] = unified
        return data


class AgentProbeCreateSerializer(serializers.Serializer):
    """Serializer for registering a new AgentProbe."""

    platform = serializers.ChoiceField(choices=["linux", "windows"], default="linux")
    distribution = serializers.ChoiceField(choices=["registry", "local"], default="registry")
    name = serializers.CharField(max_length=150)


def build_heartbeat_url(target: MonitoringTarget, request=None) -> str | None:
    """Return the ingest URL for passive Heartbeat targets, never exposing cloud paths for other types."""
    if getattr(target, "target_type", None) != "heartbeat" or not getattr(target, "heartbeat_token", None):
        return None
    from django.conf import settings

    path = f"/api/v1/heartbeat/{target.heartbeat_token}/"
    base = (getattr(settings, "PUBLIC_APP_URL", "") or "").strip().rstrip("/")
    if base:
        return f"{base}{path}"
    if request is not None:
        return request.build_absolute_uri(path)
    return path


class MonitoringTargetSerializer(ScanAvailabilitySerializer):
    """Serializer for MonitoringTarget model."""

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

                can_edit = "monitoring.update" in effective_permissions(user)
        if not can_edit:
            data["custom_headers"] = {}
        else:
            from api_checks.services import mask_request_headers

            data["custom_headers"] = mask_request_headers(data.get("custom_headers") or {})
        return data

    class Meta:
        list_serializer_class = AvailabilityListSerializer
        model = MonitoringTarget
        fields = (
            "scan_availability",
            "coverage_status",
            "id",
            "organization",
            "name",
            "target_type",
            "endpoint",
            "interval",
            "enabled",
            "http_method",
            "expected_status",
            "custom_headers",
            "request_body",
            "keyword_text",
            "keyword_condition",
            "heartbeat_grace_seconds",
            "last_heartbeat_at",
            "heartbeat_url",
            "max_latency_ms",
            "alert_after_failures",
            "last_checked_at",
            "last_status",
            "last_latency",
            "tags",
            "owner_team",
            "owner_team_name",
            "owner_team_color",
            "runner_type",
            "agent_probe",
            "agent_probe_name",
            "agent_probe_status",
            "agent_probe_online",
            "agent_probe_enabled",
            "linked_ssl_count",
            "linked_ssl_domain",
            "linked_dns_count",
            "recent_checks",
            "uptime_24h",
            "checks_24h",
            "coverage_24h_pct",
            "monitored_minutes_24h",
            "down_since",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "organization",
            "last_checked_at",
            "last_status",
            "last_latency",
            "last_heartbeat_at",
            "heartbeat_url",
            "owner_team_name",
            "owner_team_color",
            "agent_probe_name",
            "agent_probe_status",
            "agent_probe_online",
            "agent_probe_enabled",
            "linked_ssl_count",
            "linked_ssl_domain",
            "linked_dns_count",
            "recent_checks",
            "uptime_24h",
            "checks_24h",
            "coverage_24h_pct",
            "monitored_minutes_24h",
            "down_since",
            "created_at",
            "updated_at",
        )

    heartbeat_url = serializers.SerializerMethodField()

    def get_heartbeat_url(self, obj):
        return build_heartbeat_url(obj, self.context.get("request"))

    recent_checks = serializers.SerializerMethodField()
    uptime_24h = serializers.SerializerMethodField()
    checks_24h = serializers.SerializerMethodField()
    coverage_24h_pct = serializers.SerializerMethodField()
    monitored_minutes_24h = serializers.SerializerMethodField()
    down_since = serializers.SerializerMethodField()
    owner_team_name = serializers.CharField(source="owner_team.name", read_only=True, allow_null=True)
    owner_team_color = serializers.CharField(source="owner_team.color", read_only=True, allow_null=True)
    agent_probe_name = serializers.CharField(source="agent_probe.name", read_only=True, allow_null=True)
    agent_probe_status = serializers.CharField(source="agent_probe.status", read_only=True, allow_null=True)
    agent_probe_online = serializers.BooleanField(source="agent_probe.is_online", read_only=True, allow_null=True)
    agent_probe_enabled = serializers.BooleanField(source="agent_probe.enabled", read_only=True, allow_null=True)
    linked_ssl_count = serializers.SerializerMethodField()
    linked_ssl_domain = serializers.SerializerMethodField()
    linked_dns_count = serializers.SerializerMethodField()

    def _get_coverage(self, obj):
        from monitoring.models import TargetCoverage

        try:
            return obj.coverage
        except TargetCoverage.DoesNotExist:
            return None

    def _get_linked_ssl(self, obj):
        cov = self._get_coverage(obj)
        return getattr(cov, "ssl", None) if cov is not None else None

    def get_linked_ssl_count(self, obj):
        return 1 if self._get_linked_ssl(obj) is not None else 0

    def get_linked_ssl_domain(self, obj):
        ssl_obj = self._get_linked_ssl(obj)
        return ssl_obj.domain if ssl_obj is not None else None

    def get_linked_dns_count(self, obj):
        cov = self._get_coverage(obj)
        if cov is None:
            return 0
        prefetched = getattr(cov, "_prefetched_objects_cache", {}).get("dns")
        if prefetched is not None:
            return len(prefetched)
        return cov.dns.count()

    def _get_24h_counts(self, obj):
        if hasattr(obj, "checks_24h_total") and hasattr(obj, "checks_24h_up"):
            return int(obj.checks_24h_total or 0), int(obj.checks_24h_up or 0)
        cached = getattr(obj, "_cached_24h_counts", None)
        if cached is not None:
            return cached
        from datetime import timedelta
        from django.db.models import Count, Q
        from django.utils import timezone

        since_24h = timezone.now() - timedelta(hours=24)
        agg = obj.checks.filter(checked_at__gte=since_24h).aggregate(
            total=Count("id"),
            up=Count("id", filter=Q(status__in=["up", "slow"])),
        )
        result = (int(agg["total"] or 0), int(agg["up"] or 0))
        obj._cached_24h_counts = result
        return result

    def get_uptime_24h(self, obj):
        total, up = self._get_24h_counts(obj)
        if total <= 0:
            return None
        return round((up / total) * 100, 2)

    def get_checks_24h(self, obj):
        total, _ = self._get_24h_counts(obj)
        return total

    def get_coverage_24h_pct(self, obj):
        total, _ = self._get_24h_counts(obj)
        if total <= 0:
            return 0.0
        interval_sec = max(15, int(obj.interval or 60))
        expected = 86400.0 / interval_sec
        return round(min(100.0, (total / expected) * 100.0), 1)

    def get_monitored_minutes_24h(self, obj):
        total, _ = self._get_24h_counts(obj)
        if total <= 0:
            return 0
        interval_sec = max(15, int(obj.interval or 60))
        return min(1440, max(1, round((total * interval_sec) / 60.0)))

    def get_down_since(self, obj):
        if not obj.enabled or obj.last_status not in ["down", "error"]:
            return None
        last_healthy = obj.checks.filter(status__in=["up", "slow"]).order_by("-checked_at").first()
        if last_healthy:
            first_down = (
                obj.checks.filter(status__in=["down", "error"], checked_at__gt=last_healthy.checked_at)
                .order_by("checked_at")
                .first()
            )
            down_at = first_down.checked_at if first_down else last_healthy.checked_at
        else:
            first_check = obj.checks.order_by("checked_at").first()
            down_at = first_check.checked_at if first_check else obj.created_at
        return down_at.isoformat() if down_at else None

    def get_recent_checks(self, obj):
        from .presentation import check_presentation

        if hasattr(obj, "prefetched_recent_checks"):
            checks = obj.prefetched_recent_checks[:20]
        else:
            checks = obj.checks.order_by("-checked_at")[:20]
        return [
            {
                "status": c.status,
                "latency": c.latency,
                "checked_at": c.checked_at.isoformat(),
                **check_presentation(c),
            }
            for c in reversed(checks)
        ]


class MonitoringTargetCreateSerializer(serializers.Serializer):
    """Serializer for target creation."""

    name = serializers.CharField(max_length=255)
    auto_coverage = serializers.BooleanField(required=False, default=False)
    related_modules = serializers.ListField(
        child=serializers.ChoiceField(choices=["ssl", "dns", "domain", "security", "api"]),
        required=False,
    )
    target_type = serializers.ChoiceField(choices=["http", "https", "tcp", "dns", "api", "ssl", "heartbeat"])
    endpoint = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    interval = serializers.IntegerField(min_value=10, required=False)
    enabled = serializers.BooleanField(default=True)
    http_method = serializers.CharField(max_length=10, required=False, default="GET")
    expected_status = serializers.IntegerField(required=False, default=200)
    custom_headers = serializers.JSONField(required=False, default=dict)
    request_body = serializers.CharField(required=False, default="", allow_blank=True)
    keyword_text = serializers.CharField(max_length=255, required=False, default="", allow_blank=True)
    keyword_condition = serializers.ChoiceField(
        choices=["contains", "not_contains"], required=False, default="contains"
    )
    heartbeat_grace_seconds = serializers.IntegerField(min_value=0, max_value=86400, required=False, default=60)
    max_latency_ms = serializers.IntegerField(min_value=1, required=False, default=2000)
    alert_after_failures = serializers.IntegerField(min_value=1, max_value=10, required=False, default=2)
    tags = serializers.ListField(child=serializers.CharField(), required=False, default=list)
    owner_team = serializers.UUIDField(required=False, allow_null=True)
    runner_type = serializers.ChoiceField(choices=["cloud", "agent"], required=False, default="cloud")
    agent_probe = serializers.UUIDField(required=False, allow_null=True)

    def validate(self, attrs):
        target_type = attrs.get("target_type")
        runner_type = attrs.get("runner_type", "cloud")

        # Keep dedicated modules clean: SSL, API checks, and public DNS live in their own modules
        if target_type == "ssl":
            raise serializers.ValidationError(
                {"target_type": "El monitoreo SSL se gestiona en Certificados SSL (/ssl)."}
            )
        if target_type == "api":
            raise serializers.ValidationError(
                {"target_type": "El monitoreo de APIs se gestiona en Endpoints API (/api-checks)."}
            )
        if target_type == "dns" and runner_type != "agent":
            raise serializers.ValidationError(
                {"target_type": "El monitoreo DNS público se gestiona en Registros DNS (/dns)."}
            )

        if "interval" not in attrs:
            request = self.context.get("request")
            organization = getattr(getattr(request, "user", None), "organization", None)
            attrs["interval"] = organization.get_plan_limits()["min_check_interval_seconds"] if organization else 300

        if target_type == "heartbeat":
            if attrs["interval"] > 604800:
                raise serializers.ValidationError({"interval": "La frecuencia máxima para Heartbeat es 7 días."})
            attrs["runner_type"] = "cloud"
            attrs["agent_probe"] = None
            attrs["related_modules"] = []
            attrs["endpoint"] = "heartbeat://passive"
            attrs["keyword_text"] = ""
            return attrs

        endpoint = (attrs.get("endpoint") or "").strip()
        if not endpoint:
            raise serializers.ValidationError({"endpoint": "Este campo es obligatorio."})
        attrs["endpoint"] = endpoint

        agent_probe = attrs.get("agent_probe")
        allow_private = runner_type == "agent"
        validate_agent_binding(runner_type, agent_probe, self.context.get("request"))

        from common.security import validate_safe_target_endpoint, validate_agent_target_endpoint

        attrs["endpoint"] = (
            validate_agent_target_endpoint(endpoint) if allow_private else validate_safe_target_endpoint(endpoint)
        )
        if allow_private and target_type == "dns":
            validate_agent_dns(attrs["endpoint"])

        from .discovery import coverage

        endpoint = attrs.get("endpoint", endpoint)
        from common.authorization import RELATED_MODULES, effective_permissions, uses_custom_permissions

        actor = getattr(self.context.get("request"), "user", None)
        if actor is not None and uses_custom_permissions(actor) and "related_modules" not in attrs:
            defaults, _, _, _ = coverage(target_type, endpoint, "agent" if allow_private else "cloud")
            permissions = set(effective_permissions(actor))
            attrs["related_modules"] = [
                module
                for module in sorted(defaults)
                if attrs.get("auto_coverage") and RELATED_MODULES[module] + ".create" in permissions
            ]
        requested = attrs.get("related_modules")
        selected, _, _, _ = coverage(target_type, endpoint, "agent" if allow_private else "cloud", requested)
        if requested is not None and set(requested) != selected:
            raise serializers.ValidationError(
                {"related_modules": "Cobertura incompatible con el protocolo, host o ejecución Senti9."}
            )

        return attrs


class MonitoringTargetUpdateSerializer(serializers.Serializer):
    """Serializer for target updates."""

    name = serializers.CharField(max_length=255, required=False)
    target_type = serializers.ChoiceField(
        choices=["http", "https", "tcp", "dns", "api", "ssl", "heartbeat"], required=False
    )
    endpoint = serializers.CharField(max_length=500, required=False, allow_blank=True)
    interval = serializers.IntegerField(min_value=10, required=False)
    enabled = serializers.BooleanField(required=False)
    http_method = serializers.CharField(max_length=10, required=False)
    expected_status = serializers.IntegerField(required=False)
    custom_headers = serializers.JSONField(required=False)
    request_body = serializers.CharField(required=False, allow_blank=True)
    keyword_text = serializers.CharField(max_length=255, required=False, allow_blank=True)
    keyword_condition = serializers.ChoiceField(choices=["contains", "not_contains"], required=False)
    heartbeat_grace_seconds = serializers.IntegerField(min_value=0, max_value=86400, required=False)
    max_latency_ms = serializers.IntegerField(min_value=1, required=False)
    alert_after_failures = serializers.IntegerField(min_value=1, max_value=10, required=False)
    tags = serializers.ListField(child=serializers.CharField(), required=False)
    owner_team = serializers.UUIDField(required=False, allow_null=True)
    runner_type = serializers.ChoiceField(choices=["cloud", "agent"], required=False)
    agent_probe = serializers.UUIDField(required=False, allow_null=True)

    def validate(self, attrs):
        endpoint = attrs.get("endpoint")
        current = self.context.get("target")
        current_type = getattr(current, "target_type", None)
        next_type = attrs.get("target_type", current_type)
        runner_type = attrs.get("runner_type", getattr(current, "runner_type", None))
        agent_probe = attrs.get("agent_probe", getattr(current, "agent_probe_id", None))

        if next_type != current_type:
            if next_type in ("ssl", "api") or (next_type == "dns" and runner_type != "agent"):
                raise serializers.ValidationError(
                    {"target_type": "Este tipo se administra desde su módulo dedicado."}
                )

        if next_type == "heartbeat":
            if runner_type == "agent" or agent_probe:
                raise serializers.ValidationError({"runner_type": "Heartbeat no utiliza agentes Senti9."})
            if "interval" in attrs and attrs["interval"] > 604800:
                raise serializers.ValidationError({"interval": "La frecuencia máxima para Heartbeat es 7 días."})
            attrs["endpoint"] = getattr(current, "endpoint", None) or "heartbeat://passive"
            return attrs

        # Check if target update allows private IPs based on runner or probe
        allow_private = runner_type == "agent"

        # Revalidate the effective destination only when destination, runner, probe, or protocol changed.
        endpoint_changed = bool(endpoint) and (
            current is None or endpoint.strip() != (current.endpoint or "").strip()
        )
        runner_changed = (
            current is None
            or runner_type != getattr(current, "runner_type", None)
            or str(agent_probe or "") != str(getattr(current, "agent_probe_id", "") or "")
            or next_type != current_type
        )
        if endpoint_changed or runner_changed:
            validate_agent_binding(runner_type, agent_probe, self.context.get("request"))
            from common.security import validate_safe_target_endpoint, validate_agent_target_endpoint

            effective = endpoint or getattr(current, "endpoint", None)
            if effective:
                attrs["endpoint"] = (
                    validate_agent_target_endpoint(effective)
                    if allow_private
                    else validate_safe_target_endpoint(effective)
                )
                if allow_private and next_type == "dns":
                    validate_agent_dns(attrs["endpoint"])

        return attrs


class MonitoringCheckSerializer(serializers.ModelSerializer):
    """Serializer for MonitoringCheck model."""

    diagnostic = serializers.SerializerMethodField()
    applied_max_latency_ms = serializers.SerializerMethodField()

    def get_diagnostic(self, obj):
        from .presentation import check_presentation

        return check_presentation(obj)["diagnostic"]

    def get_applied_max_latency_ms(self, obj):
        from .presentation import check_presentation

        return check_presentation(obj)["applied_max_latency_ms"]

    class Meta:
        model = MonitoringCheck
        fields = (
            "id",
            "target",
            "status",
            "latency",
            "checked_at",
            "details",
            "diagnostic",
            "applied_max_latency_ms",
            "created_at",
        )
        read_only_fields = ("id", "target", "created_at")


class MaintenanceWindowSerializer(serializers.ModelSerializer):
    """Serializer for MaintenanceWindow model."""

    class Meta:
        model = MaintenanceWindow
        fields = (
            "id",
            "target",
            "name",
            "start_time",
            "end_time",
            "active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "target", "created_at", "updated_at")

    def validate(self, attrs):
        if self.instance and "target" in self.initial_data:
            if str(self.initial_data["target"]) != str(self.instance.target_id):
                raise serializers.ValidationError({"target": "El objetivo de un mantenimiento no puede cambiarse."})
        return attrs
