import type { NotificationChannel, ChannelType } from "../../types/notifications";
import { useCapability } from "../../hooks/useCapability";
import {
  RowActionMenu,
  StatusPill,
  TABLE_ACTION_BTN,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  getTableRowClass,
  type RowActionMenuItem,
  type TableDensity,
} from "../common/module";
import {
  Bell,
  Loader2,
  Mail,
  MessageSquare,
  Moon,
  Pencil,
  Play,
  Power,
  Radio,
  Send,
  Trash2,
  Webhook as WebhookIcon,
} from "lucide-react";

const TYPE_ICONS: Record<ChannelType, import("lucide-react").LucideIcon> = {
  telegram: Send,
  slack: MessageSquare,
  teams: Bell,
  discord: Radio,
  email: Mail,
  webhook: WebhookIcon,
};

interface ChannelTableViewProps {
  channels: NotificationChannel[];
  selectedIds: string[];
  selectedChannelId?: string | null;
  density?: TableDensity;
  onToggleSelect: (id: string) => void;
  onSelectAll: () => void;
  onOpenEdit: (channel: NotificationChannel) => void;
  onOpenDelete: (channel: NotificationChannel) => void;
  onInspect: (channel: NotificationChannel) => void;
  onTestChannel: (channel: NotificationChannel) => Promise<void>;
  onToggleEnable: (channel: NotificationChannel) => Promise<void>;
  testingChannelId: string | null;
}

export default function ChannelTableView({
  channels,
  selectedIds,
  selectedChannelId,
  density = "compact",
  onToggleSelect,
  onSelectAll,
  onOpenEdit,
  onOpenDelete,
  onInspect,
  onTestChannel,
  onToggleEnable,
  testingChannelId,
}: ChannelTableViewProps) {
  const canUpdate = useCapability("notifications.update");
  const canTest = useCapability("notifications.test");
  const canDelete = useCapability("notifications.delete");
  const allSelected = channels.length > 0 && selectedIds.length === channels.length;
  const padY = density === "compact" ? "py-2" : "py-3";

  return (
    <div className="w-full max-w-[1400px] mx-auto bg-bg-card border border-border-base rounded-2xl overflow-hidden shadow-lg">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={TABLE_HEAD_ROW}>
              <th className={`${TABLE_HEAD_CELL} w-10`}>
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onSelectAll}
                  aria-label="Seleccionar todos los canales"
                  className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                />
              </th>
              <th className={TABLE_HEAD_CELL}>Canal</th>
              <th className={TABLE_HEAD_CELL}>Tipo</th>
              <th className={TABLE_HEAD_CELL}>Enrutamiento</th>
              <th className={TABLE_HEAD_CELL}>Estado</th>
              <th className={`${TABLE_HEAD_CELL} text-right`}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {channels.map((channel) => {
              const Icon = TYPE_ICONS[channel.channel_type] || WebhookIcon;
              const isSelected = selectedChannelId === channel.id;
              const isTesting = testingChannelId === channel.id;
              const menuItems: RowActionMenuItem[] = [];

              if (canTest) {
                menuItems.push({
                  id: "test",
                  label: "Enviar prueba",
                  icon: <Play size={13} />,
                  disabled: isTesting,
                  onClick: () => {
                    void onTestChannel(channel);
                  },
                });
              }
              if (canUpdate) {
                menuItems.push(
                  {
                    id: "toggle",
                    label: channel.enabled ? "Pausar canal" : "Activar canal",
                    icon: <Power size={13} />,
                    onClick: () => {
                      void onToggleEnable(channel);
                    },
                  },
                  {
                    id: "edit",
                    label: "Editar",
                    icon: <Pencil size={13} />,
                    onClick: () => onOpenEdit(channel),
                  }
                );
              }
              if (canDelete) {
                menuItems.push({
                  id: "delete",
                  label: "Eliminar",
                  icon: <Trash2 size={13} />,
                  danger: true,
                  dividerBefore: menuItems.length > 0,
                  onClick: () => onOpenDelete(channel),
                });
              }

              return (
                <tr
                  key={channel.id}
                  onClick={() => onInspect(channel)}
                  className={`${getTableRowClass(density)} group border-b border-border-base/40 cursor-pointer transition-colors ${
                    isSelected ? "bg-accent-green/[0.06]" : "hover:bg-bg-card-hover/40"
                  }`}
                >
                  <td
                    className={`px-3 ${padY}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSelect(channel.id);
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(channel.id)}
                      onChange={() => {}}
                      aria-label={`Seleccionar ${channel.name}`}
                      className="rounded border-border-base bg-bg-dark accent-accent-green cursor-pointer"
                    />
                  </td>
                  <td className={`px-3 ${padY} max-w-[300px]`}>
                    <div className="font-semibold text-text-main text-xs truncate">
                      {channel.name}
                    </div>
                    {channel.description && (
                      <div className="text-[11px] text-text-dim truncate mt-0.5">
                        {channel.description}
                      </div>
                    )}
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono text-text-muted capitalize">
                      <Icon size={13} className="text-accent-green" />
                      {channel.channel_type}
                    </span>
                  </td>
                  <td className={`px-3 ${padY} text-xs text-text-muted whitespace-nowrap`}>
                    <div className="flex items-center gap-2 font-mono">
                      <span className="px-2 py-0.5 rounded-full bg-bg-dark border border-border-base text-[11px]">
                        ≥ {channel.min_severity}
                      </span>
                      {channel.quiet_hours_enabled && (
                        <span
                          title={`Silencio ${channel.quiet_hours_start}–${channel.quiet_hours_end}`}
                          className="text-accent-purple inline-flex items-center gap-0.5 text-[11px]"
                        >
                          <Moon size={11} />
                        </span>
                      )}
                      {channel.rate_limit_per_hour > 0 && (
                        <span className="text-[11px] text-text-dim">
                          {channel.rate_limit_per_hour}/h
                        </span>
                      )}
                    </div>
                  </td>
                  <td className={`px-3 ${padY} whitespace-nowrap`}>
                    <StatusPill
                      size="xs"
                      label={channel.enabled ? "Activo" : "Pausado"}
                      tone={channel.enabled ? "success" : "muted"}
                      shape={channel.enabled ? "check" : "pause"}
                    />
                  </td>
                  <td
                    className={`px-3 ${padY} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <RowActionMenu
                      resourceLabel={channel.name}
                      forceVisible={isTesting}
                      directActions={
                        canTest ? (
                          <button
                            type="button"
                            disabled={isTesting}
                            onClick={() => void onTestChannel(channel)}
                            title="Probar canal"
                            className={TABLE_ACTION_BTN}
                          >
                            {isTesting ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Play size={14} />
                            )}
                          </button>
                        ) : undefined
                      }
                      items={menuItems}
                    />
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
