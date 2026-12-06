import AdminButton from "../common/AdminButton";
import { TABLE_ACTION_BTN } from "../common/module";
import type { Team } from "../../types/users";
import {
  Activity,
  AlertTriangle,
  Crown,
  Edit2,
  Eye,
  Layers,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";

interface TeamsViewProps {
  teams: Team[];
  onSelectTeam: (team: Team) => void;
  onEditTeam: (team: Team) => void;
  onDeleteTeam: (team: Team) => void;
  onManageMembers: (team: Team) => void;
  onCreateTeam: () => void;
  onSeedDefaults?: () => void;
  isSeeding?: boolean;
}

export default function TeamsView({
  teams,
  onSelectTeam,
  onEditTeam,
  onDeleteTeam,
  onManageMembers,
  onCreateTeam,
  onSeedDefaults,
  isSeeding,
}: TeamsViewProps) {
  if (!teams || teams.length === 0) {
    return (
      <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl p-12 text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-accent/10 border border-accent/20 text-accent flex items-center justify-center mx-auto">
          <Layers size={28} />
        </div>
        <div>
          <h3 className="text-base font-semibold text-fg">
            No hay equipos de trabajo configurados
          </h3>
          <p className="text-xs text-muted max-w-md mx-auto mt-1 leading-relaxed">
            Organiza a tus operadores en cuadrillas especializadas (ej. SRE e Infraestructura, Soporte Nivel 1, SecOps) para delegar la propiedad de servicios e incidentes.
          </p>
        </div>

        <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
          {onSeedDefaults && (
            <AdminButton
              type="button"
              onClick={onSeedDefaults}
              disabled={isSeeding}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-input bg-surface px-4 py-2 text-xs font-medium text-fg hover:border-accent transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isSeeding ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              Aprovisionar cuadrillas sugeridas
            </AdminButton>
          )}

          <AdminButton
            type="button"
            onClick={onCreateTeam}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent/90 transition-colors cursor-pointer"
          >
            <Plus size={14} />
            Crear primer equipo
          </AdminButton>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1400px] mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <span className="text-xs text-muted">
          Mostrando <strong className="text-fg tabular-nums">{teams.length}</strong> cuadrillas operativas en la organización
        </span>
        <div className="flex items-center gap-2">
          {onSeedDefaults && (
            <AdminButton
              type="button"
              onClick={onSeedDefaults}
              disabled={isSeeding}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-input bg-surface px-3.5 py-1.5 text-xs font-medium text-fg hover:border-accent transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isSeeding ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
              Sugeridas
            </AdminButton>
          )}
          <AdminButton
            type="button"
            onClick={onCreateTeam}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent/90 transition-colors cursor-pointer"
          >
            <Plus size={14} />
            Nuevo equipo
          </AdminButton>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {teams.map((t) => {
          const members = t.members || [];
          const visibleMembers = members.slice(0, 4);
          const remainingCount = members.length - visibleMembers.length;
          const activeIncidents = t.assigned_incidents_count ?? 0;
          const assignedTargets = t.assigned_targets_count ?? 0;

          return (
            <div
              key={t.id}
              className="bg-surface border border-border hover:border-border-input rounded-2xl p-5 shadow-sm transition-colors flex flex-col justify-between group"
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-2.5">
                  <button
                    type="button"
                    onClick={() => onSelectTeam(t)}
                    className="flex items-center gap-2.5 cursor-pointer min-w-0 text-left focus-visible:outline-none focus-visible:underline"
                  >
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: t.color || "var(--color-accent)" }}
                    />
                    <h3 className="font-semibold text-fg text-sm group-hover:text-accent transition-colors truncate">
                      {t.name}
                    </h3>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <AdminButton
                      type="button"
                      onClick={() => onEditTeam(t)}
                      title="Editar equipo"
                      aria-label={`Editar equipo ${t.name}`}
                      className={`${TABLE_ACTION_BTN} text-muted hover:text-fg hover:bg-surface-2`}
                    >
                      <Edit2 size={13} />
                    </AdminButton>
                    <AdminButton
                      type="button"
                      onClick={() => onDeleteTeam(t)}
                      title="Eliminar equipo"
                      aria-label={`Eliminar equipo ${t.name}`}
                      className={`${TABLE_ACTION_BTN} text-muted hover:text-down hover:bg-surface-2`}
                    >
                      <Trash2 size={13} />
                    </AdminButton>
                  </div>
                </div>

                <p className="text-xs text-muted line-clamp-2 min-h-[32px] mb-3 leading-relaxed">
                  {t.description || "Sin descripción especificada para esta cuadrilla operativa."}
                </p>

                <div className="p-2.5 rounded-xl bg-surface-2 border border-border flex items-center justify-between mb-3 text-xs">
                  <span className="text-muted flex items-center gap-1.5">
                    <Crown size={12} className={t.lead ? "text-warn" : "text-muted"} />
                    Líder:
                  </span>
                  <span className="font-medium text-fg truncate max-w-[180px]">
                    {t.lead
                      ? `${t.lead.first_name || ""} ${t.lead.last_name || ""}`.trim() || t.lead.email
                      : "Sin asignar"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 mb-4">
                  <div
                    className={`p-2 rounded-xl border flex items-center justify-between ${
                      activeIncidents > 0
                        ? "bg-down/5 border-down/30"
                        : "bg-surface-2 border-border"
                    }`}
                  >
                    <span className="text-xs text-muted flex items-center gap-1">
                      <AlertTriangle
                        size={11}
                        className={activeIncidents > 0 ? "text-down" : "text-muted"}
                      />
                      Incidentes
                    </span>
                    <span
                      className={`text-xs font-mono font-semibold tabular-nums ${
                        activeIncidents > 0 ? "text-down" : "text-ok"
                      }`}
                    >
                      {activeIncidents}
                    </span>
                  </div>

                  <div className="p-2 rounded-xl bg-surface-2 border border-border flex items-center justify-between">
                    <span className="text-xs text-muted flex items-center gap-1">
                      <Activity size={11} className="text-accent" />
                      Servicios
                    </span>
                    <span className="text-xs font-mono font-semibold text-fg tabular-nums">
                      {assignedTargets}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 mb-2">
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span className="flex items-center gap-1">
                      <Users size={12} />
                      Integrantes
                    </span>
                    <span className="font-mono font-semibold text-fg tabular-nums">
                      {t.member_count ?? members.length}
                    </span>
                  </div>

                  <div className="flex items-center -space-x-2 overflow-hidden py-1">
                    {visibleMembers.length > 0 ? (
                      visibleMembers.map((m) => {
                        const initials =
                          ((m.first_name ? m.first_name[0] : "") +
                            (m.last_name ? m.last_name[0] : "")).toUpperCase() ||
                          m.email.slice(0, 2).toUpperCase();

                        return (
                          <div
                            key={m.id}
                            title={`${m.first_name || ""} ${m.last_name || ""} (${m.email})`}
                            className="w-7 h-7 rounded-full bg-surface-2 border-2 border-surface flex items-center justify-center font-semibold text-xs text-fg"
                          >
                            {initials}
                          </div>
                        );
                      })
                    ) : (
                      <span className="text-xs text-muted">Sin miembros asignados</span>
                    )}

                    {remainingCount > 0 && (
                      <div className="w-7 h-7 rounded-full bg-surface-2 border-2 border-surface flex items-center justify-center font-mono font-semibold text-xs text-accent">
                        +{remainingCount}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-border/60 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectTeam(t)}
                  className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 bg-surface-2 hover:bg-surface border border-border-input hover:border-accent text-fg rounded-full text-xs font-medium transition-colors cursor-pointer"
                >
                  <Eye size={13} className="text-accent" />
                  Inspeccionar
                </button>
                <AdminButton
                  type="button"
                  onClick={() => onManageMembers(t)}
                  title="Añadir o remover miembros"
                  aria-label={`Gestionar miembros de ${t.name}`}
                  className="p-2 bg-surface-2 hover:bg-surface border border-border-input text-muted hover:text-fg rounded-full transition-colors shrink-0 cursor-pointer"
                >
                  <UserPlus size={13} />
                </AdminButton>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
