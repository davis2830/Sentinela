from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
from rest_framework.exceptions import APIException
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from common.authorization import AuthorizedAPIView as APIView

from common.responses import error_response, success_response
from common.permissions import IsAdminOrReadOnly, IsOrganizationMember

from .serializers import (
    AddAlertSerializer,
    AddNoteSerializer,
    IncidentAlertSerializer,
    IncidentAssignSerializer,
    IncidentBulkActionSerializer,
    IncidentCreateSerializer,
    IncidentRCASerializer,
    IncidentSerializer,
    IncidentTimelineEventSerializer,
    IncidentUpdateSerializer,
)
from .services import IncidentService


class IncidentStatsView(APIView):
    """Endpoint for retrieving real-time operational incident metrics.

    GET /api/v1/incidents/stats/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request):
        org_id = request.user.organization_id
        try:
            stats_data = IncidentService.get_stats(org_id)
            return success_response(stats_data)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentBulkActionView(APIView):
    """Endpoint for executing atomic bulk actions on incidents.

    POST /api/v1/incidents/bulk-action/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def post(self, request):
        org_id = request.user.organization_id
        serializer = IncidentBulkActionSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Entrada inválida para acción en lote.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        data = serializer.validated_data
        action = data["action"]
        incident_ids = data["incident_ids"]
        actor_name = request.user.get_full_name() or request.user.email

        try:
            res = IncidentService.bulk_action(
                organization_id=org_id,
                action=action,
                incident_ids=incident_ids,
                status=data.get("status"),
                priority=data.get("priority"),
                user_id=data.get("user_id"),
                actor_name=actor_name,
            )
            return success_response(res)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentListView(APIView):
    """Endpoint for listing and creating incidents.

    GET /api/v1/incidents/?status=open&priority=critical
    POST /api/v1/incidents/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request):
        org_id = request.user.organization_id
        status_filter = request.query_params.get("status")
        priority_filter = request.query_params.get("priority")
        incidents = IncidentService.list_incidents(
            org_id, status_filter=status_filter, priority_filter=priority_filter
        )
        serializer = IncidentSerializer(incidents, many=True)
        return success_response(serializer.data)

    def post(self, request):
        org_id = request.user.organization_id
        serializer = IncidentCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Entrada inválida.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        actor_name = request.user.get_full_name() or request.user.email

        try:
            incident = IncidentService.create_incident(
                organization_id=org_id,
                title=serializer.validated_data["title"],
                description=serializer.validated_data.get("description", ""),
                priority=serializer.validated_data.get("priority", "medium"),
                impacted_service=serializer.validated_data.get("impacted_service", ""),
                target_type=serializer.validated_data.get("target_type", ""),
                target_id=serializer.validated_data.get("target_id"),
                assigned_to_id=serializer.validated_data.get("assigned_to"),
                assigned_team_id=serializer.validated_data.get("assigned_team"),
                actor_name=actor_name,
            )
            response_serializer = IncidentSerializer(incident)
            return success_response(
                response_serializer.data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(
                str(exc), status_code=status.HTTP_400_BAD_REQUEST
            )


class IncidentDetailView(APIView):
    """Endpoint for retrieving, updating, and deleting an incident.

    GET /api/v1/incidents/{id}/
    PATCH /api/v1/incidents/{id}/
    DELETE /api/v1/incidents/{id}/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request, incident_id):
        org_id = request.user.organization_id
        try:
            incident = IncidentService.get_incident(incident_id, org_id)
            serializer = IncidentSerializer(incident)
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response(
                "Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND
            )

    def patch(self, request, incident_id):
        org_id = request.user.organization_id
        serializer = IncidentUpdateSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Entrada inválida.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        actor_name = request.user.get_full_name() or request.user.email

        try:
            incident = IncidentService.get_incident(incident_id, org_id)

            if "status" in serializer.validated_data:
                incident = IncidentService.update_status(
                    incident_id, org_id, serializer.validated_data["status"], actor_name=actor_name
                )

            if "priority" in serializer.validated_data:
                incident = IncidentService.update_priority(
                    incident_id, org_id, serializer.validated_data["priority"], actor_name=actor_name
                )

            if "assigned_to" in serializer.validated_data or "assigned_team" in serializer.validated_data:
                user_val = (
                    (serializer.validated_data["assigned_to"] or False)
                    if "assigned_to" in serializer.validated_data
                    else None
                )
                team_val = (
                    (serializer.validated_data["assigned_team"] or False)
                    if "assigned_team" in serializer.validated_data
                    else None
                )
                incident = IncidentService.assign_incident(
                    incident_id,
                    org_id,
                    user_id=user_val,
                    team_id=team_val,
                    actor_name=actor_name,
                )

            fields_to_update = []
            for field in (
                "title",
                "description",
                "impacted_service",
                "target_type",
                "root_cause",
                "resolution_summary",
                "preventive_actions",
            ):
                if field in serializer.validated_data:
                    setattr(incident, field, serializer.validated_data[field])
                    fields_to_update.append(field)

            if fields_to_update:
                incident.save(update_fields=fields_to_update)

            response_serializer = IncidentSerializer(incident)
            return success_response(response_serializer.data)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(
                str(exc), status_code=status.HTTP_400_BAD_REQUEST
            )

    def delete(self, request, incident_id):
        org_id = request.user.organization_id
        try:
            IncidentService.delete_incident(incident_id, org_id)
            return success_response({"detail": "Incidente eliminado."})
        except ObjectDoesNotExist:
            return error_response(
                "Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND
            )


