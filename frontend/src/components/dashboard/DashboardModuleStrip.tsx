import { Link } from "react-router-dom";
import { Plus, X } from "lucide-react";
import type {
  DashboardModuleKey,
  DashboardModuleSummary,
} from "../../types/dashboard";

interface DashboardModuleStripProps {
  modules: DashboardModuleSummary[];
  activeModule: DashboardModuleKey | null;
  onSelectModule: (mod: DashboardModuleKey | null) => void;
}

const SUBTITLE_TONE: Record<DashboardModuleSummary["tone"], string> = {
  down: "text-rose-400 font-medium",
  degraded: "text-amber-400 font-medium",
  no_data: "text-text-dim",
  healthy: "text-text-muted",
  empty: "text-text-dim",
};

export default function DashboardModuleStrip({
  modules,
  activeModule,
  onSelectModule,
}: DashboardModuleStripProps) {
  const activeLabel =
    modules.find((m) => m.key === activeModule)?.label ?? null;

  return (
    <section aria-label="Estado por módulo" className="space-y-2">
      {/* Single legend for the entire dashboard */}
      <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-text-dim px-0.5">
        <div className="flex items-center gap-2">
          <span className="font-medium text-text-muted">Módulos</span>
          {activeModule && activeLabel && (
            <button
              type="button"
              onClick={() => onSelectModule(null)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-accent-green/40 bg-accent-green/10 text-[11px] text-accent-green hover:bg-accent-green/20 transition-colors cursor-pointer !min-h-0"
            >
              <span>Filtrando: {activeLabel}</span>
              <X size={11} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500/80" />
            <span>Saludable</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            <span>Degradado</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            <span>Caído</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-500/80" />
            <span>Sin datos</span>
          </span>
        </div>
      </div>

      {/* 7 cards in exact sidebar menu order */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2">
        {modules.map((mod) => {
          const isSelected = activeModule === mod.key;
          const isEmpty = mod.total === 0;

          if (isEmpty) {
            return (
              <Link
                key={mod.key}
                to={mod.path}
                className="rounded-xl border border-dashed border-border-base/80 bg-bg-card/40 px-3 py-2.5 flex flex-col justify-between gap-1.5 hover:border-accent-green/50 hover:text-accent-green transition-colors group"
              >
                <span className="text-[11px] font-medium text-text-dim truncate group-hover:text-text-main">
                  {mod.label}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-text-dim group-hover:text-accent-green">
                  <Plus size={11} />
                  <span>Agregar</span>
                </span>
              </Link>
            );
          }

          const hPct = (mod.healthy / mod.total) * 100;
          const dPct = (mod.degraded / mod.total) * 100;
          const fPct = (mod.down / mod.total) * 100;
          const nPct = (mod.no_data / mod.total) * 100;

          return (
            <button
              key={mod.key}
              type="button"
              onClick={() => onSelectModule(isSelected ? null : mod.key)}
              aria-pressed={isSelected}
              className={`rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5 !min-h-0 ${
                isSelected
                  ? "bg-accent-green/[0.08] border-accent-green ring-1 ring-accent-green/40"
                  : "bg-bg-card border-border-base hover:border-border-accent"
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <span
                  className="text-[11px] font-semibold text-text-main truncate"
                  title={mod.label}
                >
                  {mod.label}
                </span>
                <span className="font-mono text-[11px] text-text-muted tabular-nums shrink-0">
                  {mod.healthy}/{mod.total}
                </span>
              </div>

              {/* Segmented health bar */}
              <div className="h-1.5 w-full rounded-full bg-bg-dark overflow-hidden flex">
                {hPct > 0 && (
                  <div
                    className="h-full bg-emerald-500/80"
                    style={{ width: `${hPct}%` }}
                  />
                )}
                {dPct > 0 && (
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${dPct}%` }}
                  />
                )}
                {fPct > 0 && (
                  <div
                    className="h-full bg-rose-500"
                    style={{ width: `${fPct}%` }}
                  />
                )}
                {nPct > 0 && (
                  <div
                    className="h-full bg-slate-500/80"
                    style={{ width: `${nPct}%` }}
                  />
                )}
              </div>

              <span
                className={`text-[11px] truncate ${SUBTITLE_TONE[mod.tone]}`}
                title={mod.subtitle}
              >
                {mod.subtitle}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
