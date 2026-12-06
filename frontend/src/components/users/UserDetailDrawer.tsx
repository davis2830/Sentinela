import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import AdminButton from "../common/AdminButton";
import {
  ModuleListSkeleton,
  RelativeTime,
  ResourceDetailDrawer,
  StatusPill,
  formatExactDate,
  formatUserDateTime,
} from "../common/module";
import type { Team, TeamMember, UpdateUserPayload } from "../../types/users";
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  History,
  Layers,
  Loader2,
  Lock,
  Mail,
  Power,
  Save,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  User,
  UserCheck,
} from "lucide-react";

interface UserDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  member: TeamMember | null;
  availableTeams: Team[];
  onUpdateMember: (memberId: string, payload: UpdateUserPayload) => Promise<void>;
  onToggleActive: (member: TeamMember) => void;
  onResendInvite: (member: TeamMember) => void;
  onDelete: (member: TeamMember) => void;
  currentUserId?: string;
  isResending?: boolean;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
}

interface AuditLogItem {
  id: string;
  user_email: string;
  action: string;
  module: string;
  description: string;
  result: string;
  ip_address: string;
  created_at?: string;
  timestamp?: string;
}

const DRAWER_TABS = [
  { id: "profile", label: "Perfil", icon: User },
  { id: "teams_role", label: "Equipos y rol", icon: Layers },
  { id: "audit", label: "Actividad", icon: History },
  { id: "security", label: "Seguridad", icon: Lock },
] as const;

type DrawerTabId = (typeof DRAWER_TABS)[number]["id"];

