import React, { useState } from "react";
import type { ReportItem, ReportType } from "../../types/reports";
import {
  RelativeTime,
  ResourceDetailDrawer,
  StatusPill,
  formatExactDate,
  formatUserDateTime,
  type StatusIconShape,
  type StatusTone,
} from "../common/module";
import {
  FileSpreadsheet,
  Printer,
  Copy,
  Check,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  Lock,
} from "lucide-react";

const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  sla: "Disponibilidad medida",
  availability: "Disponibilidad & Uptime",
  incidents: "Incidentes & MTTR",
  trends: "Tendencias & Latencia",
  ssl: "Certificados SSL",
  summary: "Resumen Ejecutivo",
};

export function getReportStatusMeta(status: ReportItem["status"]): {
  label: string;
  tone: StatusTone;
  shape: StatusIconShape;
} {
  switch (status) {
    case "completed":
      return { label: "Completado", tone: "success", shape: "check" };
    case "generating":
      return { label: "Generando", tone: "warning", shape: "clock" };
    case "failed":
      return { label: "Fallido", tone: "danger", shape: "error" };
    default:
      return { label: "Pendiente", tone: "neutral", shape: "clock" };
  }
}

interface ReportDetailDrawerProps {
  report: ReportItem | null;
  isOpen: boolean;
  onClose: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onExportCSV: (reportId: string, e?: React.MouseEvent) => void;
  onExportPDF: (reportId: string, e?: React.MouseEvent) => void;
}

