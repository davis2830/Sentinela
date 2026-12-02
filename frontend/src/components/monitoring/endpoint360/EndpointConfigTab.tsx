import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Layers,
  Loader2,
  Pause,
  Play,
  Sliders,
  Trash2,
  Undo2,
} from "lucide-react";
import { api } from "../../../services/api";
import { emitScanFeedback } from "../../../utils/scanPolling";
import type {
  CoverageModuleKey,
  CoverageRow,
  DestinationChannel,
  EndpointOverviewPayload,
} from "../../../types/endpointOverview";
import DarkListbox, { type DarkListboxOption } from "../../shared/DarkListbox";
import StatusPill from "../../shared/StatusPill";

import { HTTP_METHODS, MonitorSettingOptions } from "../MonitorSettingOptions";

type LinkableModule = Exclude<CoverageModuleKey, "uptime">;

function formatApproxWindow(seconds: number): string {
  if (seconds < 60) return `~${seconds} s`;
  if (seconds % 3600 === 0) {
    const h = seconds / 3600;
    return `~${h} h`;
  }
  const mins = Math.round(seconds / 60);
  return `~${mins} min`;
}

function formatFrequencyUnit(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  return `${seconds} s`;
}

function SectionShell({
  title,
  summary,
  icon: Icon,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary: string;
  icon: typeof Sliders;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border-base bg-bg-card">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-bg-card-hover/60 transition-colors cursor-pointer !min-h-0 rounded-xl"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Icon size={16} className="text-text-muted shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-text-main">{title}</h3>
            <p className="text-xs text-text-muted truncate">{summary}</p>
          </div>
        </div>
        {open ? (
          <ChevronDown size={16} className="text-text-dim shrink-0" />
        ) : (
          <ChevronRight size={16} className="text-text-dim shrink-0" />
        )}
      </button>
      {open && (
        <div className="px-4 pb-4 pt-3 border-t border-border-base/70 bg-bg-dark/30 rounded-b-xl">
          {children}
        </div>
      )}
    </section>
  );
}

