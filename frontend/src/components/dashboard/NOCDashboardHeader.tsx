import React from "react";
import { RefreshCw } from "lucide-react";

interface Props {
  onRefreshAll: () => void;
  isRefreshing: boolean;
  timeRange: "1h" | "6h" | "24h" | "7d";
  onTimeRangeChange: (range: Props["timeRange"]) => void;
  hasTelemetryError: boolean;
  isLoading: boolean;
  totalTargets: number;
  downCount: number;
  degradedCount: number;
  attentionCount: number;
}

const rangeLabels: Record<Props["timeRange"], string> = {
  "1h": "1 h",
  "6h": "6 h",
  "24h": "24 h",
  "7d": "7 d",
};

function NOCDashboardHeader({
  onRefreshAll,
  isRefreshing,
  timeRange,
  onTimeRangeChange,
  hasTelemetryError,
  isLoading,
  totalTargets,
  downCount,
  degradedCount,
  attentionCount,
}: Props) {
  let statusText = "Consultando estado…";
  let statusClass = "text-text-muted";

  if (!isLoading) {
    if (hasTelemetryError) {
      statusText = "Error parcial de telemetría";
      statusClass = "text-rose-400";
    } else if (downCount > 0) {
      const parts = [
        `${downCount} ${downCount === 1 ? "caído" : "caídos"}`,
        degradedCount > 0
          ? `${degradedCount} ${degradedCount === 1 ? "degradado" : "degradados"}`
          : null,
      ].filter(Boolean);
      statusText = `Atención requerida · ${parts.join(" · ")}`;
      statusClass = "text-rose-400";
    } else if (degradedCount > 0 || attentionCount > 0) {
      const count = degradedCount || attentionCount;
      statusText = `Atención requerida · ${count} ${count === 1 ? "degradado" : "degradados"}`;
      statusClass = "text-amber-400";
    } else if (totalTargets === 0) {
      statusText = "Sin recursos configurados";
      statusClass = "text-text-muted";
    } else {
      statusText = "Todo en orden";
      statusClass = "text-emerald-400";
    }
  }

  return (
    <header
      className="flex flex-col gap-2.5 border-b border-border-base/60 pb-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="dashboard-header"
    >
      <div className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-xl font-semibold tracking-tight text-text-main">
          Panel principal
        </h1>
        <span
          role="status"
          className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusClass}`}
        >
          <span className="h-2 w-2 rounded-full bg-current shrink-0" />
          <span>{statusText}</span>
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <div
          className="flex items-center rounded-lg border border-border-base bg-bg-card p-0.5"
          role="group"
          aria-label="Período de métricas históricas"
          title="Aplica a disponibilidad, latencia p95, actividad y tendencias (no al estado actual)"
        >
          {(["1h", "6h", "24h", "7d"] as const).map((range) => (
            <button
              key={range}
              type="button"
              aria-pressed={timeRange === range}
              onClick={() => onTimeRangeChange(range)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer !min-h-0 ${
                timeRange === range
                  ? "bg-accent-green/15 text-accent-green"
                  : "text-text-muted hover:text-text-main"
              }`}
            >
              {rangeLabels[range]}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onRefreshAll}
          disabled={isRefreshing}
          aria-label="Actualizar datos"
          title="Consultar resultados guardados sin ejecutar nuevos sondeos"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-base bg-bg-card px-2.5 py-1.5 text-xs text-text-muted hover:border-border-accent hover:text-text-main disabled:opacity-50 transition-colors cursor-pointer !min-h-0"
        >
          <RefreshCw size={13} className={isRefreshing ? "animate-spin" : ""} />
          <span className="hidden sm:inline">Actualizar</span>
        </button>
      </div>
    </header>
  );
}

export default React.memo(NOCDashboardHeader);
