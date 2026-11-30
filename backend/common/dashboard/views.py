"""API Views for the unified Dashboard endpoint and real resource acknowledgment."""

from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated

from alerts.models import Alert
from common.responses import error_response, success_response
from common.subscriptions import OperationalAPIView as APIView
from domain.models import DomainInfo
from incidents.models import Incident

from .service import build_dashboard_payload, invalidate_dashboard_cache


class DashboardView(APIView):
    """Single cached dashboard endpoint.

    GET /api/v1/dashboard/?range=1h|6h|24h|7d&module=<optional>&refresh=1
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        org_id = request.user.organization_id
        range_key = request.query_params.get("range", "6h").strip().lower()
        module_filter = request.query_params.get("module", "").strip().lower() or None
        bypass_cache = request.query_params.get("refresh") in ("1", "true", "yes")
        data = build_dashboard_payload(
            organization_id=org_id,
            range_key=range_key,
            module_filter=module_filter,
            bypass_cache=bypass_cache,
        )
        return success_response(data)


class DashboardAcknowledgeView(APIView):
    """Acknowledge an active alert, open incident, or domain change directly from the dashboard row.

    POST /api/v1/dashboard/acknowledge/
    Body: { "module": "...", "resource_id": "...", "alert_id": "...", "incident_id": "..." }
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        org_id = request.user.organization_id
        module = (request.data.get("module") or "").strip().lower()
        resource_id = request.data.get("resource_id")
        alert_id = request.data.get("alert_id")
        incident_id = request.data.get("incident_id")
        actor_name = (
            getattr(request.user, "full_name", "")
            or getattr(request.user, "email", "")
            or "operador"
        )
        now = timezone.now()
        updated_any = False

        if alert_id:
            updated = Alert.objects.filter(
                id=alert_id,
                organization_id=org_id,
                status=Alert.Status.ACTIVE,
            ).update(status=Alert.Status.ACKNOWLEDGED)
            updated_any = updated_any or bool(updated)

        if incident_id:
            inc = Incident.objects.filter(id=incident_id, organization_id=org_id).first()
            if inc and inc.acknowledged_at is None:
                inc.acknowledged_at = now
                if not inc.assigned_to_name:
                    inc.assigned_to_name = actor_name[:255]
                inc.save(update_fields=["acknowledged_at", "assigned_to_name", "updated_at"])
                updated_any = True

        if module == "domain" and resource_id:
            updated = DomainInfo.objects.filter(
                id=resource_id, organization_id=org_id
            ).update(changes_acknowledged_at=now)
            updated_any = updated_any or bool(updated)

        # Fallback: acknowledge any active alert matching (target_type, resource_id)
        if not updated_any and resource_id:
            type_map = {
                "uptime": "monitoring",
                "api": "api_check",
                "ssl": "ssl",
                "dns": "dns",
                "domain": "domain",
                "security": "security_headers",
                "guardian": "agent_probe",
            }
            mapped = type_map.get(module)
            if mapped:
                updated = Alert.objects.filter(
                    organization_id=org_id,
                    target_type=mapped,
                    target_id=resource_id,
                    status=Alert.Status.ACTIVE,
                ).update(status=Alert.Status.ACKNOWLEDGED)
                updated_any = updated_any or bool(updated)

        if not updated_any:
            return error_response(
                "Este recurso no tiene una alerta activa ni un incidente abierto para reconocer. Puedes abrir un incidente manual.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        invalidate_dashboard_cache(org_id)
        if resource_id:
            from monitoring.endpoint_overview import invalidate_endpoint_overview_cache

            invalidate_endpoint_overview_cache(org_id, resource_id)
        return success_response({"acknowledged": True, "acknowledged_by": actor_name})
