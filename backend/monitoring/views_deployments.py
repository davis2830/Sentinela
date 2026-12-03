"""REST endpoints for Deployment Markers (#8)."""

from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
from rest_framework import status
from rest_framework.exceptions import APIException
from rest_framework.permissions import IsAuthenticated

from common.authorization import AuthorizedAPIView as APIView
from common.permissions import IsAdminOrReadOnly, IsOrganizationMember
from common.responses import error_response, success_response

from .deployments import (
    DeploymentMarkerCreateSerializer,
    DeploymentMarkerSerializer,
    DeploymentService,
)


class DeploymentMarkerListView(APIView):
    """List and ingest deployment markers.

    GET  /api/v1/deployments/?target_type=monitoring&target_id=<uuid>&environment=production&limit=50
    POST /api/v1/deployments/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request):
        org_id = request.user.organization_id
        try:
            limit = int(request.query_params.get("limit", 50))
        except (TypeError, ValueError):
            limit = 50
        markers = DeploymentService.list_markers(
            org_id,
            target_type=request.query_params.get("target_type") or None,
            target_id=request.query_params.get("target_id") or None,
            environment=request.query_params.get("environment") or None,
            since=request.query_params.get("since") or None,
            until=request.query_params.get("until") or None,
            limit=limit,
        )
        return success_response(DeploymentMarkerSerializer(markers, many=True).data)

    def post(self, request):
        org_id = request.user.organization_id
        serializer = DeploymentMarkerCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Datos de despliegue inválidos.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        data = serializer.validated_data
        try:
            marker = DeploymentService.create_marker(
                organization_id=org_id,
                version=data["version"],
                service_name=data.get("service_name", ""),
                target_type=data.get("target_type", ""),
                target_id=data.get("target_id"),
                commit_sha=data.get("commit_sha", ""),
                environment=data.get("environment", "production"),
                author=data.get("author", ""),
                summary=data.get("summary", ""),
                url=data.get("url", ""),
                source=data.get("source", "ci"),
                deployed_at=data.get("deployed_at"),
                actor_user=request.user,
            )
            return success_response(
                DeploymentMarkerSerializer(marker).data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class DeploymentMarkerDetailView(APIView):
    """Delete a deployment marker.

    DELETE /api/v1/deployments/<uuid:deployment_id>/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def delete(self, request, deployment_id):
        org_id = request.user.organization_id
        try:
            DeploymentService.delete_marker(deployment_id, org_id)
            return success_response({"detail": "Marcador de despliegue eliminado."})
        except ObjectDoesNotExist:
            return error_response(
                "Marcador de despliegue no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
