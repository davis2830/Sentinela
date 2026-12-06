import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import { useAuthStore } from "../../store/authStore";
import AdminButton from "../common/AdminButton";
import {
  ModuleListSkeleton,
  ResourceDetailDrawer,
  StatusPill,
  TABLE_ACTION_BTN,
  formatExactDate,
  formatUserDateTime,
} from "../common/module";
import type { Incident } from "../../types/incidents";
import type { MonitoringTarget } from "../../types/monitoring";
import type { Team, TeamMember, UpdateTeamPayload } from "../../types/users";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Crown,
  Edit2,
  Layers,
  Loader2,
  Mail,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";

interface TeamDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  team: Team | null;
  availableMembers: TeamMember[];
  onUpdateTeam: (teamId: string, payload: UpdateTeamPayload) => Promise<void>;
  onDeleteTeam: (team: Team) => void;
  onEditTeam: (team: Team) => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
}

const DRAWER_TABS = [
  { id: "overview", label: "Resumen", icon: Layers },
  { id: "members", label: "Integrantes", icon: Users },
  { id: "services", label: "Servicios", icon: Activity },
  { id: "incidents", label: "Incidentes", icon: AlertTriangle },
] as const;

type DrawerTabId = (typeof DRAWER_TABS)[number]["id"];

