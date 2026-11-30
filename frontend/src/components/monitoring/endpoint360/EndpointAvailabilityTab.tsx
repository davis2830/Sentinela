import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  XCircle,
} from "lucide-react";
import { api } from "../../../services/api";
import RelativeTime from "../../common/connectivity/RelativeTime";
import type {
  Daily30dItem,
  EndpointCheckCursorItem,
  EndpointChecksCursorResponse,
  EndpointOverviewPayload,
  EndpointRange,
} from "../../../types/endpointOverview";
import LatencyBand from "../../shared/LatencyBand";

type CheckFilter = "all" | "ok" | "slow" | "fail";

const STATUS_META: Record<
  EndpointCheckCursorItem["status"],
  { label: string; textCls: string; barCls: string; Icon: typeof CheckCircle2 }
> = {
  up: {
    label: "Correcto",
    textCls: "text-emerald-300",
    barCls: "bg-emerald-400/75",
    Icon: CheckCircle2,
  },
  slow: {
    label: "Lento",
    textCls: "text-amber-300",
    barCls: "bg-amber-400/80",
    Icon: AlertTriangle,
  },
  down: {
    label: "Caído",
    textCls: "text-rose-300",
    barCls: "bg-rose-500/80",
    Icon: XCircle,
  },
  error: {
    label: "Error",
    textCls: "text-rose-300",
    barCls: "bg-rose-500/80",
    Icon: XCircle,
  },
};

const DAY_TONE: Record<Daily30dItem["status"], string> = {
  healthy: "bg-emerald-500/75 hover:bg-emerald-400",
  degraded: "bg-amber-400/85 hover:bg-amber-300",
  down: "bg-rose-500/85 hover:bg-rose-400",
  no_data: "bg-slate-600/35 hover:bg-slate-500/50",
};

const DAY_LABEL: Record<Daily30dItem["status"], string> = {
  healthy: "Saludable",
  degraded: "Degradado",
  down: "Caído",
  no_data: "Sin datos",
};

function formatUtcTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return `${new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "UTC",
  }).format(new Date(ms))} UTC`;
}

