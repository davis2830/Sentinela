import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  History,
  Loader2,
  Plus,
  Rocket,
  Settings,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react";
import { api } from "../../../services/api";
import { apiFailure } from "../../../services/errors";
import AdminButton from "../../common/AdminButton";
import RelativeTime from "../../common/connectivity/RelativeTime";
import type { ActivityTimelineItem, EndpointOverviewPayload } from "../../../types/endpointOverview";

function formatUtcTimestamp(epochMs: number | string | null): string {
  if (epochMs == null) return "—";
  const ms = typeof epochMs === "number" ? epochMs : Date.parse(epochMs);
  if (!Number.isFinite(ms)) return "—";
  return `${new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(ms))} UTC`;
}

function EventIcon({ to, module }: { to: string; module?: string }) {
  if (module === "deployments" || to === "info") {
    return <Rocket size={15} className="text-accent shrink-0" aria-hidden="true" />;
  }
  if (to === "down") return <XCircle size={15} className="text-down shrink-0" aria-hidden="true" />;
  if (to === "degraded") return <AlertTriangle size={15} className="text-warn shrink-0" aria-hidden="true" />;
  if (to === "recovered" || to === "healthy") {
    return <CheckCircle2 size={15} className="text-ok shrink-0" aria-hidden="true" />;
  }
  return <History size={15} className="text-muted shrink-0" aria-hidden="true" />;
}

