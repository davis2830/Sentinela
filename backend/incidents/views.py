from datetime import datetime, time, timezone as dt_timezone
from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
from django.http import HttpResponse
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework.exceptions import APIException
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from common.authorization import AuthorizedAPIView as APIView

from common.responses import error_response, success_response
from common.permissions import IsAdminOrReadOnly, IsOrganizationMember

from .serializers import (
    AddAlertSerializer,
    AddNoteSerializer,
    AddResponderSerializer,
    IncidentAlertSerializer,
    IncidentAssignSerializer,
    IncidentAttachmentSerializer,
    IncidentBulkActionSerializer,
    IncidentCreateSerializer,
    IncidentDetailSerializer,
    IncidentRCASerializer,
    IncidentResponderSerializer,
    IncidentSLAPolicyUpdateSerializer,
    IncidentSerializer,
    IncidentTimelineEventSerializer,
    IncidentUpdateSerializer,
    UpdateResponderRoleSerializer,
)
from .services import IncidentService


def _parse_utc_param(raw: str | None, *, end_of_day: bool = False):
    """Parse an ISO-8601 date or datetime query parameter into a UTC-aware datetime."""
    if not raw:
        return None
    text = str(raw).strip()
    if not text:
        return None
    dt = parse_datetime(text)
    if dt is not None:
        if timezone.is_naive(dt):
            return dt.replace(tzinfo=dt_timezone.utc)
        return dt.astimezone(dt_timezone.utc)
    d = parse_date(text)
    if d is not None:
        bound = time(23, 59, 59, 999999) if end_of_day else time(0, 0, 0)
        return datetime.combine(d, bound, tzinfo=dt_timezone.utc)
    raise ValueError(f"Fecha inválida: '{text}'. Usa formato ISO-8601 (YYYY-MM-DD o YYYY-MM-DDTHH:MM:SSZ).")


