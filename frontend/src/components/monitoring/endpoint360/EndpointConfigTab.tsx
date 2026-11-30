import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  ChevronRight,
  Layers,
  Loader2,
  Pause,
  Play,
  Sliders,
  Trash2,
  Undo2,
} from "lucide-react";
import { api } from "../../../services/api";
import type {
  CoverageModuleKey,
  CoverageRow,
  DestinationChannel,
  EndpointOverviewPayload,
} from "../../../types/endpointOverview";

const HTTP_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];
const INTERVAL_OPTIONS = [
  { value: 30, label: "30 s" },
  { value: 60, label: "1 min" },
  { value: 120, label: "2 min" },
  { value: 300, label: "5 min" },
  { value: 600, label: "10 min" },
  { value: 900, label: "15 min" },
  { value: 1800, label: "30 min" },
  { value: 3600, label: "1 h" },
];

type LinkableModule = Exclude<CoverageModuleKey, "uptime">;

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
    <section className="rounded-xl border border-border-base bg-bg-card overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-bg-card-hover/60 transition-colors cursor-pointer !min-h-0"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Icon size={16} className="text-text-muted shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-text-main">{title}</h3>
            <p className="text-[11px] text-text-dim truncate">{summary}</p>
          </div>
        </div>
        {open ? (
          <ChevronDown size={16} className="text-text-dim shrink-0" />
        ) : (
          <ChevronRight size={16} className="text-text-dim shrink-0" />
        )}
      </button>
      {open && (
        <div className="px-4 pb-4 pt-3 border-t border-border-base/70 bg-bg-dark/30">
          {children}
        </div>
      )}
    </section>
  );
}

