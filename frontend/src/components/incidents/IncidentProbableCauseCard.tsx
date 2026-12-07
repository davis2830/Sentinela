import { useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Rocket,
  Server,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import AdminButton from "../common/AdminButton";
import { RelativeTime } from "../common/module";
import type { Incident, ProbableCauseSignal } from "../../types/incidents";

const LAYER_LABELS: Record<string, string> = {
  deployment: "Despliegue",
  dns: "DNS",
  ssl: "SSL / TLS",
  domain: "Dominio",
  senti9: "Senti9",
  uptime: "Uptime y latencia",
  api_check: "Endpoints API",
  security_headers: "Cabeceras",
};

function LayerIcon({ layer }: { layer: string }) {
  switch (layer) {
    case "deployment":
      return <Rocket size={13} className="text-accent shrink-0" aria-hidden="true" />;
    case "ssl":
      return <Lock size={13} className="text-warn shrink-0" aria-hidden="true" />;
    case "dns":
    case "domain":
      return <Globe size={13} className="text-warn shrink-0" aria-hidden="true" />;
    case "senti9":
      return <Server size={13} className="text-down shrink-0" aria-hidden="true" />;
    default:
      return <Activity size={13} className="text-muted shrink-0" aria-hidden="true" />;
  }
}

function confidenceBadge(confidence?: string): { label: string; cls: string } {
  switch (confidence) {
    case "high":
      return {
        label: "Confianza alta",
        cls: "bg-surface-2 text-fg border-border",
      };
    case "medium":
      return {
        label: "Confianza media",
        cls: "bg-surface-2 text-muted border-border",
      };
    case "low":
      return {
        label: "Señal débil",
        cls: "bg-surface-2 text-muted border-border",
      };
    default:
      return {
        label: "Sin evidencia previa",
        cls: "bg-surface-2 text-muted border-border",
      };
  }
}

export default function IncidentProbableCauseCard({
  incident,
  onNavigate,
  onIncidentUpdated,
}: {
  incident: Incident;
  onNavigate: (route: string) => void;
  onIncidentUpdated?: (updated: Incident) => void;
}) {
  const [correlating, setCorrelating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pc = incident.probable_cause;
  const rawSignals: ProbableCauseSignal[] = pc?.signals ?? [];
  const incidentText = `${incident.title || ""} ${incident.description || ""}`.toLowerCase();
  const isRateLimitIncident =
    incidentText.includes("429") ||
    incidentText.includes("límite de velocidad") ||
    incidentText.includes("limite de velocidad") ||
    incidentText.includes("rate limit");
  const signals =
    pc?.confidence === "low" && isRateLimitIncident
      ? rawSignals.filter((sig) => {
          const text = `${sig.title || ""} ${sig.detail || ""}`.toLowerCase();
          return !text.includes("no se pudo conectar") && !text.includes("connection");
        })
      : rawSignals;
  const hasTarget = Boolean(incident.target_type && incident.target_id);

  if (!hasTarget && signals.length === 0) {
    return null;
  }

  const badge = confidenceBadge(pc?.confidence);

  const handleRecorrelate = async () => {
    setCorrelating(true);
    setError(null);
    try {
      const res = await api.post<{ data?: Incident }>(`incidents/${incident.id}/correlate/`);
      if (res.data?.data && onIncidentUpdated) {
        onIncidentUpdated(res.data.data);
      }
    } catch (err) {
      setError(apiFailure(err).response?.data?.message || "No se pudo re-analizar la correlación.");
    } finally {
      setCorrelating(false);
    }
  };

  const openHref = (href: string) => {
    if (/^https?:\/\//i.test(href)) {
      window.open(href, "_blank", "noopener,noreferrer");
    } else {
      onNavigate(href);
    }
  };

  const hasEvidence =
    signals.length > 0 ||
    (Boolean(pc?.summary && pc.confidence !== "none") && rawSignals.length === 0);

  if (!hasEvidence) {
    return (
      <div
        aria-label="Causa probable correlacionada"
        className="rounded-xl border border-border bg-surface-2/40 px-3 py-2 flex items-center justify-between gap-2 text-xs"
      >
        <span className="flex items-center gap-2 min-w-0 text-muted truncate">
          <Sparkles size={13} className="text-muted shrink-0" aria-hidden="true" />
          <span className="truncate">
            Causa probable: sin evidencia previa detectada
          </span>
        </span>
        {hasTarget && (
          <AdminButton
            capability="incidents.update"
            type="button"
            disabled={correlating}
            onClick={() => void handleRecorrelate()}
            className="inline-flex items-center gap-1 rounded-lg border border-border-input bg-surface px-2 py-1 text-[11px] font-medium text-muted hover:text-fg hover:border-accent disabled:opacity-50 cursor-pointer shrink-0 !min-h-0"
          >
            {correlating ? (
              <Loader2 size={11} className="animate-spin" />
            ) : (
              <RefreshCw size={11} />
            )}
            <span>Re-analizar</span>
          </AdminButton>
        )}
      </div>
    );
  }

  const isWeakSignal = pc?.confidence === "low";
  const sectionHeading = isWeakSignal ? "Hallazgo relacionado" : "Causa probable";

  return (
    <section
      aria-label={sectionHeading}
      className="rounded-2xl border border-border bg-surface-2/60 p-3.5 space-y-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Sparkles size={14} className={isWeakSignal ? "text-muted shrink-0" : "text-accent shrink-0"} aria-hidden="true" />
          <h4 className="font-semibold text-fg">{sectionHeading}</h4>
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}
          >
            {badge.label}
          </span>
        </div>
        {hasTarget && (
          <AdminButton
            capability="incidents.update"
            type="button"
            disabled={correlating}
            onClick={() => void handleRecorrelate()}
            className="inline-flex items-center gap-1 rounded-lg border border-border-input bg-surface px-2.5 py-1 text-[11px] font-medium text-muted hover:text-fg hover:border-accent disabled:opacity-50 cursor-pointer !min-h-0"
          >
            {correlating ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <RefreshCw size={12} />
            )}
            <span>Re-analizar</span>
          </AdminButton>
        )}
      </div>

      {error && (
        <p className="rounded-lg border border-down/30 bg-down/15 px-2.5 py-1.5 text-down">
          {error}
        </p>
      )}

      {(() => {
        const summaryDuplicatesTopSignal =
          signals.length === 1 &&
          Boolean(pc?.summary) &&
          pc!.summary.trim().toLowerCase().includes(signals[0].title.trim().toLowerCase());
        if (summaryDuplicatesTopSignal) return null;
        return pc?.summary && pc.confidence !== "none" ? (
          <p className="text-fg font-medium leading-relaxed">{pc.summary}</p>
        ) : (
          <p className="text-muted">
            No se detectaron cambios recientes de despliegue, DNS, SSL, dominio o Senti9 en la ventana previa al incidente.
          </p>
        );
      })()}

      {signals.length > 0 && (
        <ul className="space-y-1.5 pt-1">
          {signals.map((sig, idx) => {
            const sevCls =
              sig.severity === "high"
                ? "border-down/30 bg-surface"
                : sig.severity === "medium"
                  ? "border-warn/30 bg-surface"
                  : "border-border bg-surface";
            return (
              <li
                key={`${sig.layer}-${sig.resource_id ?? idx}-${idx}`}
                className={`rounded-xl border px-3 py-2 flex items-start justify-between gap-2.5 ${sevCls}`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <span className="mt-0.5">
                    <LayerIcon layer={sig.layer} />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-fg">{sig.title}</span>
                      <span className="rounded border border-border bg-surface-2 px-1.5 py-px text-[10px] font-medium text-muted">
                        {LAYER_LABELS[sig.layer] || sig.layer}
                      </span>
                    </div>
                    {sig.detail && (
                      <p className="text-[11px] text-muted break-words">{sig.detail}</p>
                    )}
                    {sig.occurred_at && (
                      <div className="text-[10px] text-muted font-mono">
                        <RelativeTime value={sig.occurred_at} />
                      </div>
                    )}
                  </div>
                </div>
                {sig.href && (
                  <button
                    type="button"
                    onClick={() => openHref(sig.href!)}
                    className="shrink-0 inline-flex items-center gap-0.5 text-[11px] font-medium text-accent hover:underline cursor-pointer !min-h-0"
                  >
                    <span>Ver recurso</span>
                    <ArrowUpRight size={12} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {pc?.analyzed_at && (
        <div className="flex items-center gap-1 text-[10px] text-muted pt-0.5">
          <ShieldAlert size={11} aria-hidden="true" />
          <span>
            Última correlación: <RelativeTime value={pc.analyzed_at} />
          </span>
        </div>
      )}
    </section>
  );
}
