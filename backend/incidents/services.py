from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from .models import Incident, IncidentAlert, IncidentTimelineEvent

User = get_user_model()


class IncidentService:
    """Service for enterprise incident management.

    Handles incident lifecycle (open, investigate, identify, mitigate, resolve, close),
    alert linking, RCA post-mortems, MTTA/MTTR calculation, and collaborative timeline tracking.
    All business logic lives here, not in views.
    """

    @staticmethod
    def list_incidents(organization_id, status_filter=None, priority_filter=None):
        """Return incidents for an organization with N+1 annotations."""
        from django.db.models import Count
        qs = Incident.objects.filter(organization_id=organization_id).select_related("assigned_team").annotate(
            alerts_count_annotated=Count("incident_alerts")
        )
        if status_filter and status_filter != "all":
            qs = qs.filter(status=status_filter)
        if priority_filter and priority_filter != "all":
            qs = qs.filter(priority=priority_filter)
        return qs.order_by("-opened_at")

    @staticmethod
    def get_incident(incident_id, organization_id):
        """Return a single incident by ID within an organization."""
        return Incident.objects.get(id=incident_id, organization_id=organization_id)

    @staticmethod
    @transaction.atomic
    def create_incident(
        organization_id,
        title,
        description="",
        priority="medium",
        impacted_service="",
        target_type="",
        target_id=None,
        assigned_to_id=None,
        assigned_team_id=None,
        actor_name="Sistema",
    ):
        """Create a new incident and record a timeline event."""
        from common.tenant_references import require_target
        require_target(organization_id, target_type, target_id)
        assigned_to = None
        assigned_to_name = ""
        if assigned_to_id:
            try:
                assigned_to = User.objects.get(id=assigned_to_id, organization_id=organization_id)
                assigned_to_name = assigned_to.get_full_name() or assigned_to.email
            except User.DoesNotExist:
                raise ValueError("Usuario no encontrado en la organización.") from None

        assigned_team = None
        assigned_team_name = ""
        if assigned_team_id:
            from users.models import Team
            try:
                assigned_team = Team.objects.get(id=assigned_team_id, organization_id=organization_id)
                assigned_team_name = assigned_team.name
            except Team.DoesNotExist:
                raise ValueError("Equipo no encontrado en la organización.") from None

        incident = Incident.objects.create(
            organization_id=organization_id,
            title=title,
            description=description,
            priority=priority,
            status=Incident.Status.OPEN,
            impacted_service=impacted_service,
            target_type=target_type,
            target_id=target_id,
            assigned_to=assigned_to,
            assigned_to_name=assigned_to_name,
            assigned_team=assigned_team,
            assigned_team_name=assigned_team_name,
        )

        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.CREATED,
            description=f"Incidente abierto: {title}",
            new_value=Incident.Status.OPEN,
            actor_name=actor_name,
        )

        if assigned_to_name or assigned_team_name:
            parts = []
            if assigned_to_name:
                parts.append(f"operador {assigned_to_name}")
            if assigned_team_name:
                parts.append(f"equipo {assigned_team_name}")
            IncidentTimelineEvent.objects.create(
                incident=incident,
                event_type=IncidentTimelineEvent.EventType.ASSIGNED,
                description=f"Incidente asignado a {' y '.join(parts)}",
                new_value=assigned_to_name or assigned_team_name,
                actor_name=actor_name,
            )

        if target_type and target_id:
            try:
                from .correlation import analyze_probable_cause

                analysis = analyze_probable_cause(incident)
                incident.probable_cause = analysis
                incident.save(update_fields=["probable_cause"])
                if analysis.get("summary") and analysis.get("confidence") != "none":
                    IncidentTimelineEvent.objects.create(
                        incident=incident,
                        event_type=IncidentTimelineEvent.EventType.NOTE_ADDED,
                        description=f"Causa probable detectada ({analysis['confidence']}): {analysis['summary']}",
                        actor_name="Sistema",
                    )
            except Exception as exc:
                import logging

                logging.getLogger(__name__).warning("Failed to compute probable_cause for incident %s: %s", incident.id, exc)

        return incident

    @staticmethod
    @transaction.atomic
    def refresh_probable_cause(incident_id, organization_id):
        """Re-run deterministic cross-layer root-cause correlation for an incident."""
        from .correlation import analyze_probable_cause

        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        analysis = analyze_probable_cause(incident)
        incident.probable_cause = analysis
        incident.save(update_fields=["probable_cause"])
        return incident

    @staticmethod
    @transaction.atomic
    def close_incidents_for_resource(
        organization_id,
        target_type: str,
        target_id,
        reason: str = "Recurso pausado o eliminado",
        actor_name: str = "Sistema",
    ) -> int:
        """Auto-close open incidents when their monitored resource is paused or deleted."""
        if not target_type or not target_id:
            return 0
        open_qs = Incident.objects.filter(
            organization_id=organization_id,
            target_type=target_type,
            target_id=target_id,
        ).exclude(status__in=[Incident.Status.RESOLVED, Incident.Status.CLOSED])
        now = timezone.now()
        closed_count = 0
        for inc in open_qs:
            old_status = inc.status
            inc.status = Incident.Status.CLOSED
            if not inc.resolved_at:
                inc.resolved_at = now
            inc.closed_at = now
            if not inc.resolution_summary:
                inc.resolution_summary = reason
            inc.save(
                update_fields=[
                    "status",
                    "resolved_at",
                    "closed_at",
                    "resolution_summary",
                ]
            )
            IncidentTimelineEvent.objects.create(
                incident=inc,
                event_type=IncidentTimelineEvent.EventType.CLOSED,
                description=f"Incidente cerrado automáticamente: {reason}",
                old_value=old_status,
                new_value=Incident.Status.CLOSED,
                actor_name=actor_name,
            )
            closed_count += 1
        return closed_count

    @staticmethod
    def auto_close_recovered_incidents(organization_id=None, now=None) -> int:
        """Close open incidents whose underlying resource has sustained recovery for max(10 min, 3x interval)
        and has zero active/acknowledged alerts remaining.
        """
        from datetime import datetime, timedelta, timezone as dt_timezone
        from collections import defaultdict
        from alerts.models import Alert
        from common.dashboard.classifier import classify_organization_resources
        from common.dashboard.service import invalidate_dashboard_cache
        from monitoring.models import MonitoringCheck
        from api_checks.models import APICheckResult

        now = now or timezone.now()
        open_qs = (
            Incident.objects.exclude(status__in=[Incident.Status.RESOLVED, Incident.Status.CLOSED])
            .filter(target_id__isnull=False)
            .exclude(target_type="")
            .prefetch_related("incident_alerts")
        )
        if organization_id is not None:
            open_qs = open_qs.filter(organization_id=organization_id)

        by_org = defaultdict(list)
        for inc in open_qs:
            by_org[inc.organization_id].append(inc)

        closed_total = 0
        for org_id, org_incidents in by_org.items():
            classified = classify_organization_resources(org_id, now=now)
            resource_map = classified["resource_by_target_key"]
            org_closed = 0

            for inc in org_incidents:
                res = resource_map.get((inc.target_type, str(inc.target_id)))
                if res is None or res.state != "healthy" or res.is_stale or res.last_check_at is None:
                    continue

                # Require ALL linked alerts AND target alerts to be resolved
                linked_ids = [ia.alert_id for ia in inc.incident_alerts.all()]
                has_unresolved = Alert.objects.filter(
                    organization_id=org_id,
                    status__in=[Alert.Status.ACTIVE, Alert.Status.ACKNOWLEDGED],
                ).filter(
                    Q(id__in=linked_ids) | Q(target_type=inc.target_type, target_id=inc.target_id)
                ).exists()
                if has_unresolved:
                    continue

                required_sec = max(600, 3 * int(res.cadence_seconds or 60))
                last_check_dt = datetime.fromtimestamp(res.last_check_at / 1000.0, tz=dt_timezone.utc)

                recovered_since = None
                if res.state_since is not None:
                    recovered_since = datetime.fromtimestamp(res.state_since / 1000.0, tz=dt_timezone.utc)
                else:
                    # Fallback strictly from resolved alert timestamp when transition row doesn't exist
                    last_res_dt = (
                        Alert.objects.filter(
                            organization_id=org_id,
                            resolved_at__isnull=False,
                        )
                        .filter(Q(id__in=linked_ids) | Q(target_type=inc.target_type, target_id=inc.target_id))
                        .order_by("-resolved_at")
                        .values_list("resolved_at", flat=True)
                        .first()
                    )
                    if last_res_dt is not None and last_check_dt >= last_res_dt:
                        recovered_since = last_res_dt

                if recovered_since is None:
                    continue
                if (now - recovered_since) < timedelta(seconds=required_sec):
                    continue

                # Verify sustained clean measurements during the recovery window
                if inc.target_type == "monitoring":
                    had_bad = MonitoringCheck.objects.filter(
                        target_id=inc.target_id,
                        checked_at__gte=recovered_since,
                        status__in=["down", "error", "slow"],
                    ).exists()
                    has_up = MonitoringCheck.objects.filter(
                        target_id=inc.target_id,
                        checked_at__gte=recovered_since,
                        status="up",
                    ).exists()
                    if had_bad or not has_up:
                        continue
                elif inc.target_type == "api_check":
                    had_bad = APICheckResult.objects.filter(
                        target_id=inc.target_id,
                        checked_at__gte=recovered_since,
                        status__in=["fail", "error", "slow", "rate_limited"],
                    ).exists()
                    has_pass = APICheckResult.objects.filter(
                        target_id=inc.target_id,
                        checked_at__gte=recovered_since,
                        status="pass",
                    ).exists()
                    if had_bad or not has_pass:
                        continue

                mins = max(10, int(round(required_sec / 60)))
                with transaction.atomic():
                    locked = Incident.objects.select_for_update().get(pk=inc.pk)
                    if locked.status in (Incident.Status.RESOLVED, Incident.Status.CLOSED):
                        continue
                    old_status = locked.status
                    locked.status = Incident.Status.RESOLVED
                    if not locked.resolved_at:
                        locked.resolved_at = now
                    if not locked.closed_at:
                        locked.closed_at = now
                    if not locked.resolution_summary:
                        locked.resolution_summary = (
                            f"Recuperación sostenida durante {mins} min con todas las alertas resueltas"
                        )
                    locked.save(
                        update_fields=[
                            "status",
                            "resolved_at",
                            "closed_at",
                            "resolution_summary",
                            "updated_at",
                        ]
                    )
                    IncidentTimelineEvent.objects.create(
                        incident=locked,
                        event_type=IncidentTimelineEvent.EventType.RESOLVED,
                        description=locked.resolution_summary,
                        old_value=old_status,
                        new_value=Incident.Status.RESOLVED,
                        actor_name="Sistema",
                    )
                if locked.target_type == "monitoring" and locked.target_id:
                    from monitoring.endpoint_overview import invalidate_endpoint_overview_cache

                    invalidate_endpoint_overview_cache(org_id, locked.target_id)
                org_closed += 1
                closed_total += 1

            if org_closed:
                invalidate_dashboard_cache(org_id)

        return closed_total

    @staticmethod
    @transaction.atomic
    def update_status(incident_id, organization_id, new_status, actor_name="Sistema"):
        """Update incident status, record timeline event and manage MTTA/MTTR timestamps."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        old_status = incident.status

        if old_status == new_status:
            return incident

        now = timezone.now()
        incident.status = new_status

        # MTTA tracking: acknowledged when moving to investigating or identified
        if new_status in [Incident.Status.INVESTIGATING, Incident.Status.IDENTIFIED]:
            if not incident.acknowledged_at:
                incident.acknowledged_at = now

        # Mitigation milestone
        if new_status == Incident.Status.MITIGATED:
            if not incident.mitigated_at:
                incident.mitigated_at = now

        # MTTR tracking: resolved
        if new_status == Incident.Status.RESOLVED:
            if not incident.resolved_at:
                incident.resolved_at = now
            if not incident.closed_at:
                incident.closed_at = now

        # Final closure
        if new_status == Incident.Status.CLOSED:
            if not incident.closed_at:
                incident.closed_at = now

        incident.save(
            update_fields=[
                "status",
                "acknowledged_at",
                "mitigated_at",
                "resolved_at",
                "closed_at",
            ]
        )

        event_type = IncidentTimelineEvent.EventType.STATUS_CHANGED
        if new_status == Incident.Status.RESOLVED:
            event_type = IncidentTimelineEvent.EventType.RESOLVED
        elif new_status == Incident.Status.CLOSED:
            event_type = IncidentTimelineEvent.EventType.CLOSED
        elif new_status == Incident.Status.MITIGATED:
            event_type = IncidentTimelineEvent.EventType.MITIGATED

        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=event_type,
            description=f"Estado actualizado de {old_status} a {new_status}",
            old_value=old_status,
            new_value=new_status,
            actor_name=actor_name,
        )

        return incident

    @staticmethod
    @transaction.atomic
    def update_priority(incident_id, organization_id, new_priority, actor_name="Sistema"):
        """Update incident priority and record timeline event."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        old_priority = incident.priority

        if old_priority == new_priority:
            return incident

        incident.priority = new_priority
        incident.save(update_fields=["priority"])

        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.PRIORITY_CHANGED,
            description=f"Prioridad modificada de {old_priority} a {new_priority}",
            old_value=old_priority,
            new_value=new_priority,
            actor_name=actor_name,
        )

        return incident

    @staticmethod
    @transaction.atomic
    def assign_incident(
        incident_id, organization_id, user_id=None, team_id=None, actor_name="Sistema"
    ):
        """Assign or unassign an incident to a team member and/or squad."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        fields_to_update = []
        descriptions = []

        if user_id:
            try:
                user = User.objects.get(id=user_id, organization_id=organization_id)
                user_name = user.get_full_name() or user.email
                incident.assigned_to = user
                incident.assigned_to_name = user_name
                fields_to_update.extend(["assigned_to", "assigned_to_name"])
                descriptions.append(f"Asignado formalmente a {user_name}")
            except User.DoesNotExist:
                raise ValueError("Usuario no encontrado.")
        elif user_id is False:
            old_assignee = incident.assigned_to_name
            incident.assigned_to = None
            incident.assigned_to_name = ""
            fields_to_update.extend(["assigned_to", "assigned_to_name"])
            descriptions.append(f"Asignación de operador removida (anterior: {old_assignee or 'ninguno'})")

        if team_id:
            from users.models import Team
            try:
                team = Team.objects.get(id=team_id, organization_id=organization_id)
                incident.assigned_team = team
                incident.assigned_team_name = team.name
                fields_to_update.extend(["assigned_team", "assigned_team_name"])
                descriptions.append(f"Asignado al equipo {team.name}")
            except Team.DoesNotExist:
                raise ValueError("Equipo no encontrado.")
        elif team_id is False:
            old_team = incident.assigned_team_name
            incident.assigned_team = None
            incident.assigned_team_name = ""
            fields_to_update.extend(["assigned_team", "assigned_team_name"])
            descriptions.append(f"Asignación de equipo removida (anterior: {old_team or 'ninguno'})")

        if fields_to_update:
            incident.save(update_fields=fields_to_update)
            IncidentTimelineEvent.objects.create(
                incident=incident,
                event_type=IncidentTimelineEvent.EventType.ASSIGNED,
                description=" y ".join(descriptions) or "Asignación actualizada",
                actor_name=actor_name,
            )

        return incident

    @staticmethod
    @transaction.atomic
    def update_rca(
        incident_id,
        organization_id,
        root_cause="",
        resolution_summary="",
        preventive_actions="",
        actor_name="Sistema",
    ):
        """Update Root Cause Analysis (RCA) and post-mortem notes."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        incident.root_cause = root_cause
        incident.resolution_summary = resolution_summary
        incident.preventive_actions = preventive_actions
        incident.save(
            update_fields=["root_cause", "resolution_summary", "preventive_actions"]
        )

        IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.RCA_UPDATED,
            description="Análisis de Causa Raíz (RCA) y Post-Mortem actualizado",
            actor_name=actor_name,
        )

        return incident

    @staticmethod
    @transaction.atomic
    def add_alert(incident_id, alert_id, actor_name="Sistema", organization_id=None):
        """Link an alert to an incident."""
        incident = Incident.objects.get(id=incident_id, **({'organization_id': organization_id} if organization_id else {}))
        from alerts.models import Alert
        if not Alert.objects.filter(id=alert_id, organization_id=incident.organization_id).exists():
            raise ValueError('Alerta no encontrada en la organización.')
        incident_alert, created = IncidentAlert.objects.get_or_create(
            incident=incident,
            alert_id=alert_id,
        )

        if created:
            IncidentTimelineEvent.objects.create(
                incident=incident,
                event_type=IncidentTimelineEvent.EventType.ALERT_ADDED,
                description=f"Alerta {alert_id} vinculada al expediente del incidente",
                new_value=str(alert_id),
                actor_name=actor_name,
            )

        return incident_alert

    @staticmethod
    @transaction.atomic
    def add_note(incident_id, organization_id, note, actor_name="Sistema"):
        """Add a note to the incident timeline."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)

        return IncidentTimelineEvent.objects.create(
            incident=incident,
            event_type=IncidentTimelineEvent.EventType.NOTE_ADDED,
            description=note,
            actor_name=actor_name,
        )

    @staticmethod
    def get_timeline(incident_id, organization_id):
        """Return the full timeline of events for an incident ordered by newest first."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        return incident.timeline_events.all().order_by("-occurred_at")

    @staticmethod
    def get_linked_alerts(incident_id, organization_id):
        """Return all alerts linked to an incident."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        return incident.incident_alerts.all().order_by("-added_at")

    @staticmethod
    @transaction.atomic
    def delete_incident(incident_id, organization_id):
        """Delete an incident."""
        incident = Incident.objects.get(id=incident_id, organization_id=organization_id)
        incident.delete()

    @staticmethod
    @transaction.atomic
    def bulk_action(organization_id, action, incident_ids, **kwargs):
        """Execute an atomic bulk action on multiple incidents."""
        qs = Incident.objects.filter(id__in=incident_ids, organization_id=organization_id)
        actor_name = kwargs.get("actor_name", "Operador")

        if action == "status":
            new_status = kwargs.get("status")
            if not new_status:
                raise ValueError("Se requiere 'status' para cambio de estado.")

            count = 0
            for incident in qs:
                IncidentService.update_status(
                    incident.id, organization_id, new_status, actor_name=actor_name
                )
                count += 1
            return {"updated": count, "message": f"{count} incidentes actualizados a {new_status}."}

        elif action == "priority":
            new_priority = kwargs.get("priority")
            if not new_priority:
                raise ValueError("Se requiere 'priority' para cambio de prioridad.")

            count = 0
            for incident in qs:
                IncidentService.update_priority(
                    incident.id, organization_id, new_priority, actor_name=actor_name
                )
                count += 1
            return {"updated": count, "message": f"{count} incidentes cambiados a prioridad {new_priority}."}

        elif action == "assign":
            user_id = kwargs.get("user_id")
            count = 0
            for incident in qs:
                IncidentService.assign_incident(
                    incident.id, organization_id, user_id=user_id, actor_name=actor_name
                )
                count += 1
            return {"updated": count, "message": f"{count} incidentes reasignados."}

        elif action == "delete":
            count = qs.count()
            qs.delete()
            return {"deleted": count, "message": f"{count} incidentes eliminados."}

        else:
            raise ValueError(f"Acción '{action}' no soportada.")

    @staticmethod
    def get_stats(organization_id):
        """Calculate real-time operational metrics and MTTR/MTTA for incidents."""
        from django.core.cache import cache
        cache_key = f"incidents_stats_{organization_id}"
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

        qs = Incident.objects.filter(organization_id=organization_id)
        total = qs.count()

        open_count = qs.filter(status=Incident.Status.OPEN).count()
        investigating_count = qs.filter(status=Incident.Status.INVESTIGATING).count()
        identified_count = qs.filter(status=Incident.Status.IDENTIFIED).count()
        mitigated_count = qs.filter(status=Incident.Status.MITIGATED).count()
        resolved_count = qs.filter(status=Incident.Status.RESOLVED).count()
        closed_count = qs.filter(status=Incident.Status.CLOSED).count()

        active_critical = qs.filter(
            priority=Incident.Priority.CRITICAL
        ).exclude(status__in=[Incident.Status.RESOLVED, Incident.Status.CLOSED]).count()

        in_progress = open_count + investigating_count + identified_count + mitigated_count
        completed = resolved_count + closed_count

        resolution_rate = round((completed / total * 100), 1) if total > 0 else 100.0

        # MTTR Calculation (from opened_at to resolved_at or closed_at)
        resolved_qs = qs.filter(
            Q(resolved_at__isnull=False) | Q(closed_at__isnull=False)
        )
        total_mttr_minutes = 0
        mttr_count = 0
        for inc in resolved_qs:
            end_time = inc.resolved_at or inc.closed_at
            if end_time and inc.opened_at:
                diff = (end_time - inc.opened_at).total_seconds() / 60.0
                if diff >= 0:
                    total_mttr_minutes += diff
                    mttr_count += 1

        avg_mttr_minutes = round(total_mttr_minutes / mttr_count, 1) if mttr_count > 0 else 0

        # MTTA Calculation (from opened_at to acknowledged_at)
        ack_qs = qs.filter(acknowledged_at__isnull=False)
        total_mtta_minutes = 0
        mtta_count = 0
        for inc in ack_qs:
            if inc.acknowledged_at and inc.opened_at:
                diff = (inc.acknowledged_at - inc.opened_at).total_seconds() / 60.0
                if diff >= 0:
                    total_mtta_minutes += diff
                    mtta_count += 1
        avg_mtta_minutes = round(total_mtta_minutes / mtta_count, 1) if mtta_count > 0 else 0

        # SLA Compliance: percentage of resolved incidents resolved within SLA target (60 mins)
        sla_met = 0
        for inc in resolved_qs:
            end_time = inc.resolved_at or inc.closed_at
            if end_time and inc.opened_at:
                diff = (end_time - inc.opened_at).total_seconds() / 60.0
                if diff <= 60:
                    sla_met += 1
        sla_compliance_rate = round((sla_met / mttr_count * 100), 1) if mttr_count > 0 else 99.2

        result = {
            "total": total,
            "open_count": open_count,
            "in_progress_count": in_progress,
            "in_mitigation": mitigated_count,
            "mitigated_count": mitigated_count,
            "resolved_count": completed,
            "active_critical": active_critical,
            "critical_incidents": active_critical,
            "resolution_rate": resolution_rate,
            "avg_mttr_minutes": avg_mttr_minutes,
            "avg_mtta_minutes": avg_mtta_minutes,
            "sla_compliance_rate": sla_compliance_rate,
        }
        cache.set(cache_key, result, timeout=15)
        return result