export default function ReportDetailDrawer({
  report,
  isOpen,
  onClose,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  onExportCSV,
  onExportPDF,
}: ReportDetailDrawerProps) {
  const [activeTab, setActiveTab] = useState<"summary" | "breakdown" | "export">("summary");
  const [copiedRaw, setCopiedRaw] = useState(false);

  if (!isOpen || !report) return null;

  const data = report.data || {};
  const targets = data.targets || [];
  const incidents = data.incidents || [];
  const certificates = data.certificates || [];
  const targetSla = data.target_sla ?? 99.9;
  const overallSla = data.overall_sla ?? data.summary?.overall_sla_percentage ?? null;
  const mttr = data.mttr_minutes ?? data.summary?.mttr_minutes ?? null;
  const totalIncidents = data.total_incidents ?? data.summary?.open_incidents ?? null;
  const allowedDowntime = data.allowed_downtime_minutes ?? null;
  const remainingBudget = data.remaining_budget_minutes ?? null;
  const budgetConsumedPct = data.budget_consumed_percentage ?? null;

  const isSlaOrSummary = report.report_type === "sla" || report.report_type === "summary";
  const isSsl = report.report_type === "ssl";
  const isIncidents = report.report_type === "incidents";
  const isTrends = report.report_type === "trends";
  const isAvailability = report.report_type === "availability";

  const breakdownCount = isSsl
    ? certificates.length
    : isIncidents
    ? incidents.length
    : targets.length;

  const breakdownLabel = isSsl
    ? `Certificados (${certificates.length})`
    : isIncidents
    ? `Incidentes (${incidents.length})`
    : `Objetivos (${targets.length})`;

  const handleCopyRaw = () => {
    navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    setCopiedRaw(true);
    setTimeout(() => setCopiedRaw(false), 2000);
  };

  const tabs: { id: "summary" | "breakdown" | "export"; label: string }[] = [
    { id: "summary", label: "Resumen" },
    ...(breakdownCount > 0 || !report.report_type.includes("summary")
      ? [{ id: "breakdown" as const, label: breakdownLabel }]
      : []),
    { id: "export", label: "Exportación & JSON" },
  ];

  return (
    <ResourceDetailDrawer
      focusKey={report.id}
      ariaLabel={`Informe ${report.title}`}
      title={report.title}
      titleBadge={
        <span className="px-2 py-0.5 rounded-full text-[11px] font-mono uppercase bg-bg-dark text-text-muted border border-border-base">
          {REPORT_TYPE_LABELS[report.report_type] || report.report_type}
        </span>
      }
      status={getReportStatusMeta(report.status)}
      hasPrev={hasPrev}
      hasNext={hasNext}
      onPrev={onPrev}
      onNext={onNext}
      prevLabel="Reporte anterior"
      nextLabel="Siguiente reporte"
      onClose={onClose}
      headerExtra={
        <div className="space-y-3">
          <div className="text-xs text-text-dim font-mono">
            {report.generated_at ? (
              <>
                Generado <RelativeTime value={report.generated_at} />
              </>
            ) : (
              "Generación pendiente"
            )}
          </div>
          <div className="flex items-center gap-1 border-t border-border-base/60 pt-2">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-accent-green/15 text-accent-green border border-accent-green/30"
                    : "text-text-muted hover:text-text-main hover:bg-bg-dark border border-transparent"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {report.status === "completed" && (
              <>
                <button
                  type="button"
                  onClick={(e) => onExportCSV(report.id, e)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ok/10 border border-ok/30 text-ok hover:bg-ok/20 text-xs font-medium cursor-pointer"
                >
                  <FileSpreadsheet size={13} />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={(e) => onExportPDF(report.id, e)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent/10 border border-accent/30 text-accent hover:bg-accent/20 text-xs font-medium cursor-pointer"
                >
                  <Printer size={13} />
                  Imprimible (HTML)
                </button>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-border-base bg-bg-dark text-text-muted hover:text-text-main text-xs font-medium cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      }
    >
      {report.status === "failed" && report.error_message && (
        <div className="mb-4 p-3 rounded-xl bg-down/10 border border-down/30 text-down text-xs">
          Error de generación: {report.error_message}
        </div>
      )}

      {activeTab === "summary" && (
        <div className="space-y-5 text-xs">
          {/* SLA & Summary Scorecard */}
          {isSlaOrSummary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-xl bg-bg-dark/70 border border-border-base">
                <span className="text-[11px] uppercase font-semibold text-text-dim block mb-1">
                  Disponibilidad medida
                </span>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold font-mono text-accent-green">
                    {overallSla == null ? "Sin mediciones" : `${overallSla.toFixed(2)}%`}
                  </span>
                  {report.report_type === "sla" && (
                    <span className="text-xs text-text-dim font-mono">/ {targetSla}%</span>
                  )}
                </div>
                {report.report_type === "sla" && (
                  <div className="mt-2 flex items-center gap-1 text-xs">
                    {overallSla == null ? (
                      <span className="text-text-dim">Sin muestras suficientes</span>
                    ) : overallSla >= targetSla ? (
                      <span className="flex items-center gap-1 text-ok font-medium">
                        <CheckCircle2 size={13} /> Muestras dentro del objetivo
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-down font-medium">
                        <XCircle size={13} /> Muestras debajo del objetivo
                      </span>
                    )}
                  </div>
                )}
              </div>

              {report.report_type === "sla" && (
                <div className="p-4 rounded-xl bg-bg-dark/70 border border-border-base">
                  <span className="text-[11px] uppercase font-semibold text-text-dim block mb-1">
                    Error Budget restante
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-bold font-mono text-accent">
                      {typeof remainingBudget === "number"
                        ? `${remainingBudget.toFixed(1)}m`
                        : "Sin mediciones"}
                    </span>
                    {typeof allowedDowntime === "number" && (
                      <span className="text-xs text-muted font-mono">
                        / {allowedDowntime.toFixed(1)}m
                      </span>
                    )}
                  </div>
                  {typeof budgetConsumedPct === "number" && (
                    <>
                      <div className="w-full bg-border h-1.5 rounded-full mt-2 overflow-hidden">
                        <div
                          className="bg-accent h-full rounded-full"
                          style={{ width: `${Math.min(Math.max(budgetConsumedPct, 0), 100)}%` }}
                        />
                      </div>
                      <div className="mt-1 text-[11px] text-text-dim">
                        Consumido: {budgetConsumedPct.toFixed(1)}% del margen
                      </div>
                    </>
                  )}
                </div>
              )}

              {report.report_type === "summary" && data.summary && (
                <div className="p-4 rounded-xl bg-bg-dark/70 border border-border-base grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[11px] text-text-dim block">Monitores activos</span>
                    <span className="text-lg font-bold font-mono text-text-main">
                      {data.summary.monitoring_targets ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-text-dim block">Certificados SSL</span>
                    <span className="text-lg font-bold font-mono text-text-main">
                      {data.summary.ssl_certificates ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-text-dim block">Alertas activas</span>
                    <span className="text-lg font-bold font-mono text-warn">
                      {data.summary.active_alerts ?? 0}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-text-dim block">Incidentes abiertos</span>
                    <span className="text-lg font-bold font-mono text-down">
                      {data.summary.open_incidents ?? 0}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SSL Report Summary */}
          {isSsl && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3.5 rounded-xl bg-bg-dark/70 border border-border-base">
                <span className="text-[11px] text-text-dim uppercase block">Total</span>
                <span className="text-xl font-bold font-mono text-text-main">
                  {data.total_certificates ?? certificates.length}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-bg-dark/70 border border-border-base">
                <span className="text-[11px] text-text-dim uppercase block">Válidos</span>
                <span className="text-xl font-bold font-mono text-ok">
                  {data.valid ?? 0}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-bg-dark/70 border border-border-base">
                <span className="text-[11px] text-text-dim uppercase block">Por vencer (≤15d)</span>
                <span className="text-xl font-bold font-mono text-warn">
                  {data.expiring_soon ?? 0}
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-bg-dark/70 border border-border-base">
                <span className="text-[11px] text-text-dim uppercase block">Expirados</span>
                <span className="text-xl font-bold font-mono text-down">
                  {data.expired ?? 0}
                </span>
              </div>
            </div>
          )}

          {/* MTTR & Incidents Metrics (only for reports that compute them — no fake MTTD) */}
          {(isSlaOrSummary || isIncidents) && (
            <div className="p-4 rounded-xl bg-bg-dark/70 border border-border-base space-y-3">
              <h4 className="text-xs font-semibold text-text-main flex items-center gap-2">
                <Clock size={14} className="text-warn" />
                Métricas de Incidentes
              </h4>
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-bg-card rounded-lg border border-border-base/50">
                  <span className="text-[11px] text-text-dim uppercase block">
                    MTTR (Tiempo medio de resolución)
                  </span>
                  <span className="text-lg font-bold font-mono text-accent">
                    {mttr != null ? `${mttr} min` : "—"}
                  </span>
                </div>
                <div className="p-3 bg-bg-card rounded-lg border border-border-base/50">
                  <span className="text-[11px] text-text-dim uppercase block">
                    {report.report_type === "summary"
                      ? "Incidentes abiertos"
                      : "Incidentes en el período"}
                  </span>
                  <span className="text-lg font-bold font-mono text-text-main">
                    {totalIncidents ?? 0}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Availability / Trends quick summary */}
          {(isAvailability || isTrends) && (
            <div className="p-4 rounded-xl bg-bg-dark/70 border border-border-base flex items-center justify-between">
              <div>
                <span className="text-[11px] text-text-dim uppercase block">
                  Objetivos analizados
                </span>
                <span className="text-xl font-bold font-mono text-text-main">
                  {targets.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("breakdown")}
                className="px-3 py-1.5 rounded-lg bg-accent-green/10 border border-accent-green/30 text-accent-green text-xs font-semibold hover:bg-accent-green/20 cursor-pointer"
              >
                Ver desglose detallado
              </button>
            </div>
          )}

          {/* Audit Parameters */}
          <div className="p-4 rounded-xl bg-bg-dark/70 border border-border-base space-y-2">
            <h4 className="text-xs font-semibold text-text-main flex items-center gap-2">
              <Calendar size={14} className="text-accent-purple" />
              Parámetros del informe
            </h4>
            <div className="grid grid-cols-2 gap-2 text-text-muted pt-1">
              <div>
                <span className="text-text-dim block text-[11px]">Rango analizado</span>
                <span
                  className="font-mono text-fg"
                  title={
                    report.period_start && report.period_end
                      ? `${formatExactDate(report.period_start)} – ${formatExactDate(report.period_end)}`
                      : undefined
                  }
                >
                  {report.period_start ? formatUserDateTime(report.period_start) : "—"} –{" "}
                  {report.period_end ? formatUserDateTime(report.period_end) : "—"}
                </span>
              </div>
              <div>
                <span className="text-text-dim block text-[11px]">Alcance</span>
                <span className="font-mono text-text-main">
                  {report.parameters?.target_ids?.length
                    ? `${report.parameters.target_ids.length} objetivos específicos`
                    : "Toda la organización"}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === "breakdown" && (
        <div className="space-y-4 text-xs">
          {isSsl ? (
            certificates.length > 0 ? (
              <div className="border border-border-base rounded-xl overflow-hidden bg-bg-dark/60">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-base text-text-dim bg-bg-card">
                      <th className="py-2 px-3">Dominio</th>
                      <th className="py-2 px-3">Días</th>
                      <th className="py-2 px-3 text-right">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-base/30">
                    {certificates.map((cert, idx) => (
                      <tr key={`${cert.domain}-${idx}`}>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-text-main flex items-center gap-1.5">
                            <Lock size={11} className="text-warn shrink-0" />
                            {cert.domain}
                          </div>
                          <div className="text-[11px] text-text-dim truncate max-w-[220px]">
                            {cert.issuer || "Emisor no disponible"}
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono text-text-muted">
                          {cert.days_remaining != null ? `${cert.days_remaining}d` : "—"}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <StatusPill
                            size="xs"
                            label={cert.is_valid ? "Válido" : "Inválido"}
                            tone={cert.is_valid ? "success" : "danger"}
                            shape={cert.is_valid ? "check" : "error"}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-8 text-center text-text-dim bg-bg-dark/40 border border-border-base rounded-xl">
                Sin certificados SSL registrados en este informe.
              </div>
            )
          ) : isIncidents ? (
            incidents.length > 0 ? (
              <div className="border border-border-base rounded-xl overflow-hidden bg-bg-dark/60">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-base text-text-dim bg-bg-card">
                      <th className="py-2 px-3">Incidente</th>
                      <th className="py-2 px-3">Prioridad</th>
                      <th className="py-2 px-3">Estado</th>
                      <th className="py-2 px-3 text-right">Cierre</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-base/30">
                    {incidents.map((inc) => (
                      <tr key={inc.id}>
                        <td className="py-2 px-3 font-semibold text-text-main">{inc.title}</td>
                        <td className="py-2 px-3 uppercase font-mono text-[11px] text-text-muted">
                          {inc.priority}
                        </td>
                        <td className="py-2 px-3 capitalize text-text-muted">{inc.status}</td>
                        <td
                          className="py-2 px-3 text-right font-mono text-muted"
                          title={inc.closed_at ? formatExactDate(inc.closed_at) : undefined}
                        >
                          {inc.closed_at ? formatUserDateTime(inc.closed_at) : "En curso"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-8 text-center text-text-dim bg-bg-dark/40 border border-border-base rounded-xl">
                Sin incidentes registrados en el período analizado.
              </div>
            )
          ) : targets.length > 0 ? (
            <div className="border border-border-base rounded-xl overflow-hidden bg-bg-dark/60">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border-base text-text-dim bg-bg-card">
                    <th className="py-2 px-3">Servicio</th>
                    <th className="py-2 px-3">Chequeos</th>
                    <th className="py-2 px-3 text-right">
                      {isTrends ? "Latencia (prom / máx)" : "Disponibilidad"}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-base/30">
                  {targets.map((t) => {
                    const pct = t.sla_percentage ?? t.availability_percentage ?? null;
                    return (
                      <tr key={t.target_id}>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-text-main">{t.target_name}</div>
                          {t.endpoint && (
                            <div className="text-[11px] text-text-dim font-mono truncate max-w-[220px]">
                              {t.endpoint}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-text-muted">
                          {t.total_checks.toLocaleString()}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold">
                          {isTrends ? (
                            <span className="text-accent">
                              {t.avg_latency_ms != null
                                ? `${t.avg_latency_ms}ms / ${t.max_latency_ms ?? 0}ms`
                                : "Sin mediciones"}
                            </span>
                          ) : pct == null ? (
                            <span className="text-text-dim">Sin mediciones</span>
                          ) : (
                            <span
                              className={
                                pct >= Number(targetSla) ? "text-ok" : "text-down"
                              }
                            >
                              {pct.toFixed(2)}%
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-8 text-center text-text-dim bg-bg-dark/40 border border-border-base rounded-xl">
              No hay desglose granular disponible en este tipo de informe.
            </div>
          )}
        </div>
      )}

      {activeTab === "export" && (
        <div className="space-y-4 text-xs">
          <div className="p-4 rounded-xl bg-bg-dark/70 border border-border-base space-y-3">
            <h4 className="font-semibold text-text-main">Exportación del informe</h4>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={(e) => onExportCSV(report.id, e)}
                className="flex items-center justify-center gap-2 py-2.5 px-4 bg-ok/10 hover:bg-ok/20 text-ok border border-ok/30 rounded-xl font-medium cursor-pointer"
              >
                <FileSpreadsheet size={15} />
                Exportar CSV
              </button>
              <button
                type="button"
                onClick={(e) => onExportPDF(report.id, e)}
                className="flex items-center justify-center gap-2 py-2.5 px-4 bg-accent/10 hover:bg-accent/20 text-accent border border-accent/30 rounded-xl font-medium cursor-pointer"
              >
                <Printer size={15} />
                Imprimible (HTML)
              </button>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-bg-dark/70 border border-border-base space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-text-main">Payload JSON</h4>
              <button
                type="button"
                onClick={handleCopyRaw}
                className="flex items-center gap-1.5 text-text-muted hover:text-text-main cursor-pointer"
              >
                {copiedRaw ? <Check size={13} className="text-accent-green" /> : <Copy size={13} />}
                {copiedRaw ? "Copiado" : "Copiar JSON"}
              </button>
            </div>
            <pre className="p-3 bg-bg-card rounded-lg text-[11px] font-mono text-text-muted overflow-x-auto max-h-64 border border-border-base/50">
              {JSON.stringify(report, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </ResourceDetailDrawer>
  );
}
