import { useAuthStore } from "../../store/authStore";
import AdminButton from "../common/AdminButton";
import {
  RelativeTime,
  RowActionMenu,
  SelectionCheckbox,
  StatusPill,
  TABLE_ACTION_BTN,
  TABLE_CELL,
  TABLE_CHECK_CELL,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  formatExactDate,
  formatUserDateTime,
  getTableRowClass,
  type RowActionMenuItem,
  type TableDensity,
} from "../common/module";
import type { TeamMember } from "../../types/users";
import {
  Edit2,
  Eye,
  Power,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
} from "lucide-react";

interface UserTableViewProps {
  members: TeamMember[];
  selectedIds: string[];
  density?: TableDensity;
  onToggleSelect: (member: TeamMember) => void;
  onSelectAllToggle: () => void;
  onSelectMember: (member: TeamMember) => void;
  onToggleActive: (member: TeamMember) => void;
  onEdit: (member: TeamMember) => void;
  onDelete: (member: TeamMember) => void;
  onResendInvite: (member: TeamMember) => void;
  currentUserId?: string;
  resendingId?: string | null;
}

function getInitials(m: TeamMember) {
  const f = m.first_name ? m.first_name[0].toUpperCase() : "";
  const l = m.last_name ? m.last_name[0].toUpperCase() : "";
  return f || l ? `${f}${l}` : m.email.slice(0, 2).toUpperCase();
}

function getRoleMeta(role: string) {
  switch (role) {
    case "admin":
      return {
        label: "Administrador",
        classes: "bg-accent/10 text-accent border-accent/30",
        icon: <Shield size={12} className="shrink-0" />,
      };
    case "operator":
    case "member":
      return {
        label: "Operador",
        classes: "bg-ok/10 text-ok border-ok/30",
        icon: <ShieldCheck size={12} className="shrink-0" />,
      };
    case "viewer":
    default:
      return {
        label: "Visualizador",
        classes: "bg-surface-2 text-muted border-border-input",
        icon: <UserCheck size={12} className="shrink-0" />,
      };
  }
}