/** Three collapsible configuration panels (Monitoring, Destinations, auto-saved Coverage) + Danger Zone. */
export default function EndpointConfigTab({
  endpoint,
  coverage,
  destinations,
  minIntervalSeconds,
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
  minIntervalSeconds?: number;
  focusSection?: "monitoring" | "notifications" | "coverage" | null;
  onSaved: () => Promise<void>;
  onUpdateCoverage: (module: LinkableModule, nextIds: string[]) => Promise<void>;
  onTogglePaused: () => Promise<void>;
  togglingPause: boolean;
  onRequestDelete: () => void;
}) {
  const [openMonitoring, setOpenMonitoring] = useState(true);
  const [openNotifications, setOpenNotifications] = useState(
    focusSection === "notifications" || destinations.length === 0,
  );
  const [openCoverage, setOpenCoverage] = useState(true);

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
  const [intervalS, setIntervalS] = useState(endpoint.interval_s);
  const [maxLatencyMs, setMaxLatencyMs] = useState(String(endpoint.max_latency_ms ?? 2000));
  const [alertAfterFailures, setAlertAfterFailures] = useState(
    String(endpoint.alert_after_failures ?? 2),
  );
  const [savingForm, setSavingForm] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setName(endpoint.name);
    setUrl(endpoint.url);
    setMethod(endpoint.method || "GET");
    setExpectedStatus(String(endpoint.expected_status ?? 200));
    setIntervalS(endpoint.interval_s);
    setMaxLatencyMs(String(endpoint.max_latency_ms ?? 2000));
    setAlertAfterFailures(String(endpoint.alert_after_failures ?? 2));
  }, [endpoint]);

  const isDirty = useMemo(() => {
    return (
      name.trim() !== endpoint.name ||
      url.trim() !== endpoint.url ||
      method !== (endpoint.method || "GET") ||
      Number(expectedStatus) !== endpoint.expected_status ||
      intervalS !== endpoint.interval_s ||
      Number(maxLatencyMs) !== endpoint.max_latency_ms ||
      Number(alertAfterFailures) !== endpoint.alert_after_failures
    );
  }, [
    name,
    url,
    method,
    expectedStatus,
    intervalS,
    maxLatencyMs,
    alertAfterFailures,
    endpoint,
  ]);

  const handleSaveMonitoring = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingForm(true);
    setFormFeedback(null);
    try {
      await api.patch(`monitoring/${endpoint.id}/`, {
        name: name.trim(),
        endpoint: url.trim(),
        http_method: method,
        expected_status: Number(expectedStatus),
        interval: intervalS,
        max_latency_ms: Number(maxLatencyMs),
        alert_after_failures: Number(alertAfterFailures),
      });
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

  // Auto-save coverage with single-click undo
  const [savingCoverageModule, setSavingCoverageModule] = useState<LinkableModule | null>(null);
  const [lastUndo, setLastUndo] = useState<{
    module: LinkableModule;
    prevIds: string[];
  } | null>(null);

  const linkableRows = coverage.filter(
    (c): c is CoverageRow & { module: LinkableModule } => c.module !== "uptime",
  );

  const handleCoverageSelect = async (row: CoverageRow & { module: LinkableModule }, nextId: string) => {
    const prevIds = [...row.linked_ids];
    const nextIds = nextId ? [nextId] : [];
    setSavingCoverageModule(row.module);
    try {
      await onUpdateCoverage(row.module, nextIds);
      setLastUndo({ module: row.module, prevIds });
    } finally {
      setSavingCoverageModule(null);
    }
  };

  const handleUndoCoverage = async () => {
    if (!lastUndo) return;
    const { module, prevIds } = lastUndo;
    setSavingCoverageModule(module);
    try {
      await onUpdateCoverage(module, prevIds);
      setLastUndo(null);
    } finally {
      setSavingCoverageModule(null);
    }
  };

  const isWebHttp = !["tcp", "dns"].includes(endpoint.target_type);
  const originLabel =
    endpoint.origin === "agent"
      ? `Guardián ${endpoint.agent_probe_name || "Senti9"}`
      : "Cloud";

  return (
    <div className="space-y-4">
      {/* 1. Monitoreo */}
      <SectionShell
        title="Monitoreo"
        summary={`${endpoint.method} · cada ${endpoint.interval_s} s · umbral ${endpoint.max_latency_ms} ms`}
        icon={Sliders}
        open={openMonitoring}
        onToggle={() => setOpenMonitoring((v) => !v)}
      >
        <form onSubmit={handleSaveMonitoring} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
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

            <label className="space-y-1">
              <span className="text-text-muted font-medium block">URL o destino</span>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                required
                className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 font-mono text-text-main focus:border-border-subtle focus:outline-none"
              />
            </label>

            {isWebHttp && (
              <>
                <label className="space-y-1">
                  <span className="text-text-muted font-medium block">Método HTTP</span>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 text-text-main focus:border-border-subtle focus:outline-none"
                  >
                    {HTTP_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-text-muted font-medium block">Código HTTP esperado</span>
                  <input
                    type="number"
                    min={100}
                    max={599}
                    value={expectedStatus}
                    onChange={(e) => setExpectedStatus(e.target.value)}
                    className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 font-mono text-text-main focus:border-border-subtle focus:outline-none"
                  />
                </label>
              </>
            )}

            <label className="space-y-1">
              <span className="text-text-muted font-medium block">Frecuencia de comprobación</span>
              <select
                value={intervalS}
                onChange={(e) => setIntervalS(Number(e.target.value))}
                className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 text-text-main focus:border-border-subtle focus:outline-none"
              >
                {INTERVAL_OPTIONS.map((opt) => {
                  const locked = Boolean(minIntervalSeconds && opt.value < minIntervalSeconds);
                  return (
                    <option key={opt.value} value={opt.value} disabled={locked}>
                      {opt.label}
                      {locked ? ` (mín. ${minIntervalSeconds} s en tu plan)` : ""}
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-text-muted font-medium block">Umbral de lentitud (ms)</span>
              <input
                type="number"
                min={50}
                max={60000}
                value={maxLatencyMs}
                onChange={(e) => setMaxLatencyMs(e.target.value)}
                className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 font-mono text-text-main focus:border-border-subtle focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-text-muted font-medium block">Fallos seguidos antes de alertar</span>
              <input
                type="number"
                min={1}
                max={10}
                value={alertAfterFailures}
                onChange={(e) => setAlertAfterFailures(e.target.value)}
                className="w-full rounded-lg border border-border-base bg-bg-card px-3 py-2 font-mono text-text-main focus:border-border-subtle focus:outline-none"
              />
            </label>

            <div className="space-y-1">
              <span className="text-text-muted font-medium block">Origen y timeout</span>
              <div className="rounded-lg border border-border-base/70 bg-bg-dark/50 px-3 py-2 text-text-dim">
                {originLabel} · timeout {endpoint.timeout_s} s
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
            <div className="text-xs">
              {formFeedback && (
                <span className={formFeedback.ok ? "text-emerald-300" : "text-rose-300"}>
                  {formFeedback.text}
                </span>
              )}
            </div>
            <button
              type="submit"
              disabled={!isDirty || savingForm}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer !min-h-0"
            >
              {savingForm && <Loader2 size={13} className="animate-spin" />}
              <span>Guardar cambios</span>
            </button>
          </div>
        </form>
      </SectionShell>

      {/* 2. Destinos de aviso */}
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
            <div className="flex items-center justify-between gap-3 flex-wrap rounded-lg border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5">
              <p className="text-amber-200">
                No hay destinos de notificación activos para recibir alertas de este sitio.
              </p>
              <Link
                to="/notifications"
                className="rounded-md bg-amber-400 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-300"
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
                            <span className="text-[11px] text-text-dim">Deshabilitado</span>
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

      {/* 3. Cobertura vinculada (guardado inmediato con deshacer) */}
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
            return (
              <div
                key={row.module}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-text-main">{row.label}</p>
                  <p className="text-[11px] text-text-dim truncate">
                    {!row.applicable
                      ? "No aplica para este tipo de recurso"
                      : row.restricted
                        ? "Requiere plan superior"
                        : row.linked
                          ? row.key_value || "Vinculado"
                          : "Sin monitor vinculado"}
                  </p>
                </div>

                {row.applicable && !row.restricted && (
                  <div className="flex items-center gap-2">
                    {showUndo && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleUndoCoverage}
                        className="inline-flex items-center gap-1 rounded border border-border-base bg-bg-dark px-2 py-1 text-[11px] text-text-muted hover:text-text-main cursor-pointer !min-h-0"
                      >
                        <Undo2 size={11} />
                        <span>Deshacer</span>
                      </button>
                    )}
                    <select
                      aria-label={`Monitor vinculado para ${row.label}`}
                      value={selectedId}
                      disabled={busy}
                      onChange={(e) => handleCoverageSelect(row, e.target.value)}
                      className="rounded-lg border border-border-base bg-bg-dark px-2.5 py-1.5 text-xs text-text-main max-w-60 disabled:opacity-50"
                    >
                      <option value="">Sin vincular</option>
                      {row.candidates.map((cand) => (
                        <option key={cand.id} value={cand.id}>
                          {cand.label}
                        </option>
                      ))}
                    </select>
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