class IncidentStatsView(APIView):
    """Endpoint for retrieving real-time operational incident metrics.

    GET /api/v1/incidents/stats/?from=&to=
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request):
        org_id = request.user.organization_id
        try:
            date_from = _parse_utc_param(request.query_params.get("from"))
            date_to = _parse_utc_param(request.query_params.get("to"), end_of_day=True)
            stats_data = IncidentService.get_stats(org_id, date_from=date_from, date_to=date_to)
            return success_response(stats_data)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentAnalyticsView(APIView):
    """Structured analytics endpoint for BI, automation and SLA/team reporting.

    GET /api/v1/incidents/analytics/?from=YYYY-MM-DD&to=YYYY-MM-DD
    Supports JWT and Sentinel API tokens (snt_...). Bounded to max 90 days and plan retention.
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request):
        org = getattr(request.user, "organization", None)
        if not org:
            return error_response("Organización no encontrada.", status_code=status.HTTP_400_BAD_REQUEST)
        try:
            from .analytics import build_incident_analytics

            date_from = _parse_utc_param(request.query_params.get("from"))
            date_to = _parse_utc_param(request.query_params.get("to"), end_of_day=True)
            data = build_incident_analytics(org, date_from=date_from, date_to=date_to)
            return success_response(data)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentSLAPolicyView(APIView):
    """Read or update organization incident SLA targets per priority (P1..P4).

    GET /api/v1/incidents/sla-policy/ (all plans)
    PUT /api/v1/incidents/sla-policy/ (Pro+ via sla_reports feature gate)
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request):
        org = getattr(request.user, "organization", None)
        org_id = request.user.organization_id
        can_edit_policy = True
        plan_tier = getattr(org, "plan_tier", "free") if org else "free"
        if org is not None:
            limits = org.get_plan_limits()
            can_edit_policy = bool(limits.get("sla_reports", False))
        rules = IncidentService.get_sla_policy(org_id)
        return success_response(
            {
                "rules": rules,
                "can_edit_policy": can_edit_policy,
                "plan_tier": plan_tier,
            }
        )

    def put(self, request):
        org = getattr(request.user, "organization", None)
        org_id = request.user.organization_id
        if org is not None:
            try:
                from organizations.services import FeatureNotAllowedException, QuotaService

                QuotaService.check_feature_access(org, "sla_reports")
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

        serializer = IncidentSLAPolicyUpdateSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Política SLA inválida.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        rules = IncidentService.update_sla_policy(org_id, serializer.validated_data["rules"])
        return success_response(
            {
                "rules": rules,
                "can_edit_policy": True,
                "plan_tier": getattr(org, "plan_tier", "pro") if org else "pro",
            }
        )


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
        sla_status_filter = request.query_params.get("sla_status")
        target_type_filter = request.query_params.get("target_type")
        assigned_to_param = request.query_params.get("assigned_to")
        if assigned_to_param == "me":
            assigned_to_param = request.user.id

        try:
            date_from = _parse_utc_param(request.query_params.get("from"))
            date_to = _parse_utc_param(request.query_params.get("to"), end_of_day=True)
        except ValueError as exc:
            return error_response(str(exc), status_code=status.HTTP_400_BAD_REQUEST)

        incidents = list(
            IncidentService.list_incidents(
                org_id,
                status_filter=status_filter,
                priority_filter=priority_filter,
                target_type=target_type_filter,
                assigned_to=assigned_to_param,
                date_from=date_from,
                date_to=date_to,
            )
        )
        from .sla import evaluate_incident_sla, preload_maintenance_windows

        now = timezone.now()
        min_opened = min((i.opened_at for i in incidents if i.opened_at), default=None)
        windows = preload_maintenance_windows(org_id, min_start=min_opened) if incidents else []

        if sla_status_filter and sla_status_filter != "all":
            incidents = [
                inc
                for inc in incidents
                if evaluate_incident_sla(inc, now=now, maintenance_windows=windows)["overall_status"]
                == sla_status_filter
            ]

        serializer = IncidentSerializer(
            incidents,
            many=True,
            context={"maintenance_windows": windows, "now": now},
        )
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
                actor=request.user,
            )
            response_serializer = IncidentDetailSerializer(incident)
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
            serializer = IncidentDetailSerializer(incident)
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
                    incident_id,
                    org_id,
                    serializer.validated_data["status"],
                    actor_name=actor_name,
                    actor=request.user,
                    resolution_summary=serializer.validated_data.get("resolution_summary"),
                )

            if "priority" in serializer.validated_data:
                incident = IncidentService.update_priority(
                    incident_id,
                    org_id,
                    serializer.validated_data["priority"],
                    actor_name=actor_name,
                    actor=request.user,
                )

            if "assigned_to" in serializer.validated_data or "assigned_team" in serializer.validated_data:
                has_user = "assigned_to" in serializer.validated_data
                has_team = "assigned_team" in serializer.validated_data
                user_val = serializer.validated_data.get("assigned_to") if has_user else None
                team_val = serializer.validated_data.get("assigned_team") if has_team else None
                incident = IncidentService.assign_incident(
                    incident_id,
                    org_id,
                    user_id=user_val,
                    team_id=team_val,
                    actor_name=actor_name,
                    clear_user=has_user and user_val is None,
                    clear_team=has_team and team_val is None,
                    actor=request.user,
                )

            if "target_type" in serializer.validated_data or "target_id" in serializer.validated_data:
                from common.tenant_references import require_target

                next_target_type = serializer.validated_data.get("target_type", incident.target_type)
                next_target_id = (
                    serializer.validated_data["target_id"]
                    if "target_id" in serializer.validated_data
                    else incident.target_id
                )
                require_target(org_id, next_target_type, next_target_id)

            fields_to_update = []
            for field in (
                "title",
                "description",
                "impacted_service",
                "target_type",
                "target_id",
                "root_cause",
                "resolution_summary",
                "preventive_actions",
            ):
                if field in serializer.validated_data:
                    setattr(incident, field, serializer.validated_data[field])
                    fields_to_update.append(field)

            if fields_to_update:
                fields_to_update.append("updated_at")
                incident.save(update_fields=fields_to_update)
                IncidentService.invalidate_stats_cache(org_id)

            incident = IncidentService.get_incident(incident_id, org_id)
            response_serializer = IncidentDetailSerializer(incident)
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
                actor=request.user,
            )
            response_serializer = IncidentDetailSerializer(incident)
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
            has_user = "user_id" in request.data
            has_team = "team_id" in request.data
            user_val = serializer.validated_data.get("user_id") if has_user else None
            team_val = serializer.validated_data.get("team_id") if has_team else None
            incident = IncidentService.assign_incident(
                incident_id=incident_id,
                organization_id=org_id,
                user_id=user_val,
                team_id=team_val,
                actor_name=actor_name,
                clear_user=has_user and user_val is None,
                clear_team=has_team and team_val is None,
                actor=request.user,
            )
            response_serializer = IncidentDetailSerializer(incident)
            return success_response(response_serializer.data)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentTimelineView(APIView):
    """Endpoint for listing timeline events and adding collaborative notes (with optional images).

    GET /api/v1/incidents/{id}/timeline/
    POST /api/v1/incidents/{id}/timeline/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)
    parser_classes = (JSONParser, MultiPartParser, FormParser)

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
        images = request.FILES.getlist("images")
        raw_note = request.data.get("note", "")
        serializer = AddNoteSerializer(data={"note": raw_note})
        if not serializer.is_valid():
            return error_response(
                "Entrada inválida.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        actor_name = request.user.get_full_name() or request.user.email

        try:
            event = IncidentService.add_note(
                incident_id,
                org_id,
                serializer.validated_data.get("note", ""),
                actor_name=actor_name,
                actor=request.user,
                images=images,
            )
            response_serializer = IncidentTimelineEventSerializer(event)
            return success_response(
                response_serializer.data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentAttachmentsView(APIView):
    """List or upload visual evidence images for an incident (timeline or RCA/postmortem).

    GET /api/v1/incidents/{id}/attachments/?scope=timeline|rca
    POST /api/v1/incidents/{id}/attachments/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)
    parser_classes = (MultiPartParser, FormParser)

    def get(self, request, incident_id):
        org_id = request.user.organization_id
        scope = request.query_params.get("scope")
        try:
            items = IncidentService.list_attachments(incident_id, org_id, scope=scope)
            serializer = IncidentAttachmentSerializer(items, many=True)
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response(
                "Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND
            )

    def post(self, request, incident_id):
        org_id = request.user.organization_id
        uploaded = request.FILES.get("file") or request.FILES.get("image")
        scope = (request.data.get("scope") or "rca").strip().lower()
        caption = request.data.get("caption") or ""
        timeline_event_id = request.data.get("timeline_event_id") or None

        try:
            attachment = IncidentService.add_attachment(
                incident_id,
                org_id,
                uploaded,
                scope=scope,
                caption=caption,
                timeline_event_id=timeline_event_id,
                actor=request.user,
            )
            serializer = IncidentAttachmentSerializer(attachment)
            return success_response(serializer.data, status_code=status.HTTP_201_CREATED)
        except ObjectDoesNotExist:
            return error_response(
                "Incidente o evento no encontrado.", status_code=status.HTTP_404_NOT_FOUND
            )
        except (ValueError, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentAttachmentDetailView(APIView):
    """Delete an attached image from an incident.

    DELETE /api/v1/incidents/{id}/attachments/{attachment_id}/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def delete(self, request, incident_id, attachment_id):
        org_id = request.user.organization_id
        try:
            IncidentService.delete_attachment(incident_id, org_id, attachment_id)
            return success_response({"deleted": True})
        except ObjectDoesNotExist:
            return error_response(
                "Adjunto no encontrado.", status_code=status.HTTP_404_NOT_FOUND
            )


class IncidentAttachmentFileView(APIView):
    """Stream an attached incident image strictly to authenticated members of the same tenant.

    GET /api/v1/incidents/{id}/attachments/{attachment_id}/file/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember)

    def get(self, request, incident_id, attachment_id):
        from .models import IncidentAttachment

        org_id = request.user.organization_id
        try:
            att = IncidentAttachment.objects.get(
                id=attachment_id,
                incident_id=incident_id,
                organization_id=org_id,
            )
            if not att.file:
                return error_response(
                    "Archivo no disponible.", status_code=status.HTTP_404_NOT_FOUND
                )
            with att.file.open("rb") as fh:
                payload = fh.read()
        except (ObjectDoesNotExist, FileNotFoundError, OSError):
            return error_response(
                "Archivo no encontrado.", status_code=status.HTTP_404_NOT_FOUND
            )

        response = HttpResponse(payload, content_type=att.content_type or "application/octet-stream")
        safe_name = (att.original_filename or "evidencia.png").replace('"', "").replace("\r", "").replace("\n", "")
        response["Content-Disposition"] = f'inline; filename="{safe_name}"'
        response["Content-Length"] = str(len(payload))
        response["X-Content-Type-Options"] = "nosniff"
        response["Cache-Control"] = "private, max-age=3600"
        return response


class IncidentAlertsView(APIView):
    """Endpoint for listing and linking alerts to an incident.

    GET /api/v1/incidents/{id}/alerts/
    POST /api/v1/incidents/{id}/alerts/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request, incident_id):
        org_id = request.user.organization_id
        try:
            linked = list(IncidentService.get_linked_alerts(incident_id, org_id))
            from alerts.models import Alert

            alert_ids = [item.alert_id for item in linked]
            alerts_by_id = (
                Alert.objects.select_related("rule")
                .filter(organization_id=org_id, id__in=alert_ids)
                .in_bulk()
                if alert_ids
                else {}
            )
            serializer = IncidentAlertSerializer(
                linked, many=True, context={"alerts_by_id": alerts_by_id}
            )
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
                incident_id,
                serializer.validated_data["alert_id"],
                actor_name=actor_name,
                organization_id=org_id,
                actor=request.user,
            )
            response_serializer = IncidentAlertSerializer(incident_alert)
            return success_response(
                response_serializer.data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentAcknowledgeView(APIView):
    """Explicitly acknowledge an incident (race-safe MTTA & individual responder tracking).

    POST /api/v1/incidents/{id}/acknowledge/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def post(self, request, incident_id):
        org_id = request.user.organization_id
        try:
            incident = IncidentService.acknowledge_incident(incident_id, org_id, actor=request.user)
            return success_response(IncidentDetailSerializer(incident).data)
        except ObjectDoesNotExist:
            return error_response("Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND)
        except (ValueError, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentRespondersView(APIView):
    """List or add people assigned to an incident.

    GET /api/v1/incidents/{id}/responders/
    POST /api/v1/incidents/{id}/responders/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def get(self, request, incident_id):
        org_id = request.user.organization_id
        try:
            incident = IncidentService.get_incident(incident_id, org_id)
            return success_response(
                {
                    "responders": IncidentResponderSerializer(incident.responders.all(), many=True).data,
                    "people_activity": IncidentService.get_people_activity(incident),
                }
            )
        except ObjectDoesNotExist:
            return error_response("Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND)

    def post(self, request, incident_id):
        org_id = request.user.organization_id
        serializer = AddResponderSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Datos de integrante inválidos.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        try:
            incident = IncidentService.add_responder(
                incident_id=incident_id,
                organization_id=org_id,
                user_id=serializer.validated_data["user_id"],
                role=serializer.validated_data.get("role", "responder"),
                actor=request.user,
            )
            return success_response(IncidentDetailSerializer(incident).data, status_code=status.HTTP_201_CREATED)
        except ObjectDoesNotExist:
            return error_response("Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND)
        except (ValueError, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class IncidentResponderDetailView(APIView):
    """Update role or remove a responder from an incident.

    PATCH /api/v1/incidents/{id}/responders/{user_id}/
    DELETE /api/v1/incidents/{id}/responders/{user_id}/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    def patch(self, request, incident_id, user_id):
        org_id = request.user.organization_id
        serializer = UpdateResponderRoleSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Rol inválido.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        try:
            incident = IncidentService.add_responder(
                incident_id=incident_id,
                organization_id=org_id,
                user_id=user_id,
                role=serializer.validated_data["role"],
                actor=request.user,
            )
            return success_response(IncidentDetailSerializer(incident).data)
        except ObjectDoesNotExist:
            return error_response("Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND)
        except (ValueError, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, incident_id, user_id):
        org_id = request.user.organization_id
        try:
            incident = IncidentService.remove_responder(
                incident_id=incident_id,
                organization_id=org_id,
                user_id=user_id,
                actor=request.user,
            )
            return success_response(IncidentDetailSerializer(incident).data)
        except ObjectDoesNotExist:
            return error_response("Incidente no encontrado.", status_code=status.HTTP_404_NOT_FOUND)
        except (ValueError, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)
