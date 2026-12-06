import type { NotificationChannel, ChannelType } from "../../types/notifications";
import { useCapability } from "../../hooks/useCapability";
import {
  RowActionMenu,
  SelectionCheckbox,
  StatusPill,
  TABLE_ACTION_BTN,
  TABLE_CELL,
  TABLE_CHECK_CELL,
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

  return (
    <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl overflow-hidden shadow-sm">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className={TABLE_HEAD_ROW}>
              <th className={TABLE_CHECK_CELL}>
                <SelectionCheckbox
                  checked={allSelected}
                  onChange={() => onSelectAll()}
                  label="Seleccionar todos los canales"
                />
              </th>
              <th className={`${TABLE_HEAD_CELL} w-full`}>Canal</th>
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

              const isChecked = selectedIds.includes(channel.id);

              return (
                <tr
                  key={channel.id}
                  onClick={() => onInspect(channel)}
                  tabIndex={0}
                  aria-label={channel.name}
                  onKeyDown={(e) => {
                    if (
                      e.target === e.currentTarget &&
                      (e.key === "Enter" || e.key === " ")
                    ) {
                      e.preventDefault();
                      onInspect(channel);
                    }
                  }}
                  className={`${getTableRowClass(density)} [&_td]:py-0 group border-b border-border/60 cursor-pointer transition-colors border-l-2 border-l-transparent ${
                    isSelected || isChecked
                      ? "bg-accent/[0.08]"
                      : "hover:bg-surface-2/60"
                  }`}
                >
                  <td
                    className={TABLE_CHECK_CELL}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <SelectionCheckbox
                      checked={isChecked}
                      onChange={() => onToggleSelect(channel.id)}
                      label={`Seleccionar ${channel.name}`}
                    />
                  </td>
                  <td className={`${TABLE_CELL} w-full max-w-0`}>
                    <div className="font-semibold text-fg text-xs truncate">
                      {channel.name}
                    </div>
                    {channel.description && (
                      <div className="text-[11px] text-muted truncate mt-0.5">
                        {channel.description}
                      </div>
                    )}
                  </td>
                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono text-muted capitalize">
                      <Icon size={13} className="text-accent" />
                      {channel.channel_type}
                    </span>
                  </td>
                  <td className={`${TABLE_CELL} text-xs text-muted whitespace-nowrap`}>
                    <div className="flex items-center gap-2 font-mono">
                      <span className="px-2 py-0.5 rounded-full bg-surface-2 border border-border text-[11px]">
                        ≥ {channel.min_severity}
                      </span>
                      {channel.quiet_hours_enabled && (
                        <span
                          title={`Silencio ${channel.quiet_hours_start}–${channel.quiet_hours_end}`}
                          className="text-accent inline-flex items-center gap-0.5 text-[11px]"
                        >
                          <Moon size={11} />
                        </span>
                      )}
                      {channel.rate_limit_per_hour > 0 && (
                        <span className="text-[11px] text-muted">
                          {channel.rate_limit_per_hour}/h
                        </span>
                      )}
                    </div>
                  </td>
                  <td className={`${TABLE_CELL} whitespace-nowrap`}>
                    <StatusPill
                      size="xs"
                      label={channel.enabled ? "Activo" : "Pausado"}
                      tone={channel.enabled ? "success" : "muted"}
                      shape={channel.enabled ? "check" : "pause"}
                    />
                  </td>
                  <td
                    className={`${TABLE_CELL} text-right whitespace-nowrap`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 transition-opacity">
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
