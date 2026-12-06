import { useAuthStore } from "../../store/authStore";
import {
  RelativeTime,
  RowActionMenu,
  SelectionCheckbox,
  StatusPill,
  TABLE_ACTION_BTN,
  type RowActionMenuItem,
} from "../common/module";
import AdminButton from "../common/AdminButton";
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

interface UserCardProps {
  member: TeamMember;
  isSelected: boolean;
  onToggleSelect: (member: TeamMember) => void;
  onSelectMember: (member: TeamMember) => void;
  onToggleActive: (member: TeamMember) => void;
  onEdit: (member: TeamMember) => void;
  onDelete: (member: TeamMember) => void;
  onResendInvite: (member: TeamMember) => void;
  currentUserId?: string;
  isResending?: boolean;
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

export default function UserCard({
  member,
  isSelected,
  onToggleSelect,
  onSelectMember,
  onToggleActive,
  onEdit,
  onDelete,
  onResendInvite,
  currentUserId,
  isResending,
}: UserCardProps) {
  const currentUser = useAuthStore((s) => s.user);
  const canManage = Boolean(currentUser?.is_staff || currentUser?.is_superuser);
  const isSelf = currentUserId === member.id;
  const isPending = member.status_code === "pending";
  const roleMeta = getRoleMeta(member.role);
  const fullName =
    member.first_name || member.last_name
      ? `${member.first_name} ${member.last_name}`.trim()
      : member.email;

  const menuItems: RowActionMenuItem[] = [
    {
      id: "view",
      label: "Ver detalle",
      icon: <Eye size={14} />,
      onClick: () => onSelectMember(member),
    },
  ];

  if (canManage) {
    if (isPending) {
      menuItems.push({
        id: "resend",
        label: isResending ? "Reenviando invitación..." : "Reenviar invitación",
        icon: <Send size={14} />,
        disabled: isResending,
        onClick: () => onResendInvite(member),
      });
    } else {
      menuItems.push({
        id: "edit",
        label: "Editar usuario y rol",
        icon: <Edit2 size={14} />,
        onClick: () => onEdit(member),
      });
      if (!isSelf) {
        menuItems.push({
          id: "toggle-active",
          label: member.is_active ? "Suspender cuenta" : "Habilitar cuenta",
          icon: <Power size={14} />,
          onClick: () => onToggleActive(member),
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
        onClick: () => onDelete(member),
      });
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelectMember(member)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onSelectMember(member);
        }
      }}
      className={`group relative bg-surface border rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer shadow-sm flex flex-col justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
        isSelected
          ? "border-accent bg-accent/[0.04] ring-1 ring-accent/40"
          : "border-border hover:border-border-input"
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SelectionCheckbox
              checked={isSelected}
              label={`Seleccionar a ${fullName}`}
              className={isSelf ? "opacity-30 pointer-events-none" : ""}
              onChange={() => {
                if (!isSelf) onToggleSelect(member);
              }}
            />
            {isPending ? (
              <StatusPill tone="warning" shape="clock" label="Pendiente" size="xs" />
            ) : member.is_active ? (
              <StatusPill tone="success" shape="check" label="Activo" size="xs" />
            ) : (
              <StatusPill tone="danger" shape="revoked" label="Inactivo" size="xs" />
            )}
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${roleMeta.classes}`}
          >
            {roleMeta.icon}
            {roleMeta.label}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center font-semibold text-sm shrink-0 border ${
              isPending
                ? "bg-warn/10 text-warn border-warn/30"
                : member.role === "admin"
                ? "bg-accent/10 text-accent border-accent/30"
                : "bg-surface-2 text-fg border-border"
            }`}
          >
            {getInitials(member)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="font-semibold text-fg text-sm group-hover:text-accent transition-colors truncate">
                {fullName}
              </h3>
              {isSelf && (
                <span className="text-[11px] px-1.5 py-0.2 rounded bg-surface-2 text-muted font-mono border border-border shrink-0">
                  Tú
                </span>
              )}
            </div>
            <p className="text-xs font-mono text-muted truncate mt-0.5">{member.email}</p>
          </div>
        </div>

        <div className="min-h-[24px]">
          {member.teams && member.teams.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {member.teams.map((t) => (
                <span
                  key={t.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border border-border bg-surface-2 text-fg"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: t.color || "var(--color-accent)" }}
                  />
                  {t.name}
                </span>
              ))}
            </div>
          ) : (
            <span className="text-xs text-muted">Sin equipo asignado</span>
          )}
        </div>
      </div>

      <div
        className="pt-2.5 border-t border-border/60 flex items-center justify-between gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-xs text-muted">
          {member.last_login ? (
            <RelativeTime value={member.last_login} />
          ) : (
            <span>Sin acceso</span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {!isPending && canManage && (
            <AdminButton
              type="button"
              onClick={() => onEdit(member)}
              title="Editar usuario"
              aria-label={`Editar ${fullName}`}
              className={`${TABLE_ACTION_BTN} text-muted hover:text-fg hover:bg-surface-2`}
            >
              <Edit2 size={14} />
            </AdminButton>
          )}
          <RowActionMenu resourceLabel={fullName} variant="card" items={menuItems} />
        </div>
      </div>
    </div>
  );
}