function formatDayTooltip(day: Daily30dItem): string {
  if (day.status === "no_data" || day.uptime_pct === null) {
    return `${day.date} UTC · Sin datos`;
  }
  const parts = [
    `${day.date} UTC`,
    `${day.uptime_pct.toFixed(2)} % (${DAY_LABEL[day.status]})`,
    day.coverage_pct !== undefined ? `cobertura ${day.coverage_pct.toFixed(0)} %` : null,
    day.down_checks > 0
      ? `${day.down_checks} ${day.down_checks === 1 ? "fallo" : "fallos"}${day.downtime_min ? ` (${day.downtime_min} min)` : ""}`
      : "0 fallos",
    day.slow_checks && day.slow_checks > 0 ? `${day.slow_checks} lentos` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

/** Availability charts (latency + proportional status), fixed 30d strip and cursor check log. */
export default function EndpointAvailabilityTab({
  targetId,
  range,
  series,
  coverageSummary,
  daily30d,
  refreshToken = 0,
}: {
  targetId: string;
  range: EndpointRange;
  series: EndpointOverviewPayload["series"];
  coverageSummary?: string;
  daily30d: EndpointOverviewPayload["daily_30d"];
  refreshToken?: number;
}) {
  const [filter, setFilter] = useState<CheckFilter>("all");
  const [items, setItems] = useState<EndpointCheckCursorItem[]>([]);
  const [counts, setCounts] = useState({ all: 0, ok: 0, slow: 0, fail: 0 });
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedCheckId, setExpandedCheckId] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<Daily30dItem | null>(null);

  const loadChecks = useCallback(
    async (cursorParam: string | null, append: boolean) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          range,
          status: filter,
          limit: "25",
        });
        if (cursorParam) params.set("cursor", cursorParam);
        const res = await api.get<{ data: EndpointChecksCursorResponse }>(
          `endpoints/${targetId}/checks/?${params.toString()}`,
        );
        const payload = res.data?.data;
        if (!payload) return;
        setCounts(payload.counts);
        setNextCursor(payload.next_cursor);
        setHasMore(payload.has_more);
        setItems((prev) => (append ? [...prev, ...payload.items] : payload.items));
      } catch {
        setError("No se pudieron cargar las comprobaciones recientes.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [targetId, range, filter],
  );

  useEffect(() => {
    setExpandedCheckId(null);
    loadChecks(null, false);
  }, [loadChecks, refreshToken]);

  const filters: Array<{ key: CheckFilter; label: string; count: number }> = [
    { key: "all", label: "Todos", count: counts.all },
    { key: "ok", label: "Correctos", count: counts.ok },
    { key: "slow", label: "Lentos", count: counts.slow },
    { key: "fail", label: "Fallidos", count: counts.fail },
  ];

  return (
    <div className="space-y-4">
      {/* Latency + proportional status charts */}
      <LatencyBand
        buckets={series.buckets}
        gaps={series.gaps}
        events={series.events}
        range={range}
        bucketSeconds={series.bucket_seconds}
        latencyLimitMs={series.latency_limit_ms}
        coverageSummary={coverageSummary}
      />

      {/* Fixed 30-day bar strip */}
      <section
        aria-label="Historial fijo de 30 días"
        className="rounded-xl border border-border-base bg-bg-card px-4 py-3.5 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs">
            <h3 className="font-semibold text-text-main">
              Últimos {daily30d.total_days} días
            </h3>
            <span className="text-text-dim">·</span>
            <span className="text-text-muted">
              {daily30d.days_with_data} de {daily30d.total_days} con datos
            </span>
          </div>
          <div className="text-xs font-sans tabular-nums text-text-main">
            {daily30d.days_with_data > 0 && daily30d.uptime_pct !== null
              ? `${daily30d.uptime_pct.toFixed(2)} % en días con datos`
              : "Sin datos"}
          </div>
        </div>

        <div
          className="grid gap-1"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, daily30d.days.length)}, minmax(0, 1fr))` }}
        >
          {daily30d.days.map((day) => {
            const tip = formatDayTooltip(day);
            return (
              <button
                key={day.date}
                type="button"
                title={tip}
                onMouseEnter={() => setHoveredDay(day)}
                onFocus={() => setHoveredDay(day)}
                onMouseLeave={() => setHoveredDay(null)}
                onBlur={() => setHoveredDay(null)}
                aria-label={tip}
                className={`h-6 rounded-xs transition-colors cursor-default !min-h-0 ${DAY_TONE[day.status]}`}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-text-dim min-h-4">
          {hoveredDay ? (
            <span className="text-text-muted tabular-nums">{formatDayTooltip(hoveredDay)}</span>
          ) : (
            <span>Cada barra representa un día UTC; gris indica sin mediciones y rojo registra al menos un fallo.</span>
          )}
        </div>
      </section>

      {/* Cursor-paginated check log (bounded width so rows remain scannable) */}
      <section
        aria-label="Últimas comprobaciones"
        className="w-full max-w-5xl rounded-xl border border-border-base bg-bg-card overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-border-base/80 flex items-center justify-between gap-3 flex-wrap">
          <h3 className="text-sm font-semibold text-text-main">Últimas comprobaciones</h3>
          <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filtrar comprobaciones">
            {filters.map((f) => {
              const active = filter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilter(f.key)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors cursor-pointer !min-h-0 ${
                    active
                      ? "border-emerald-500/45 bg-emerald-500/18 text-emerald-200 font-semibold"
                      : "border-border-base/70 bg-transparent text-text-muted font-medium hover:text-text-main"
                  }`}
                >
                  <span>{f.label}</span>
                  <span
                    className={`tabular-nums ${
                      f.count === 0
                        ? "text-text-dim/40"
                        : active
                          ? "text-emerald-300/90"
                          : "text-text-dim"
                    }`}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-text-muted">
            <Loader2 size={15} className="animate-spin" />
            <span>Cargando comprobaciones…</span>
          </div>
        ) : error ? (
          <div className="p-4 text-xs text-rose-300 flex items-center justify-between">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => loadChecks(null, false)}
              className="underline hover:text-rose-200 cursor-pointer !min-h-0"
            >
              Reintentar
            </button>
          </div>
        ) : items.length === 0 ? (
          <p className="px-4 py-6 text-xs text-text-dim">
            No hay comprobaciones registradas para este filtro y rango temporal.
          </p>
        ) : (
          <div>
            {items.map((item) => {
              const meta = STATUS_META[item.status] || STATUS_META.error;
              const Icon = meta.Icon;
              const isOpen = expandedCheckId === item.id;
              const maxLat = item.applied_max_latency_ms || series.latency_limit_ms || 2000;
              const barRatio =
                item.latency !== null && maxLat > 0
                  ? Math.max(4, Math.min(100, Math.round((item.latency / maxLat) * 100)))
                  : 0;

              return (
                <div key={item.id} className="border-b border-border-base/70 last:border-b-0">
                  <button
                    type="button"
                    onClick={() => setExpandedCheckId(isOpen ? null : item.id)}
                    aria-expanded={isOpen}
                    className="w-full min-h-[48px] px-4 py-2 flex items-center justify-between gap-4 text-left hover:bg-bg-card-hover/60 transition-colors cursor-pointer !min-h-[48px]"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className={`inline-flex items-center gap-1.5 text-xs font-medium shrink-0 ${meta.textCls}`}>
                        <Icon size={14} className="shrink-0" aria-hidden="true" />
                        <span>{meta.label}</span>
                      </span>
                      {item.http_status !== null && (
                        <span className="text-xs font-mono text-text-muted tabular-nums shrink-0">
                          HTTP {item.http_status}
                        </span>
                      )}
                      {item.diagnostic && (
                        <span className="hidden sm:inline text-xs text-text-dim truncate">
                          {item.diagnostic}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0 text-xs">
                      {item.latency !== null && (
                        <span
                          className="hidden sm:inline-block w-24 h-1.5 rounded-full bg-bg-dark overflow-hidden"
                          title={`${Math.round(item.latency)} ms de ${maxLat} ms umbral`}
                        >
                          <span
                            className={`block h-full rounded-full ${meta.barCls}`}
                            style={{ width: `${barRatio}%` }}
                          />
                        </span>
                      )}
                      <span className="font-mono text-text-main tabular-nums w-16 text-right">
                        {item.latency !== null ? `${Math.round(item.latency)} ms` : "—"}
                      </span>
                      <span className="text-[11px] text-text-dim w-24 text-right truncate">
                        <RelativeTime value={item.checked_at} className="font-sans tabular-nums" />
                      </span>
                      {isOpen ? (
                        <ChevronDown size={14} className="text-text-dim" />
                      ) : (
                        <ChevronRight size={14} className="text-text-dim" />
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-4 py-3 bg-bg-dark/45 border-t border-border-base/40 text-xs grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <p className="text-[11px] text-text-dim">Fecha y hora exacta</p>
                        <p className="font-mono text-text-main mt-0.5">
                          {formatUtcTimestamp(item.checked_at)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-text-dim">Código HTTP / esperado</p>
                        <p className="font-mono text-text-main mt-0.5">
                          {item.http_status ?? "—"} / esperado {item.expected_status ?? "—"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-text-dim">Umbral de lentitud aplicado</p>
                        <p className="font-mono text-text-main mt-0.5">
                          {item.applied_max_latency_ms !== null
                            ? `${item.applied_max_latency_ms} ms`
                            : "—"}
                        </p>
                      </div>
                      {item.diagnostic && (
                        <div className="sm:col-span-3">
                          <p className="text-[11px] text-text-dim">Diagnóstico</p>
                          <p className="text-text-muted mt-0.5 break-words">{item.diagnostic}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {hasMore && nextCursor && (
              <div className="px-4 py-3 border-t border-border-base/70 flex justify-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => loadChecks(nextCursor, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-base bg-bg-dark/60 px-3 py-1.5 text-xs font-medium text-text-main hover:bg-bg-card-hover disabled:opacity-50 cursor-pointer !min-h-0"
                >
                  {loadingMore && <Loader2 size={13} className="animate-spin" />}
                  <span>Cargar más</span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