export default function UserTableView({
  members,
  selectedIds,
  density = "compact",
  onToggleSelect,
  onSelectAllToggle,
  onSelectMember,
  onToggleActive,
  onEdit,
  onDelete,
  onResendInvite,
  currentUserId,
  resendingId,
}: UserTableViewProps) {
  const currentUser = useAuthStore((s) => s.user);
  const canManage = Boolean(currentUser?.is_staff || currentUser?.is_superuser);
  const selectableMembers = members.filter((m) => m.id !== currentUserId);
  const isAllSelected =
    selectableMembers.length > 0 &&
    selectableMembers.every((m) => selectedIds.includes(m.id));

  return (
    <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl overflow-hidden shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={`${TABLE_HEAD_ROW} border-b border-border text-muted font-medium`}>
              <th className={TABLE_CHECK_CELL}>
                <SelectionCheckbox
                  checked={isAllSelected}
                  label={isAllSelected ? "Deseleccionar todos los integrantes" : "Seleccionar todos los integrantes"}
                  onChange={() => onSelectAllToggle()}
                />
              </th>
              <th className={`${TABLE_HEAD_CELL} w-full`}>Usuario</th>
              <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Rol</th>
              <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Equipos</th>
              <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Estado</th>
              <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Último acceso</th>
              <th className={`${TABLE_HEAD_CELL} text-right whitespace-nowrap`}>Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50 font-sans">
            {members.map((m) => {
              const isSelected = selectedIds.includes(m.id);
              const roleMeta = getRoleMeta(m.role);
              const isSelf = currentUserId === m.id;
              const isPending = m.status_code === "pending";
              const fullName =
                m.first_name || m.last_name
                  ? `${m.first_name} ${m.last_name}`.trim()
                  : m.email;
              const borderClass = isPending
                ? "border-l-warn"
                : m.is_active
                ? "border-l-ok"
                : "border-l-down";

              const menuItems: RowActionMenuItem[] = [
                {
                  id: "view",
                  label: "Ver detalle",
                  icon: <Eye size={14} />,
                  onClick: () => onSelectMember(m),
                },
              ];

              if (canManage) {
                if (isPending) {
                  menuItems.push({
                    id: "resend",
                    label: resendingId === m.id ? "Reenviando invitación..." : "Reenviar invitación",
                    icon: <Send size={14} />,
                    disabled: resendingId === m.id,
                    onClick: () => onResendInvite(m),
                  });
                } else {
                  menuItems.push({
                    id: "edit",
                    label: "Editar usuario y rol",
                    icon: <Edit2 size={14} />,
                    onClick: () => onEdit(m),
                  });
                  if (!isSelf) {
                    menuItems.push({
                      id: "toggle-active",
                      label: m.is_active ? "Suspender cuenta" : "Habilitar cuenta",
                      icon: <Power size={14} />,
                      onClick: () => onToggleActive(m),
                    });
                  }
                }
                if (!isSelf) {
                  menuItems.push({
                    id: "delete",
                    label: isPending ? "Revocar invitación" : "Eliminar usuario",
                    icon: <Trash2 size={14} />,
                    danger: true,
                    dividerBefore: true,
                    onClick: () => onDelete(m),
                  });
                }
              }

              return (
                <tr
                  key={m.id}
                  tabIndex={0}
                  onClick={() => onSelectMember(m)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      onSelectMember(m);
                    }
                  }}
                  className={`${getTableRowClass(density)} [&_td]:py-0 border-l-2 ${borderClass} group cursor-pointer transition-colors hover:bg-surface-2/60 focus-visible:outline-none focus-visible:bg-surface-2/80 ${
                    isSelected ? "bg-accent/[0.05]" : ""
                  }`}
                >
                  <td className={TABLE_CHECK_CELL}>
                    <SelectionCheckbox
                      checked={isSelected}
                      label={`Seleccionar a ${fullName}`}
                      className={isSelf ? "opacity-30 pointer-events-none" : ""}
                      onChange={() => {
                        if (!isSelf) onToggleSelect(m);
                      }}
                    />
                  </td>

                  <td className={`${TABLE_CELL} w-full max-w-0`}>
                    <div className="flex items-center gap-2.5 min-w-0 py-1">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center font-semibold text-xs shrink-0 border ${
                          isPending
                            ? "bg-warn/10 text-warn border-warn/30"
                            : m.role === "admin"
                            ? "bg-accent/10 text-accent border-accent/30"
                            : "bg-surface-2 text-fg border-border"
                        }`}
                      >
                        {getInitials(m)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-medium text-sm text-fg group-hover:text-accent transition-colors truncate">
                            {fullName}
                          </span>
                          {isSelf && (
                            <span className="px-1.5 py-0.2 rounded bg-surface-2 text-muted font-mono text-[11px] border border-border shrink-0">
                              Tú
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 min-w-0 text-xs text-muted">
                          <span className="font-mono truncate">{m.email}</span>
                          {density === "comfortable" && m.date_joined && (
                            <span
                              className="hidden sm:inline shrink-0 text-muted/80"
                              title={formatExactDate(m.date_joined)}
                            >
                              · Alta {formatUserDateTime(m.date_joined)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${roleMeta.classes}`}
                    >
                      {roleMeta.icon}
                      {roleMeta.label}
                    </span>
                  </td>

                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
                    {m.teams && m.teams.length > 0 ? (
                      <div className="flex items-center gap-1 flex-wrap max-w-[200px]">
                        {m.teams.slice(0, 2).map((t) => (
                          <span
                            key={t.id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border border-border bg-surface-2 text-fg"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: t.color || "var(--color-accent)" }}
                            />
                            <span className="truncate max-w-[90px]">{t.name}</span>
                          </span>
                        ))}
                        {m.teams.length > 2 && (
                          <span className="text-xs text-muted font-mono">
                            +{m.teams.length - 2}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-muted">Sin equipo</span>
                    )}
                  </td>

                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
                    {isPending ? (
                      <StatusPill tone="warning" shape="clock" label="Pendiente" size="xs" />
                    ) : m.is_active ? (
                      <StatusPill tone="success" shape="check" label="Activo" size="xs" />
                    ) : (
                      <StatusPill tone="danger" shape="revoked" label="Inactivo" size="xs" />
                    )}
                  </td>

                  <td className={`${TABLE_CELL} whitespace-nowrap text-xs text-muted tabular-nums`}>
                    {m.last_login ? (
                      <RelativeTime value={m.last_login} />
                    ) : (
                      <span>Sin acceso</span>
                    )}
                  </td>

                  <td
                    className={`${TABLE_CELL} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end gap-1 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
                      {!isPending && canManage && (
                        <AdminButton
                          type="button"
                          onClick={() => onEdit(m)}
                          title="Editar usuario"
                          aria-label={`Editar ${fullName}`}
                          className={`${TABLE_ACTION_BTN} text-muted hover:text-fg hover:bg-surface-2`}
                        >
                          <Edit2 size={14} />
                        </AdminButton>
                      )}
                      {isPending && canManage && (
                        <AdminButton
                          type="button"
                          onClick={() => onResendInvite(m)}
                          disabled={resendingId === m.id}
                          title="Reenviar invitación"
                          aria-label={`Reenviar invitación a ${fullName}`}
                          className={`${TABLE_ACTION_BTN} text-muted hover:text-warn hover:bg-surface-2`}
                        >
                          <Send size={14} className={resendingId === m.id ? "animate-spin" : ""} />
                        </AdminButton>
                      )}
                      <RowActionMenu
                        resourceLabel={fullName}
                        items={menuItems}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
