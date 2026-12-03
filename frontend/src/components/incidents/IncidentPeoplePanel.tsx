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
}

const ROLE_LABELS: Record<IncidentResponderRole | "contributor", string> = {
  commander: "Responsable",
  responder: "Participante",
  observer: "Observador",
  contributor: "Colaborador",
};

function getInitials(name: string): string {
  const parts = (name || "?").trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return (parts[0] || "?").slice(0, 2).toUpperCase();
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
}: IncidentPeoplePanelProps) {
  const currentUserId = useAuthStore((s) => s.user?.id);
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
  const existingUserIds = (incident.responders || [])
    .map((r) => r.user)
    .filter((id): id is string => Boolean(id));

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

  return (
    <div className="space-y-4 text-xs">
      {/* Team & Add Responder Card */}
      <div className="bg-surface-2/60 border border-border rounded-2xl p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-semibold text-fg flex items-center gap-1.5">
            <Users size={14} className="text-accent" />
            Personas asignadas y equipo
          </h4>
          <span className="text-[11px] text-muted font-mono">
            {incident.responders?.length || 0} asignados
          </span>
        </div>

        {errorMsg && (
          <div className="p-2.5 rounded-xl bg-down/10 border border-down/30 text-down flex items-center gap-2">
            <AlertTriangle size={13} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Squad selector — auto-saves on selection with inline undo */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="font-medium text-muted flex items-center gap-1">
              <Layers size={12} className="text-muted" />
              Equipo responsable
            </label>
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
          <select
            value={teamAssigneeState}
            disabled={isSavingTeam}
            onChange={(e) => void handleSelectTeam(e.target.value)}
            className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-xs text-fg focus:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:opacity-60"
          >
            <option value="">-- Sin equipo --</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        {/* Add person */}
        <div className="pt-3 border-t border-border space-y-2">
          <span className="block font-medium text-muted flex items-center gap-1">
            <UserPlus size={12} className="text-accent" />
            Asignar persona al incidente
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_auto] gap-2 items-center">
            <MemberPicker
              value={newUserId}
              onChange={setNewUserId}
              excludeIds={existingUserIds}
              placeholder="Buscar integrante..."
            />
            <select
              aria-label="Rol en el incidente"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as IncidentResponderRole)}
              className="w-full min-h-9 bg-surface border border-border-input rounded-xl px-2.5 py-1.5 text-xs text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
            >
              <option value="commander">Responsable</option>
              <option value="responder">Participante</option>
              <option value="observer">Observador</option>
            </select>
            <AdminButton
              capability="incidents.update"
              type="button"
              disabled={!newUserId || busyKey === "add"}
              onClick={() => void handleAddResponder()}
              className="px-3.5 min-h-9 bg-accent text-accent-fg font-semibold rounded-xl text-xs inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50 cursor-pointer"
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

      {/* Per-person activity & individual response time */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-semibold text-fg">
            Actividad y tiempo de respuesta por persona
          </h4>
          <span className="text-[11px] text-muted">
            Medido desde su asignación
          </span>
        </div>

        {people.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface-2/40 p-6 text-center text-muted">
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

            return (
              <div
                key={pKey}
                className="rounded-2xl border border-border bg-surface p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-full bg-accent/15 text-accent border border-accent/30 text-xs font-bold flex items-center justify-center shrink-0">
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
                              : "bg-surface-2 text-muted border-border"
                          }`}
                        >
                          {ROLE_LABELS[person.role]}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-muted flex-wrap">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock size={11} />
                          {person.response_minutes !== null
                            ? `Respondió en ${formatIncidentDuration(person.response_minutes)}`
                            : person.assigned_at
                            ? "Sin respuesta aún"
                            : "Intervino sin asignación previa"}
                        </span>
                        <span>·</span>
                        <span>
                          {person.notes_count} notas · {person.status_changes_count} cambios de estado
                          {person.rca_updates_count > 0 ? ` · ${person.rca_updates_count} RCA` : ""}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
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
                        <select
                          aria-label={`Cambiar rol de ${person.name}`}
                          disabled={busyKey === `role:${person.user_id}`}
                          value={person.role}
                          onChange={(e) =>
                            void handleChangeRole(
                              person.user_id!,
                              e.target.value as IncidentResponderRole
                            )
                          }
                          className="px-2 py-1 rounded-lg bg-surface-2 border border-border text-[11px] text-fg cursor-pointer disabled:opacity-50"
                        >
                          <option value="commander">Responsable</option>
                          <option value="responder">Participante</option>
                          <option value="observer">Observador</option>
                        </select>
                        <AdminButton
                          capability="incidents.update"
                          type="button"
                          title="Remover del incidente"
                          disabled={busyKey === `del:${person.user_id}`}
                          onClick={() => void handleRemoveResponder(person.user_id!)}
                          className="p-1.5 rounded-lg border border-border bg-surface-2 text-muted hover:text-down hover:border-down/40 cursor-pointer !min-h-0"
                        >
                          <Trash2 size={12} />
                        </AdminButton>
                      </>
                    )}
                  </div>
                </div>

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
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline cursor-pointer"
                    >
                      <Filter size={11} />
                      <span>Ver en bitácora</span>
                    </button>
                  )}
                </div>

                {isExpanded && person.actions.length > 0 && (
                  <ul className="space-y-1.5 pt-1 text-[11px] text-muted">
                    {person.actions.slice(0, 8).map((act) => (
                      <li
                        key={act.id}
                        className="flex items-start justify-between gap-2 bg-surface-2/60 rounded-xl px-2.5 py-1.5"
                      >
                        <span className="text-fg leading-snug">{act.description}</span>
                        <span
                          className="font-mono text-[10px] text-muted shrink-0"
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
}
