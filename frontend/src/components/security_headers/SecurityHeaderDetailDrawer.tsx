import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  BellOff,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  ExternalLink,
  Pause,
  Pencil,
  Play,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  DirectiveInfo,
  SecurityHeaderResult,
  SecurityHeaderTarget,
} from "../../types/security_headers";
import ScanAction from "../common/ScanAction";
import RelativeTime, {
  formatExactTime,
  formatRelativeAgo,
} from "../common/connectivity/RelativeTime";
import ResourceDetailDrawer from "../common/connectivity/ResourceDetailDrawer";
import RowActionMenu, {
  type RowActionMenuItem,
} from "../common/connectivity/RowActionMenu";
import { HEADER_REMEDIATION } from "./headerRemediation";
import {
  CORE_SECURITY_HEADERS,
  SECURITY_STATE_META,
  STANDARD_SECURITY_HEADERS,
  calculateSecurityGrade,
  formatSecurityCadence,
  getCoreHeadersCoverage,
  getGradeScaleClasses,
  getSecurityHeaderDisplayUrl,
  getSecurityHeaderHealthState,
  getSecurityLatencyColorClass,
} from "./useSecurityHeaders";

interface SecurityHeaderDetailDrawerProps {
  target: SecurityHeaderTarget;
  targets: SecurityHeaderTarget[];
  results?: SecurityHeaderResult[];
  isLoadingResults: boolean;
  isScanning: boolean;
  onSelectTarget: (target: SecurityHeaderTarget) => void;
  onScan: (id: string) => Promise<unknown>;
  onEdit: (target: SecurityHeaderTarget) => void;
  onToggleEnabled: (target: SecurityHeaderTarget) => void;
  onDelete: (target: SecurityHeaderTarget) => void;
  canUpdate: boolean;
  canDelete: boolean;
  onClose: () => void;
}

type SnippetPlatform = "nginx" | "apache" | "cloudflare";

interface AuditChangeEvent {
  id: string;
  checkedAt: string;
  scoreDelta: number;
  summary: string;
  tone: "danger" | "success" | "warning";
}

function normalizeHeaderKeys(
  found: Record<string, string> | string[] | undefined,
): Set<string> {
  if (!found) return new Set();
  if (Array.isArray(found)) return new Set(found.map((k) => k.toLowerCase()));
  return new Set(Object.keys(found).map((k) => k.toLowerCase()));
}

function headerShortLabel(key: string): string {
  return HEADER_REMEDIATION[key]?.shortCode || key;
}

function computeChangeEvents(
  results: SecurityHeaderResult[] | undefined,
): { events: AuditChangeEvent[]; unchangedSince: string | null; totalRuns: number } {
  const valid = (results || []).filter((r) => !r.error_message);
  if (valid.length === 0) {
    return { events: [], unchangedSince: null, totalRuns: 0 };
  }
  const events: AuditChangeEvent[] = [];
  // results are descending (newest first)
  for (let i = 0; i < valid.length - 1; i++) {
    const curr = valid[i];
    const prev = valid[i + 1];
    const scoreDelta = Math.round((curr.score - prev.score) * 10) / 10;
    const currSet = normalizeHeaderKeys(curr.headers_found);
    const prevSet = normalizeHeaderKeys(prev.headers_found);
    const lost = [...prevSet].filter((k) => !currSet.has(k));
    const gained = [...currSet].filter((k) => !prevSet.has(k));
    const currLeaks = Object.keys(curr.info_leaks || {}).length;
    const prevLeaks = Object.keys(prev.info_leaks || {}).length;

    if (
      scoreDelta === 0 &&
      lost.length === 0 &&
      gained.length === 0 &&
      currLeaks === prevLeaks
    ) {
      continue;
    }

    const parts: string[] = [];
    if (lost.length > 0) {
      parts.push(`se perdió ${lost.map(headerShortLabel).join(", ")}`);
    }
    if (gained.length > 0) {
      parts.push(`se agregó ${gained.map(headerShortLabel).join(", ")}`);
    }
    if (currLeaks > prevLeaks) {
      parts.push(`apareció fuga de servidor`);
    } else if (currLeaks < prevLeaks) {
      parts.push(`se eliminó fuga de servidor`);
    }
    if (scoreDelta !== 0) {
      parts.push(`${scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta} pts`);
    }

    events.push({
      id: curr.id,
      checkedAt: curr.checked_at,
      scoreDelta,
      summary: parts.join(" · ") || `puntuación ${prev.score} → ${curr.score}`,
      tone:
        scoreDelta < 0 || lost.length > 0 || currLeaks > prevLeaks
          ? "danger"
          : scoreDelta > 0 || gained.length > 0
            ? "success"
            : "warning",
    });
  }

  const unchangedSince =
    events.length === 0 && valid.length >= 2
      ? valid[valid.length - 1].checked_at
      : events.length > 0
        ? events[0].checkedAt
        : valid[0].checked_at;

  return { events, unchangedSince, totalRuns: valid.length };
}

