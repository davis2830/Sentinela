"""Outbound structured JSON webhooks for Incident lifecycle automation (Push)."""

from __future__ import annotations

import logging
from typing import Any

from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

INCIDENT_WEBHOOK_EVENTS = (
    "incident_opened",
    "incident_acknowledged",
    "incident_assigned",
    "incident_resolved",
    "incident_sla_breached",
)


def build_incident_webhook_payload(
    incident,
    event_type: str,
    *,
    extra: dict[str, Any] | None = None,
    include_people_activity: bool = False,
) -> dict[str, Any]:
    """Build a canonical structured JSON payload containing incident, SLA and assigned people."""
    from .services import IncidentService
    from .sla import evaluate_incident_sla

    now = timezone.now()
    sla = evaluate_incident_sla(incident, now=now)
    responders = [
        {
            "user_id": str(r.user_id) if r.user_id else None,
            "name": r.user_name or "Usuario eliminado",
            "role": r.role,
            "assigned_at": r.assigned_at.isoformat() if r.assigned_at else None,
            "acknowledged_at": r.acknowledged_at.isoformat() if r.acknowledged_at else None,
            "response_minutes": (
                round(max(0.0, (r.acknowledged_at - r.assigned_at).total_seconds() / 60.0), 1)
                if r.acknowledged_at and r.assigned_at
                else None
            ),
        }
        for r in incident.responders.all()
    ]

    payload: dict[str, Any] = {
        "event": event_type,
        "occurred_at": now.isoformat(),
        "incident": {
            "id": str(incident.id),
            "title": incident.title,
            "description": incident.description,
            "status": incident.status,
            "priority": incident.priority,
            "impacted_service": incident.impacted_service,
            "target_type": incident.target_type,
            "target_id": str(incident.target_id) if incident.target_id else None,
            "assigned_to_id": str(incident.assigned_to_id) if incident.assigned_to_id else None,
            "assigned_to_name": incident.assigned_to_name,
            "assigned_team_id": str(incident.assigned_team_id) if incident.assigned_team_id else None,
            "assigned_team_name": incident.assigned_team_name,
            "opened_at": incident.opened_at.isoformat() if incident.opened_at else None,
            "acknowledged_at": incident.acknowledged_at.isoformat() if incident.acknowledged_at else None,
            "mitigated_at": incident.mitigated_at.isoformat() if incident.mitigated_at else None,
            "resolved_at": incident.resolved_at.isoformat() if incident.resolved_at else None,
            "closed_at": incident.closed_at.isoformat() if incident.closed_at else None,
            "reopened_count": int(incident.reopened_count or 0),
            "closed_by_system": bool(incident.closed_by_system),
        },
        "sla_summary": sla,
        "mtta_minutes": sla["response"]["actual_minutes"] if incident.acknowledged_at else None,
        "mttr_minutes": (
            sla["resolution"]["actual_minutes"]
            if incident.status in ("resolved", "closed")
            else None
        ),
        "resolved_within_sla": sla["resolved_within_sla"],
        "responders": responders,
    }
    if include_people_activity or event_type == "incident_resolved":
        payload["people_activity"] = IncidentService.get_people_activity(incident)
    if extra:
        payload["extra"] = extra
    return payload


def emit_incident_webhook(
    incident,
    event_type: str,
    *,
    extra: dict[str, Any] | None = None,
    safe_mode: bool = False,
) -> int:
    """Queue structured webhook deliveries for enabled webhook channels subscribed to event_type."""
    if safe_mode or event_type not in INCIDENT_WEBHOOK_EVENTS:
        return 0

    from notifications.models import Notification, NotificationChannel
    from notifications.tasks import send_notification_task

    channels = list(
        NotificationChannel.objects.filter(
            organization_id=incident.organization_id,
            channel_type=NotificationChannel.ChannelType.WEBHOOK,
            enabled=True,
        )
    )
    if not channels:
        return 0

    severity_map = {"critical": "critical", "high": "warning", "medium": "info", "low": "info"}
    severity_rank = {"info": 0, "warning": 1, "critical": 2}
    inc_severity = severity_map.get(incident.priority, "info")

    matching = []
    for ch in channels:
        events = ch.subscribed_events or []
        if not events:
            continue
        if event_type not in events and "*" not in events:
            continue
        if severity_rank.get(inc_severity, 0) < severity_rank.get(ch.min_severity or "info", 0):
            continue
        matching.append(ch)

    if not matching:
        return 0

    payload = build_incident_webhook_payload(
        incident,
        event_type,
        extra=extra,
        include_people_activity=(event_type == "incident_resolved"),
    )

    event_titles = {
        "incident_opened": f"Incidente abierto: {incident.title}",
        "incident_acknowledged": f"Incidente reconocido: {incident.title}",
        "incident_assigned": f"Asignación actualizada: {incident.title}",
        "incident_resolved": f"Incidente resuelto: {incident.title}",
        "incident_sla_breached": f"Incumplimiento SLA: {incident.title}",
    }
    title = event_titles.get(event_type, incident.title)[:500]
    message = payload["sla_summary"]["verdict_label"]

    created_ids: list[str] = []
    for ch in matching:
        notif = Notification.objects.create(
            organization_id=incident.organization_id,
            channel=ch,
            title=title,
            message=message,
            severity=inc_severity,
            event_type=event_type,
            payload=payload,
            status=Notification.Status.PENDING,
        )
        created_ids.append(str(notif.id))

    def _dispatch():
        for nid in created_ids:
            try:
                send_notification_task.delay(nid)
            except Exception as exc:
                logger.debug("Skipping async webhook enqueue for notification %s: %s", nid, exc)

    transaction.on_commit(_dispatch)
    return len(created_ids)
