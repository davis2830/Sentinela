import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Filter,
  Layers,
  Loader2,
  RotateCcw,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import { useAuthStore } from "../../store/authStore";
import type {
  Incident,
  IncidentPersonActivity,
  IncidentResponderRole,
} from "../../types/incidents";
import type { Team } from "../../types/users";
import AdminButton from "../common/AdminButton";
import MemberPicker from "../users/MemberPicker";
import IncidentSelectMenu from "./IncidentSelectMenu";
import {
  formatExactDate,
  formatIncidentDuration,
  formatUserTime,
} from "./incidentFormatters";

interface IncidentPeoplePanelProps {
  incident: Incident;
  teams: Team[];
  teamAssigneeState: string;
  onTeamAssigneeStateChange: (val: string) => void;
  onTeamChange: (teamId: string) => Promise<void>;
  isSavingTeam: boolean;
  onAcknowledge?: () => void;
  isAcknowledging?: boolean;
  onIncidentUpdated: (updated: Incident) => void;
  onFilterTimelineByPerson: (actor: { userId?: string | null; name: string }) => void;
  collapsible?: boolean;
  defaultOpen?: boolean;
}

const ROLE_LABELS: Record<IncidentResponderRole | "contributor", string> = {
  commander: "Responsable",
  responder: "Participante",
  observer: "Observador",
  contributor: "Colaborador",
};

const ROLE_OPTIONS: { value: IncidentResponderRole; label: string }[] = [
  { value: "commander", label: "Responsable" },
  { value: "responder", label: "Participante" },
  { value: "observer", label: "Observador" },
];

function getInitials(name: string): string {
  const parts = (name || "?").trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (parts[0] || "?").slice(0, 2).toUpperCase();
}

function formatAssignedCount(count: number): string {
  return count === 1 ? "1 asignado" : `${count} asignados`;
}

function formatPersonActivitySummary(person: IncidentPersonActivity): string {
  const parts: string[] = [
    person.notes_count === 1 ? "1 nota" : `${person.notes_count} notas`,
    person.status_changes_count === 1
      ? "1 cambio de estado"
      : `${person.status_changes_count} cambios de estado`,
  ];
  if (person.rca_updates_count > 0) {
    parts.push(`${person.rca_updates_count} RCA`);
  }
  return parts.join(" · ");
}

