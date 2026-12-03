"""Service layer for deployment markers (#8 Deploy Markers)."""

from __future__ import annotations

from datetime import datetime
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers

from common.tenant_references import require_target
from .models import DeploymentMarker, MonitoringTarget


ALLOWED_DEPLOY_TARGET_TYPES = {"", "monitoring", "api_check"}


class DeploymentMarkerSerializer(serializers.ModelSerializer):
    """Read serializer for DeploymentMarker."""

    class Meta:
        model = DeploymentMarker
        fields = (
            "id",
            "organization",
            "target_type",
            "target_id",
            "service_name",
            "version",
            "commit_sha",
            "environment",
            "author",
            "summary",
            "url",
            "source",
            "deployed_at",
            "created_at",
        )
        read_only_fields = ("id", "organization", "created_at")


class DeploymentMarkerCreateSerializer(serializers.Serializer):
    """Write serializer for ingesting deployment markers via JWT or APIToken."""

    version = serializers.CharField(max_length=120)
    service_name = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    target_type = serializers.ChoiceField(
        choices=["", "monitoring", "api_check"],
        required=False,
        allow_blank=True,
        default="",
    )
    target_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    commit_sha = serializers.CharField(max_length=64, required=False, allow_blank=True, default="")
    environment = serializers.CharField(max_length=40, required=False, allow_blank=True, default="production")
    author = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    summary = serializers.CharField(max_length=2000, required=False, allow_blank=True, default="")
    url = serializers.URLField(max_length=1000, required=False, allow_blank=True, default="")
    source = serializers.ChoiceField(
        choices=DeploymentMarker.Source.choices,
        required=False,
        default=DeploymentMarker.Source.CI,
    )
    deployed_at = serializers.DateTimeField(required=False, allow_null=True, default=None)

    def validate(self, attrs):
        target_type = (attrs.get("target_type") or "").strip()
        target_id = attrs.get("target_id")
        if target_id and not target_type:
            attrs["target_type"] = "monitoring"
        if target_type and not target_id:
            raise serializers.ValidationError(
                {"target_id": "Debes indicar target_id cuando especificas target_type."}
            )
        env = (attrs.get("environment") or "").strip() or "production"
        attrs["environment"] = env[:40]
        attrs["version"] = attrs["version"].strip()
        if not attrs["version"]:
            raise serializers.ValidationError({"version": "La versión o release es obligatoria."})
        return attrs


def _resolve_target_name(organization_id, target_type: str, target_id) -> str:
    if not target_id:
        return ""
    if target_type == "monitoring":
        return (
            MonitoringTarget.objects.filter(id=target_id, organization_id=organization_id)
            .values_list("name", flat=True)
            .first()
            or ""
        )
    if target_type == "api_check":
        from api_checks.models import APICheckTarget

        return (
            APICheckTarget.objects.filter(id=target_id, organization_id=organization_id)
            .values_list("name", flat=True)
            .first()
            or ""
        )
    return ""


def _parse_iso_dt(value: str | datetime | None) -> datetime | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return value if timezone.is_aware(value) else timezone.make_aware(value)
    parsed = parse_datetime(str(value).strip())
    if parsed is None:
        return None
    return parsed if timezone.is_aware(parsed) else timezone.make_aware(parsed)


class DeploymentService:
    """Business logic for DeploymentMarker CRUD and overview cache invalidation."""

    @staticmethod
    def list_markers(
        organization_id,
        *,
        target_type: str | None = None,
        target_id=None,
        environment: str | None = None,
        since=None,
        until=None,
        limit: int = 50,
    ):
        qs = DeploymentMarker.objects.filter(organization_id=organization_id)
        if target_type:
            qs = qs.filter(target_type=target_type)
        if target_id:
            qs = qs.filter(target_id=target_id)
        if environment:
            qs = qs.filter(environment__iexact=environment.strip())
        since_dt = _parse_iso_dt(since)
        until_dt = _parse_iso_dt(until)
        if since_dt is not None:
            qs = qs.filter(deployed_at__gte=since_dt)
        if until_dt is not None:
            qs = qs.filter(deployed_at__lte=until_dt)
        capped = max(1, min(int(limit or 50), 200))
        return qs.order_by("-deployed_at")[:capped]

    @staticmethod
    @transaction.atomic
    def create_marker(
        organization_id,
        *,
        version: str,
        service_name: str = "",
        target_type: str = "",
        target_id=None,
        commit_sha: str = "",
        environment: str = "production",
        author: str = "",
        summary: str = "",
        url: str = "",
        source: str = DeploymentMarker.Source.CI,
        deployed_at=None,
        actor_user=None,
    ) -> DeploymentMarker:
        target_type = (target_type or "").strip()
        if target_type not in ALLOWED_DEPLOY_TARGET_TYPES:
            raise ValueError("Tipo de recurso no soportado para marcador de despliegue.")
        if target_id is not None:
            require_target(organization_id, target_type or "monitoring", target_id)

        resolved_service = (service_name or "").strip()
        if not resolved_service and target_id is not None:
            resolved_service = _resolve_target_name(organization_id, target_type, target_id)

        resolved_author = (author or "").strip()
        if not resolved_author and actor_user is not None:
            resolved_author = actor_user.get_full_name() or actor_user.email

        marker = DeploymentMarker.objects.create(
            organization_id=organization_id,
            target_type=target_type,
            target_id=target_id,
            service_name=resolved_service,
            version=version.strip(),
            commit_sha=(commit_sha or "").strip()[:64],
            environment=(environment or "production").strip()[:40],
            author=resolved_author[:150],
            summary=(summary or "").strip(),
            url=(url or "").strip(),
            source=source or DeploymentMarker.Source.CI,
            deployed_at=deployed_at or timezone.now(),
        )

        # Invalidate cached endpoint overview(s) so the marker shows up immediately
        from .endpoint_overview import invalidate_endpoint_overview_cache

        if target_type == "monitoring" and target_id is not None:
            invalidate_endpoint_overview_cache(organization_id, target_id)
        elif target_id is None:
            for tid in MonitoringTarget.objects.filter(organization_id=organization_id).values_list("id", flat=True)[:200]:
                invalidate_endpoint_overview_cache(organization_id, tid)

        from audit.services import AuditService

        AuditService.log(
            action="create",
            module="monitoring",
            organization_id=organization_id,
            user_id=getattr(actor_user, "id", None),
            user_email=getattr(actor_user, "email", ""),
            description=f"Despliegue registrado: {marker.version} ({marker.environment}) en {marker.service_name or 'organización'}.",
        )
        return marker

    @staticmethod
    @transaction.atomic
    def delete_marker(marker_id, organization_id) -> None:
        marker = DeploymentMarker.objects.get(id=marker_id, organization_id=organization_id)
        t_type, t_id = marker.target_type, marker.target_id
        marker.delete()
        from .endpoint_overview import invalidate_endpoint_overview_cache

        if t_type == "monitoring" and t_id is not None:
            invalidate_endpoint_overview_cache(organization_id, t_id)