export default function SecurityHeaderDetailDrawer({
  target,
  targets,
  results,
  isLoadingResults,
  isScanning,
  onSelectTarget,
  onScan,
  onEdit,
  onToggleEnabled,
  onDelete,
  canUpdate,
  canDelete,
  onClose,
}: SecurityHeaderDetailDrawerProps) {
  const [activeTab, setActiveTab] = useState<"audit" | "leaks_raw">("audit");
  const [rawFilter, setRawFilter] = useState("");
  const [expandedHeaderKey, setExpandedHeaderKey] = useState<string | null>(
    null,
  );
  const [snippetPlatform, setSnippetPlatform] =
    useState<SnippetPlatform>("nginx");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const currentIdx = targets.findIndex((t) => t.id === target.id);
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < targets.length - 1;
  const goPrev = () => {
    if (hasPrev) onSelectTarget(targets[currentIdx - 1]);
  };
  const goNext = () => {
    if (hasNext) onSelectTarget(targets[currentIdx + 1]);
  };

  const state = getSecurityHeaderHealthState(target);
  const meta = SECURITY_STATE_META[state];
  const grade = target.last_grade || calculateSecurityGrade(target.last_score);
  const gradeScale = getGradeScaleClasses(grade);
  const displayUrl = getSecurityHeaderDisplayUrl(target.url);
  const cadence = formatSecurityCadence(target.check_interval_seconds);
  const scoreTarget = target.score_target ?? 70;

  const latestResult: SecurityHeaderResult | null =
    results && results.length > 0 ? results[0] : null;

  const infoLeaks = latestResult?.info_leaks || {};
  const rawHeaders = latestResult?.raw_headers || {};
  const leakEntries = Object.entries(infoLeaks);
  const leaksCount =
    leakEntries.length || (target.info_leak_detected ? 1 : 0);

  const coverage = getCoreHeadersCoverage(target);

  // Build sorted, explainable header evaluation list (by impact: missing/danger -> warning -> optimal -> optional)
  const evaluatedHeaders = useMemo(() => {
    const foundHeadersDict: Record<string, string> =
      latestResult?.headers_found &&
      typeof latestResult.headers_found === "object" &&
      !Array.isArray(latestResult.headers_found)
        ? (latestResult.headers_found as Record<string, string>)
        : {};
    const directivesAnalysis = latestResult?.directives_analysis || {};
    const list = STANDARD_SECURITY_HEADERS.map((spec) => {
      const directive = directivesAnalysis[spec.key];
      const isFound = spec.key in foundHeadersDict || Boolean(directive?.present);
      const status: DirectiveInfo["status"] =
        directive?.status ||
        (isFound ? "optimal" : spec.optional ? "optional" : "missing");
      const weight = directive?.weight ?? spec.weight;
      const pointsEarned =
        directive?.points_earned ??
        (status === "optimal" ? weight : status === "warning" ? Math.round(weight * 0.6) : 0);
      const pointsPotential =
        directive?.points_potential ?? Math.max(0, weight - pointsEarned);
      const optional = directive?.optional ?? spec.optional;
      return {
        key: spec.key,
        name: spec.name,
        shortCode: spec.shortCode,
        description: spec.description,
        value: (directive?.value ?? foundHeadersDict[spec.key] ?? null) as string | null,
        notes: directive?.notes || spec.description,
        status,
        weight,
        pointsEarned,
        pointsPotential,
        optional,
        coveredByCsp: Boolean(directive?.covered_by_csp),
        deprecated: false,
      };
    });

    // Include deprecated X-XSS-Protection only when backend flagged it
    const xss = directivesAnalysis["x-xss-protection"];
    if (xss) {
      list.push({
        key: "x-xss-protection",
        name: "X-XSS-Protection",
        shortCode: "X-XSS",
        description: "Cabecera obsoleta",
        value: xss.value,
        notes: xss.notes || "Cabecera obsoleta; elimínala o fíjala en 0.",
        status: xss.status,
        weight: 0,
        pointsEarned: 0,
        pointsPotential: 0,
        optional: true,
        coveredByCsp: false,
        deprecated: true,
      });
    }

    const urgencyRank = (item: (typeof list)[number]) => {
      if (item.deprecated) return 1;
      if (
        !item.optional &&
        (item.status === "missing" ||
          item.status === "danger" ||
          item.status === "invalid")
      ) {
        return 0;
      }
      if (!item.optional && item.status === "warning") return 1;
      if (!item.optional && item.status === "optimal") return 2;
      return 3;
    };

    return list.sort((a, b) => {
      const r = urgencyRank(a) - urgencyRank(b);
      if (r !== 0) return r;
      return b.pointsPotential - a.pointsPotential || b.weight - a.weight;
    });
  }, [latestResult]);

  const missingCoreHeaders = evaluatedHeaders.filter(
    (h) =>
      !h.optional &&
      (h.status === "missing" ||
        h.status === "danger" ||
        h.status === "invalid"),
  );
  const totalRecoverablePoints = evaluatedHeaders.reduce(
    (sum, h) => sum + (h.optional ? 0 : h.pointsPotential),
    0,
  );
  const topRecommendation = evaluatedHeaders.find(
    (h) => !h.optional && h.pointsPotential > 0,
  );

  const changeLog = useMemo(() => computeChangeEvents(results), [results]);

  const rawEntries = Object.entries(rawHeaders).filter(([k, v]) => {
    if (!rawFilter.trim()) return true;
    const q = rawFilter.toLowerCase();
    return k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q);
  });

  const chartData = useMemo(() => {
    const src = (results || []).slice(0, 24).reverse();
    return src.map((r) => ({
      time: new Date(r.checked_at).toLocaleTimeString("es-ES", {
        hour: "2-digit",
        minute: "2-digit",
      }),
      score: r.error_message ? 0 : r.score,
    }));
  }, [results]);

  const rulesCount = target.alert_summary?.rules.length ?? 0;
  const destinationsCount = target.alert_summary?.destinations.length ?? 0;
  const hasNotifications = rulesCount > 0 && destinationsCount > 0;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(target.url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const overflowItems: RowActionMenuItem[] = [
    ...(canUpdate
      ? [
          {
            id: "toggle",
            label: target.enabled ? "Pausar auditoría" : "Reanudar auditoría",
            icon: target.enabled ? (
              <Pause size={13} className="text-warn" />
            ) : (
              <Play size={13} className="text-ok" />
            ),
            onClick: () => onToggleEnabled(target),
          },
        ]
      : []),
    {
      id: "copy",
      label: copiedUrl ? "URL copiada" : "Copiar URL",
      icon: copiedUrl ? (
        <Check size={13} className="text-accent-green" />
      ) : (
        <Copy size={13} />
      ),
      onClick: copyUrl,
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

  const headerExtra = (
    <div className="space-y-2.5">
      {/* URL + cadence + Uptime link */}
      <div className="flex items-center gap-1.5 text-[11px] font-mono text-text-muted min-w-0 flex-wrap">
        <a
          href={target.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-text-main hover:text-accent-green transition-colors truncate max-w-[260px]"
          title={target.url}
        >
          <span className="truncate">{displayUrl}</span>
          <ExternalLink size={11} className="shrink-0 text-text-dim" />
        </a>
        <span aria-hidden="true" className="text-text-dim">
          ·
        </span>
        <span className="text-text-dim shrink-0">{cadence}</span>
        {target.linked_monitoring_target && (
          <>
            <span aria-hidden="true" className="text-text-dim">
              ·
            </span>
            <Link
              to={`/monitoring?selected=${target.linked_monitoring_target.id}`}
              onClick={onClose}
              className="inline-flex items-center gap-0.5 rounded-md border border-border-base/80 bg-bg-card px-1.5 py-0.5 text-[10px] text-accent-green hover:border-accent-green/60 shrink-0"
              title={`Ver monitor en Uptime: ${target.linked_monitoring_target.name}`}
            >
              <ArrowUpRight size={10} />
              <span>{target.linked_monitoring_target.name}</span>
            </Link>
          </>
        )}
      </div>

      {/* Action bar: Auditar ahora + Editar + ⋯ */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <ScanAction
            resource={target}
            route="security-headers"
            pending={isScanning}
            label="Auditar ahora"
            busyLabel="Auditando…"
            onScan={() => onScan(target.id)}
          />
          {canUpdate && (
            <button
              type="button"
              onClick={() => onEdit(target)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border-base bg-bg-card text-xs font-medium text-text-main hover:bg-bg-card-hover transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-green/60 !min-h-0"
            >
              <Pencil size={13} />
              <span>Editar</span>
            </button>
          )}
        </div>

        <RowActionMenu
          resourceLabel={target.name}
          forceVisible
          items={overflowItems}
          menuWidth={196}
          estimatedHeight={140}
        />
      </div>

      {/* Always-visible Notification Banner above tabs */}
      <div
        className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
          hasNotifications
            ? "border-border-base/70 bg-bg-card/80 text-text-muted"
            : "border-warn/35 bg-warn/10 text-warn"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {hasNotifications ? (
            <BellRing size={13} className="text-accent-green shrink-0" />
          ) : (
            <BellOff size={13} className="text-warn shrink-0" />
          )}
          <span className="truncate">
            {hasNotifications
              ? `${rulesCount} ${rulesCount === 1 ? "regla activa" : "reglas activas"} · ${destinationsCount} ${destinationsCount === 1 ? "destino" : "destinos"}`
              : "Nadie será notificado si baja la nota o falta una cabecera"}
          </span>
        </div>
        <Link
          to={destinationsCount === 0 ? "/notifications" : "/alerts"}
          onClick={onClose}
          className="shrink-0 font-semibold text-warn hover:text-warn inline-flex items-center gap-0.5"
        >
          <span>
            {destinationsCount === 0
              ? "Agregar destino"
              : rulesCount === 0
                ? "Crear regla"
                : "Alertas"}
          </span>
          <ArrowUpRight size={12} />
        </Link>
      </div>

      {/* 2 focused tabs */}
      <div className="flex items-center gap-1 border-b border-border-base/60 -mx-5 px-5 pt-0.5">
        <button
          type="button"
          onClick={() => setActiveTab("audit")}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-green/60 !min-h-0 ${
            activeTab === "audit"
              ? "border-accent-green text-accent-green"
              : "border-transparent text-text-muted hover:text-text-main"
          }`}
        >
          <ShieldCheck size={13} />
          <span>Auditoría</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("leaks_raw")}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-green/60 !min-h-0 ${
            activeTab === "leaks_raw"
              ? "border-accent-green text-accent-green"
              : "border-transparent text-text-muted hover:text-text-main"
          }`}
        >
          {leaksCount > 0 ? (
            <ShieldAlert size={13} className="text-warn" />
          ) : (
            <Server size={13} />
          )}
          <span>
            Fugas y cabeceras raw
            {leaksCount > 0 ? ` (${leaksCount})` : ""}
          </span>
        </button>
      </div>
    </div>
  );

  const footer = (
    <div className="flex items-center justify-between gap-2">
      <span>
        Último análisis{" "}
        <RelativeTime
          value={target.last_checked_at}
          emptyLabel="sin ejecutar"
        />
        {target.last_response_time_ms !== null &&
        target.last_response_time_ms !== undefined ? (
          <>
            {" · "}
            <span
              className={getSecurityLatencyColorClass(
                target.last_response_time_ms,
              )}
            >
              {target.last_response_time_ms} ms
            </span>
          </>
        ) : null}
        {" · origen cloud"}
      </span>
      <span className="text-text-dim">{cadence}</span>
    </div>
  );

  return (
    <ResourceDetailDrawer
      focusKey={target.id}
      ariaLabel={target.name}
      title={target.name}
      titleBadge={
        !target.last_error_message && grade ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums shrink-0 ${gradeScale.pill}`}
          >
            {grade} · {target.last_score !== null ? Math.round(target.last_score) : "—"}
          </span>
        ) : undefined
      }
      status={{
        label: meta.label,
        tone: meta.tone,
        shape: meta.shape,
        iconClassName: meta.iconClassName,
      }}
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={goPrev}
      onNext={goNext}
      prevLabel="Sitio anterior"
      nextLabel="Siguiente sitio"
      headerExtra={headerExtra}
      footer={footer}
      onClose={onClose}
    >
      <div className="space-y-4 text-xs">
        {/* Specific actionable diagnostic banner */}
        {target.last_error_message ? (
          <div className="rounded-xl border border-down/35 bg-down/10 p-3 flex items-start gap-2 text-down">
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-down" />
            <div className="min-w-0 space-y-0.5">
              <div className="font-semibold">No se pudo auditar el sitio</div>
              <p className="font-mono text-[11px] opacity-90 break-all">
                {target.last_error_message}
              </p>
            </div>
          </div>
        ) : (missingCoreHeaders.length > 0 || totalRecoverablePoints > 0) &&
          (target.last_score ?? 0) < scoreTarget ? (
          <div
            className={`rounded-xl border p-3 flex items-start gap-2 ${
              state === "critical"
                ? "bg-down/10 border-down/35 text-down"
                : "bg-warn/10 border-warn/35 text-warn"
            }`}
          >
            <AlertTriangle
              size={14}
              className={`shrink-0 mt-0.5 ${
                state === "critical" ? "text-down" : "text-warn"
              }`}
            />
            <div className="min-w-0 space-y-1">
              <div className="font-semibold">
                {missingCoreHeaders.length > 0
                  ? `Faltan ${missingCoreHeaders
                      .slice(0, 2)
                      .map((h) => h.shortCode)
                      .join(", ")}${
                      missingCoreHeaders.length > 2
                        ? ` y ${missingCoreHeaders.length - 2} más`
                        : ""
                    }`
                  : "Puntuación bajo la meta"}{" "}
                · meta {scoreTarget}
                {totalRecoverablePoints > 0
                  ? ` · hasta +${totalRecoverablePoints} pts`
                  : ""}
              </div>
              {topRecommendation && (
                <div className="text-[11px] opacity-90">
                  Empieza por:{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("audit");
                      setExpandedHeaderKey(topRecommendation.key);
                    }}
                    className="font-mono font-semibold underline hover:text-fg cursor-pointer !min-h-0"
                  >
                    {topRecommendation.name} (+{topRecommendation.pointsPotential}{" "}
                    pts)
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : leaksCount > 0 ? (
          <div className="rounded-xl border border-warn/35 bg-warn/10 p-3 flex items-start justify-between gap-2 text-warn">
            <div className="flex items-start gap-2 min-w-0">
              <ShieldAlert size={14} className="shrink-0 mt-0.5 text-warn" />
              <div className="min-w-0">
                <span className="font-semibold">
                  Fuga de servidor detectada:
                </span>{" "}
                <span className="font-mono">
                  {target.server_header || target.powered_by_header}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("leaks_raw")}
              className="shrink-0 text-warn hover:text-fg font-semibold underline cursor-pointer !min-h-0"
            >
              Ver detalle
            </button>
          </div>
        ) : null}

        {/* 3 Core Operational KPIs: Puntuación · Cabeceras · Fugas */}
        <section className="grid grid-cols-3 gap-2 font-mono">
          <div className="rounded-xl border border-border-base bg-bg-dark/60 p-3">
            <div className="text-[10px] uppercase tracking-wider text-text-dim">
              Puntuación
            </div>
            <div className={`mt-1 text-base font-bold tabular-nums ${gradeScale.text}`}>
              {target.last_error_message
                ? "Error"
                : target.last_score !== null
                  ? `${Math.round(target.last_score)}/100`
                  : "—"}
            </div>
          </div>
          <div className="rounded-xl border border-border-base bg-bg-dark/60 p-3">
            <div className="text-[10px] uppercase tracking-wider text-text-dim">
              Cabeceras
            </div>
            <div className="mt-1 text-base font-bold text-text-main tabular-nums">
              {target.last_checked_at && !target.last_error_message
                ? `${coverage.present}/${CORE_SECURITY_HEADERS.length}`
                : "—"}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab("leaks_raw")}
            className="text-left rounded-xl border border-border-base bg-bg-dark/60 hover:border-border-accent p-3 transition-colors cursor-pointer !min-h-0"
          >
            <div className="text-[10px] uppercase tracking-wider text-text-dim">
              Fugas
            </div>
            <div
              className={`mt-1 text-base font-bold tabular-nums ${
                leaksCount > 0 ? "text-warn" : "text-ok"
              }`}
            >
              {target.last_checked_at && !target.last_error_message
                ? leaksCount
                : "—"}
            </div>
          </button>
        </section>

        {activeTab === "audit" ? (
          <>
            {/* Score evolution chart */}
            {chartData.length >= 2 && (() => {
              const latestChartScore = chartData[chartData.length - 1]?.score ?? 0;
              const scoreChartTone =
                latestChartScore < 50
                  ? { id: "down", color: "rgb(var(--down))" }
                  : latestChartScore < scoreTarget
                    ? { id: "warn", color: "rgb(var(--warn))" }
                    : { id: "ok", color: "rgb(var(--ok))" };
              const secGradId = `secScoreGrad-${scoreChartTone.id}`;
              return (
              <section className="rounded-xl border border-border bg-surface-2/50 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-fg">
                    Evolución de puntuación ({chartData.length} auditorías)
                  </span>
                  <span className="font-mono text-muted">
                    meta ≥ {scoreTarget}
                  </span>
                </div>
                <div className="h-28 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={chartData}
                      margin={{ top: 6, right: 6, left: -24, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient
                          id={secGradId}
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="5%"
                            stopColor={scoreChartTone.color}
                            stopOpacity={0.3}
                          />
                          <stop
                            offset="95%"
                            stopColor={scoreChartTone.color}
                            stopOpacity={0.02}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="rgb(var(--border) / 0.6)"
                      />
                      <XAxis
                        dataKey="time"
                        tick={{ fontSize: 10, fill: "rgb(var(--muted))" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tick={{ fontSize: 10, fill: "rgb(var(--muted))" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <ReferenceLine
                        y={scoreTarget}
                        stroke="rgb(var(--warn))"
                        strokeDasharray="3 3"
                        strokeOpacity={0.7}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "rgb(var(--surface-2))",
                          border: "1px solid rgb(var(--border))",
                          color: "rgb(var(--fg))",
                          borderRadius: "10px",
                          fontSize: "11px",
                        }}
                        formatter={(val) => [`${val ?? 0} / 100`, "Puntuación"]}
                      />
                      <Area
                        type="monotone"
                        dataKey="score"
                        stroke={scoreChartTone.color}
                        strokeWidth={2}
                        fill={`url(#${secGradId})`}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>
              );
            })()}

            {/* Compact 1-line-per-header Accordion ordered by impact + "Qué hacer" */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-text-main">
                  Cabeceras (por impacto)
                </h4>
                <span className="font-mono text-[11px] text-text-dim">
                  haz clic para ver cómo corregir
                </span>
              </div>

              {isLoadingResults && !latestResult ? (
                <div
                  role="status"
                  aria-label="Cargando auditoría..."
                  className="rounded-xl border border-border bg-surface divide-y divide-border/50 animate-pulse"
                >
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <div key={idx} className="p-3 flex items-center justify-between gap-3">
                      <div className="h-3.5 w-44 rounded bg-surface-2" />
                      <div className="h-5 w-20 rounded-full bg-surface-2" />
                    </div>
                  ))}
                  <span className="sr-only">Cargando auditoría...</span>
                </div>
              ) : (
                <div className="rounded-xl border border-border-base bg-bg-dark/60 divide-y divide-border-base/50 overflow-hidden">
                  {evaluatedHeaders.map((hdr) => {
                    const isExpanded = expandedHeaderKey === hdr.key;
                    const guide = HEADER_REMEDIATION[hdr.key];
                    const needsAction =
                      hdr.status !== "optimal" && !hdr.coveredByCsp;

                    return (
                      <div key={hdr.key}>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedHeaderKey(isExpanded ? null : hdr.key)
                          }
                          aria-expanded={isExpanded}
                          className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-white/[0.03] transition-colors cursor-pointer !min-h-0"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {hdr.status === "optimal" ? (
                              <CheckCircle2
                                size={14}
                                className="text-ok shrink-0"
                              />
                            ) : hdr.status === "warning" ? (
                              <AlertTriangle
                                size={14}
                                className="text-warn shrink-0"
                              />
                            ) : hdr.status === "optional" ? (
                              <Circle
                                size={13}
                                className="text-muted shrink-0"
                              />
                            ) : (
                              <XCircle
                                size={14}
                                className="text-down shrink-0"
                              />
                            )}
                            <span className="font-mono text-xs font-medium text-text-main truncate">
                              {hdr.name}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {hdr.deprecated ? (
                              <span className="rounded-full bg-warn/15 border border-warn/35 px-2 py-0.5 text-[10px] font-medium text-warn">
                                Obsoleta
                              </span>
                            ) : hdr.optional ? (
                              <span className="rounded-full bg-white/[0.04] border border-border-base/60 px-2 py-0.5 text-[10px] text-text-dim">
                                Opcional
                              </span>
                            ) : hdr.pointsPotential > 0 ? (
                              <span
                                className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                                  hdr.status === "warning"
                                    ? "bg-warn/12 border-warn/35 text-warn"
                                    : "bg-down/12 border-down/35 text-down"
                                }`}
                                title={`Al corregirla ganas +${hdr.pointsPotential} puntos`}
                              >
                                +{hdr.pointsPotential} pts
                              </span>
                            ) : (
                              <span className="font-mono text-[11px] text-ok/90 tabular-nums">
                                {hdr.pointsEarned}/{hdr.weight}
                              </span>
                            )}
                            {isExpanded ? (
                              <ChevronDown size={13} className="text-text-dim" />
                            ) : (
                              <ChevronRight size={13} className="text-text-dim" />
                            )}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="px-3.5 pb-3.5 pt-2 bg-bg-card/55 border-t border-border-base/50 space-y-2.5">
                            {hdr.value && (
                              <div className="space-y-1">
                                <div className="text-[10px] uppercase tracking-wider text-text-dim">
                                  Valor actual
                                </div>
                                <div className="px-2.5 py-1.5 bg-bg-dark border border-border-base/70 rounded-lg text-[11px] font-mono text-text-main break-all">
                                  {hdr.value}
                                </div>
                              </div>
                            )}

                            <p className="text-[11px] text-text-muted leading-relaxed">
                              {hdr.notes}
                            </p>

                            {guide && needsAction && (
                              <div className="rounded-lg border border-border-base/80 bg-bg-dark/80 p-2.5 space-y-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-semibold text-accent-green">
                                    Qué hacer
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void copyText(
                                        `val-${hdr.key}`,
                                        `${guide.recommendedHeaderName}: ${guide.recommendedValue}`,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-accent-green cursor-pointer !min-h-0"
                                  >
                                    {copiedKey === `val-${hdr.key}` ? (
                                      <>
                                        <Check size={11} className="text-accent-green" />
                                        <span className="text-accent-green">Copiado</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy size={11} />
                                        <span>Copiar valor</span>
                                      </>
                                    )}
                                  </button>
                                </div>

                                <p className="text-[11px] text-text-dim leading-relaxed">
                                  {guide.tip}
                                </p>

                                <div className="px-2.5 py-1.5 rounded-md bg-bg-card border border-border-base/70 font-mono text-[11px] text-ok break-all">
                                  {guide.recommendedHeaderName}:{" "}
                                  {guide.recommendedValue}
                                </div>

                                {/* Platform tabs: Nginx | Apache | Cloudflare */}
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1">
                                      {(
                                        [
                                          { id: "nginx", label: "Nginx" },
                                          { id: "apache", label: "Apache" },
                                          { id: "cloudflare", label: "Cloudflare" },
                                        ] as const
                                      ).map((p) => (
                                        <button
                                          key={p.id}
                                          type="button"
                                          onClick={() => setSnippetPlatform(p.id)}
                                          className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer !min-h-0 ${
                                            snippetPlatform === p.id
                                              ? "bg-accent-green/15 text-accent-green"
                                              : "text-text-dim hover:text-text-main"
                                          }`}
                                        >
                                          {p.label}
                                        </button>
                                      ))}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void copyText(
                                          `snip-${hdr.key}-${snippetPlatform}`,
                                          guide.snippets[snippetPlatform],
                                        )
                                      }
                                      className="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-accent-green cursor-pointer !min-h-0"
                                    >
                                      {copiedKey ===
                                      `snip-${hdr.key}-${snippetPlatform}` ? (
                                        <>
                                          <Check size={11} className="text-accent-green" />
                                          <span className="text-accent-green">Copiado</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy size={11} />
                                          <span>Copiar</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                  <pre className="p-2 rounded-md bg-bg-card border border-border-base/70 font-mono text-[11px] text-text-muted whitespace-pre-wrap break-all">
                                    {guide.snippets[snippetPlatform]}
                                  </pre>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Real Changes Feed (instead of repetitive identical rows) */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-text-main">
                  Cambios detectados
                </h4>
                {changeLog.totalRuns > 0 && (
                  <span className="font-mono text-[11px] text-text-dim">
                    {changeLog.totalRuns}{" "}
                    {changeLog.totalRuns === 1 ? "auditoría" : "auditorías"}
                  </span>
                )}
              </div>

              {changeLog.events.length > 0 ? (
                <div className="rounded-xl border border-border-base bg-bg-dark/60 divide-y divide-border-base/50">
                  {changeLog.events.slice(0, 8).map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${
                            ev.tone === "danger"
                              ? "bg-down"
                              : ev.tone === "success"
                                ? "bg-ok"
                                : "bg-warn"
                          }`}
                        />
                        <span className="font-mono text-text-dim shrink-0">
                          {formatExactTime(ev.checkedAt)}
                        </span>
                        <span className="text-text-main truncate">
                          {ev.summary}
                        </span>
                      </div>
                      <RelativeTime
                        value={ev.checkedAt}
                        className="text-[10px] text-text-dim shrink-0"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-border-base/70 bg-bg-dark/45 px-3.5 py-2.5 text-[11px] text-text-muted font-mono">
                  {changeLog.totalRuns >= 2 && changeLog.unchangedSince
                    ? `Sin cambios desde ${formatRelativeAgo(changeLog.unchangedSince)} (${changeLog.totalRuns} auditorías idénticas).`
                    : changeLog.totalRuns === 1
                      ? "Primera auditoría registrada; los cambios futuros aparecerán aquí."
                      : "Sin auditorías registradas todavía."}
                </div>
              )}
            </section>
          </>
        ) : (
          /* TAB 2: FUGAS DE SERVIDOR Y CABECERAS RAW */
          <div className="space-y-4">
            {leaksCount > 0 ? (
              <div className="rounded-xl border border-warn/35 bg-warn/10 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 font-semibold text-warn">
                  <ShieldAlert size={15} className="shrink-0" />
                  <span>Divulgación de tecnología detectada (CWE-200)</span>
                </div>
                <p className="text-[11px] text-warn/90 leading-relaxed">
                  El servidor expone software o versiones en sus cabeceras HTTP,
                  facilitando el reconocimiento de vulnerabilidades.
                </p>
                <div className="space-y-2">
                  {leakEntries.map(([key, leak]) => (
                    <div
                      key={key}
                      className="rounded-lg border border-warn/25 bg-bg-dark/80 p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="font-bold text-warn">
                          {leak.header}:
                        </span>
                        <span className="text-text-main truncate">
                          {leak.value}
                        </span>
                      </div>
                      <p className="text-[11px] text-text-muted">
                        {leak.recommendation}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-ok/30 bg-ok/10 p-3.5 flex items-center gap-2.5 text-ok">
                <CheckCircle2 size={16} className="shrink-0 text-ok" />
                <div>
                  <div className="font-semibold">
                    Sin fugas de stack detectadas
                  </div>
                  <p className="text-[11px] text-ok/80 mt-0.5">
                    No se expusieron cabeceras Server ni X-Powered-By con
                    versiones identificables.
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-semibold text-text-main">
                  Cabeceras HTTP recibidas ({rawEntries.length})
                </h4>
                <div className="relative w-44">
                  <Search
                    size={12}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-dim"
                  />
                  <input
                    type="text"
                    value={rawFilter}
                    onChange={(e) => setRawFilter(e.target.value)}
                    placeholder="Filtrar cabeceras..."
                    className="w-full bg-bg-dark border border-border-base rounded-lg pl-7 pr-2.5 py-1 text-[11px] text-text-main focus:outline-none focus:border-accent-green"
                  />
                </div>
              </div>

              {rawEntries.length > 0 ? (
                <div className="rounded-xl border border-border-base bg-bg-dark/70 divide-y divide-border-base/40 max-h-80 overflow-y-auto font-mono text-[11px]">
                  {rawEntries.map(([k, v]) => (
                    <div
                      key={k}
                      className="px-3 py-2 flex flex-col gap-0.5 hover:bg-white/[0.02]"
                    >
                      <span className="text-accent-green font-semibold">
                        {k}
                      </span>
                      <span className="text-text-muted break-all">
                        {String(v)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-border-base bg-bg-dark/40 p-4 text-center text-text-dim">
                  Sin cabeceras raw disponibles.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </ResourceDetailDrawer>
  );
}
