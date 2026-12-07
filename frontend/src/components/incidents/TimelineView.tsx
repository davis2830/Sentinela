import { useMemo, useState } from "react";
import type { IncidentAttachment, IncidentTimelineEvent } from "../../types/incidents";
import IncidentAttachmentGallery from "./IncidentAttachmentGallery";
import {
  formatIncidentExactUtc,
  formatIncidentUtcDateTime,
  PRIORITY_LABELS,
  STATUS_LABELS,
} from "./incidentFormatters";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  MessageSquare,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
  XCircle,
} from "lucide-react";

interface TimelineViewProps {
  events: IncidentTimelineEvent[];
  filterActor?: { userId?: string | null; name: string } | null;
  onClearFilter?: () => void;
  onDeleteAttachment?: (attachment: IncidentAttachment) => void;
  deletingAttachmentId?: string | null;
}

type TimelineItem =
  | { kind: "single"; event: IncidentTimelineEvent }
  | { kind: "group"; id: string; eventType: string; events: IncidentTimelineEvent[] };

function getEventMeta(type: string) {
  switch (type) {
    case "created":
      return {
        icon: <PlusCircle size={14} className="text-accent" />,
        label: "Incidente abierto",
        badgeClass: "bg-accent/10 text-accent border-accent/30",
      };
    case "acknowledged":
      return {
        icon: <CheckCircle2 size={14} className="text-ok" />,
        label: "Reconocido",
        badgeClass: "bg-ok/15 text-ok border-ok/30",
      };
    case "status_changed":
      return {
        icon: <RefreshCw size={14} className="text-warn" />,
        label: "Cambio de estado",
        badgeClass: "bg-warn/15 text-warn border-warn/30",
      };
    case "priority_changed":
      return {
        icon: <AlertTriangle size={14} className="text-warn" />,
        label: "Cambio de prioridad",
        badgeClass: "bg-warn/15 text-warn border-warn/30",
      };
    case "assigned":
      return {
        icon: <UserCheck size={14} className="text-accent" />,
        label: "Asignación",
        badgeClass: "bg-accent/10 text-accent border-accent/30",
      };
    case "responder_added":
      return {
        icon: <UserPlus size={14} className="text-accent" />,
        label: "Integrante agregado",
        badgeClass: "bg-accent/10 text-accent border-accent/30",
      };
    case "responder_removed":
      return {
        icon: <UserMinus size={14} className="text-muted" />,
        label: "Integrante removido",
        badgeClass: "bg-surface-2 text-muted border-border",
      };
    case "rca_updated":
      return {
        icon: <FileText size={14} className="text-accent" />,
        label: "RCA actualizado",
        badgeClass: "bg-accent/10 text-accent border-accent/30",
      };
    case "mitigated":
      return {
        icon: <ShieldCheck size={14} className="text-accent" />,
        label: "Mitigado",
        badgeClass: "bg-accent/15 text-accent border-accent/30",
      };
    case "alert_added":
      return {
        icon: <Bell size={14} className="text-down" />,
        label: "Alerta vinculada",
        badgeClass: "bg-down/15 text-down border-down/30",
      };
    case "note_added":
      return {
        icon: <MessageSquare size={14} className="text-accent" />,
        label: "Nota",
        badgeClass: "bg-accent/10 text-accent border-accent/30",
      };
    case "sla_breached":
      return {
        icon: <AlertOctagon size={14} className="text-down" />,
        label: "Incumplimiento SLA",
        badgeClass: "bg-down/15 text-down border-down/30",
      };
    case "reopened":
      return {
        icon: <RotateCcw size={14} className="text-warn" />,
        label: "Reabierto",
        badgeClass: "bg-warn/15 text-warn border-warn/30",
      };
    case "resolved":
      return {
        icon: <CheckCircle2 size={14} className="text-ok" />,
        label: "Resuelto",
        badgeClass: "bg-ok/15 text-ok border-ok/30",
      };
    case "closed":
      return {
        icon: <XCircle size={14} className="text-muted" />,
        label: "Cerrado",
        badgeClass: "bg-surface-2 text-muted border-border",
      };
    default:
      return {
        icon: <Clock size={14} className="text-muted" />,
        label: type.replace(/_/g, " "),
        badgeClass: "bg-surface-2 text-muted border-border",
      };
  }
}

function isGroupableSystemEvent(ev: IncidentTimelineEvent): boolean {
  const actor = (ev.actor_name || "").trim().toLowerCase();
  if (ev.event_type === "note_added") return false;
  return (actor === "sistema" || actor === "") && ev.event_type === "alert_added";
}

function formatEventTime(iso: string): string {
  return formatIncidentUtcDateTime(iso);
}

function humanizeTransitionValue(raw: string): string {
  const key = raw.trim().toLowerCase();
  if (key in STATUS_LABELS) {
    return STATUS_LABELS[key as keyof typeof STATUS_LABELS];
  }
  if (key in PRIORITY_LABELS) {
    return PRIORITY_LABELS[key as keyof typeof PRIORITY_LABELS];
  }
  if (key === "acknowledged") return "Reconocido";
  return raw;
}

function cleanEventDescription(event: IncidentTimelineEvent): string {
  const desc = event.description || "";
  if (event.event_type === "sla_breached") {
    return desc.replace(/,\s*exceso\s*\+0\s*min/gi, "");
  }
  return desc;
}

