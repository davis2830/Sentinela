import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Loader2,
  Minus,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type {
  DirectiveInfo,
  SecurityHeaderTarget,
} from "../../types/security_headers";
import SelectionCheckbox from "../common/SelectionCheckbox";
import RelativeTime from "../common/connectivity/RelativeTime";
import RowActionMenu, {
  type RowActionMenuItem,
} from "../common/connectivity/RowActionMenu";
import StatusPill from "../common/connectivity/StatusPill";
import {
  TABLE_ACTION_BTN,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  getTableRowClass,
} from "../common/connectivity/tableTokens";
import { hasMeasurement } from "../../utils/healthPresentation";
import {
  SECURITY_STATE_META,
  calculateSecurityGrade,
  formatSecurityCadence,
  getCoreHeadersCoverage,
  getGradeScaleClasses,
  getNormalizedSiteIdentity,
  getSecurityHeaderHealthState,
  getSecurityHeaderIssueLabel,
  getSecurityScoreTrend,
  getShortSecurityIssueLabel,
  type SecurityHeaderDensity,
  type SecurityHeaderGroup,
  type SecurityHeaderSortField,
} from "./useSecurityHeaders";

export interface SecurityHeaderTableViewProps {
  targets: SecurityHeaderTarget[];
  groupedTargets: SecurityHeaderGroup[] | null;
  collapsedGroups: Record<string, boolean>;
  onToggleGroup: (key: string) => void;
  density: SecurityHeaderDensity;
  sortField: SecurityHeaderSortField;
  sortAsc: boolean;
  onSortChange: (field: SecurityHeaderSortField) => void;
  selectedIds: string[];
  onToggleSelect: (target: SecurityHeaderTarget) => void;
  onSelectAll: () => void;
  onSelectTarget: (target: SecurityHeaderTarget) => void;
  onScan: (id: string) => void;
  scanningId: string | null;
  onEdit: (target: SecurityHeaderTarget) => void;
  onToggleEnabled: (target: SecurityHeaderTarget) => void;
  onDelete: (target: SecurityHeaderTarget) => void;
  canScan: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}

function headerChipStyle(status: DirectiveInfo["status"]): {
  cls: string;
  label: string;
} {
  if (status === "missing" || status === "danger" || status === "invalid") {
    return {
      cls: "bg-rose-500/12 border border-rose-500/40 text-rose-300 line-through decoration-rose-400/70",
      label: status === "missing" ? "ausente" : "insegura",
    };
  }
  if (status === "warning") {
    return {
      cls: "bg-amber-500/12 border border-amber-500/40 text-amber-300",
      label: "mejorable",
    };
  }
  return {
    cls: "bg-bg-dark/60 border border-border-base/60 text-text-dim",
    label: "óptima",
  };
}

