"""Automatic Postmortem Draft generator grounded in persisted incident evidence (#12)."""

from __future__ import annotations

from typing import Any
from django.utils import timezone


def _fmt_utc(dt) -> str:
    if not dt:
        return "—"
    return dt.astimezone(timezone.get_fixed_timezone(0)).strftime("%Y-%m-%d %H:%M UTC")


def _duration_minutes(start, end) -> int | None:
    if not start or not end or end < start:
        return None
    return max(0, round((end - start).total_seconds() / 60.0))


def _format_minutes_es(minutes: int | None) -> str:
    if minutes is None:
        return "—"
    if minutes < 60:
        return f"{minutes} min"
    hours = minutes // 60
    rem = minutes % 60
    return f"{hours} h {rem} min" if rem else f"{hours} h"


def build_postmortem_draft(incident, *, now=None) -> dict[str, Any]:
    """Assemble a structured + Markdown postmortem draft strictly from real DB records."""
    from alerts.models import Alert
    from .correlation import analyze_probable_cause
    from .services import IncidentService
    from .sla import evaluate_incident_sla, format_duration_es

    now = now or timezone.now()
    org_id = incident.organization_id
    sla_summary = evaluate_incident_sla(incident, now=now)
    people_activity = IncidentService.get_people_activity(incident)

    probable = incident.probable_cause if isinstance(incident.probable_cause, dict) and incident.probable_cause else None
    if not probable and incident.target_type and incident.target_id:
        probable = analyze_probable_cause(incident, now=now)
    probable = probable or {"summary": "", "confidence": "none", "signals": []}
    signals = probable.get("signals") or []

    end_time = incident.resolved_at or incident.closed_at or now
    duration_min = _duration_minutes(incident.opened_at, end_time)
    mtta_min = _duration_minutes(incident.opened_at, incident.acknowledged_at)
    mttr_min = _duration_minutes(incident.opened_at, incident.resolved_at or incident.closed_at)

    # Linked alerts
    alert_ids = list(incident.incident_alerts.values_list("alert_id", flat=True))
    alerts = list(
        Alert.objects.filter(organization_id=org_id, id__in=alert_ids)
        .order_by("triggered_at")
    )

    # Timeline events (chronological ascending)
    raw_events = list(incident.timeline_events.order_by("occurred_at"))

    participants_set: list[str] = []
    for candidate in (
        incident.assigned_to_name,
        *[ev.actor_name for ev in raw_events],
    ):
        clean = (candidate or "").strip()
        if clean and clean.lower() != "sistema" and clean not in participants_set:
            participants_set.append(clean)

    # Build combined chronological timeline (pre-incident correlated signals + incident events)
    timeline: list[dict[str, Any]] = []
    for sig in signals:
        if sig.get("occurred_at"):
            timeline.append(
                {
                    "at": sig["occurred_at"],
                    "source": sig.get("layer", "correlation"),
                    "actor": "Sistema",
                    "event": f"[Evidencia previa · {sig.get('layer', '').upper()}] {sig.get('title', '')}",
                    "detail": sig.get("detail", ""),
                }
            )

    for al in alerts:
        at_dt = al.triggered_at or al.created_at
        timeline.append(
            {
                "at": at_dt.isoformat() if at_dt else None,
                "source": "alert",
                "actor": "Sistema",
                "event": f"[Alerta {al.severity.upper()}] {al.title}",
                "detail": al.message,
            }
        )

    for ev in raw_events:
        timeline.append(
            {
                "at": ev.occurred_at.isoformat() if ev.occurred_at else None,
                "source": ev.event_type,
                "actor": ev.actor_name or "Sistema",
                "event": ev.description or ev.get_event_type_display(),
                "detail": f"{ev.old_value} -> {ev.new_value}" if (ev.old_value and ev.new_value) else "",
            }
        )

    timeline.sort(key=lambda item: item["at"] or "")

    # Deterministic suggested fields (never hallucinated)
    confidence_labels_es = {
        "high": "alta",
        "medium": "media",
        "low": "baja",
    }
    if (incident.root_cause or "").strip():
        suggested_root_cause = incident.root_cause.strip()
    elif probable.get("summary") and probable.get("confidence") != "none":
        top_details = "; ".join(
            f"{s['title']} ({s['detail']})" for s in signals[:3] if s.get("title")
        )
        conf_es = confidence_labels_es.get(probable.get("confidence", ""), "baja")
        prefix = (
            f"Hallazgo relacionado (confianza {conf_es})"
            if probable.get("confidence") == "low"
            else f"Causa probable correlacionada (confianza {conf_es})"
        )
        suggested_root_cause = f"{prefix}: {top_details}."
    else:
        suggested_root_cause = "Pendiente de confirmación por el equipo (sin señales previas correlacionadas en la ventana analizada)."

    if (incident.resolution_summary or "").strip():
        suggested_resolution = incident.resolution_summary.strip()
    elif incident.resolved_at or incident.closed_at:
        resolve_ev = next(
            (ev for ev in reversed(raw_events) if ev.event_type in ("resolved", "closed", "mitigated")),
            None,
        )
        suggested_resolution = (
            resolve_ev.description
            if (resolve_ev and resolve_ev.description)
            else f"Incidente resuelto el {_fmt_utc(incident.resolved_at or incident.closed_at)} tras {_format_minutes_es(mttr_min)}."
        )
    else:
        suggested_resolution = "Incidente aún abierto; pendiente de resolución."

    if (incident.preventive_actions or "").strip():
        suggested_preventive = incident.preventive_actions.strip()
    else:
        recs: list[str] = []
        layers_seen = {s.get("layer") for s in signals}
        if "deployment" in layers_seen:
            recs.append("- Validar smoke checks y rollback automático en el pipeline tras despliegues.")
        if "dns" in layers_seen:
            recs.append("- Fijar valores de referencia DNS esperados y revisar reglas de cambios críticos (MX/TXT/NS).")
        if "ssl" in layers_seen:
            recs.append("- Automatizar renovación TLS y mantener regla de vencimiento SSL con >= 15 días de margen.")
        if "domain" in layers_seen:
            recs.append("- Verificar renovación automática (auto-renew) y bloqueo de transferencia EPP del dominio.")
        if "senti9" in layers_seen:
            recs.append("- Revisar conectividad del guardián Senti9 y evaluar redundancia de sonda privada.")
        suggested_preventive = (
            "\n".join(recs)
            if recs
            else "- Pendiente de confirmación por el equipo: documentar acción preventiva y pruebas de regresión."
        )

    service_label = incident.impacted_service or incident.target_type or "Servicio no especificado"
    participants_label = ", ".join(participants_set) if participants_set else "Solo automatización del sistema"
    team_label = incident.assigned_team_name or "Sin equipo asignado"

    role_labels_es = {
        "commander": "Responsable",
        "responder": "Participante",
        "observer": "Observador",
        "contributor": "Colaborador",
    }

    md_lines = [
        f"# Postmortem: {incident.title}",
        "",
        "## Resumen ejecutivo",
        f"- **Servicio impactado:** {service_label}",
        f"- **Estado actual:** {incident.status} · **Prioridad:** {incident.priority}",
        f"- **Equipo:** {team_label} · **Participantes:** {participants_label}",
        f"- **Inicio:** {_fmt_utc(incident.opened_at)}",
        f"- **Reconocimiento (MTTA):** {_fmt_utc(incident.acknowledged_at)} ({_format_minutes_es(mtta_min)} · meta {format_duration_es(sla_summary['response']['target_minutes'])})",
        f"- **Resolución (MTTR):** {_fmt_utc(incident.resolved_at or incident.closed_at)} ({_format_minutes_es(mttr_min)} · meta {format_duration_es(sla_summary['resolution']['target_minutes'])})",
        f"- **Veredicto SLA:** {sla_summary['verdict_label']}{' (estimado)' if sla_summary.get('is_estimated') else ''}",
        f"- **Duración total:** {_format_minutes_es(duration_min)} · **Alertas vinculadas:** {len(alerts)}",
        "",
        "## Equipo y participación",
    ]
    if people_activity:
        md_lines.append("| Persona | Rol | Respuesta individual | Acciones |")
        md_lines.append("| :--- | :--- | :--- | :--- |")
        for person in people_activity:
            role_es = role_labels_es.get(person["role"], person["role"])
            resp_str = (
                format_duration_es(person["response_minutes"])
                if person["response_minutes"] is not None
                else "—"
            )
            act_summary = (
                f"{person['total_actions']} total "
                f"({person['notes_count']} notas, {person['status_changes_count']} cambios de estado)"
            )
            md_lines.append(f"| {person['name']} | {role_es} | {resp_str} | {act_summary} |")
    else:
        md_lines.append("- Sin participación humana registrada.")

    md_lines.extend(
        [
            "",
            "## Causa raíz",
            suggested_root_cause,
            "",
            "## Resolución",
            suggested_resolution,
            "",
            "## Cronología de eventos",
        ]
    )
    if timeline:
        for item in timeline:
            ts = (item["at"] or "—")[:19].replace("T", " ") + (" UTC" if item["at"] else "")
            det = f" — {item['detail']}" if item.get("detail") else ""
            md_lines.append(f"- `{ts}` · **{item['actor']}**: {item['event']}{det}")
    else:
        md_lines.append("- Sin eventos registrados en la línea de tiempo.")

    md_lines.extend(
        [
            "",
            "## Acciones preventivas sugeridas",
            suggested_preventive,
        ]
    )

    from .models import IncidentAttachment

    raw_attachments = list(
        IncidentAttachment.objects.filter(incident=incident).order_by("created_at")
    )
    attachments_payload = [
        {
            "id": str(att.id),
            "incident": str(att.incident_id),
            "timeline_event": str(att.timeline_event_id) if att.timeline_event_id else None,
            "scope": att.scope,
            "original_filename": att.original_filename,
            "content_type": att.content_type,
            "size_bytes": att.size_bytes,
            "width": att.width,
            "height": att.height,
            "caption": att.caption,
            "uploaded_by": str(att.uploaded_by_id) if att.uploaded_by_id else None,
            "uploaded_by_name": att.uploaded_by_name,
            "file_url": f"incidents/{att.incident_id}/attachments/{att.id}/file/",
            "created_at": att.created_at.isoformat() if att.created_at else None,
        }
        for att in raw_attachments
    ]

    if attachments_payload:
        md_lines.extend(["", "## Evidencia visual adjunta"])
        for att in attachments_payload:
            scope_lbl = "RCA" if att["scope"] == "rca" else "Bitácora"
            ts = (att["created_at"] or "—")[:19].replace("T", " ") + (
                " UTC" if att["created_at"] else ""
            )
            cap = f" — {att['caption']}" if att["caption"] else ""
            by = f" por {att['uploaded_by_name']}" if att["uploaded_by_name"] else ""
            md_lines.append(
                f"- `{ts}` · **[{scope_lbl}]** `{att['original_filename']}`{cap}{by}"
            )

    return {
        "incident_id": str(incident.id),
        "title": incident.title,
        "status": incident.status,
        "priority": incident.priority,
        "impacted_service": service_label,
        "assigned_team": incident.assigned_team_name or None,
        "participants": participants_set,
        "sla_summary": sla_summary,
        "people_activity": people_activity,
        "attachments": attachments_payload,
        "metrics": {
            "opened_at": incident.opened_at.isoformat() if incident.opened_at else None,
            "acknowledged_at": incident.acknowledged_at.isoformat() if incident.acknowledged_at else None,
            "mitigated_at": incident.mitigated_at.isoformat() if incident.mitigated_at else None,
            "resolved_at": incident.resolved_at.isoformat() if incident.resolved_at else None,
            "closed_at": incident.closed_at.isoformat() if incident.closed_at else None,
            "mtta_minutes": mtta_min,
            "mttr_minutes": mttr_min,
            "duration_minutes": duration_min,
            "alerts_count": len(alerts),
        },
        "probable_cause": probable,
        "timeline": timeline,
        "suggested_root_cause": suggested_root_cause,
        "suggested_resolution_summary": suggested_resolution,
        "suggested_preventive_actions": suggested_preventive,
        "markdown": "\n".join(md_lines),
        "generated_at": now.isoformat(),
    }
