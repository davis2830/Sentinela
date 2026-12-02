import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, FileText, Globe, Lock, ShieldCheck, Zap } from "lucide-react";
import type { CoverageModuleKey, CoverageRow } from "../../../types/endpointOverview";
import DarkListbox from "../../shared/DarkListbox";
import ExpandableRow from "../../shared/ExpandableRow";
import StatusPill from "../../shared/StatusPill";

const MODULE_ICONS: Record<CoverageModuleKey, typeof Zap> = {
  uptime: Zap,
  ssl: Lock,
  dns: Globe,
  domain: FileText,
  security: ShieldCheck,
};

function formatUtcTimestamp(value: unknown): string {
  if (typeof value !== "string" || !value) return "—";
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return "—";
  const formatted = new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(ms));
  return `${formatted} UTC`;
}

function normalizeDnssecValue(raw: unknown): string {
  if (raw === "signed" || raw === true) return "Firmado";
  if (raw === "unsigned" || raw === false) return "Sin firmar";
  if (typeof raw === "string" && raw.trim()) return raw;
  return "No disponible";
}

function CoverageRowBody({
  row,
  onLinkCandidate,
  onGoToConfig,
}: {
  row: CoverageRow;
  onLinkCandidate: (module: CoverageModuleKey, candidateId: string) => Promise<void>;
  onGoToConfig?: () => void;
}) {
  const [selectedCandidate, setSelectedCandidate] = useState<string>(
    row.candidates[0]?.id ?? "",
  );
  const [saving, setSaving] = useState(false);

  if (!row.applicable) {
    return (
      <p className="text-text-dim">
        Este módulo no aplica para recursos privados o endpoints sin dominio público.
      </p>
    );
  }

  if (row.restricted) {
    return (
      <p className="text-text-dim">
        No incluido en tu plan actual. Mejora tu plan para supervisar {row.label.toLowerCase()}.
      </p>
    );
  }

  if (!row.linked) {
    const handleBind = async () => {
      if (!selectedCandidate) return;
      setSaving(true);
      try {
        await onLinkCandidate(row.module, selectedCandidate);
      } finally {
        setSaving(false);
      }
    };

    return (
      <div className="space-y-2.5">
        <p className="text-text-dim">
          No hay un monitor de {row.label.toLowerCase()} vinculado a este sitio.
        </p>
        {row.candidates.length > 0 ? (
          <div className="flex items-center gap-2 flex-wrap">
            <div className="min-w-52 flex-1 max-w-72">
              <DarkListbox
                value={selectedCandidate}
                onChange={setSelectedCandidate}
                ariaLabel={`Seleccionar monitor para ${row.label}`}
                options={row.candidates.map((cand) => ({
                  value: cand.id,
                  label: cand.label,
                }))}
              />
            </div>
            <button
              type="button"
              disabled={saving || !selectedCandidate}
              onClick={handleBind}
              className="rounded-md bg-emerald-600/20 border border-emerald-500/35 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-600/30 disabled:opacity-50 cursor-pointer !min-h-0"
            >
              {saving ? "Vinculando…" : "Vincular ahora"}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <Link
              to={row.module_href}
              className="inline-flex items-center gap-1 rounded-md border border-border-base bg-bg-card px-2.5 py-1 text-xs font-medium text-text-main hover:border-border-subtle"
            >
              Ir a {row.label}
              <ArrowUpRight size={12} />
            </Link>
            {onGoToConfig && (
              <button
                type="button"
                onClick={onGoToConfig}
                className="text-xs text-text-muted hover:text-text-main cursor-pointer !min-h-0"
              >
                Abrir configuración
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const d = row.detail ?? {};

  if (row.module === "uptime") {
    return (
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
        <div>
          <dt className="text-text-dim">Método y origen</dt>
          <dd className="text-text-main font-medium">
            {String(d.method ?? "GET")} · {d.origin === "agent" ? "Guardián Senti9" : "Cloud"}
          </dd>
        </div>
        <div>
          <dt className="text-text-dim">Cadencia y umbral</dt>
          <dd className="text-text-main font-medium">
            cada {String(d.interval_s ?? "—")} s · umbral {String(d.max_latency_ms ?? "—")} ms
          </dd>
        </div>
      </dl>
    );
  }

  if (row.module === "ssl") {
    const sans = Array.isArray(d.san_domains) ? d.san_domains : [];
    return (
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
        <div>
          <dt className="text-text-dim">Emisor</dt>
          <dd className="text-text-main font-medium truncate">{String(d.issuer || "No disponible")}</dd>
        </div>
        <div>
          <dt className="text-text-dim">Protocolo TLS</dt>
          <dd className="text-text-main font-medium">{String(d.tls_version || "—")}</dd>
        </div>
        <div>
          <dt className="text-text-dim">Vence el</dt>
          <dd className="text-text-main font-medium">{formatUtcTimestamp(d.expiration_date)}</dd>
        </div>
        <div>
          <dt className="text-text-dim">Nombres cubiertos (SAN)</dt>
          <dd className="text-text-main font-medium">
            {sans.length > 0 ? `${sans.length} dominios` : "Sin historial registrado."}
          </dd>
        </div>
      </dl>
    );
  }

  if (row.module === "dns") {
    const records = Array.isArray(d.records)
      ? (d.records as Array<{
          id: string;
          record_type: string;
          values: string[];
          ttl?: number | null;
          is_rotating?: boolean;
          last_change_at?: string | null;
        }>)
      : [];
    return (
      <div className="space-y-2 text-[11px]">
        {records.length === 0 ? (
          <p className="text-text-dim">Sin registros vinculados.</p>
        ) : (
          records.map((rec) => {
            const vals = Array.isArray(rec.values) ? rec.values : [];
            return (
              <div key={rec.id} className="rounded-md border border-border-base/50 bg-bg-card/60 p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-text-main">{rec.record_type}</span>
                  <span className="text-text-dim">
                    {rec.is_rotating ? `${vals.length} IPs · rotando` : rec.ttl ? `TTL ${rec.ttl} s` : ""}
                  </span>
                </div>
                {vals.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {vals.slice(0, 6).map((ip) => (
                      <code
                        key={ip}
                        className="rounded border border-border-base bg-bg-dark px-1.5 py-0.5 text-[11px] font-mono text-text-main"
                      >
                        {ip}
                      </code>
                    ))}
                    {vals.length > 6 && (
                      <span className="text-text-dim self-center">+{vals.length - 6} más</span>
                    )}
                  </div>
                ) : (
                  <p className="text-text-dim">Sin valores</p>
                )}
                <div className="flex items-center justify-between gap-2 text-text-dim">
                  <span>Último cambio</span>
                  <span className="text-text-main">
                    {rec.last_change_at ? formatUtcTimestamp(rec.last_change_at) : "Sin historial registrado."}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    );
  }

  if (row.module === "domain") {
    const lockLabel =
      d.is_locked === true ? "Bloqueada" : d.is_locked === false ? "Sin bloqueo" : "No disponible";
    return (
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
        <div>
          <dt className="text-text-dim">Registrador</dt>
          <dd className="text-text-main font-medium truncate">{String(d.registrar || "Sin datos")}</dd>
        </div>
        <div>
          <dt className="text-text-dim">Transferencia</dt>
          <dd className="text-text-main font-medium">{lockLabel}</dd>
        </div>
        <div>
          <dt className="text-text-dim">DNSSEC</dt>
          <dd className="text-text-main font-medium">{normalizeDnssecValue(d.dnssec)}</dd>
        </div>
        <div>
          <dt className="text-text-dim">Vencimiento</dt>
          <dd className="text-text-main font-medium">
            {d.expiration_date ? formatUtcTimestamp(d.expiration_date) : "Sin historial registrado."}
          </dd>
        </div>
      </dl>
    );
  }

  // security
  const missing = Array.isArray(d.headers_missing)
    ? d.headers_missing.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
  return (
    <div className="space-y-2 text-[11px]">
      {d.error_message ? (
        <p className="text-rose-300">{String(d.error_message)}</p>
      ) : missing.length > 0 ? (
        <div>
          <p className="text-text-dim mb-1">Cabeceras faltantes ({missing.length})</p>
          <div className="flex flex-wrap gap-1.5">
            {missing.map((h) => (
              <code
                key={h}
                className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-mono text-amber-200"
              >
                {h}
              </code>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-text-dim">
          {d.grade ? "Todas las cabeceras principales están configuradas." : "Sin historial registrado."}
        </p>
      )}
    </div>
  );
}

/** Five-module coverage panel with expandable diagnostics and quick linking. */
export default function EndpointCoverageCard({
  coverage,
  expandedModule,
  onToggleModule,
  onLinkCandidate,
  onGoToConfig,
}: {
  coverage: CoverageRow[];
  expandedModule: CoverageModuleKey | null;
  onToggleModule: (module: CoverageModuleKey | null) => void;
  onLinkCandidate: (module: CoverageModuleKey, candidateId: string) => Promise<void>;
  onGoToConfig?: () => void;
}) {
  return (
    <section
      aria-label="Qué cubre este sitio"
      className="rounded-xl border border-border-base bg-bg-card overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-border-base/80 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-text-main">Qué cubre este sitio</h2>
        <span className="text-[11px] text-text-dim">
          {coverage.filter((c) => c.linked && c.applicable).length} de{" "}
          {coverage.filter((c) => c.applicable).length} activos
        </span>
      </div>

      <div>
        {coverage.map((row) => {
          const Icon = MODULE_ICONS[row.module] || Globe;
          const subtitle = !row.applicable
            ? "No aplica para este recurso"
            : row.restricted
              ? "Disponible en plan superior"
              : !row.linked
                ? "Sin cubrir · Vincular"
                : row.key_value || "Configurado";

          return (
            <ExpandableRow
              key={row.module}
              responsive
              leading={<Icon size={15} className="text-text-muted" aria-hidden="true" />}
              title={row.label}
              subtitle={subtitle}
              middle={
                <StatusPill
                  state={row.state}
                  label={row.state_label ?? undefined}
                  compact
                />
              }
              actions={
                row.applicable && !row.restricted ? (
                  <Link
                    to={row.module_href}
                    aria-label={`Abrir módulo ${row.label}`}
                    title={`Ir a ${row.label}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-dim hover:text-text-main hover:bg-bg-dark/60 transition-colors"
                  >
                    <ArrowUpRight size={14} />
                  </Link>
                ) : undefined
              }
              expanded={expandedModule === row.module}
              onToggle={() =>
                onToggleModule(expandedModule === row.module ? null : row.module)
              }
            >
              <CoverageRowBody
                row={row}
                onLinkCandidate={onLinkCandidate}
                onGoToConfig={onGoToConfig}
              />
            </ExpandableRow>
          );
        })}
      </div>
    </section>
  );
}
