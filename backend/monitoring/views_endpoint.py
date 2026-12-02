"""API views for Endpoint 360 overview and cursor-paginated checks."""

from rest_framework.permissions import IsAuthenticated

from common.responses import error_response, success_response
from common.subscriptions import OperationalAPIView as APIView

from .endpoint_overview import build_endpoint_overview, get_endpoint_checks_cursor
from .models import MonitoringTarget


class EndpointOverviewView(APIView):
    """Single cached Endpoint 360 endpoint.

    GET /api/v1/endpoints/<uuid:target_id>/overview/?range=1h|6h|24h|7d&refresh=1
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, target_id):
        target = (
            MonitoringTarget.objects.select_related("organization", "agent_probe")
            .filter(pk=target_id, organization_id=request.user.organization_id)
            .first()
        )
        if not target:
            return error_response("Sitio no encontrado.", status_code=404)
        range_key = request.query_params.get("range", "24h").strip().lower()
        bypass_cache = request.query_params.get("refresh") in ("1", "true", "yes")
        data = build_endpoint_overview(
            target=target,
            user=request.user,
            range_key=range_key,
            bypass_cache=bypass_cache,
            request=request,
        )
        return success_response(data)


class EndpointChecksCursorView(APIView):
    """Cursor-paginated check history and range-scoped counts.

    GET /api/v1/endpoints/<uuid:target_id>/checks/?range=24h&status=all|ok|slow|fail&cursor=...
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, target_id):
        target = MonitoringTarget.objects.filter(
            pk=target_id, organization_id=request.user.organization_id
        ).first()
        if not target:
            return error_response("Sitio no encontrado.", status_code=404)
        range_key = request.query_params.get("range", "24h").strip().lower()
        status_filter = request.query_params.get("status", "all").strip().lower()
        cursor = request.query_params.get("cursor")
        limit = request.query_params.get("limit")
        data = get_endpoint_checks_cursor(
            target=target,
            range_key=range_key,
            status_filter=status_filter,
            raw_cursor=cursor,
            raw_limit=limit,
        )
        return success_response(data)