class IncidentRCAView(APIView):
    """Endpoint for updating RCA and post-mortem notes.

    POST /api/v1/incidents/{id}/rca/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def post(self, request, incident_id):
        org_id = request.user.organization_id
        serializer = IncidentRCASerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Datos de RCA inválidos.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        actor_name = request.user.get_full_name() or request.user.email

        org = getattr(request.user, "organization", None)
        if org:
            try:
                from organizations.services import QuotaService, FeatureNotAllowedException
                QuotaService.check_feature_access(org, "rca_postmortem")
            except FeatureNotAllowedException as fe:
                return error_response(
                    str(fe),
                    errors={"code": "FEATURE_NOT_INCLUDED", "feature": fe.feature_name, "plan": fe.plan_tier},
                    status_code=status.HTTP_403_FORBIDDEN,
                )

        try:
            incident = IncidentService.update_rca(
                incident_id=incident_id,
                organization_id=org_id,
                root_cause=serializer.validated_data["root_cause"],
                resolution_summary=serializer.validated_data.get("resolution_summary", ""),
                preventive_actions=serializer.validated_data.get("preventive_actions", ""),
                actor_name=actor_name,
            )
            response_serializer = IncidentSerializer(incident)
            return success_response(response_serializer.data)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentCorrelateView(APIView):
    """Re-run cross-layer root-cause correlation for an incident.

    POST /api/v1/incidents/{id}/correlate/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def post(self, request, incident_id):
        org_id = request.user.organization_id
        try:
            incident = IncidentService.refresh_probable_cause(incident_id, org_id)
            return success_response(IncidentSerializer(incident).data)
        except ObjectDoesNotExist:
            return error_response(
                "Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND
            )


class IncidentPostmortemDraftView(APIView):
    """Generate a structured + Markdown postmortem draft from real incident history.

    GET /api/v1/incidents/{id}/postmortem-draft/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request, incident_id):
        org_id = request.user.organization_id
        org = getattr(request.user, "organization", None)
        if org:
            try:
                from organizations.services import QuotaService, FeatureNotAllowedException

                QuotaService.check_feature_access(org, "rca_postmortem")
            except FeatureNotAllowedException as fe:
                return error_response(
                    str(fe),
                    errors={
                        "code": "FEATURE_NOT_INCLUDED",
                        "feature": fe.feature_name,
                        "plan": fe.plan_tier,
                    },
                    status_code=status.HTTP_403_FORBIDDEN,
                )

        try:
            from .postmortem import build_postmortem_draft

            incident = IncidentService.get_incident(incident_id, org_id)
            return success_response(build_postmortem_draft(incident))
        except ObjectDoesNotExist:
            return error_response(
                "Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND
            )


class IncidentAssignView(APIView):
    """Endpoint for assigning an incident to a user.

    POST /api/v1/incidents/{id}/assign/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def post(self, request, incident_id):
        org_id = request.user.organization_id
        serializer = IncidentAssignSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Datos de asignación inválidos.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        actor_name = request.user.get_full_name() or request.user.email

        try:
            incident = IncidentService.assign_incident(
                incident_id=incident_id,
                organization_id=org_id,
                user_id=serializer.validated_data.get("user_id"),
                team_id=serializer.validated_data.get("team_id"),
                actor_name=actor_name,
            )
            response_serializer = IncidentSerializer(incident)
            return success_response(response_serializer.data)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentTimelineView(APIView):
    """Endpoint for listing timeline events and adding collaborative notes.

    GET /api/v1/incidents/{id}/timeline/
    POST /api/v1/incidents/{id}/timeline/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request, incident_id):
        org_id = request.user.organization_id
        try:
            timeline = IncidentService.get_timeline(incident_id, org_id)
            serializer = IncidentTimelineEventSerializer(timeline, many=True)
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response(
                "Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND
            )

    def post(self, request, incident_id):
        org_id = request.user.organization_id
        serializer = AddNoteSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Entrada inválida.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        actor_name = request.user.get_full_name() or request.user.email

        try:
            event = IncidentService.add_note(
                incident_id, org_id, serializer.validated_data["note"], actor_name=actor_name
            )
            response_serializer = IncidentTimelineEventSerializer(event)
            return success_response(
                response_serializer.data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentAlertsView(APIView):
    """Endpoint for listing and linking alerts to an incident.

    GET /api/v1/incidents/{id}/alerts/
    POST /api/v1/incidents/{id}/alerts/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request, incident_id):
        org_id = request.user.organization_id
        try:
            alerts = IncidentService.get_linked_alerts(incident_id, org_id)
            serializer = IncidentAlertSerializer(alerts, many=True)
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response(
                "Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND
            )

    def post(self, request, incident_id):
        org_id = request.user.organization_id
        serializer = AddAlertSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Entrada inválida.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        actor_name = request.user.get_full_name() or request.user.email

        try:
            incident_alert = IncidentService.add_alert(
                incident_id, serializer.validated_data["alert_id"], actor_name=actor_name, organization_id=org_id
            )
            response_serializer = IncidentAlertSerializer(incident_alert)
            return success_response(
                response_serializer.data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)
