import React from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  FileText,
  Globe,
  Lock,
  Plug,
  Server,
  ShieldCheck,
  Zap,
} from "lucide-react";
import type { DashboardModuleFilter } from "../../utils/dashboardModel";

export type ServiceModuleKey = Exclude<DashboardModuleFilter, "alerts">;

export interface ServiceCategoryMetric {
  count: number;
  total: number;
  attention: number;
  degraded: number;
  down: number;
  unknown: number;
  unavailable?: boolean;
  loading?: boolean;
  preventiveLabel?: string;
}

interface Props {
  services: Record<ServiceModuleKey, ServiceCategoryMetric>;
  selectedModule: DashboardModuleFilter | null;
  onModuleSelect: (module: DashboardModuleFilter | null) => void;
}

const moduleOrder: Array<{
  key: ServiceModuleKey;
  name: string;
  shortName: string;
  path: string;
  icon: typeof Zap;
}> = [
  {
    key: "monitoring",
    name: "Uptime y latencia",
    shortName: "Uptime",
    path: "/monitoring",
    icon: Zap,
  },
  {
    key: "api",
    name: "Endpoints API",
    shortName: "API",
    path: "/api-checks",
    icon: Plug,
  },
  {
    key: "ssl",
    name: "Certificados SSL",
    shortName: "SSL",
    path: "/ssl",
    icon: Lock,
  },
  {
    key: "dns",
    name: "Registros DNS",
    shortName: "DNS",
    path: "/dns",
    icon: Globe,
  },
  {
    key: "domain",
    name: "Dominios WHOIS",
    shortName: "Dominios",
    path: "/domains",
    icon: FileText,
  },
  {
    key: "security",
    name: "Cabeceras de seguridad",
    shortName: "Cabeceras",
    path: "/security-headers",
    icon: ShieldCheck,
  },
  {
    key: "agent",
    name: "Guardianes Senti9",
    shortName: "Guardianes",
    path: "/senti9",
    icon: Server,
  },
];

const states = [
  { name: "Saludables", color: "rgb(var(--ok))" },
  { name: "Degradados", color: "rgb(var(--warn))" },
  { name: "Caídos", color: "rgb(var(--down))" },
  { name: "Sin datos", color: "rgb(var(--nodata))" },
];

function NOCServicesBar({ services, selectedModule, onModuleSelect }: Props) {
  return (
    <section data-testid="dashboard-module-filters" className="space-y-2.5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold text-text-main">
            Estado por módulo
          </h2>
          <span className="text-[11px] text-text-dim">
            · haz clic para filtrar la bandeja
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-muted">
          {states.map((state) => (
            <span key={state.name} className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: state.color }}
              />
              {state.name}
            </span>
          ))}
          {selectedModule && (
            <button
              type="button"
              onClick={() => onModuleSelect(null)}
              className="text-accent-green hover:underline font-medium cursor-pointer !min-h-0"
            >
              Limpiar filtro
            </button>
          )}
        </div>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
        {moduleOrder.map(({ key, name, shortName, path, icon: Icon }) => {
          const item = services[key];
          const selected = selectedModule === key;
          const counts = [
            item.count,
            item.degraded,
            item.down,
            item.unknown,
          ];
          const absent = Boolean(item.unavailable || item.loading);
          const empty = !absent && item.total === 0;

          const attentionText =
            item.attention === 1
              ? "1 requiere atención"
              : `${item.attention} requieren atención`;

          const bottomText = item.loading
            ? "Consultando…"
            : item.unavailable
              ? "No disponible"
              : empty
                ? "Sin recursos"
                : item.attention > 0
                  ? attentionText
                  : item.preventiveLabel ||
                    (item.unknown > 0
                      ? `${item.unknown} sin datos`
                      : "Saludable");

          // Follow worst severity inside module: rose if any down, amber if any degraded/attention
          const bottomColorClass =
            absent || empty
              ? "text-text-dim"
              : item.down > 0
                ? "text-down font-medium"
                : item.attention > 0 || item.degraded > 0
                  ? "text-warn font-medium"
                  : "text-text-muted";

          if (empty) {
            return (
              <div
                key={key}
                data-testid={`dashboard-module-${key}`}
                className="min-w-0 rounded-xl border border-dashed border-border-base/70 bg-bg-card/45 p-3 flex flex-col justify-between gap-2 opacity-75 hover:opacity-100 transition-opacity"
                title={name}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Icon size={14} className="text-text-dim shrink-0" />
                  <strong className="text-xs font-medium text-text-muted truncate">
                    {shortName}
                  </strong>
                </div>
                <div className="text-xs font-mono text-text-dim">0 recursos</div>
                <Link
                  to={path}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-accent-green hover:underline"
                >
                  <span>Agregar</span>
                  <ArrowUpRight size={11} />
                </Link>
              </div>
            );
          }

          return (
            <button
              key={key}
              type="button"
              data-testid={`dashboard-module-${key}`}
              aria-pressed={selected}
              title={name}
              onClick={() => onModuleSelect(selected ? null : key)}
              className={`min-w-0 rounded-xl border p-3 text-left transition-all cursor-pointer ${
                selected
                  ? "border-accent-green bg-accent-green/[0.08] ring-1 ring-accent-green/40"
                  : "border-border-base bg-bg-card hover:border-border-accent hover:bg-bg-card-hover/60"
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Icon
                    size={14}
                    aria-hidden="true"
                    className={
                      selected ? "text-accent-green shrink-0" : "text-text-muted shrink-0"
                    }
                  />
                  <strong className="text-xs font-semibold text-text-main truncate">
                    {shortName}
                  </strong>
                </div>
                {selected && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-accent-green shrink-0"
                    aria-hidden="true"
                  />
                )}
              </div>

              <div className="mt-2 text-base tabular-nums font-semibold text-text-main">
                {absent ? "—" : item.count}
                {!absent && (
                  <span className="ml-0.5 text-[11px] font-normal text-text-dim">
                    /{item.total}
                  </span>
                )}
              </div>

              <div
                role="img"
                aria-label={
                  absent
                    ? bottomText
                    : states
                        .map((state, index) => `${state.name}: ${counts[index]}`)
                        .join(", ")
                }
                className="my-2 flex h-1.5 overflow-hidden rounded-full bg-bg-dark"
              >
                {!absent &&
                  item.total > 0 &&
                  states.map((state, index) =>
                    counts[index] > 0 ? (
                      <span
                        key={state.name}
                        style={{
                          background: state.color,
                          width: `${(counts[index] / item.total) * 100}%`,
                        }}
                      />
                    ) : null,
                  )}
              </div>

              <p className={`text-[11px] truncate ${bottomColorClass}`}>
                {bottomText}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export default React.memo(NOCServicesBar);