/** Three collapsible configuration panels backed strictly by server options + Danger Zone. */
export default function EndpointConfigTab({
  endpoint,
  coverage,
  destinations,
  focusSection,
  onSaved,
  onUpdateCoverage,
  onTogglePaused,
  togglingPause,
  onRequestDelete,
}: {
  endpoint: EndpointOverviewPayload["endpoint"];
  coverage: CoverageRow[];
  destinations: DestinationChannel[];
  focusSection?: "monitoring" | "notifications" | "coverage" | null;
  onSaved: () => Promise<void>;
  onUpdateCoverage: (module: LinkableModule, nextIds: string[]) => Promise<void>;
  onTogglePaused: () => Promise<void>;
  togglingPause: boolean;
  onRequestDelete: () => void;
}) {
  const navigate = useNavigate();
  const [openMonitoring, setOpenMonitoring] = useState(false);
  const [openNotifications, setOpenNotifications] = useState(
    focusSection === "notifications",
  );
  const [openCoverage, setOpenCoverage] = useState(false);

  useEffect(() => {
    if (focusSection === "notifications") setOpenNotifications(true);
    if (focusSection === "coverage") setOpenCoverage(true);
    if (focusSection === "monitoring") setOpenMonitoring(true);
  }, [focusSection]);

  // Monitoring form state
  const [name, setName] = useState(endpoint.name);
  const [url, setUrl] = useState(endpoint.url);
  const [method, setMethod] = useState(endpoint.method || "GET");
  const [expectedStatus, setExpectedStatus] = useState(String(endpoint.expected_status ?? 200));
  const [keywordText, setKeywordText] = useState(endpoint.keyword_text ?? "");
  const [keywordCondition, setKeywordCondition] = useState<"contains" | "not_contains">(
    endpoint.keyword_condition === "not_contains" ? "not_contains" : "contains",
  );
  const [heartbeatGraceSeconds, setHeartbeatGraceSeconds] = useState(
    String(endpoint.heartbeat_grace_seconds ?? 60),
  );
  const [copiedPulseUrl, setCopiedPulseUrl] = useState(false);
  const [intervalS, setIntervalS] = useState(endpoint.interval_s);
  const [maxLatencyMs, setMaxLatencyMs] = useState(String(endpoint.max_latency_ms ?? 2000));
  const [alertAfterFailures, setAlertAfterFailures] = useState(
    String(endpoint.alert_after_failures ?? 2),
  );
  const [savingForm, setSavingForm] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const resetForm = () => {
    setName(endpoint.name);
    setUrl(endpoint.url);
    setMethod(endpoint.method || "GET");
    setExpectedStatus(String(endpoint.expected_status ?? 200));
    setKeywordText(endpoint.keyword_text ?? "");
    setKeywordCondition(
      endpoint.keyword_condition === "not_contains" ? "not_contains" : "contains",
    );
    setHeartbeatGraceSeconds(String(endpoint.heartbeat_grace_seconds ?? 60));
    setIntervalS(endpoint.interval_s);
    setMaxLatencyMs(String(endpoint.max_latency_ms ?? 2000));
    setAlertAfterFailures(String(endpoint.alert_after_failures ?? 2));
    setFormFeedback(null);
  };

  useEffect(() => {
    resetForm();
  }, [endpoint]);

  const isHeartbeat = endpoint.target_type === "heartbeat";
  const isWebHttp = !["tcp", "dns", "heartbeat"].includes(endpoint.target_type);

  const isDirty = useMemo(() => {
    if (name.trim() !== endpoint.name || intervalS !== endpoint.interval_s) {
      return true;
    }
    if (isHeartbeat) {
      return Number(heartbeatGraceSeconds) !== (endpoint.heartbeat_grace_seconds ?? 60);
    }
    return (
      url.trim() !== endpoint.url ||
      method !== (endpoint.method || "GET") ||
      Number(expectedStatus) !== endpoint.expected_status ||
      Number(maxLatencyMs) !== endpoint.max_latency_ms ||
      Number(alertAfterFailures) !== endpoint.alert_after_failures ||
      (isWebHttp &&
        (keywordText.trim() !== (endpoint.keyword_text ?? "") ||
          keywordCondition !== (endpoint.keyword_condition || "contains")))
    );
  }, [
    name,
    url,
    method,
    expectedStatus,
    keywordText,
    keywordCondition,
    heartbeatGraceSeconds,
    intervalS,
    maxLatencyMs,
    alertAfterFailures,
    endpoint,
    isHeartbeat,
    isWebHttp,
  ]);

  const urlChanged = !isHeartbeat && url.trim() !== endpoint.url;

  const intervalListboxOptions: DarkListboxOption[] = useMemo(() => {
    const serverIntervals = endpoint.allowed_intervals ?? [];
    if (serverIntervals.length > 0) {
      return serverIntervals.map((opt) => ({
        value: String(opt.seconds),
        label: opt.label,
        hint: !opt.allowed && opt.plan_label ? opt.plan_label : undefined,
        disabled: !opt.allowed,
      }));
    }
    return [
      {
        value: String(endpoint.interval_s),
        label: `Cada ${formatFrequencyUnit(endpoint.interval_s)}`,
      },
    ];
  }, [endpoint.allowed_intervals, endpoint.interval_s]);

  const methodListboxOptions: DarkListboxOption[] = useMemo(
    () => HTTP_METHODS.map((m) => ({ value: m, label: m })),
    [],
  );

  const handleSaveMonitoring = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingForm(true);
    setFormFeedback(null);
    try {
      const payload = isHeartbeat
        ? {
            name: name.trim(),
            interval: intervalS,
            heartbeat_grace_seconds: Math.max(0, Number(heartbeatGraceSeconds) || 0),
          }
        : {
            name: name.trim(),
            endpoint: url.trim(),
            http_method: method,
            expected_status: Number(expectedStatus),
            interval: intervalS,
            max_latency_ms: Number(maxLatencyMs),
            alert_after_failures: Number(alertAfterFailures),
            ...(isWebHttp
              ? {
                  keyword_text: keywordText.trim(),
                  keyword_condition: keywordCondition,
                }
              : {}),
          };
      await api.patch(`monitoring/${endpoint.id}/`, payload);
      await onSaved();
      setFormFeedback({ ok: true, text: "Configuración guardada." });
    } catch {
      setFormFeedback({
        ok: false,
        text: "No se pudieron guardar los cambios. Revisa los valores ingresados.",
      });
    } finally {
      setSavingForm(false);
    }
  };

  // Destination test state
  const [testingChannelId, setTestingChannelId] = useState<string | null>(null);
  const [channelFeedback, setChannelFeedback] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});

  const handleTestChannel = async (channelId: string) => {
    setTestingChannelId(channelId);
    try {
      await api.post(`notifications/channels/${channelId}/test/`);
      setChannelFeedback((prev) => ({
        ...prev,
        [channelId]: { ok: true, text: "Prueba enviada correctamente." },
      }));
    } catch {
      setChannelFeedback((prev) => ({
        ...prev,
        [channelId]: { ok: false, text: "Falló el envío de prueba." },
      }));
    } finally {
      setTestingChannelId(null);
    }
  };

  // Auto-save coverage with inline + toast Undo
  const [savingCoverageModule, setSavingCoverageModule] = useState<LinkableModule | null>(null);
  const [lastUndo, setLastUndo] = useState<{
    module: LinkableModule;
    label: string;
    prevIds: string[];
  } | null>(null);

  const linkableRows = coverage.filter(
    (c): c is CoverageRow & { module: LinkableModule } => c.module !== "uptime",
  );

  const revertCoverage = async (module: LinkableModule, label: string, prevIds: string[]) => {
    setSavingCoverageModule(module);
    try {
      await onUpdateCoverage(module, prevIds);
      setLastUndo(null);
      emitScanFeedback({
        message: `Se restauró la vinculación anterior de ${label}.`,
        tone: "info",
      });
    } finally {
      setSavingCoverageModule(null);
    }
  };

  const handleCoverageSelect = async (
    row: CoverageRow & { module: LinkableModule },
    nextId: string,
  ) => {
    const prevIds = [...row.linked_ids];
    const nextIds = nextId ? [nextId] : [];
    setSavingCoverageModule(row.module);
    try {
      await onUpdateCoverage(row.module, nextIds);
      setLastUndo({ module: row.module, label: row.label, prevIds });
      emitScanFeedback({
        message: nextId ? `${row.label} vinculado.` : `${row.label} desvinculado.`,
        tone: "success",
        actionLabel: "Deshacer",
        onAction: () => {
          void revertCoverage(row.module, row.label, prevIds);
        },
        durationMs: 6500,
      });
    } finally {
      setSavingCoverageModule(null);
    }
  };

  const originLabel =
    endpoint.origin === "agent"
      ? `Guardián ${endpoint.agent_probe_name || "Senti9"}`
      : "Cloud";
  const failCount = Math.max(1, Number(alertAfterFailures) || 1);
  const keywordConditionOptions: DarkListboxOption[] = [
    { value: "contains", label: "Debe contener texto" },
    { value: "not_contains", label: "No debe contener texto" },
  ];

  const handleCopyPulseUrl = async () => {
    if (!endpoint.heartbeat_url) return;
    await navigator.clipboard.writeText(endpoint.heartbeat_url);
    setCopiedPulseUrl(true);
    window.setTimeout(() => setCopiedPulseUrl(false), 2000);
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* 1. Monitoreo */}
      <SectionShell
        title="Monitoreo"
        summary={
          isHeartbeat
            ? `Heartbeat pasivo · cada ${formatFrequencyUnit(endpoint.interval_s)} · margen ${endpoint.heartbeat_grace_seconds ?? 60} s`
            : `${endpoint.method} · cada ${formatFrequencyUnit(endpoint.interval_s)} · umbral ${endpoint.max_latency_ms} ms`
        }
        icon={Sliders}
        open={openMonitoring}
        onToggle={() => setOpenMonitoring((v) => !v)}
      >
        <form onSubmit={handleSaveMonitoring} className="space-y-4 min-w-0 max-w-[45rem]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
            <label className="space-y-1">
              <span className="text-text-muted font-medium block">Nombre del sitio</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 text-text-main focus:border-border-subtle focus:outline-none"
              />
            </label>

            {isHeartbeat ? (
              <div className="space-y-1 md:col-span-2">
                <span className="text-text-muted font-medium block">URL de pulso (GET / POST / HEAD)</span>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-border-base bg-bg-dark px-3 py-2 font-mono text-xs text-emerald-300">
                    {endpoint.heartbeat_url || "Sin URL generada"}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyPulseUrl}
                    disabled={!endpoint.heartbeat_url}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border-base bg-bg-card px-3 py-2 text-xs font-medium text-text-main hover:bg-bg-card-hover cursor-pointer !min-h-0"
                  >
                    {copiedPulseUrl ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
                    <span>{copiedPulseUrl ? "Copiada" : "Copiar"}</span>
                  </button>
                </div>
                {endpoint.heartbeat_url && (
                  <p className="text-[11px] font-mono text-text-dim break-all pt-1">
                    curl -fsS -m 10 --retry 3 &quot;{endpoint.heartbeat_url}&quot;
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                <label className="block space-y-1">
                  <span className="text-text-muted font-medium block">URL o destino</span>
                  <input
                    type="text"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    required
                    className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 font-mono text-text-main focus:border-border-subtle focus:outline-none"
                  />
                </label>
                {urlChanged && (
                  <p className="text-[11px] text-amber-300">
                    Cambiar la URL puede desvincular SSL, DNS, Dominio y Cabeceras asociados a este dominio.
                  </p>
                )}
              </div>
            )}

            {isWebHttp && (
              <>
                <div className="space-y-1">
                  <span className="text-text-muted font-medium block">Método HTTP</span>
                  <DarkListbox
                    value={method}
                    onChange={setMethod}
                    ariaLabel="Método HTTP"
                    options={methodListboxOptions}
                  />
                </div>

                <label className="space-y-1">
                  <span className="text-text-muted font-medium block">Código HTTP esperado</span>
                  <select
                    value={expectedStatus}
                    onChange={(e) => setExpectedStatus(e.target.value)}
                    className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 font-mono text-text-main focus:border-border-subtle focus:outline-none"
                  >
                    <MonitorSettingOptions field="status" saved={endpoint.expected_status} />
                  </select>
                </label>
              </>
            )}

            <div className="space-y-1">
              <span className="text-text-muted font-medium block">
                {isHeartbeat ? "Período esperado del pulso" : "Frecuencia de comprobación"}
              </span>
              <DarkListbox
                value={String(intervalS)}
                onChange={(v) => setIntervalS(Number(v))}
                ariaLabel="Frecuencia de comprobación"
                options={intervalListboxOptions}
              />
            </div>

            {isHeartbeat ? (
              <label className="space-y-1">
                <span className="text-text-muted font-medium block">Margen de gracia (segundos)</span>
                <input
                  type="number"
                  min={0}
                  max={86400}
                  value={heartbeatGraceSeconds}
                  onChange={(e) => setHeartbeatGraceSeconds(e.target.value)}
                  className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 font-mono text-text-main focus:border-border-subtle focus:outline-none"
                />
              </label>
            ) : (
              <>
                <label className="space-y-1">
                  <span className="text-text-muted font-medium block">Umbral de lentitud (ms)</span>
                  <select
                    value={maxLatencyMs}
                    onChange={(e) => setMaxLatencyMs(e.target.value)}
                    className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 font-mono text-text-main focus:border-border-subtle focus:outline-none"
                  >
                    <MonitorSettingOptions field="latency" saved={endpoint.max_latency_ms} />
                  </select>
                </label>

                <div className="space-y-1">
                  <label className="block space-y-1">
                    <span className="text-text-muted font-medium block">Fallos seguidos antes de alertar</span>
                    <select
                      value={alertAfterFailures}
                      onChange={(e) => setAlertAfterFailures(e.target.value)}
                      className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 font-mono text-text-main focus:border-border-subtle focus:outline-none"
                    >
                      <MonitorSettingOptions field="failures" saved={endpoint.alert_after_failures} />
                    </select>
                  </label>
                  <p className="text-xs text-text-muted">
                    Con {formatFrequencyUnit(intervalS)} de frecuencia, avisa tras {formatApproxWindow(intervalS * failCount)} de fallos consecutivos.
                  </p>
                </div>

                {isWebHttp && (
                  <>
                    <div className="space-y-1">
                      <span className="text-text-muted font-medium block">Verificación de contenido (opcional)</span>
                      <DarkListbox
                        value={keywordCondition}
                        onChange={(v) =>
                          setKeywordCondition(v === "not_contains" ? "not_contains" : "contains")
                        }
                        ariaLabel="Condición de palabra clave"
                        options={keywordConditionOptions}
                      />
                    </div>

                    <label className="space-y-1">
                      <span className="text-text-muted font-medium block">Texto / palabra clave en HTML o JSON</span>
                      <input
                        type="text"
                        maxLength={255}
                        value={keywordText}
                        onChange={(e) => setKeywordText(e.target.value)}
                        placeholder="Vacío = solo valida código HTTP"
                        className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 text-text-main placeholder:text-text-dim focus:border-border-subtle focus:outline-none"
                      />
                    </label>
                  </>
                )}

                <div className="space-y-1 flex flex-col justify-center">
                  <span className="text-text-muted font-medium block">Origen y timeout</span>
                  <p className="text-xs text-text-dim py-1">
                    Ejecución desde <span className="text-text-main font-medium">{originLabel}</span> · timeout fijo de{" "}
                    <span className="text-text-main tabular-nums">{endpoint.timeout_s} s</span>
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
            <div className="text-xs">
              {formFeedback && (
                <span className={formFeedback.ok ? "text-emerald-300" : "text-rose-300"}>
                  {formFeedback.text}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {isDirty && (
                <button
                  type="button"
                  disabled={savingForm}
                  onClick={resetForm}
                  className="rounded-lg border border-border-base bg-transparent px-3 py-1.5 text-xs font-medium text-text-muted hover:text-text-main cursor-pointer !min-h-0"
                >
                  Descartar
                </button>
              )}
              <button
                type="submit"
                disabled={!isDirty || savingForm}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors !min-h-0 ${
                  isDirty
                    ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400 cursor-pointer"
                    : "border border-border-base bg-bg-card text-text-dim opacity-70 cursor-not-allowed"
                }`}
              >
                {savingForm && <Loader2 size={13} className="animate-spin" />}
                <span>Guardar cambios</span>
              </button>
            </div>
          </div>
        </form>
      </SectionShell>

      {/* 2. Destinos de aviso (estado vacío neutral; el aviso de acción vive solo en cabecera) */}
      <SectionShell
        title="Destinos de aviso"
        summary={
          destinations.length > 0
            ? `${destinations.filter((d) => d.enabled).length} activos de ${destinations.length}`
            : "Sin canales configurados"
        }
        icon={Bell}
        open={openNotifications}
        onToggle={() => setOpenNotifications((v) => !v)}
      >
        <div className="space-y-3 text-xs">
          {destinations.length === 0 ? (
            <div className="flex items-center justify-between gap-3 flex-wrap rounded-lg border border-border-base bg-bg-card px-3.5 py-3">
              <p className="text-text-dim">
                Sin destinos configurados en la organización para enviar notificaciones.
              </p>
              <Link
                to="/notifications"
                className="rounded-md border border-border-base bg-bg-dark px-2.5 py-1.5 text-xs font-medium text-text-main hover:border-border-subtle"
              >
                Agregar destino
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              <ul className="divide-y divide-border-base/60 rounded-lg border border-border-base bg-bg-card">
                {destinations.map((ch) => {
                  const fb = channelFeedback[ch.id];
                  const testing = testingChannelId === ch.id;
                  return (
                    <li
                      key={ch.id}
                      className="px-3 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-text-main truncate">{ch.name}</span>
                          <span className="rounded border border-border-base bg-bg-dark/60 px-1.5 py-0.5 text-[10px] uppercase text-text-muted">
                            {ch.channel_type}
                          </span>
                          {!ch.enabled && (
                            <span className="text-xs text-text-muted">Deshabilitado</span>
                          )}
                        </div>
                        {fb && (
                          <p className={`text-[11px] mt-0.5 ${fb.ok ? "text-emerald-300" : "text-rose-300"}`}>
                            {fb.text}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!ch.enabled || testing}
                        onClick={() => handleTestChannel(ch.id)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border-base bg-bg-dark/60 px-2.5 py-1 text-[11px] font-medium text-text-main hover:bg-bg-card-hover disabled:opacity-45 cursor-pointer !min-h-0"
                      >
                        {testing && <Loader2 size={11} className="animate-spin" />}
                        <span>Probar</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="flex justify-end">
                <Link
                  to="/notifications"
                  className="text-xs text-text-muted hover:text-text-main underline-offset-2 hover:underline"
                >
                  Administrar canales y reglas de notificación →
                </Link>
              </div>
            </div>
          )}
        </div>
      </SectionShell>

      {/* 3. Cobertura vinculada (DarkListbox + estado + link módulo + deshacer instantáneo) */}
      <SectionShell
        title="Cobertura"
        summary="Los cambios de vinculación se guardan al instante"
        icon={Layers}
        open={openCoverage}
        onToggle={() => setOpenCoverage((v) => !v)}
      >
        <div className="divide-y divide-border-base/60 rounded-lg border border-border-base bg-bg-card">
          {linkableRows.map((row) => {
            const selectedId = row.linked_ids[0] ?? "";
            const busy = savingCoverageModule === row.module;
            const showUndo = lastUndo?.module === row.module;
            const listboxOptions: DarkListboxOption[] = [
              { value: "", label: "Sin vincular", muted: true },
              ...row.candidates.map((cand) => ({
                value: cand.id,
                label: cand.label,
              })),
            ];

            return (
              <div
                key={row.module}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <StatusPill
                    state={row.state}
                    label={row.state_label ?? undefined}
                    compact
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="font-medium text-text-main">{row.label}</p>
                      {row.applicable && !row.restricted && (
                        <Link
                          to={row.module_href}
                          title={`Abrir ${row.label}`}
                          aria-label={`Ir al módulo ${row.label}`}
                          className="text-text-dim hover:text-text-main transition-colors"
                        >
                          <ArrowUpRight size={13} />
                        </Link>
                      )}
                    </div>
                    <p className="text-xs text-text-muted truncate">
                      {!row.applicable
                        ? "No aplica para este sitio"
                        : row.restricted
                          ? "Requiere plan superior"
                          : row.linked
                            ? row.key_value || "Vinculado"
                            : "Sin monitor vinculado"}
                    </p>
                  </div>
                </div>

                {row.applicable && !row.restricted && (
                  <div className="flex items-center gap-2">
                    {showUndo && lastUndo && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          revertCoverage(lastUndo.module, lastUndo.label, lastUndo.prevIds)
                        }
                        className="inline-flex items-center gap-1 rounded border border-border-base bg-bg-dark px-2 py-1 text-[11px] text-text-muted hover:text-text-main cursor-pointer !min-h-0"
                      >
                        <Undo2 size={11} />
                        <span>Deshacer</span>
                      </button>
                    )}
                    <div className="w-60">
                      <DarkListbox
                        value={selectedId}
                        disabled={busy}
                        ariaLabel={`Monitor vinculado para ${row.label}`}
                        options={listboxOptions}
                        onChange={(nextVal) => handleCoverageSelect(row, nextVal)}
                        footerAction={{
                          label: "Crear y vincular nuevo…",
                          onClick: () => navigate(row.module_href),
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </SectionShell>

      {/* Zona de peligro */}
      <section className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-4 py-3.5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <AlertTriangle size={16} className="text-rose-400 shrink-0" aria-hidden="true" />
          <div className="text-xs">
            <h3 className="font-semibold text-text-main">Zona de peligro</h3>
            <p className="text-text-dim">
              Pausa las comprobaciones temporalmente o elimina este sitio y su historial.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={togglingPause}
            onClick={onTogglePaused}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-base bg-bg-card px-3 py-1.5 text-xs font-medium text-text-main hover:bg-bg-card-hover disabled:opacity-50 cursor-pointer !min-h-0"
          >
            {endpoint.enabled ? <Pause size={13} /> : <Play size={13} />}
            <span>{endpoint.enabled ? "Pausar" : "Reanudar"}</span>
          </button>
          <button
            type="button"
            onClick={onRequestDelete}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer !min-h-0"
          >
            <Trash2 size={13} />
            <span>Eliminar sitio</span>
          </button>
        </div>
      </section>
    </div>
  );
}