export default function UserDetailDrawer({
  isOpen,
  onClose,
  member,
  availableTeams,
  onUpdateMember,
  onToggleActive,
  onResendInvite,
  onDelete,
  currentUserId,
  isResending,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
}: UserDetailDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTabId>("profile");
  const [selectedRole, setSelectedRole] = useState(member?.role || "member");
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>([]);
  const [isSavingRoleTeams, setIsSavingRoleTeams] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    if (member) {
      setSelectedRole(member.role || "member");
      setSelectedTeamIds((member.teams || []).map((t) => t.id));
      setActiveTab("profile");
      setSaveSuccess(false);
    }
  }, [member]);

  const { data: auditLogs, isLoading: isLoadingAudit } = useQuery<AuditLogItem[]>({
    queryKey: ["user-audit-logs", member?.email],
    queryFn: async () => {
      if (!member?.email) return [];
      try {
        const response = await api.get("audit-logs/");
        const allLogs = (response.data?.data || []) as AuditLogItem[];
        return allLogs.filter(
          (log) => log.user_email?.toLowerCase() === member.email.toLowerCase()
        );
      } catch {
        return [];
      }
    },
    enabled: isOpen && !!member?.email && activeTab === "audit",
  });

  if (!isOpen || !member) return null;

  const isSelf = currentUserId === member.id;
  const isPending = member.status_code === "pending";
  const fullName =
    `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Sin nombre asignado";

  const getInitials = () => {
    const f = member.first_name ? member.first_name[0].toUpperCase() : "";
    const l = member.last_name ? member.last_name[0].toUpperCase() : "";
    return f || l ? `${f}${l}` : member.email.slice(0, 2).toUpperCase();
  };

  const handleSaveRoleTeams = async () => {
    if (member.is_invitation) {
      alert(
        "Las invitaciones pendientes no soportan edición directa de equipos hasta ser aceptadas."
      );
      return;
    }
    setIsSavingRoleTeams(true);
    try {
      await onUpdateMember(member.id, {
        role: selectedRole,
        team_ids: selectedTeamIds,
      });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (caughtError: unknown) {
      const err = apiFailure(caughtError);
      alert(err.response?.data?.message || err.message || "Error al actualizar rol y equipos.");
    } finally {
      setIsSavingRoleTeams(false);
    }
  };

  const toggleTeam = (teamId: string) => {
    setSelectedTeamIds((prev) =>
      prev.includes(teamId) ? prev.filter((id) => id !== teamId) : [...prev, teamId]
    );
  };

  const statusMeta =
    member.status_code === "pending"
      ? { label: "Pendiente", tone: "warning" as const, shape: "clock" as const }
      : member.status_code === "active"
      ? { label: "Activo", tone: "success" as const, shape: "check" as const }
      : { label: "Inactivo", tone: "danger" as const, shape: "revoked" as const };

  return (
    <ResourceDetailDrawer
      focusKey={member.id}
      ariaLabel={`Detalle de ${fullName}`}
      title={fullName !== "Sin nombre asignado" ? fullName : member.email}
      titleBadge={
        isSelf ? (
          <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent font-mono text-[11px] font-semibold">
            Tú
          </span>
        ) : undefined
      }
      status={statusMeta}
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={onPrev}
      onNext={onNext}
      prevLabel="Integrante anterior"
      nextLabel="Siguiente integrante"
      onClose={onClose}
      headerExtra={
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-muted font-mono">
            <Mail size={12} className="text-accent shrink-0" />
            <span className="truncate">{member.email}</span>
          </div>

          <div
            role="tablist"
            aria-label="Secciones de integrante"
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
    >
      {activeTab === "profile" && (
        <div className="space-y-5">
          <div className="flex items-center gap-4 p-4 rounded-2xl bg-surface-2/60 border border-border">
            <div className="w-14 h-14 rounded-2xl bg-accent/10 border border-accent/30 flex items-center justify-center text-accent font-semibold text-lg font-mono shrink-0">
              {getInitials()}
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-semibold text-fg truncate">{fullName}</h3>
              <p className="text-xs text-muted font-mono truncate">{member.email}</p>
              <div className="flex items-center gap-2 mt-1.5 text-xs text-muted">
                <Calendar size={12} className="shrink-0" />
                {member.date_joined ? (
                  <span title={formatExactDate(member.date_joined)}>
                    Alta: {formatUserDateTime(member.date_joined)}
                  </span>
                ) : (
                  <span>Alta: Desconocida</span>
                )}
              </div>
            </div>
          </div>

          {isPending && (
            <div className="p-4 rounded-2xl bg-warn/10 border border-warn/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={16} className="text-warn shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-semibold text-fg">Invitación por correo pendiente</h4>
                  <p className="text-xs text-muted mt-0.5">
                    El usuario aún no ha aceptado su enlace de acceso enviado por correo.
                  </p>
                </div>
              </div>
              <AdminButton
                type="button"
                onClick={() => onResendInvite(member)}
                disabled={isResending}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-warn/20 text-warn hover:bg-warn/30 transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
              >
                {isResending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                Reenviar enlace
              </AdminButton>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-surface-2/50 border border-border space-y-1">
              <p className="text-xs text-muted">Nombre</p>
              <p className="text-xs font-semibold text-fg">{member.first_name || "—"}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-surface-2/50 border border-border space-y-1">
              <p className="text-xs text-muted">Apellidos</p>
              <p className="text-xs font-semibold text-fg">{member.last_name || "—"}</p>
            </div>
            <div className="p-3.5 rounded-xl bg-surface-2/50 border border-border space-y-1">
              <p className="text-xs text-muted">Rol actual</p>
              <p className="text-xs font-semibold text-fg capitalize">
                {member.role === "admin"
                  ? "Administrador"
                  : member.role === "operator" || member.role === "member"
                  ? "Operador"
                  : "Visualizador"}
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-surface-2/50 border border-border space-y-1">
              <p className="text-xs text-muted">Último inicio de sesión</p>
              <div className="text-xs text-fg flex items-center gap-1.5">
                <Clock size={12} className="text-muted shrink-0" />
                {member.last_login ? (
                  <span title={formatExactDate(member.last_login)}>
                    {formatUserDateTime(member.last_login)}
                  </span>
                ) : (
                  <span className="text-muted">Sin registros</span>
                )}
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-surface-2/50 border border-border space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-fg flex items-center gap-2">
                <Layers size={14} className="text-accent" />
                Equipos asociados ({member.teams?.length || 0})
              </h4>
              <button
                type="button"
                onClick={() => setActiveTab("teams_role")}
                className="text-xs font-medium text-accent hover:underline cursor-pointer"
              >
                Gestionar
              </button>
            </div>
            {member.teams && member.teams.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {member.teams.map((team) => (
                  <span
                    key={team.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-surface border border-border text-fg"
                  >
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: team.color || "var(--color-accent)" }}
                    />
                    {team.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted">
                El usuario no pertenece a ningún equipo actualmente.
              </p>
            )}
          </div>
        </div>
      )}

      {activeTab === "teams_role" && (
        <div className="space-y-5">
          {member.is_invitation && (
            <div className="p-3.5 rounded-xl bg-warn/10 border border-warn/30 text-warn text-xs flex items-center gap-2">
              <AlertTriangle size={15} className="shrink-0" />
              <span>
                Esta cuenta es una invitación pendiente. Los equipos y roles podrán actualizarse cuando el usuario complete su registro.
              </span>
            </div>
          )}

          <div className="space-y-2.5">
            <label className="text-xs font-semibold text-fg flex items-center gap-2">
              <Shield size={14} className="text-accent" />
              Rol y nivel de privilegios
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                {
                  id: "admin",
                  name: "Administrador",
                  desc: "Acceso total a configuración, usuarios y alertas",
                  icon: <ShieldCheck size={15} className="text-accent" />,
                },
                {
                  id: "operator",
                  name: "Operador",
                  desc: "Gestión operativa, incidentes y escaneos",
                  icon: <UserCheck size={15} className="text-ok" />,
                },
                {
                  id: "viewer",
                  name: "Visualizador",
                  desc: "Solo lectura de métricas y telemetría",
                  icon: <Shield size={15} className="text-muted" />,
                },
              ].map((roleOption) => {
                const isSelected = selectedRole === roleOption.id;
                return (
                  <AdminButton
                    key={roleOption.id}
                    type="button"
                    disabled={member.is_invitation}
                    onClick={() => setSelectedRole(roleOption.id)}
                    className={`p-3 rounded-xl border text-left transition-colors flex flex-col justify-between cursor-pointer ${
                      isSelected
                        ? "bg-accent/10 border-accent ring-1 ring-accent/30"
                        : "bg-surface border-border hover:border-border-input"
                    } ${member.is_invitation ? "opacity-50 cursor-not-allowed" : ""}`}
                  >
                    <div className="flex items-center justify-between w-full mb-1.5">
                      <div className="flex items-center gap-1.5">
                        {roleOption.icon}
                        <span className="text-xs font-semibold text-fg">{roleOption.name}</span>
                      </div>
                      {isSelected && (
                        <span className="w-4 h-4 rounded-full bg-accent text-accent-fg flex items-center justify-center">
                          <Check size={10} />
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted leading-snug">{roleOption.desc}</p>
                  </AdminButton>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-fg flex items-center gap-2">
                <Layers size={14} className="text-accent" />
                Asignación a equipos
              </label>
              <span className="text-xs font-mono text-muted">
                {selectedTeamIds.length} seleccionados
              </span>
            </div>

            {availableTeams.length === 0 ? (
              <div className="p-6 rounded-2xl bg-surface-2/50 border border-border text-center space-y-1">
                <p className="text-xs font-medium text-fg">No hay equipos creados todavía</p>
                <p className="text-xs text-muted">
                  Crea un equipo en la pestaña de Equipos para asignarlo aquí.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {availableTeams.map((team) => {
                  const isChecked = selectedTeamIds.includes(team.id);
                  return (
                    <AdminButton
                      key={team.id}
                      type="button"
                      disabled={member.is_invitation}
                      onClick={() => toggleTeam(team.id)}
                      className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between cursor-pointer ${
                        isChecked
                          ? "bg-accent/[0.06] border-accent"
                          : "bg-surface border-border hover:border-border-input"
                      } ${member.is_invitation ? "opacity-50 cursor-not-allowed" : ""}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: team.color || "var(--color-accent)" }}
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-fg truncate">{team.name}</p>
                          <p className="text-xs text-muted">{team.member_count || 0} integrantes</p>
                        </div>
                      </div>
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center transition-colors shrink-0 ${
                          isChecked
                            ? "bg-accent text-accent-fg"
                            : "border border-border-input bg-surface-2"
                        }`}
                      >
                        {isChecked && <Check size={10} strokeWidth={3} />}
                      </span>
                    </AdminButton>
                  );
                })}
              </div>
            )}
          </div>

          {!member.is_invitation && (
            <div className="pt-3 flex items-center justify-between border-t border-border">
              {saveSuccess ? (
                <span className="text-xs font-medium text-ok flex items-center gap-1">
                  <CheckCircle2 size={14} /> Cambios guardados
                </span>
              ) : (
                <span className="text-xs text-muted">
                  Los cambios se aplican de forma inmediata.
                </span>
              )}
              <AdminButton
                type="button"
                onClick={handleSaveRoleTeams}
                disabled={isSavingRoleTeams}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-accent text-accent-fg hover:bg-accent/90 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isSavingRoleTeams ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Guardando...
                  </>
                ) : (
                  <>
                    <Save size={13} /> Guardar cambios
                  </>
                )}
              </AdminButton>
            </div>
          )}
        </div>
      )}

      {activeTab === "audit" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-fg flex items-center gap-2">
              <History size={14} className="text-accent" />
              Historial de eventos
            </h4>
            <span className="text-xs font-mono text-muted tabular-nums">
              {auditLogs?.length || 0} eventos
            </span>
          </div>

          {isLoadingAudit ? (
            <ModuleListSkeleton
              embedded
              viewMode="table"
              density="compact"
              count={4}
              columns={2}
              hasCheckbox={false}
              label="Consultando bitácora de auditoría..."
            />
          ) : !auditLogs || auditLogs.length === 0 ? (
            <div className="p-8 rounded-2xl bg-surface-2/50 border border-border text-center space-y-1.5">
              <History size={26} className="text-muted mx-auto opacity-50" />
              <p className="text-xs font-medium text-fg">Sin actividad reciente registrada</p>
              <p className="text-xs text-muted max-w-sm mx-auto">
                No se encontraron eventos de auditoría para {member.email}.
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {auditLogs.map((log) => {
                const ts = log.timestamp || log.created_at;
                return (
                  <div
                    key={log.id}
                    className="p-3 rounded-xl bg-surface-2/50 border border-border space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-fg font-mono truncate">
                        {log.action}
                      </span>
                      <StatusPill
                        tone={log.result === "success" ? "success" : "danger"}
                        shape={log.result === "success" ? "check" : "error"}
                        label={log.result === "success" ? "Éxito" : "Fallo"}
                        size="xs"
                      />
                    </div>
                    <p className="text-xs text-muted">{log.description}</p>
                    <div className="flex items-center justify-between text-xs font-mono text-muted pt-1">
                      <span>Módulo: {log.module || "General"}</span>
                      {ts ? <RelativeTime value={ts} /> : <span>—</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "security" && (
        <div className="space-y-5">
          <div className="p-4 rounded-2xl bg-surface-2/50 border border-border space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-semibold text-fg">Estado de autenticación</h4>
                <p className="text-xs text-muted mt-0.5">
                  Controla la capacidad del usuario de iniciar sesión en Sentinel.
                </p>
              </div>
              <StatusPill
                tone={statusMeta.tone}
                shape={statusMeta.shape}
                label={statusMeta.label}
                size="xs"
              />
            </div>

            {!member.is_invitation && !isSelf && (
              <div className="pt-3 border-t border-border flex items-center justify-between gap-3">
                <span className="text-xs text-muted">
                  {member.is_active
                    ? "La cuenta está activa"
                    : "La cuenta está suspendida temporalmente"}
                </span>
                <AdminButton
                  type="button"
                  onClick={() => onToggleActive(member)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    member.is_active
                      ? "bg-down/10 text-down border border-down/30 hover:bg-down/20"
                      : "bg-ok/10 text-ok border border-ok/30 hover:bg-ok/20"
                  }`}
                >
                  <Power size={13} />
                  {member.is_active ? "Suspender acceso" : "Habilitar acceso"}
                </AdminButton>
              </div>
            )}
          </div>

          {isPending && (
            <div className="p-4 rounded-2xl bg-surface-2/50 border border-border space-y-3">
              <h4 className="text-xs font-semibold text-fg flex items-center gap-2">
                <Send size={14} className="text-accent" />
                Despachar invitación por correo
              </h4>
              <p className="text-xs text-muted">
                Si el destinatario no recibió el correo o el token expiró, envía un nuevo enlace a{" "}
                <span className="font-mono text-fg">{member.email}</span>.
              </p>
              <AdminButton
                type="button"
                onClick={() => onResendInvite(member)}
                disabled={isResending}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-accent text-accent-fg hover:bg-accent/90 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isResending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                Reenviar enlace
              </AdminButton>
            </div>
          )}

          <div className="p-4 rounded-2xl bg-down/5 border border-down/30 space-y-3">
            <h4 className="text-xs font-semibold text-down flex items-center gap-2">
              <Trash2 size={14} />
              Zona de peligro
            </h4>
            <p className="text-xs text-muted">
              {member.is_invitation
                ? "Revocar esta invitación cancelará inmediatamente el token de acceso."
                : "Eliminar a este usuario revocará permanentemente su acceso, desconectará sesiones activas y desvinculará sus cuadrillas."}
            </p>

            {isSelf ? (
              <div className="p-2.5 rounded-xl bg-surface-2 text-xs text-muted">
                No puedes eliminar tu propia cuenta en esta sesión activa.
              </div>
            ) : (
              <AdminButton
                type="button"
                onClick={() => {
                  onDelete(member);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-down/10 text-down border border-down/30 hover:bg-down/20 transition-colors cursor-pointer"
              >
                <Trash2 size={13} />
                {member.is_invitation ? "Revocar invitación" : "Eliminar usuario"}
              </AdminButton>
            )}
          </div>
        </div>
      )}
    </ResourceDetailDrawer>
  );
}