export default function SecurityHeaderTableView({
  targets,
  groupedTargets,
  collapsedGroups,
  onToggleGroup,
  density,
  sortField,
  sortAsc,
  onSortChange,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  onSelectTarget,
  onScan,
  scanningId,
  onEdit,
  onToggleEnabled,
  onDelete,
  canScan,
  canUpdate,
  canDelete,
}: SecurityHeaderTableViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const allSelected =
    targets.length > 0 && selectedIds.length === targets.length;
  const rowHeightClass = getTableRowClass(density);
  const paddingY = "py-0 align-middle";

  const copyUrl = async (target: SecurityHeaderTarget) => {
    try {
      await navigator.clipboard.writeText(target.url);
      setCopiedId(target.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const renderRow = (target: SecurityHeaderTarget) => {
    const state = getSecurityHeaderHealthState(target);
    const meta = SECURITY_STATE_META[state];
    const isSelected = selectedIds.includes(target.id);
    const isScanning = scanningId === target.id;
    const isPaused = state === "paused";
    const isCritical = state === "critical";
    const isWarning = state === "warning";
    const measured = hasMeasurement(target.last_checked_at);
    const grade = target.last_grade || calculateSecurityGrade(target.last_score);
    const gradeScale = getGradeScaleClasses(grade);
    const fullIssue = getSecurityHeaderIssueLabel(target);
    const shortIssue = getShortSecurityIssueLabel(target);
    const identity = getNormalizedSiteIdentity(target);
    const coverage = getCoreHeadersCoverage(target);
    const trend = getSecurityScoreTrend(target.recent_results);
    const cadence = formatSecurityCadence(target.check_interval_seconds);
    const exposedStack = target.info_leak_detected
      ? target.server_header || target.powered_by_header || "stack"
      : null;

    const rowBgClass = isSelected
      ? "bg-accent-green/[0.04]"
      : isPaused
        ? "bg-bg-dark/25 opacity-75 hover:opacity-95 hover:bg-white/[0.03]"
        : isCritical
          ? "bg-[#1c1217] border-l-2 border-l-rose-500 hover:bg-[#25161e]"
          : isWarning
            ? "bg-amber-500/[0.04] border-l-2 border-l-amber-400 hover:bg-amber-500/[0.08]"
            : "hover:bg-white/[0.03]";

    const menuItems: RowActionMenuItem[] = [
      ...(canScan
        ? [
            {
              id: "scan",
              label: "Auditar ahora",
              icon: <RefreshCw size={13} className="text-accent-green" />,
              disabled:
                isScanning || target.scan_availability?.status === "cooldown",
              onClick: () => onScan(target.id),
            },
          ]
        : []),
      ...(canUpdate
        ? [
            {
              id: "edit",
              label: "Editar sitio",
              icon: <Pencil size={13} className="text-sky-400" />,
              onClick: () => onEdit(target),
            },
            {
              id: "toggle",
              label: target.enabled ? "Pausar auditoría" : "Reanudar auditoría",
              icon: target.enabled ? (
                <Pause size={13} className="text-amber-400" />
              ) : (
                <Play size={13} className="text-emerald-400" />
              ),
              onClick: () => onToggleEnabled(target),
            },
          ]
        : []),
      {
        id: "copy",
        label: copiedId === target.id ? "URL copiada" : "Copiar URL",
        icon:
          copiedId === target.id ? (
            <Check size={13} className="text-accent-green" />
          ) : (
            <Copy size={13} />
          ),
        onClick: () => copyUrl(target),
      },
      ...(canDelete
        ? [
            {
              id: "delete",
              label: "Eliminar sitio",
              icon: <Trash2 size={13} />,
              danger: true,
              dividerBefore: true,
              onClick: () => onDelete(target),
            },
          ]
        : []),
    ];

    return (
      <tr
        key={target.id}
        onClick={() => onSelectTarget(target)}
        tabIndex={0}
        aria-label={target.name}
        onKeyDown={(e) => {
          if (
            e.target === e.currentTarget &&
            (e.key === "Enter" || e.key === " ")
          ) {
            e.preventDefault();
            onSelectTarget(target);
          }
        }}
        className={`group ${rowHeightClass} [&_td]:py-0 cursor-pointer transition-colors border-b border-border-base/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-green/60 ${rowBgClass}`}
      >
        {/* 1. Checkbox */}
        <td
          className={`${paddingY} px-3 w-10`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect(target);
          }}
        >
          <SelectionCheckbox
            checked={isSelected}
            label={`Seleccionar ${target.name}`}
            onChange={() => onToggleSelect(target)}
          />
        </td>

        {/* 2. Estado + motivo corto (detalle completo en tooltip y panel) */}
        <td className={`${paddingY} px-3 whitespace-nowrap w-[196px]`}>
          <div className="flex items-center gap-1.5 min-w-0">
            <StatusPill
              size="xs"
              label={meta.label}
              tone={meta.tone}
              shape={meta.shape}
              title={fullIssue || meta.label}
            />
            {shortIssue && (
              <span
                className={`inline-flex items-center gap-1 font-mono text-[11px] whitespace-nowrap ${
                  isCritical ? "text-rose-300" : "text-amber-300"
                }`}
                title={target.last_error_message || fullIssue || shortIssue}
              >
                {shortIssue === "Fuga" ? (
                  <ShieldAlert size={11} className="shrink-0 text-amber-400" />
                ) : (
                  <AlertTriangle
                    size={11}
                    className={`shrink-0 ${
                      isCritical ? "text-rose-400" : "text-amber-400"
                    }`}
                  />
                )}
                <span>{shortIssue}</span>
              </span>
            )}
          </div>
        </td>

        {/* 3. Sitio (sin duplicar nombre=host, chip Uptime, chip fuga de servidor) */}
        <td className={`${paddingY} px-3 max-w-0`}>
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`truncate font-semibold text-xs transition-colors ${
                identity.secondary ? "shrink-0 max-w-[42%]" : "min-w-0"
              } ${
                isPaused
                  ? "text-slate-400"
                  : "text-text-main group-hover:text-accent-green"
              }`}
              title={identity.primary}
            >
              {identity.primary}
            </span>
            {identity.secondary && (
              <span
                className="truncate font-mono text-[11px] text-text-dim min-w-0"
                title={target.url}
              >
                {identity.secondary}
              </span>
            )}
            {exposedStack && (
              <span
                title={`Cabecera expuesta: ${exposedStack}`}
                className="hidden xl:inline-flex items-center gap-1 shrink-0 max-w-[140px] truncate rounded-md border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300"
              >
                <ShieldAlert size={10} className="shrink-0" />
                <span className="truncate">Expone {exposedStack}</span>
              </span>
            )}
            {target.linked_monitoring_target && (
              <Link
                to={`/monitoring?selected=${target.linked_monitoring_target.id}`}
                onClick={(e) => e.stopPropagation()}
                title={`Ver en Uptime: ${target.linked_monitoring_target.name}`}
                className="hidden lg:inline-flex items-center gap-0.5 shrink-0 max-w-[110px] truncate rounded-md border border-border-base/80 bg-bg-dark/80 px-1.5 py-0.5 font-mono text-[10px] text-text-muted hover:border-accent-green/50 hover:text-accent-green transition-colors"
              >
                <ArrowUpRight size={10} className="shrink-0" />
                <span className="truncate">
                  {target.linked_monitoring_target.name}
                </span>
              </Link>
            )}
            <a
              href={target.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title="Abrir sitio"
              aria-label={`Abrir ${target.url}`}
              className="shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 text-text-dim hover:text-accent-green transition-opacity"
            >
              <ExternalLink size={11} />
            </a>
          </div>
        </td>

        {/* 4. Puntuación compacta (F · 37, sin solapamiento, escala de color real) */}
        <td className={`${paddingY} px-3 whitespace-nowrap overflow-hidden`}>
          {target.last_error_message ? (
            <span className="font-mono text-xs font-semibold text-rose-400">
              Error
            </span>
          ) : measured && grade ? (
            <span
              title={`Grado ${grade} · ${target.last_score ?? 0}/100 pts · meta ≥ ${target.score_target ?? 70}`}
              className={`inline-flex items-center justify-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap ${gradeScale.pill}`}
            >
              <span>{grade}</span>
              <span className="opacity-60">·</span>
              <span>
                {target.last_score !== null ? Math.round(target.last_score) : "—"}
              </span>
            </span>
          ) : (
            <span className="font-mono text-xs text-text-dim">—</span>
          )}
        </td>

        {/* 5. Cabeceras (semántica correcta: rojo = ausente, ámbar = mejorable, tenue = presente) */}
        <td className={`${paddingY} px-3 whitespace-nowrap overflow-hidden`}>
          {measured && !target.last_error_message ? (
            <div className="flex items-center gap-1.5 font-mono text-[10px] min-w-0">
              <span
                className="text-[11px] text-text-muted tabular-nums shrink-0"
                title={`${coverage.present} de ${coverage.total} cabeceras clave presentes`}
              >
                {coverage.present}/{coverage.total}
              </span>
              <div className="flex items-center gap-1 min-w-0 overflow-hidden">
                {coverage.chips.map((chip) => {
                  const style = headerChipStyle(chip.status);
                  return (
                    <span
                      key={chip.key}
                      className={`px-1.5 py-0.5 rounded font-medium shrink-0 ${style.cls}`}
                      title={`${chip.name}: ${style.label}`}
                    >
                      {chip.shortCode}
                    </span>
                  );
                })}
                {coverage.extraCount > 0 && (
                  <span
                    className="px-1 py-0.5 rounded text-text-dim shrink-0"
                    title={`${coverage.extraCount} cabeceras adicionales evaluadas en el panel`}
                  >
                    +{coverage.extraCount}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <span className="font-mono text-xs text-text-dim">—</span>
          )}
        </td>

        {/* 6. Tendencia de puntuación (reemplaza barras repetitivas) */}
        <td
          className={`${paddingY} px-3 whitespace-nowrap overflow-hidden text-xs`}
          title={trend.tooltip}
        >
          {trend.direction === "up" ? (
            <span className="inline-flex items-center gap-1 font-mono text-emerald-400 font-semibold tabular-nums">
              <TrendingUp size={12} className="shrink-0" />
              <span>{trend.label}</span>
            </span>
          ) : trend.direction === "down" ? (
            <span className="inline-flex items-center gap-1 font-mono text-rose-400 font-semibold tabular-nums">
              <TrendingDown size={12} className="shrink-0" />
              <span>{trend.label}</span>
            </span>
          ) : trend.direction === "flat" ? (
            <span className="inline-flex items-center gap-1 font-sans text-text-dim truncate max-w-full">
              <Minus size={11} className="shrink-0 opacity-70" />
              <span className="truncate">{trend.label}</span>
            </span>
          ) : (
            <span className="font-mono text-text-dim">—</span>
          )}
        </td>

        {/* 7. Último análisis (cadencia en tooltip) */}
        <td
          className={`${paddingY} px-3 whitespace-nowrap overflow-hidden`}
          title={`Frecuencia: ${cadence}`}
        >
          <RelativeTime
            value={target.last_checked_at}
            emptyLabel="Sin ejecutar"
            className="text-xs text-text-muted"
          />
        </td>

        {/* 8. Acciones */}
        <td
          className={`${paddingY} px-3 text-right whitespace-nowrap w-[88px]`}
          onClick={(e) => e.stopPropagation()}
        >
          <RowActionMenu
            resourceLabel={target.name}
            variant="table"
            forceVisible={isScanning}
            directActions={
              canScan ? (
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => onScan(target.id)}
                  title="Auditar ahora"
                  aria-label={`Auditar ${target.name}`}
                  className={`${TABLE_ACTION_BTN} text-text-muted hover:text-accent-green hover:bg-white/10 disabled:opacity-50`}
                >
                  {isScanning ? (
                    <Loader2 size={14} className="animate-spin text-accent-green" />
                  ) : (
                    <RefreshCw size={14} />
                  )}
                </button>
              ) : null
            }
            items={menuItems}
          />
        </td>
      </tr>
    );
  };

  const sortHeader = (
    field: SecurityHeaderSortField,
    label: string,
    title: string,
  ) => (
    <th
      scope="col"
      aria-sort={
        sortField === field ? (sortAsc ? "ascending" : "descending") : "none"
      }
      onClick={() => onSortChange(field)}
      title={title}
      className={`${TABLE_HEAD_CELL} whitespace-nowrap cursor-pointer hover:text-text-main`}
    >
      <div className="inline-flex items-center gap-1">
        <span>{label}</span>
        <ArrowUpDown
          size={11}
          className={
            sortField === field ? "text-accent-green" : "text-text-dim"
          }
        />
      </div>
    </th>
  );

  return (
    <div
      data-testid="connectivity-table"
      className="connectivity-directory-table w-full max-w-[1400px] mx-auto bg-bg-card border border-border-base rounded-2xl overflow-hidden shadow-xl font-sans"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] table-fixed text-left text-xs text-text-main border-collapse">
          <colgroup>
            <col className="w-10" />
            <col className="w-[196px]" />
            <col />
            <col className="w-[88px]" />
            <col className="w-[216px]" />
            <col className="w-[152px]" />
            <col className="w-[120px]" />
            <col className="w-[88px]" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-bg-dark/95 backdrop-blur-md border-b border-border-base">
            <tr
              className={`${TABLE_HEAD_ROW} bg-bg-dark/90 font-semibold text-text-dim select-none`}
            >
              <th scope="col" className="px-3 w-10">
                <SelectionCheckbox
                  checked={allSelected}
                  label="Seleccionar todos los sitios de esta página"
                  onChange={onSelectAll}
                />
              </th>
              {sortHeader("status", "Estado", "Ordenar por estado")}
              {sortHeader("name", "Sitio", "Ordenar por sitio")}
              {sortHeader("score", "Score", "Ordenar por puntuación")}
              <th scope="col" className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>
                Cabeceras
              </th>
              <th scope="col" className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>
                Tendencia
              </th>
              {sortHeader("checked", "Último análisis", "Ordenar por fecha")}
              <th
                scope="col"
                className={`${TABLE_HEAD_CELL} text-right whitespace-nowrap`}
              >
                Acciones
              </th>
            </tr>
          </thead>

          {groupedTargets ? (
            groupedTargets.map((group) => {
              const isCollapsed = Boolean(collapsedGroups[group.key]);
              return (
                <tbody
                  key={group.key}
                  className="border-b border-border-base/50"
                >
                  <tr
                    onClick={() => onToggleGroup(group.key)}
                    className="bg-bg-dark/70 hover:bg-bg-dark cursor-pointer transition-colors border-y border-border-base/60 select-none"
                  >
                    <td colSpan={8} className="py-1.5 px-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {isCollapsed ? (
                            <ChevronRight size={13} className="text-text-dim" />
                          ) : (
                            <ChevronDown
                              size={13}
                              className="text-accent-green"
                            />
                          )}
                          <span className="font-semibold text-text-main text-xs">
                            {group.label}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-bg-card border border-border-base text-text-muted">
                            {group.targets.length}
                          </span>
                          {group.problemCount > 0 && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 border border-rose-500/30 text-rose-400">
                              {group.problemCount} con alerta
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-text-dim">
                          {isCollapsed ? "Expandir" : "Colapsar"}
                        </span>
                      </div>
                    </td>
                  </tr>
                  {!isCollapsed && group.targets.map(renderRow)}
                </tbody>
              );
            })
          ) : (
            <tbody>{targets.map(renderRow)}</tbody>
          )}
        </table>
      </div>
    </div>
  );
}