/** Single chronological timeline fusing outages, deploy markers, alerts/incidents and config audit changes. */
export default function EndpointActivityTab({
  activity,
  targetId,
  targetName,
  onDeploymentMutated,
}: {
  activity: EndpointOverviewPayload["activity"];
  targetId?: string;
  targetName?: string;
  onDeploymentMutated?: () => void | Promise<void>;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [deployFormOpen, setDeployFormOpen] = useState(false);
  const [ciSnippetOpen, setCiSnippetOpen] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const [version, setVersion] = useState("");
  const [environment, setEnvironment] = useState("production");
  const [commitSha, setCommitSha] = useState("");
  const [summary, setSummary] = useState("");
  const [savingDeploy, setSavingDeploy] = useState(false);
  const [deployError, setDeployError] = useState<string | null>(null);
  const [deletingDeployId, setDeletingDeployId] = useState<string | null>(null);

  const { timeline, config_changes } = activity;

  const apiOrigin =
    typeof window !== "undefined" ? `${window.location.origin}/api/v1/deployments/` : "/api/v1/deployments/";
  const curlSnippet = targetId
    ? `curl -X POST "${apiOrigin}" \\\n  -H "Authorization: Bearer snt_TU_API_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d '{"version":"v1.0.0","environment":"production","target_type":"monitoring","target_id":"${targetId}","commit_sha":"abc1234","source":"ci"}'`
    : "";

  const handleCopyCurl = async () => {
    if (!curlSnippet) return;
    try {
      await navigator.clipboard.writeText(curlSnippet);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      /* Clipboard unavailable */
    }
  };

  const handleCreateDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId || !version.trim()) return;
    setSavingDeploy(true);
    setDeployError(null);
    try {
      await api.post("deployments/", {
        version: version.trim(),
        service_name: targetName || "",
        target_type: "monitoring",
        target_id: targetId,
        environment: environment.trim() || "production",
        commit_sha: commitSha.trim(),
        summary: summary.trim(),
        source: "manual",
      });
      setVersion("");
      setCommitSha("");
      setSummary("");
      setDeployFormOpen(false);
      if (onDeploymentMutated) await onDeploymentMutated();
    } catch (err) {
      setDeployError(apiFailure(err).response?.data?.message || "No se pudo registrar el despliegue.");
    } finally {
      setSavingDeploy(false);
    }
  };

  const handleDeleteDeploy = async (deployUuid: string) => {
    setDeletingDeployId(deployUuid);
    try {
      await api.delete(`deployments/${deployUuid}/`);
      if (onDeploymentMutated) await onDeploymentMutated();
    } finally {
      setDeletingDeployId(null);
    }
  };

  return (
    <div className="space-y-4">
      <section
        aria-label="Historial de actividad del sitio"
        className="rounded-xl border border-border bg-surface overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-border/80 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-fg">Bitácora de actividad</h2>
            <span className="text-xs text-muted">{timeline.length} eventos en el rango</span>
          </div>
          {targetId && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCiSnippetOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-input bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted hover:text-fg transition-colors cursor-pointer !min-h-0"
              >
                <Terminal size={13} />
                <span>Webhook CI/CD</span>
              </button>
              <AdminButton
                capability="monitoring.create"
                type="button"
                onClick={() => setDeployFormOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1 text-xs font-semibold text-accent-fg hover:bg-accent/90 transition-colors cursor-pointer !min-h-0"
              >
                <Plus size={13} />
                <span>Registrar despliegue</span>
              </AdminButton>
            </div>
          )}
        </div>

        {ciSnippetOpen && curlSnippet && (
          <div className="px-4 py-3 border-b border-border/80 bg-surface-2/60 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-fg flex items-center gap-1.5">
                <Terminal size={13} className="text-accent" />
                Ingesta automática desde CI/CD (requiere API Token con alcance full)
              </span>
              <button
                type="button"
                onClick={handleCopyCurl}
                className="inline-flex items-center gap-1 rounded-md border border-border-input bg-surface px-2 py-1 text-[11px] font-medium text-fg hover:border-accent cursor-pointer !min-h-0"
              >
                {copiedCurl ? <Check size={12} className="text-ok" /> : <Copy size={12} />}
                <span>{copiedCurl ? "Copiado" : "Copiar"}</span>
              </button>
            </div>
            <pre className="rounded-lg border border-border bg-surface p-2.5 text-[11px] font-mono text-fg overflow-x-auto whitespace-pre-wrap">
              {curlSnippet}
            </pre>
          </div>
        )}

        {deployFormOpen && targetId && (
          <form
            onSubmit={handleCreateDeploy}
            className="px-4 py-3.5 border-b border-border/80 bg-surface-2/50 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2 font-semibold text-fg">
              <Rocket size={14} className="text-accent" />
              <span>Nuevo marcador de despliegue para {targetName || "este sitio"}</span>
            </div>
            {deployError && (
              <p className="rounded-lg border border-down/35 bg-down/15 px-3 py-2 text-down">
                {deployError}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-muted mb-1">
                  Versión / Release *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  placeholder="v2.4.1"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  className="w-full rounded-lg border border-border-input bg-surface px-2.5 py-1.5 text-xs text-fg focus:outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-muted mb-1">Entorno</label>
                <input
                  type="text"
                  maxLength={40}
                  placeholder="production"
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value)}
                  className="w-full rounded-lg border border-border-input bg-surface px-2.5 py-1.5 text-xs text-fg focus:outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-muted mb-1">
                  Commit SHA (opcional)
                </label>
                <input
                  type="text"
                  maxLength={64}
                  placeholder="a1b2c3d"
                  value={commitSha}
                  onChange={(e) => setCommitSha(e.target.value)}
                  className="w-full rounded-lg border border-border-input bg-surface px-2.5 py-1.5 text-xs font-mono text-fg focus:outline-none focus:border-accent"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-muted mb-1">
                Resumen del cambio (opcional)
              </label>
              <input
                type="text"
                maxLength={400}
                placeholder="Actualización de gateway de pagos y caché"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="w-full rounded-lg border border-border-input bg-surface px-2.5 py-1.5 text-xs text-fg focus:outline-none focus:border-accent"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeployFormOpen(false)}
                className="rounded-lg border border-border-input px-3 py-1.5 text-xs font-medium text-muted hover:text-fg cursor-pointer !min-h-0"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingDeploy || !version.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent/90 disabled:opacity-50 cursor-pointer !min-h-0"
              >
                {savingDeploy ? <Loader2 size={13} className="animate-spin" /> : <Rocket size={13} />}
                <span>Guardar despliegue</span>
              </button>
            </div>
          </form>
        )}

        {timeline.length === 0 ? (
          <p className="px-4 py-6 text-xs text-muted">
            No se registraron caídas, despliegues, alertas ni cambios relevantes en este rango temporal.
          </p>
        ) : (
          <div>
            {timeline.map((item: ActivityTimelineItem) => {
              const isOpen = expandedId === item.id;
              const atIso = new Date(item.at).toISOString();
              const isDeploy = item.id.startsWith("deploy:");
              const deployUuid = isDeploy ? item.id.slice("deploy:".length) : null;
              const hasExtra = Boolean(item.detail || item.secondary || item.href || isDeploy);
              const isExternalHref = Boolean(item.href && /^https?:\/\//i.test(item.href));

              return (
                <div
                  key={item.id}
                  className="relative ml-5 border-l border-border before:absolute before:-left-1 before:top-5 before:h-2 before:w-2 before:rounded-full before:bg-muted"
                >
                  <div className="flex items-center gap-3 min-h-[48px] px-4 py-2 hover:bg-surface-2/60 transition-colors">
                    <button
                      type="button"
                      onClick={() => hasExtra && setExpandedId(isOpen ? null : item.id)}
                      aria-expanded={hasExtra ? isOpen : undefined}
                      className={`flex-1 min-w-0 flex flex-wrap items-center gap-2.5 text-left !min-h-0 ${
                        hasExtra ? "cursor-pointer" : "cursor-default"
                      }`}
                    >
                      <EventIcon to={item.to} module={item.module} />
                      <div className="min-w-0 flex-1 basis-[8rem] flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium text-fg break-words min-w-0">
                          {item.title}
                        </span>
                        <span className="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-xs font-medium text-muted shrink-0">
                          {item.module_label}
                        </span>
                      </div>
                      <span className="text-xs text-muted shrink-0">
                        <RelativeTime value={atIso} className="font-sans tabular-nums" />
                      </span>
                      {hasExtra &&
                        (isOpen ? (
                          <ChevronDown size={14} className="text-muted shrink-0" />
                        ) : (
                          <ChevronRight size={14} className="text-muted shrink-0" />
                        ))}
                    </button>
                  </div>

                  {isOpen && hasExtra && (
                    <div className="px-4 py-3 bg-surface-2/50 border-t border-border/50 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-muted flex-wrap">
                        <span>{formatUtcTimestamp(item.at)}</span>
                        <div className="flex items-center gap-3">
                          {item.href &&
                            (isExternalHref ? (
                              <a
                                href={item.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-accent hover:underline"
                              >
                                <span>Abrir enlace</span>
                                <ArrowUpRight size={12} />
                              </a>
                            ) : (
                              <Link
                                to={item.href}
                                className="inline-flex items-center gap-1 text-accent hover:underline"
                              >
                                <span>Abrir detalle</span>
                                <ArrowUpRight size={12} />
                              </Link>
                            ))}
                          {deployUuid && (
                            <AdminButton
                              capability="monitoring.delete"
                              type="button"
                              disabled={deletingDeployId === deployUuid}
                              onClick={() => void handleDeleteDeploy(deployUuid)}
                              className="inline-flex items-center gap-1 text-down hover:underline disabled:opacity-50 cursor-pointer !min-h-0"
                            >
                              {deletingDeployId === deployUuid ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <Trash2 size={12} />
                              )}
                              <span>Eliminar marcador</span>
                            </AdminButton>
                          )}
                        </div>
                      </div>
                      {item.secondary && <p className="text-muted">{item.secondary}</p>}
                      {item.detail && <p className="text-fg/90 break-words">{item.detail}</p>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {config_changes.length > 0 && (
        <section
          aria-label="Cambios de configuración"
          className="rounded-xl border border-border bg-surface overflow-hidden"
        >
          <button
            type="button"
            onClick={() => setConfigOpen((v) => !v)}
            aria-expanded={configOpen}
            className="w-full min-h-[48px] px-4 py-2 flex items-center justify-between gap-3 text-left hover:bg-surface-2/60 transition-colors cursor-pointer !min-h-[48px]"
          >
            <span className="flex items-center gap-2.5 text-xs font-medium text-fg">
              <Settings size={14} className="text-muted shrink-0" />
              <span>{config_changes.length} cambios de configuración</span>
            </span>
            {configOpen ? (
              <ChevronDown size={14} className="text-muted" />
            ) : (
              <ChevronRight size={14} className="text-muted" />
            )}
          </button>

          {configOpen && (
            <ul className="border-t border-border/70 divide-y divide-border/50 bg-surface-2/40">
              {config_changes.map((chg) => (
                <li
                  key={chg.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="text-muted">{chg.description}</span>
                  <span className="text-[11px] font-mono text-muted shrink-0">
                    {formatUtcTimestamp(chg.timestamp)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