export default function TeamDetailDrawer({
  isOpen,
  onClose,
  team,
  availableMembers,
  onUpdateTeam,
  onDeleteTeam,
  onEditTeam,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
}: TeamDetailDrawerProps) {
  const currentUser = useAuthStore((s) => s.user);
  const canManage = Boolean(currentUser?.is_staff || currentUser?.is_superuser);
  const [activeTab, setActiveTab] = useState<DrawerTabId>("overview");
  const [selectedNewMemberId, setSelectedNewMemberId] = useState("");
  const [isUpdatingMembers, setIsUpdatingMembers] = useState(false);

  useEffect(() => {
    if (team) {
      setActiveTab("overview");
      setSelectedNewMemberId("");
    }
  }, [team]);

  const { data: teamTargets = [], isLoading: isLoadingTargets } = useQuery<MonitoringTarget[]>({
    queryKey: ["team-targets", team?.id],
    queryFn: async () => {
      if (!team?.id) return [];
      try {
        const response = await api.get(`monitoring/?team_id=${team.id}`);
        return (response.data?.data || []) as MonitoringTarget[];
      } catch {
        return [];
      }
    },
    enabled: isOpen && !!team?.id && activeTab === "services",
  });

  const { data: teamIncidents = [], isLoading: isLoadingIncidents } = useQuery<Incident[]>({
    queryKey: ["team-incidents", team?.id],
    queryFn: async () => {
      if (!team?.id) return [];
      try {
        const response = await api.get("incidents/");
        const allIncidents = (response.data?.data || []) as Incident[];
        return allIncidents.filter((inc) => inc.assigned_team === team.id);
      } catch {
        return [];
      }
    },
    enabled: isOpen && !!team?.id && (activeTab === "incidents" || activeTab === "overview"),
  });

  if (!isOpen || !team) return null;

  const currentMemberIds = (team.members || []).map((m) => m.id);
  const candidateMembers = availableMembers.filter(
    (m) => !m.is_invitation && !currentMemberIds.includes(m.id)
  );
  const activeIncidents = teamIncidents.filter(
    (i) => i.status !== "closed" && i.status !== "resolved"
  );

  const handleSetLead = async (userId: string) => {
    setIsUpdatingMembers(true);
    try {
      await onUpdateTeam(team.id, { lead_id: userId });
    } catch (caughtError: unknown) {
      const err = apiFailure(caughtError);
      alert(err.response?.data?.message || "Error al designar líder del equipo.");
    } finally {
      setIsUpdatingMembers(false);
    }
  };

  const handleRemoveMember = async (userId: string) => {
    const updatedIds = currentMemberIds.filter((id) => id !== userId);
    setIsUpdatingMembers(true);
    try {
      const payload: UpdateTeamPayload = { member_ids: updatedIds };
      if (team.lead?.id === userId) {
        payload.lead_id = null;
      }
      await onUpdateTeam(team.id, payload);
    } catch (caughtError: unknown) {
      const err = apiFailure(caughtError);
      alert(err.response?.data?.message || "Error al remover integrante.");
    } finally {
      setIsUpdatingMembers(false);
    }
  };

  const handleAddMember = async () => {
    if (!selectedNewMemberId) return;
    setIsUpdatingMembers(true);
    try {
      await onUpdateTeam(team.id, { member_ids: [...currentMemberIds, selectedNewMemberId] });
      setSelectedNewMemberId("");
    } catch (caughtError: unknown) {
      const err = apiFailure(caughtError);
      alert(err.response?.data?.message || "Error al añadir integrante al equipo.");
    } finally {
      setIsUpdatingMembers(false);
    }
  };

  return (
    <ResourceDetailDrawer
      focusKey={team.id}
      ariaLabel={`Detalle de equipo ${team.name}`}
      title={team.name}
      status={{
        label: activeIncidents.length > 0 ? `${activeIncidents.length} incidentes` : "Operativo",
        tone: activeIncidents.length > 0 ? "danger" : "success",
        shape: activeIncidents.length > 0 ? "alert" : "check",
      }}
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={onPrev}
      onNext={onNext}
      prevLabel="Equipo anterior"
      nextLabel="Siguiente equipo"
      onClose={onClose}
      headerExtra={
        <div className="space-y-3">
          <p className="text-xs text-muted truncate">
            {team.description || "Cuadrilla operativa de Sentinel"}
          </p>

          <div
            role="tablist"
            aria-label="Secciones del equipo"
            className="flex items-center gap-1 border-b border-border overflow-x-auto -mx-5 px-5"
          >
            {DRAWER_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
                    active
                      ? "border-accent text-fg font-semibold"
                      : "border-transparent text-muted hover:text-fg font-medium"
                  }`}
                >
                  <Icon size={13} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      }
      footer={
        canManage ? (
          <div className="flex items-center justify-between gap-2">
            <AdminButton
              type="button"
              onClick={() => onEditTeam(team)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-surface border border-border-input text-fg hover:border-accent transition-colors cursor-pointer"
            >
              <Edit2 size={13} />
              Editar equipo
            </AdminButton>
            <AdminButton
              type="button"
              onClick={() => {
                onDeleteTeam(team);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-down/10 text-down border border-down/30 hover:bg-down/20 transition-colors cursor-pointer"
            >
              <Trash2 size={13} />
              Eliminar
            </AdminButton>
          </div>
        ) : undefined
      }
    >
      {activeTab === "overview" && (
        <div className="space-y-5">
          <div className="p-4 rounded-2xl bg-surface-2/60 border border-border flex items-center gap-4">
            <div
              className="w-12 h-12 rounded-2xl border border-border flex items-center justify-center shrink-0"
              style={{
                backgroundColor: `${team.color || "#10B981"}18`,
                color: team.color || "var(--color-accent)",
              }}
            >
              <Layers size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-semibold text-fg truncate">{team.name}</h3>
              <p className="text-xs text-muted mt-0.5 line-clamp-2">
                {team.description || "Cuadrilla técnica para soporte y operaciones en Sentinel."}
              </p>
              <div className="flex items-center gap-4 mt-2 text-xs text-muted flex-wrap">
                {team.created_at && (
                  <span
                    className="flex items-center gap-1"
                    title={formatExactDate(team.created_at)}
                  >
                    <Calendar size={12} /> Creado: {formatUserDateTime(team.created_at)}
                  </span>
                )}
                {team.contact_email && (
                  <span className="flex items-center gap-1 font-mono text-fg truncate">
                    <Mail size={12} className="text-accent" /> {team.contact_email}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="p-3 rounded-xl bg-surface-2/50 border border-border">
              <p className="text-xs text-muted">Integrantes</p>
              <p className="text-base font-semibold text-fg tabular-nums mt-0.5">
                {team.member_count ?? (team.members?.length || 0)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-surface-2/50 border border-border">
              <p className="text-xs text-muted">Incidentes activos</p>
              <p
                className={`text-base font-semibold tabular-nums mt-0.5 ${
                  activeIncidents.length > 0 ? "text-down" : "text-ok"
                }`}
              >
                {activeIncidents.length}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-surface-2/50 border border-border">
              <p className="text-xs text-muted">Servicios</p>
              <p className="text-base font-semibold text-fg tabular-nums mt-0.5">
                {team.assigned_targets_count ?? teamTargets.length}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-surface-2/50 border border-border space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-fg flex items-center gap-2">
                <Crown size={14} className="text-warn" />
                Líder de cuadrilla
              </h4>
              <button
                type="button"
                onClick={() => setActiveTab("members")}
                className="text-xs font-medium text-accent hover:underline cursor-pointer"
              >
                Gestionar
              </button>
            </div>

            {team.lead ? (
              <div className="flex items-center gap-3 p-3 rounded-xl bg-surface border border-border">
                <div className="w-9 h-9 rounded-xl bg-warn/10 border border-warn/30 text-warn flex items-center justify-center font-semibold text-xs font-mono shrink-0">
                  {((team.lead.first_name ? team.lead.first_name[0] : "") +
                    (team.lead.last_name ? team.lead.last_name[0] : "")).toUpperCase() ||
                    team.lead.email.slice(0, 2).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-fg truncate">
                    {`${team.lead.first_name || ""} ${team.lead.last_name || ""}`.trim() ||
                      team.lead.email}
                  </p>
                  <p className="text-xs text-muted font-mono truncate">{team.lead.email}</p>
                </div>
                <StatusPill tone="warning" shape="alert" label="Team Lead" size="xs" />
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-surface border border-border text-center space-y-1">
                <p className="text-xs text-fg font-medium">Sin líder designado</p>
                <p className="text-xs text-muted">
                  Nombra a un integrante como referente técnico desde la pestaña de Integrantes.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "members" && (
        <div className="space-y-5">
          {candidateMembers.length > 0 && canManage && (
            <div className="p-3 rounded-2xl bg-surface-2/60 border border-border flex items-center gap-2">
              <select
                value={selectedNewMemberId}
                onChange={(e) => setSelectedNewMemberId(e.target.value)}
                className="flex-1 bg-surface border border-border-input rounded-xl px-3 py-2 text-xs text-fg focus-visible:outline-none focus-visible:border-accent"
              >
                <option value="">Seleccionar operador para añadir...</option>
                {candidateMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {`${m.first_name || ""} ${m.last_name || ""}`.trim() || m.email} ({m.email})
                  </option>
                ))}
              </select>
              <AdminButton
                type="button"
                onClick={handleAddMember}
                disabled={!selectedNewMemberId || isUpdatingMembers}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-accent text-accent-fg hover:bg-accent/90 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isUpdatingMembers ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <UserPlus size={13} />
                )}
                Añadir
              </AdminButton>
            </div>
          )}

          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-fg flex items-center gap-2">
              <Users size={14} className="text-accent" />
              Miembros asignados ({team.members?.length || 0})
            </h4>

            {!team.members || team.members.length === 0 ? (
              <div className="p-8 rounded-2xl bg-surface-2/50 border border-border text-center space-y-1.5">
                <Users size={26} className="text-muted mx-auto opacity-50" />
                <p className="text-xs font-medium text-fg">Sin miembros asignados</p>
                <p className="text-xs text-muted max-w-sm mx-auto">
                  Selecciona operadores en el selector superior para integrarlos a este equipo.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {team.members.map((m) => {
                  const isLead = team.lead?.id === m.id;
                  const initials =
                    ((m.first_name ? m.first_name[0] : "") +
                      (m.last_name ? m.last_name[0] : "")).toUpperCase() ||
                    m.email.slice(0, 2).toUpperCase();

                  return (
                    <div
                      key={m.id}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                        isLead
                          ? "bg-warn/5 border-warn/30"
                          : "bg-surface-2/50 border-border"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-xl border flex items-center justify-center font-semibold text-xs font-mono shrink-0 ${
                            isLead
                              ? "bg-warn/10 border-warn/30 text-warn"
                              : "bg-surface border-border text-fg"
                          }`}
                        >
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-xs font-semibold text-fg truncate">
                              {`${m.first_name || ""} ${m.last_name || ""}`.trim() || m.email}
                            </p>
                            {isLead && <StatusPill tone="warning" shape="alert" label="Lead" size="xs" />}
                          </div>
                          <p className="text-xs text-muted font-mono truncate">{m.email}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!isLead && (
                          <AdminButton
                            type="button"
                            onClick={() => handleSetLead(m.id)}
                            disabled={isUpdatingMembers}
                            title="Designar como líder del equipo"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-muted hover:text-warn hover:bg-surface rounded-full transition-colors cursor-pointer"
                          >
                            <Crown size={12} />
                            <span className="hidden sm:inline">Líder</span>
                          </AdminButton>
                        )}
                        <AdminButton
                          type="button"
                          onClick={() => handleRemoveMember(m.id)}
                          disabled={isUpdatingMembers}
                          title="Remover de este equipo"
                          aria-label={`Remover a ${m.email}`}
                          className={`${TABLE_ACTION_BTN} text-muted hover:text-down hover:bg-surface`}
                        >
                          <UserMinus size={14} />
                        </AdminButton>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "services" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-fg flex items-center gap-2">
                <Activity size={14} className="text-accent" />
                Objetivos de monitoreo asignados
              </h4>
              <p className="text-xs text-muted mt-0.5">
                Servicios cuya disponibilidad está bajo tutela de este equipo.
              </p>
            </div>
            <Link
              to="/monitoring"
              onClick={onClose}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline shrink-0"
            >
              Ir a Uptime <ArrowUpRight size={13} />
            </Link>
          </div>

          {isLoadingTargets ? (
            <ModuleListSkeleton
              embedded
              viewMode="table"
              density="compact"
              count={4}
              columns={2}
              hasCheckbox={false}
              label="Consultando objetivos del equipo..."
            />
          ) : teamTargets.length === 0 ? (
            <div className="p-8 rounded-2xl bg-surface-2/50 border border-border text-center space-y-1.5">
              <Activity size={26} className="text-muted mx-auto opacity-50" />
              <p className="text-xs font-medium text-fg">Sin servicios asignados</p>
              <p className="text-xs text-muted max-w-sm mx-auto">
                Asocia objetivos de monitoreo a esta cuadrilla desde el módulo de Uptime.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {teamTargets.map((target) => {
                const isUp = target.last_status === "up";
                return (
                  <div
                    key={target.id}
                    className="p-3 rounded-xl bg-surface-2/50 border border-border flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isUp ? "bg-ok" : "bg-down"
                          }`}
                        />
                        <p className="text-xs font-semibold text-fg truncate">{target.name}</p>
                        <span className="text-[11px] uppercase font-mono px-1.5 py-0.5 rounded bg-surface border border-border text-muted">
                          {target.target_type}
                        </span>
                      </div>
                      <p className="text-xs text-muted font-mono truncate mt-0.5">
                        {target.endpoint}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`text-xs font-mono font-semibold tabular-nums ${
                          isUp ? "text-ok" : "text-down"
                        }`}
                      >
                        {target.last_latency ? `${Math.round(target.last_latency)} ms` : "—"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "incidents" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-fg flex items-center gap-2">
                <AlertTriangle size={14} className="text-down" />
                Incidentes asignados
              </h4>
              <p className="text-xs text-muted mt-0.5">
                Eventos escalados para investigación y mitigación por esta cuadrilla.
              </p>
            </div>
            <Link
              to="/incidents"
              onClick={onClose}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline shrink-0"
            >
              Ir a Incidentes <ArrowUpRight size={13} />
            </Link>
          </div>

          {isLoadingIncidents ? (
            <ModuleListSkeleton
              embedded
              viewMode="table"
              density="compact"
              count={4}
              columns={2}
              hasCheckbox={false}
              label="Consultando incidentes del equipo..."
            />
          ) : teamIncidents.length === 0 ? (
            <div className="p-8 rounded-2xl bg-surface-2/50 border border-border text-center space-y-1.5">
              <CheckCircle2 size={28} className="text-ok mx-auto" />
              <p className="text-xs font-medium text-fg">Sin incidentes asignados</p>
              <p className="text-xs text-muted max-w-sm mx-auto">
                No hay incidentes abiertos ni históricos vinculados a esta cuadrilla.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {teamIncidents.map((inc) => {
                const isCritical = inc.priority === "critical";
                const isResolved = inc.status === "resolved" || inc.status === "closed";

                return (
                  <div
                    key={inc.id}
                    className="p-3.5 rounded-xl bg-surface-2/50 border border-border space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusPill
                        tone={isCritical ? "danger" : "warning"}
                        shape={isCritical ? "error" : "alert"}
                        label={inc.priority}
                        size="xs"
                      />
                      <StatusPill
                        tone={isResolved ? "success" : "neutral"}
                        shape={isResolved ? "check" : "clock"}
                        label={inc.status}
                        size="xs"
                      />
                    </div>

                    <h5 className="text-xs font-semibold text-fg">{inc.title}</h5>

                    <div className="flex items-center justify-between text-xs text-muted pt-1 border-t border-border/50">
                      <span>Operador: {inc.assigned_to_name || "Sin asignar"}</span>
                      <span
                        className="font-mono"
                        title={formatExactDate(inc.opened_at)}
                      >
                        {formatUserDateTime(inc.opened_at)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </ResourceDetailDrawer>
  );
}