export default function TimelineView({
  events,
  filterActor,
  onClearFilter,
  onDeleteAttachment,
  deletingAttachmentId = null,
}: TimelineViewProps) {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const filtered = useMemo(() => {
    if (!filterActor) return events || [];
    return (events || []).filter((ev) => {
      if (filterActor.userId && ev.actor_id) {
        return ev.actor_id === filterActor.userId;
      }
      return (ev.actor_name || "").trim().toLowerCase() === filterActor.name.trim().toLowerCase();
    });
  }, [events, filterActor]);

  const items = useMemo<TimelineItem[]>(() => {
    const out: TimelineItem[] = [];
    let i = 0;
    while (i < filtered.length) {
      const current = filtered[i];
      if (isGroupableSystemEvent(current)) {
        const bucket = [current];
        let j = i + 1;
        while (
          j < filtered.length &&
          isGroupableSystemEvent(filtered[j]) &&
          filtered[j].event_type === current.event_type
        ) {
          bucket.push(filtered[j]);
          j++;
        }
        if (bucket.length > 1) {
          out.push({
            kind: "group",
            id: `grp-${current.id}`,
            eventType: current.event_type,
            events: bucket,
          });
          i = j;
          continue;
        }
      }
      out.push({ kind: "single", event: current });
      i++;
    }
    return out;
  }, [filtered]);

  return (
    <div className="space-y-3">
      {filterActor && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-accent/10 border border-accent/30 text-xs">
          <span className="text-fg">
            Filtrando bitácora por: <strong>{filterActor.name}</strong> ({filtered.length})
          </span>
          {onClearFilter && (
            <button
              type="button"
              onClick={onClearFilter}
              className="inline-flex items-center gap-1 text-accent hover:underline font-medium cursor-pointer"
            >
              <X size={12} />
              Quitar filtro
            </button>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <div className="py-8 text-center text-muted font-mono text-xs bg-surface-2/50 rounded-2xl border border-border">
          {filterActor
            ? "Esta persona aún no tiene eventos registrados en la bitácora."
            : "No hay eventos registrados en la línea de tiempo."}
        </div>
      ) : (
        <div className="relative pl-6 space-y-3 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-border">
          {items.map((item) => {
            if (item.kind === "group") {
              const meta = getEventMeta(item.eventType);
              const isOpen = Boolean(expandedGroups[item.id]);
              return (
                <div key={item.id} className="relative">
                  <div className="absolute -left-6 top-1 w-5 h-5 rounded-full bg-surface border border-border flex items-center justify-center shrink-0">
                    {meta.icon}
                  </div>
                  <div className="bg-surface-2/70 border border-border rounded-2xl p-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGroups((prev) => ({ ...prev, [item.id]: !isOpen }))
                      }
                      className="w-full flex items-center justify-between gap-2 text-left text-xs cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold ${meta.badgeClass}`}
                        >
                          {item.events.length} alertas vinculadas
                        </span>
                        <span className="text-muted">por Sistema</span>
                      </span>
                      <span
                        className="flex items-center gap-1.5 text-muted font-sans tabular-nums text-[11px]"
                        title={formatIncidentExactUtc(item.events[0].occurred_at)}
                      >
                        <span>{formatEventTime(item.events[0].occurred_at)}</span>
                        {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      </span>
                    </button>
                    {isOpen && (
                      <ul className="mt-2.5 pt-2.5 border-t border-border space-y-1.5 text-xs text-muted">
                        {item.events.map((ev) => (
                          <li
                            key={ev.id}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="truncate">{ev.description}</span>
                            <span
                              className="font-sans tabular-nums text-[11px] shrink-0"
                              title={formatIncidentExactUtc(ev.occurred_at)}
                            >
                              {formatEventTime(ev.occurred_at)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              );
            }

            const event = item.event;
            const meta = getEventMeta(event.event_type);
            const actorLabel = (event.actor_name || "").trim() || "Usuario eliminado";
            const isImplicitAck = Boolean(event.metadata?.acknowledged_implicitly);

            return (
              <div key={event.id} className="relative">
                <div className="absolute -left-6 top-1 w-5 h-5 rounded-full bg-surface border border-border flex items-center justify-center shrink-0">
                  {meta.icon}
                </div>

                <div className="bg-surface-2/60 border border-border rounded-2xl p-3 hover:border-accent/40 transition-colors">
                  <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <span className="text-xs text-muted">
                        por <strong className="text-fg font-medium">{actorLabel}</strong>
                      </span>
                      {isImplicitAck && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface border border-border text-muted">
                          resuelto sin reconocimiento previo
                        </span>
                      )}
                    </div>

                    <span
                      className="flex items-center gap-1 font-sans tabular-nums text-[11px] text-muted"
                      title={formatIncidentExactUtc(event.occurred_at)}
                    >
                      <Clock size={11} />
                      {formatEventTime(event.occurred_at)}
                    </span>
                  </div>

                  <p className="text-xs text-fg leading-relaxed whitespace-pre-wrap">
                    {cleanEventDescription(event)}
                  </p>

                  {event.attachments && event.attachments.length > 0 && (
                    <div className="mt-2.5">
                      <IncidentAttachmentGallery
                        attachments={event.attachments}
                        size="sm"
                        onDelete={onDeleteAttachment}
                        deletingId={deletingAttachmentId}
                      />
                    </div>
                  )}

                  {event.old_value && event.new_value && (
                    <div className="mt-2 text-[11px] font-sans inline-flex items-center gap-1.5 text-muted bg-surface px-2.5 py-1 rounded-lg border border-border">
                      <span>{humanizeTransitionValue(event.old_value)}</span>
                      <ArrowRight size={11} className="text-muted shrink-0" aria-hidden="true" />
                      <span className="text-fg font-semibold">
                        {humanizeTransitionValue(event.new_value)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