export default function IncidentPeoplePanel({
  incident,
  teams,
  teamAssigneeState,
  onTeamAssigneeStateChange,
  onTeamChange,
  isSavingTeam,
  onAcknowledge,
  isAcknowledging = false,
  onIncidentUpdated,
  onFilterTimelineByPerson,
  collapsible = false,
  defaultOpen = true,
}: IncidentPeoplePanelProps) {
  const currentUserId = useAuthStore((s) => s.user?.id);
  const [panelOpen, setPanelOpen] = useState(defaultOpen);
  const [newUserId, setNewUserId] = useState("");
  const [newRole, setNewRole] = useState<IncidentResponderRole>("responder");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedPerson, setExpandedPerson] = useState<Record<string, boolean>>({});
  const [undoTeam, setUndoTeam] = useState<{ prevId: string; label: string } | null>(
    null
  );

  useEffect(() => {
    setUndoTeam(null);
  }, [incident.id]);

  const isTerminal = incident.status === "resolved" || incident.status === "closed";
  const people: IncidentPersonActivity[] = incident.people_activity || [];
  const respondersCount = incident.responders?.length || 0;
  const existingUserIds = (incident.responders || [])
    .map((r) => r.user)
    .filter((id): id is string => Boolean(id));

  const teamOptions = [
    { value: "", label: "Sin equipo" },
    ...teams.map((t) => ({ value: t.id, label: t.name })),
  ];

  const handleSelectTeam = async (nextTeamId: string) => {
    const prevId = teamAssigneeState;
    if (nextTeamId === prevId) return;
    setErrorMsg(null);
    onTeamAssigneeStateChange(nextTeamId);
    try {
      await onTeamChange(nextTeamId);
      const nextLabel =
        teams.find((t) => t.id === nextTeamId)?.name || "Sin equipo";
      setUndoTeam({ prevId, label: nextLabel });
    } catch (err) {
      onTeamAssigneeStateChange(prevId);
      setErrorMsg(
        apiFailure(err)?.response?.data?.message ||
          "No se pudo actualizar el equipo responsable."
      );
    }
  };

  const handleUndoTeam = async () => {
    if (!undoTeam) return;
    const targetId = undoTeam.prevId;
    setUndoTeam(null);
    onTeamAssigneeStateChange(targetId);
    try {
      await onTeamChange(targetId);
    } catch (err) {
      setErrorMsg(
        apiFailure(err)?.response?.data?.message ||
          "No se pudo deshacer el cambio de equipo."
      );
    }
  };

  const handleAddResponder = async () => {
    if (!newUserId) return;
    setBusyKey("add");
    setErrorMsg(null);
    try {
      const res = await api.post(`incidents/${incident.id}/responders/`, {
        user_id: newUserId,
        role: newRole,
      });
      if (res.data?.data) {
        onIncidentUpdated(res.data.data as Incident);
      }
      setNewUserId("");
      setNewRole("responder");
    } catch (err) {
      setErrorMsg(
        apiFailure(err)?.response?.data?.message ||
          "No se pudo agregar el integrante al incidente."
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleChangeRole = async (userId: string, role: IncidentResponderRole) => {
    setBusyKey(`role:${userId}`);
    setErrorMsg(null);
    try {
      const res = await api.patch(
        `incidents/${incident.id}/responders/${userId}/`,
        { role }
      );
      if (res.data?.data) {
        onIncidentUpdated(res.data.data as Incident);
      }
    } catch (err) {
      setErrorMsg(
        apiFailure(err)?.response?.data?.message || "No se pudo actualizar el rol."
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveResponder = async (userId: string) => {
    setBusyKey(`del:${userId}`);
    setErrorMsg(null);
    try {
      const res = await api.delete(
        `incidents/${incident.id}/responders/${userId}/`
      );
      if (res.data?.data) {
        onIncidentUpdated(res.data.data as Incident);
      }
    } catch (err) {
      setErrorMsg(
        apiFailure(err)?.response?.data?.message || "No se pudo remover al integrante."
      );
    } finally {
      setBusyKey(null);
    }
  };

  const summaryBits: string[] = [];
  if (incident.assigned_to_name) summaryBits.push(incident.assigned_to_name);
  if (incident.assigned_team_name) summaryBits.push(incident.assigned_team_name);
  const summaryLine =
    summaryBits.length > 0 ? summaryBits.join(" · ") : "Sin asignar";

  const content = (
    <div className="space-y-4 text-xs">
      {/* Team & Add Responder Card */}
      <div
        className={
          collapsible
            ? "space-y-3.5"
            : "bg-surface-2/60 border border-border rounded-2xl p-4 space-y-3.5"
        }
      >
        {!collapsible && (
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-semibold text-fg flex items-center gap-1.5">
              <Users size={14} className="text-accent" aria-hidden="true" />
              Personas y equipo
            </h4>
            <span className="text-[11px] text-muted tabular-nums">
              {formatAssignedCount(respondersCount)}
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="p-2.5 rounded-xl bg-down/10 border border-down/30 text-down flex items-center gap-2">
            <AlertTriangle size={13} className="shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Squad selector — custom combobox, auto-saves with inline undo */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-muted flex items-center gap-1">
              <Layers size={12} className="text-muted" aria-hidden="true" />
              Equipo responsable
            </span>
            {isSavingTeam ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                <Loader2 size={11} className="animate-spin" />
                Guardando...
              </span>
            ) : undoTeam ? (
              <span className="inline-flex items-center gap-2 text-[11px] text-muted">
                <span>Actualizado: {undoTeam.label}</span>
                <button
                  type="button"
                  onClick={() => void handleUndoTeam()}
                  className="inline-flex items-center gap-1 text-accent font-semibold hover:underline cursor-pointer"
                >
                  <RotateCcw size={11} />
                  Deshacer
                </button>
              </span>
            ) : null}
          </div>
          <IncidentSelectMenu
            ariaLabel="Equipo responsable"
            value={teamAssigneeState}
            options={teamOptions}
            disabled={isSavingTeam}
            onChange={(val) => void handleSelectTeam(val)}
          />
        </div>

        {/* Add person — full-width search on top, role + button below so it never clips */}
        <div className="pt-3 border-t border-border space-y-2">
          <span className="block font-medium text-muted flex items-center gap-1">
            <UserPlus size={12} className="text-muted" aria-hidden="true" />
            Asignar persona al incidente
          </span>
          <div className="space-y-2">
            <MemberPicker
              value={newUserId}
              onChange={setNewUserId}
              excludeIds={existingUserIds}
              placeholder="Buscar integrante..."
            />
            <div className="flex items-center gap-2">
              <IncidentSelectMenu
                ariaLabel="Rol en el incidente"
                value={newRole}
                options={ROLE_OPTIONS}
                onChange={(val) => setNewRole(val as IncidentResponderRole)}
                className="flex-1 min-w-0"
              />
              <AdminButton
                capability="incidents.update"
                type="button"
                disabled={!newUserId || busyKey === "add"}
                onClick={() => void handleAddResponder()}
                className="shrink-0 px-3.5 min-h-9 rounded-xl border border-border-input bg-surface text-fg hover:border-accent hover:text-accent font-semibold text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                {busyKey === "add" ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <UserPlus size={13} />
                )}
                <span>Agregar</span>
              </AdminButton>
            </div>
          </div>
        </div>
      </div>

      {/* Per-person activity & individual response time */}
      <div className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="font-semibold text-fg">Actividad por persona</h4>
        </div>

        {people.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface-2/40 p-5 text-center text-muted">
            Aún no hay personas asignadas ni actividad humana registrada en este incidente.
          </div>
        ) : (
          people.map((person) => {
            const pKey = person.user_id || person.name;
            const isAssigned = person.role !== "contributor" && Boolean(person.user_id);
            const isExpanded = Boolean(expandedPerson[pKey]);
            const canSelfAck =
              Boolean(currentUserId) &&
              person.user_id === currentUserId &&
              person.response_minutes === null &&
              !isTerminal &&
              Boolean(onAcknowledge);
            const hasOnlyNonResponseActions =
              person.response_minutes === null && person.total_actions > 0;

            const responseLabel =
              person.response_minutes !== null
                ? person.response_basis === "opened"
                  ? `Reconoció en ${formatIncidentDuration(person.response_minutes)} desde apertura`
                  : `Respondió en ${formatIncidentDuration(person.response_minutes)}`
                : person.assigned_at
                  ? "Sin respuesta aún"
                  : "Intervino sin asignación previa";

            return (
              <div
                key={pKey}
                className="rounded-xl border border-border bg-surface-2/40 p-3 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-full bg-accent/15 text-accent border border-accent/30 text-[11px] font-bold flex items-center justify-center shrink-0">
                      {getInitials(person.name)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-fg truncate">
                          {person.name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            person.role === "commander"
                              ? "bg-accent/15 text-accent border-accent/30"
                              : "bg-surface text-muted border-border"
                          }`}
                        >
                          {ROLE_LABELS[person.role]}
                        </span>
                      </div>
                      <div className="mt-1 space-y-0.5 text-[11px] text-muted">
                        <div className="inline-flex items-center gap-1 tabular-nums">
                          <Clock size={11} className="shrink-0" aria-hidden="true" />
                          <span>{responseLabel}</span>
                        </div>
                        <div className="text-[11px] text-muted tabular-nums">
                          {formatPersonActivitySummary(person)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {(canSelfAck || (isAssigned && person.user_id)) && (
                  <div className="flex items-center justify-end gap-1.5 flex-wrap">
                    {canSelfAck && (
                      <AdminButton
                        capability="incidents.update"
                        type="button"
                        disabled={isAcknowledging}
                        onClick={() => onAcknowledge?.()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent text-accent-fg font-semibold text-[11px] hover:opacity-90 disabled:opacity-50 cursor-pointer !min-h-0"
                      >
                        {isAcknowledging ? (
                          <Loader2 size={11} className="animate-spin" />
                        ) : (
                          <Check size={11} />
                        )}
                        <span>Reconocer</span>
                      </AdminButton>
                    )}
                    {isAssigned && person.user_id && (
                      <>
                        <IncidentSelectMenu
                          ariaLabel={`Cambiar rol de ${person.name}`}
                          size="xs"
                          align="right"
                          disabled={busyKey === `role:${person.user_id}`}
                          value={person.role}
                          options={ROLE_OPTIONS}
                          onChange={(val) =>
                            void handleChangeRole(
                              person.user_id!,
                              val as IncidentResponderRole
                            )
                          }
                          className="w-32"
                        />
                        <AdminButton
                          capability="incidents.update"
                          type="button"
                          title="Remover del incidente"
                          aria-label={`Remover a ${person.name} del incidente`}
                          disabled={busyKey === `del:${person.user_id}`}
                          onClick={() => void handleRemoveResponder(person.user_id!)}
                          className="p-1.5 rounded-lg border border-border bg-surface text-muted hover:text-down hover:border-down/40 cursor-pointer !min-h-0"
                        >
                          <Trash2 size={12} />
                        </AdminButton>
                      </>
                    )}
                  </div>
                )}

                {/* Actions footer */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                  <button
                    type="button"
                    disabled={person.actions.length === 0}
                    onClick={() =>
                      setExpandedPerson((prev) => ({ ...prev, [pKey]: !isExpanded }))
                    }
                    className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-fg disabled:opacity-50 cursor-pointer"
                  >
                    {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    <span>
                      {person.actions.length > 0
                        ? hasOnlyNonResponseActions
                          ? `Qué hizo (${person.total_actions} ${
                              person.total_actions === 1 ? "acción" : "acciones"
                            } · no cuentan como respuesta)`
                          : `Qué hizo (${person.total_actions} ${
                              person.total_actions === 1 ? "acción" : "acciones"
                            })`
                        : "Sin acciones registradas aún"}
                    </span>
                  </button>

                  {person.total_actions > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onFilterTimelineByPerson({
                          userId: person.user_id,
                          name: person.name,
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline cursor-pointer shrink-0"
                    >
                      <Filter size={11} aria-hidden="true" />
                      <span>Ver en bitácora</span>
                    </button>
                  )}
                </div>

                {isExpanded && person.actions.length > 0 && (
                  <ul className="space-y-1.5 pt-1 text-[11px] text-muted">
                    {person.actions.slice(0, 8).map((act) => (
                      <li
                        key={act.id}
                        className="flex items-start justify-between gap-2 bg-surface rounded-xl px-2.5 py-1.5 border border-border/60"
                      >
                        <span className="text-fg leading-snug">{act.description}</span>
                        <span
                          className="font-mono text-[10px] text-muted shrink-0 tabular-nums"
                          title={formatExactDate(act.occurred_at)}
                        >
                          {formatUserTime(act.occurred_at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  if (!collapsible) {
    return content;
  }

  return (
    <section
      aria-label="Personas y equipo"
      className="rounded-2xl border border-border bg-surface overflow-hidden text-xs"
    >
      <button
        type="button"
        aria-expanded={panelOpen}
        onClick={(e) => {
          if (e.detail > 0) e.currentTarget.blur();
          setPanelOpen((v) => !v);
        }}
        className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-surface-2/40 transition-colors cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Users size={14} className="text-muted shrink-0" aria-hidden="true" />
            <span className="font-semibold text-fg">Personas y equipo</span>
            <span className="text-[11px] text-muted tabular-nums">
              · {formatAssignedCount(respondersCount)}
            </span>
          </div>
          {!panelOpen && (
            <p className="text-[11px] text-muted truncate mt-0.5 pl-5">
              {summaryLine}
            </p>
          )}
        </div>
        <ChevronDown
          size={14}
          className={`text-muted shrink-0 transition-transform ${panelOpen ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {panelOpen && (
        <div className="px-4 pb-4 pt-2 border-t border-border/60">{content}</div>
      )}
    </section>
  );
}
