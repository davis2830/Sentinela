import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Info,
  LayoutGrid,
  Loader2,
  Minus,
  Table2,
  X,
} from "lucide-react";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import { RelativeTime } from "../common/module";
import { SentinelMark } from "../layout/SentinelBrand";
import type {
  PendingPlanRequest,
  PlanLimitInfo,
  SubscriptionSummary,
} from "../../types/organization";

interface UpgradePlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentTier: string;
  subscriptionSummary?: SubscriptionSummary;
  initialReason?: string;
}

interface CatalogPlan {
  id: string;
  tier: "free" | "pro" | "business";
  name: string;
  audience?: string;
  price_monthly_usd: number | null;
  price: string;
  period: string;
  interval_label?: string;
  limits: PlanLimitInfo;
}

const TIER_RANK: Record<string, number> = {
  free: 0,
  pro: 1,
  business: 2,
  enterprise: 3,
};

const AUDIENCE_FALLBACK: Record<string, string> = {
  free: "Para probar Sentinel",
  pro: "Para equipos en producción",
  business: "Para equipos con compromisos de SLA",
};

// Only capabilities NOT already listed in the 5 core facts above
const INCREMENTAL_EXTRAS: Record<string, { heading: string; items: string[] }> = {
  pro: {
    heading: "Todo lo de Starter, más:",
    items: ["Reportes SLA", "Dominio personalizado"],
  },
  business: {
    heading: "Todo lo de Pro, más:",
    items: ["Postmortem / RCA", "Mantenimientos programados"],
  },
};

function plural(count: number, singular: string, pluralWord: string): string {
  return `${count} ${count === 1 ? singular : pluralWord}`;
}

function formatInterval(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) {
    return `Cada ${seconds / 60} min`;
  }
  return `Cada ${seconds} s`;
}

function formatLimitCell(value: number): string {
  return value >= 9999 ? "Sin límite" : String(value);
}

function formatShortDate(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat("es", {
    day: "numeric",
    month: "short",
  }).format(parsed);
}

function AnimatedCheckIcon({ className }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="8" cy="8" r="6.75" stroke="currentColor" strokeWidth="1.4" opacity="0.35" />
      <path
        d="M5 8.2L7.1 10.3L11.2 5.9"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="check-draw-path"
      />
    </svg>
  );
}

type ConfirmAction =
  | { kind: "request"; tier: "pro" | "business" | "custom"; label: string }
  | { kind: "downgrade"; tier: "free"; label: string };

type RequestOverride =
  | { state: "unset" }
  | { state: "cancelled" }
  | { state: "sent"; request: PendingPlanRequest };

type ModalViewMode = "cards" | "comparison";

export default function UpgradePlanModal({
  isOpen,
  onClose,
  currentTier,
  subscriptionSummary,
  initialReason,
}: UpgradePlanModalProps) {
  const queryClient = useQueryClient();
  const dialogRef = useDialogFocus(isOpen);
  const noteInputRef = useRef<HTMLInputElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const [viewMode, setViewMode] = useState<ModalViewMode>("cards");
  const [hoveredTier, setHoveredTier] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [requestNote, setRequestNote] = useState("");
  const [requestOverride, setRequestOverride] = useState<RequestOverride>({ state: "unset" });
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setViewMode("cards");
    setHoveredTier(null);
    setConfirmAction(null);
    setRequestNote("");
    setFeedback(null);
    setRequestOverride({ state: "unset" });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !confirmAction || confirmAction.kind !== "request") return;
    const frame = window.requestAnimationFrame(() => {
      noteInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, confirmAction]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (confirmAction) {
          setConfirmAction(null);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, confirmAction, onClose]);

  const catalog = useQuery({
    queryKey: ["plan-catalog"],
    enabled: isOpen,
    queryFn: async ({ signal }) =>
      (await api.get<{ data: CatalogPlan[] }>("organizations/current/plans/", { signal }))
        .data.data,
  });

  const plans = useMemo(() => {
    return (catalog.data || []).filter(
      (p) => p.tier === "free" || p.tier === "pro" || p.tier === "business"
    );
  }, [catalog.data]);

  const pendingRequest: PendingPlanRequest | null = useMemo(() => {
    if (requestOverride.state === "cancelled") return null;
    if (requestOverride.state === "sent") return requestOverride.request;
    return subscriptionSummary?.pending_plan_request || null;
  }, [requestOverride, subscriptionSummary?.pending_plan_request]);

  const isInTrial = Boolean(subscriptionSummary?.is_in_trial);
  const usage = subscriptionSummary?.usage;

  // Explainable recommendation:
  // - During trial: highlight keeping the plan being tried (never push Business mid-trial)
  // - Outside trial: recommend next tier ONLY when a key finite resource is >= 80%, naming which one
  const recommendation = useMemo<{
    tier: "pro" | "business";
    badge: string;
  } | null>(() => {
    if (isInTrial && (currentTier === "pro" || currentTier === "business")) {
      return {
        tier: currentTier,
        badge: "Conserva lo que probaste",
      };
    }
    if (!usage) return null;
    const candidates: Array<{
      metric: { current: number; limit: number; percentage: number; is_unlimited: boolean; is_exceeded: boolean };
      singular: string;
      pluralWord: string;
    }> = [
      { metric: usage.targets, singular: "monitor", pluralWord: "monitores" },
      { metric: usage.team_members, singular: "integrante", pluralWord: "integrantes" },
      { metric: usage.private_agents, singular: "Guardián", pluralWord: "Guardianes" },
      { metric: usage.api_checks, singular: "API Check", pluralWord: "API Checks" },
      { metric: usage.ssl_certificates, singular: "SSL", pluralWord: "SSL" },
    ];

    const hot = candidates
      .filter(
        (c) =>
          !c.metric.is_unlimited &&
          c.metric.limit > 0 &&
          (c.metric.percentage >= 80 || c.metric.is_exceeded)
      )
      .sort((a, b) => b.metric.percentage - a.metric.percentage)[0];

    if (!hot) return null;
    const label = `${hot.metric.current}/${hot.metric.limit} ${
      hot.metric.limit === 1 ? hot.singular : hot.pluralWord
    }`;
    if (currentTier === "free") {
      return { tier: "pro", badge: `Recomendado · ${label}` };
    }
    if (currentTier === "pro") {
      return { tier: "business", badge: `Recomendado · ${label}` };
    }
    return null;
  }, [usage, currentTier, isInTrial]);

  const starterPlan = useMemo(() => plans.find((p) => p.tier === "free"), [plans]);
  const currentPlan = useMemo(() => plans.find((p) => p.tier === currentTier), [plans, currentTier]);
  const businessPlan = useMemo(() => plans.find((p) => p.tier === "business"), [plans]);

  // Exact blockers if downgrading / ending trial to Starter
  const downgradeBlockers = useMemo(() => {
    if (!usage || !starterPlan?.limits) return [];
    const lim = starterPlan.limits;
    const checks: Array<{
      key: string;
      current: number;
      limit: number;
      singular: string;
      pluralWord: string;
    }> = [
      { key: "private_agents", current: usage.private_agents.current, limit: lim.max_private_agents, singular: "Guardián", pluralWord: "Guardianes" },
      { key: "targets", current: usage.targets.current, limit: lim.max_monitoring_targets, singular: "monitor", pluralWord: "monitores" },
      { key: "team_members", current: usage.team_members.current, limit: lim.max_team_members, singular: "integrante", pluralWord: "integrantes" },
      { key: "ssl_certificates", current: usage.ssl_certificates.current, limit: lim.max_ssl_certificates, singular: "certificado SSL", pluralWord: "certificados SSL" },
      { key: "api_checks", current: usage.api_checks.current, limit: lim.max_api_checks, singular: "API Check", pluralWord: "API Checks" },
      { key: "dns_records", current: usage.dns_records.current, limit: lim.max_dns_records, singular: "registro DNS", pluralWord: "registros DNS" },
      { key: "domains", current: usage.domains.current, limit: lim.max_domains, singular: "dominio", pluralWord: "dominios" },
      { key: "security_headers", current: usage.security_headers.current, limit: lim.max_security_headers, singular: "cabecera de seguridad", pluralWord: "cabeceras de seguridad" },
      { key: "status_pages", current: usage.status_pages.current, limit: lim.max_status_pages, singular: "página de estado", pluralWord: "páginas de estado" },
      { key: "notification_channels", current: usage.notification_channels.current, limit: lim.max_notification_channels, singular: "canal de notificación", pluralWord: "canales de notificación" },
    ];
    return checks.filter((item) => item.limit < 9999 && item.current > item.limit);
  }, [usage, starterPlan]);

  // Honest, resource-accurate trial end impact message
  const trialImpactSentence = useMemo(() => {
    if (!isInTrial) return null;
    if (downgradeBlockers.length === 0) {
      return "Al terminar pasarás a Starter. Todos tus recursos actuales caben en Starter.";
    }
    if (downgradeBlockers.length === 1 && downgradeBlockers[0].key === "private_agents") {
      const b = downgradeBlockers[0];
      return b.current === 1
        ? "Al terminar pasarás a Starter. Tu Guardián dejará de estar incluido (Starter permite 0)."
        : `Al terminar pasarás a Starter. Tus ${b.current} Guardianes dejarán de estar incluidos (Starter permite 0).`;
    }
    const summaryList = downgradeBlockers
      .slice(0, 3)
      .map((b) => `${plural(b.current, b.singular, b.pluralWord)} (permite ${b.limit})`)
      .join(" · ");
    return `Al terminar pasarás a Starter. Superas su límite en: ${summaryList}.`;
  }, [isInTrial, downgradeBlockers]);

  const requestPlanMutation = useMutation({
    mutationFn: async (payload: { plan_tier: "pro" | "business" | "custom"; note?: string }) => {
      const res = await api.post("organizations/current/plan-request/", payload);
      return res.data?.data as PendingPlanRequest & { message?: string };
    },
    onSuccess: (data) => {
      setRequestOverride({
        state: "sent",
        request: {
          requested_tier: data.requested_tier,
          requested_at: data.requested_at,
          requested_by: data.requested_by,
          note: data.note,
        },
      });
      setConfirmAction(null);
      setRequestNote("");
      setFeedback({
        type: "success",
        text:
          data.message ||
          "Solicitud enviada. Un administrador activará el cambio y te avisaremos por correo.",
      });
      void queryClient.invalidateQueries({ queryKey: ["org-subscription"] });
    },
    onError: (caughtError: unknown) => {
      const err = apiFailure(caughtError);
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "No se pudo registrar la solicitud de plan.",
      });
    },
  });

  const cancelRequestMutation = useMutation({
    mutationFn: async () => {
      const res = await api.delete("organizations/current/plan-request/");
      return res.data?.data as { cancelled?: boolean; message?: string };
    },
    onSuccess: (data) => {
      setRequestOverride({ state: "cancelled" });
      setFeedback({
        type: "success",
        text: data?.message || "Solicitud de plan cancelada.",
      });
      void queryClient.invalidateQueries({ queryKey: ["org-subscription"] });
    },
    onError: (caughtError: unknown) => {
      const err = apiFailure(caughtError);
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "No se pudo cancelar la solicitud.",
      });
    },
  });

  const downgradeMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post("organizations/current/change-plan/", { plan_tier: "free" });
      return res.data;
    },
    onSuccess: () => {
      setConfirmAction(null);
      setFeedback({
        type: "success",
        text: "Plan actualizado a Starter.",
      });
      void queryClient.invalidateQueries({ queryKey: ["org-subscription"] });
      void queryClient.invalidateQueries({ queryKey: ["current-organization"] });
      setTimeout(() => {
        onClose();
      }, 1200);
    },
    onError: (caughtError: unknown) => {
      const err = apiFailure(caughtError);
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "No se pudo cambiar al plan Starter.",
      });
    },
  });

  if (!isOpen || typeof document === "undefined") return null;

  const currentRank = TIER_RANK[currentTier] ?? 0;
  const trialEndLabel = formatShortDate(subscriptionSummary?.trial_ends_at);
  const currentPlanLabel =
    subscriptionSummary?.plan_name ||
    (currentTier === "free"
      ? "Starter"
      : currentTier === "pro"
      ? "Pro"
      : currentTier === "business"
      ? "Business"
      : "Enterprise");

  const contactEmail =
    subscriptionSummary?.billing_email || pendingRequest?.requested_by || "";

  const openUpgradeRequest = (
    tier: "pro" | "business" | "custom",
    label: string,
    switchToCards = false
  ) => {
    setFeedback(null);
    setRequestNote("");
    if (switchToCards && tier !== "custom") {
      setViewMode("cards");
    }
    setConfirmAction({ kind: "request", tier, label });
    if (switchToCards && tier !== "custom") {
      window.requestAnimationFrame(() => {
        cardRefs.current[tier]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  };

  // Labeled critical usage meters (100% quota = amber warn, never red down)
  const businessAgentsLimit = businessPlan?.limits.max_private_agents ?? 3;
  const headerMeters = usage
    ? [
        {
          label: "Monitores",
          metric: usage.targets,
          limitHint:
            usage.targets.is_exceeded || usage.targets.percentage >= 100
              ? `Monitores al límite · ${currentTier === "free" ? "Pro permite 20" : "Business permite 75"}`
              : undefined,
        },
        {
          label: "Integrantes",
          metric: usage.team_members,
          limitHint:
            usage.team_members.is_exceeded || usage.team_members.percentage >= 100
              ? `Integrantes al límite · ${currentTier === "free" ? "Pro permite 3" : "Business permite 15"}`
              : undefined,
        },
        ...(usage.private_agents.limit > 0 || usage.private_agents.current > 0
          ? [
              {
                label: "Guardianes",
                metric: usage.private_agents,
                limitHint:
                  usage.private_agents.is_exceeded || usage.private_agents.percentage >= 100
                    ? `Guardianes al límite · Business permite ${businessAgentsLimit}`
                    : undefined,
              },
            ]
          : []),
      ]
    : [];

  const activeLimitHint = headerMeters.find((m) => m.limitHint)?.limitHint;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[rgb(0_0_0/var(--overlay-alpha))] backdrop-blur-sm modal-backdrop-enter"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="plans-modal-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden bg-surface border border-border rounded-2xl shadow-2xl modal-panel-enter focus:outline-none font-sans"
      >
        {/* 1. Header with segmented view switcher + single unified context band */}
        <header className="shrink-0 px-5 pt-4 pb-3 border-b border-border space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap min-w-0">
              <div className="inline-flex items-center gap-2">
                <SentinelMark className="h-6 w-auto shrink-0 text-accent" />
                <h2 id="plans-modal-title" className="text-lg font-semibold text-fg">
                  Planes
                </h2>
              </div>
              {plans.length === 3 && (
                <div
                  role="tablist"
                  aria-label="Vista de planes"
                  className="inline-flex items-center p-0.5 rounded-full bg-surface-2 border border-border text-xs"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "cards"}
                    onClick={() => setViewMode("cards")}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-medium transition-colors cursor-pointer ${
                      viewMode === "cards"
                        ? "bg-surface text-fg shadow-xs"
                        : "text-muted hover:text-fg"
                    }`}
                  >
                    <LayoutGrid size={12} />
                    <span>Tarjetas</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "comparison"}
                    onClick={() => setViewMode("comparison")}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-medium transition-colors cursor-pointer ${
                      viewMode === "comparison"
                        ? "bg-surface text-fg shadow-xs"
                        : "text-muted hover:text-fg"
                    }`}
                  >
                    <Table2 size={12} />
                    <span>Comparación</span>
                  </button>
                </div>
              )}
              {subscriptionSummary?.monitoring_allowed === false && (
                <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-down/10 text-down border border-down/30">
                  Operación bloqueada
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              title="Cerrar (Esc)"
              className="h-8 w-8 grid place-items-center rounded-lg text-muted hover:text-fg hover:bg-surface-2 transition-colors cursor-pointer shrink-0"
            >
              <X size={18} />
            </button>
          </div>

          {/* Single unified context band: plan status + usage meters + impact + payment notice */}
          <div className="rounded-xl bg-surface-2/60 border border-border px-3.5 py-2.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap text-muted">
                <span>
                  Plan actual:{" "}
                  <strong className="text-fg font-semibold">
                    {isInTrial ? `${currentPlanLabel} (prueba)` : currentPlanLabel}
                  </strong>
                </span>
                {isInTrial && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-warn/10 text-warn border border-warn/30">
                    {trialEndLabel
                      ? `Termina el ${trialEndLabel}`
                      : `Quedan ${plural(subscriptionSummary?.trial_days_remaining ?? 0, "día", "días")}`}
                  </span>
                )}
              </div>

              {headerMeters.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  {headerMeters.map(({ label, metric, limitHint }) => {
                    const pct = metric.is_unlimited ? 0 : Math.min(100, metric.percentage);
                    const atWarning =
                      !metric.is_unlimited &&
                      metric.limit > 0 &&
                      (metric.is_exceeded || pct >= 80);
                    return (
                      <div
                        key={label}
                        title={limitHint}
                        className="flex items-center gap-1.5 text-xs tabular-nums"
                      >
                        <span className="text-muted">{label}</span>
                        <span className={atWarning ? "text-warn font-semibold" : "text-fg font-medium"}>
                          {metric.current}/{metric.is_unlimited ? "∞" : metric.limit}
                        </span>
                        {!metric.is_unlimited && metric.limit > 0 && (
                          <span
                            aria-hidden="true"
                            className="w-10 h-1.5 rounded-full bg-surface overflow-hidden inline-block border border-border/60"
                          >
                            <span
                              className={`block h-full usage-meter-fill ${
                                atWarning ? "bg-warn" : "bg-accent"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {(trialImpactSentence || activeLimitHint) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                {trialImpactSentence && (
                  <span className="text-fg">{trialImpactSentence}</span>
                )}
                {activeLimitHint && currentTier !== "business" && (
                  <span className="text-warn font-medium">{activeLimitHint}</span>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1.5 border-t border-border/60 text-muted">
              <Info size={13} className="text-muted shrink-0" />
              <span>
                Los pagos en línea aún no están disponibles. Los cambios de plan los activa un administrador.
              </span>
            </div>
          </div>

          {initialReason && (
            <div className="px-3 py-2 rounded-xl bg-warn/10 border border-warn/30 text-xs text-warn flex items-center gap-2">
              <AlertCircle size={14} className="shrink-0" />
              <span>{initialReason}</span>
            </div>
          )}
        </header>

        {/* 2. Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {feedback && (
            <div
              role="status"
              className={`px-3.5 py-2.5 rounded-xl border flex items-center gap-2.5 text-xs plan-view-enter ${
                feedback.type === "success"
                  ? "bg-ok/10 border-ok/30 text-ok"
                  : "bg-down/10 border-down/30 text-down"
              }`}
            >
              {feedback.type === "success" ? (
                <CheckCircle2 size={15} className="shrink-0" />
              ) : (
                <AlertCircle size={15} className="shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Loading / Error */}
          {catalog.isLoading && (
            <div
              role="status"
              aria-label="Cargando planes..."
              className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-pulse"
            >
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="rounded-2xl border border-border bg-surface-2/50 p-5 space-y-4"
                >
                  <div className="h-5 w-24 rounded bg-surface-2" />
                  <div className="h-7 w-20 rounded bg-surface-2" />
                  <div className="space-y-2 pt-3 border-t border-border/50">
                    <div className="h-3.5 w-full rounded bg-surface-2/80" />
                    <div className="h-3.5 w-5/6 rounded bg-surface-2/80" />
                    <div className="h-3.5 w-4/5 rounded bg-surface-2/80" />
                    <div className="h-3.5 w-3/4 rounded bg-surface-2/80" />
                  </div>
                  <div className="h-9 w-full rounded-full bg-surface-2" />
                </div>
              ))}
              <span className="sr-only">Cargando planes...</span>
            </div>
          )}

          {catalog.isError && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-down/10 border border-down/30 text-xs text-down flex items-center justify-between gap-3"
            >
              <span>No se pudo cargar el catálogo de planes.</span>
              <button
                type="button"
                onClick={() => void catalog.refetch()}
                className="underline font-semibold cursor-pointer"
              >
                Reintentar
              </button>
            </div>
          )}

          {/* 3A. Cards View */}
          {!catalog.isLoading && plans.length > 0 && viewMode === "cards" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              {plans.map((plan, index) => {
                const isCurrent = currentTier === plan.tier;
                const isTrialActivation = isCurrent && isInTrial && plan.tier !== "free";
                const isRecommended = recommendation?.tier === plan.tier;
                const isUpgrade = (TIER_RANK[plan.tier] ?? 0) > currentRank;
                const isRequested = pendingRequest?.requested_tier === plan.tier;
                const isConfirmingHere =
                  (confirmAction?.kind === "request" && confirmAction.tier === plan.tier) ||
                  (confirmAction?.kind === "downgrade" && plan.tier === "free");

                const lim = plan.limits;
                const extras = INCREMENTAL_EXTRAS[plan.tier];

                const coreFacts = [
                  {
                    included: true,
                    text: plural(lim.max_monitoring_targets, "monitor", "monitores"),
                  },
                  {
                    included: true,
                    text: plan.interval_label || formatInterval(lim.min_check_interval_seconds),
                  },
                  {
                    included: true,
                    text: `Historial de ${plural(lim.metrics_retention_days, "día", "días")}`,
                  },
                  {
                    included: true,
                    text: plural(lim.max_team_members, "integrante", "integrantes"),
                  },
                  {
                    included: lim.max_private_agents > 0,
                    text:
                      lim.max_private_agents > 0
                        ? plural(lim.max_private_agents, "Guardián", "Guardianes")
                        : "Sin Guardianes",
                  },
                ];

                const changeSummary = isTrialActivation
                  ? `Activar ${plan.name} (${plan.price}${plan.period})${
                      trialEndLabel ? ` antes del ${trialEndLabel}` : ""
                    }.`
                  : currentPlan
                  ? `Pasarás de ${currentPlan.limits.max_monitoring_targets} a ${lim.max_monitoring_targets} monitores · ${plan.price}${plan.period}.`
                  : `${plural(lim.max_monitoring_targets, "monitor", "monitores")} · ${plan.price}${plan.period}.`;

                const useAccentButton =
                  isRecommended && (isUpgrade || isTrialActivation);

                const staggerStyle = {
                  "--stagger": `${index * 40}ms`,
                } as CSSProperties;

                return (
                  <article
                    key={plan.tier}
                    ref={(el) => {
                      cardRefs.current[plan.tier] = el;
                    }}
                    style={staggerStyle}
                    className={`rounded-2xl p-4 border flex flex-col justify-between gap-4 plan-card-stagger plan-card-surface ${
                      isCurrent
                        ? "order-first md:order-none bg-surface-2/60 border-border-input plan-card-featured"
                        : isConfirmingHere
                        ? "bg-surface border-accent"
                        : "bg-surface border-border"
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2 min-h-[24px]">
                        <h3 className="text-base font-semibold text-fg">{plan.name}</h3>
                        {isRecommended && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-accent/15 text-accent border border-accent/30 shrink-0">
                            {recommendation.badge}
                          </span>
                        )}
                      </div>

                      <div>
                        <div className="flex items-baseline gap-1">
                          <span className="text-2xl font-bold text-fg font-mono tabular-nums tracking-tight">
                            {plan.price}
                          </span>
                          <span className="text-xs text-muted">{plan.period}</span>
                        </div>
                        <p className="text-xs text-muted mt-1">
                          {plan.audience || AUDIENCE_FALLBACK[plan.tier]}
                        </p>
                      </div>

                      <div className="border-t border-border pt-3 space-y-2">
                        {coreFacts.map((fact) => (
                          <div
                            key={fact.text}
                            className={`flex items-center gap-2 text-xs ${
                              fact.included ? "text-fg" : "text-muted"
                            }`}
                          >
                            {fact.included ? (
                              <Check size={13} className="text-ok shrink-0" />
                            ) : (
                              <Minus size={13} className="text-muted shrink-0" />
                            )}
                            <span>{fact.text}</span>
                          </div>
                        ))}
                      </div>

                      {extras && (
                        <div className="border-t border-border/70 pt-3 space-y-1.5">
                          <p className="text-xs font-medium text-muted">{extras.heading}</p>
                          <ul className="space-y-1">
                            {extras.items.map((item) => (
                              <li
                                key={item}
                                className="flex items-center gap-2 text-xs text-fg"
                              >
                                <Check size={12} className="text-accent shrink-0" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    {/* In-card Action / Inline Confirmation */}
                    <div className="pt-3 border-t border-border/60">
                      {isConfirmingHere && confirmAction?.kind === "request" ? (
                        <div className="space-y-2.5 plan-view-enter">
                          <div className="space-y-0.5">
                            <p className="text-xs font-semibold text-fg">{changeSummary}</p>
                            <p className="text-xs text-muted">
                              Un administrador activará el cambio
                              {contactEmail ? ` y te avisará a ${contactEmail}.` : " y te avisará por correo."}
                            </p>
                          </div>
                          <input
                            ref={noteInputRef}
                            type="text"
                            maxLength={500}
                            value={requestNote}
                            onChange={(e) => setRequestNote(e.target.value)}
                            placeholder="Nota opcional para el administrador"
                            aria-label="Nota opcional"
                            className="w-full rounded-xl bg-surface-2/60 border border-border-input px-3 py-1.5 text-xs text-fg placeholder:text-muted focus-visible:outline-none focus-visible:border-accent"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={requestPlanMutation.isPending}
                              onClick={() =>
                                requestPlanMutation.mutate({
                                  plan_tier: plan.tier as "pro" | "business",
                                  note: requestNote.trim() || undefined,
                                })
                              }
                              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full bg-accent text-accent-fg text-xs font-semibold hover:bg-accent/90 transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              {requestPlanMutation.isPending && (
                                <Loader2 size={13} className="animate-spin" />
                              )}
                              <span>Enviar solicitud</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction(null)}
                              aria-label="Cancelar"
                              className="py-2 px-3 rounded-full border border-border-input bg-surface text-xs text-muted hover:text-fg transition-colors cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : isConfirmingHere && confirmAction?.kind === "downgrade" ? (
                        <div className="space-y-2.5 plan-view-enter">
                          <p className="text-xs text-muted">
                            {downgradeBlockers.length > 0
                              ? "Reduce estos recursos antes de cambiar a Starter (no borramos datos automáticamente):"
                              : "Perderás Reportes SLA, dominio personalizado y Guardianes. El historial consultará hasta 7 días."}
                          </p>
                          {downgradeBlockers.length > 0 && (
                            <ul className="space-y-1 rounded-xl bg-surface-2/60 border border-warn/35 p-2.5 text-xs text-fg">
                              {downgradeBlockers.map((b) => (
                                <li key={b.key} className="flex items-start gap-1.5">
                                  <AlertCircle size={13} className="text-warn shrink-0 mt-0.5" />
                                  <span>
                                    {plural(b.current, b.singular, b.pluralWord)} (permite {b.limit})
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={downgradeBlockers.length > 0 || downgradeMutation.isPending}
                              onClick={() => downgradeMutation.mutate()}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full border border-down/40 bg-down/10 text-down text-xs font-semibold hover:bg-down/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                            >
                              {downgradeMutation.isPending && (
                                <Loader2 size={13} className="animate-spin" />
                              )}
                              <span>{isInTrial ? "Terminar prueba" : "Confirmar"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmAction(null)}
                              className="py-2 px-3 rounded-full border border-border-input bg-surface text-xs text-muted hover:text-fg transition-colors cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : isRequested ? (
                        <div className="space-y-2 plan-view-enter">
                          <div className="w-full py-2 px-3 rounded-xl text-xs font-medium bg-ok/10 text-ok border border-ok/30 text-center flex items-center justify-center gap-1.5">
                            <AnimatedCheckIcon className="shrink-0" />
                            <span>
                              Solicitud enviada ·{" "}
                              <RelativeTime
                                value={pendingRequest.requested_at}
                                className="font-sans tabular-nums"
                              />
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={cancelRequestMutation.isPending}
                            onClick={() => cancelRequestMutation.mutate()}
                            className="w-full py-1.5 px-3 rounded-full border border-border-input bg-surface text-xs font-medium text-muted hover:text-fg hover:border-border transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {cancelRequestMutation.isPending && (
                              <Loader2 size={12} className="animate-spin" />
                            )}
                            <span>Cancelar solicitud</span>
                          </button>
                        </div>
                      ) : isCurrent && !isTrialActivation ? (
                        <button
                          type="button"
                          disabled
                          className="w-full py-2 px-3 rounded-full text-xs font-medium bg-surface text-muted border border-border cursor-default"
                        >
                          {subscriptionSummary?.monitoring_allowed === false
                            ? "Plan actual · bloqueado"
                            : "Plan actual"}
                        </button>
                      ) : plan.tier === "free" ? (
                        <button
                          type="button"
                          onClick={() => {
                            setFeedback(null);
                            setConfirmAction({ kind: "downgrade", tier: "free", label: plan.name });
                          }}
                          className="w-full py-2 px-3.5 rounded-full text-xs font-medium bg-surface border border-border-input text-muted hover:text-fg hover:border-border transition-colors cursor-pointer"
                        >
                          {isInTrial ? "Terminar prueba" : `Bajar a ${plan.name}`}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openUpgradeRequest(plan.tier as "pro" | "business", plan.name)}
                          className={`w-full py-2 px-3.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                            useAccentButton
                              ? "bg-accent text-accent-fg hover:bg-accent/90"
                              : isUpgrade || isTrialActivation
                              ? "bg-surface border border-border-input text-fg hover:border-accent"
                              : "bg-surface border border-border-input text-muted hover:text-fg hover:border-border font-medium"
                          }`}
                        >
                          {isTrialActivation
                            ? `Activar ${plan.name}`
                            : isUpgrade
                            ? `Solicitar ${plan.name}`
                            : `Bajar a ${plan.name}`}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* 3B. Full Comparison Table View (sticky opaque header + column hover) */}
          {!catalog.isLoading && plans.length === 3 && viewMode === "comparison" && (
            <div
              className="overflow-x-auto max-h-[52vh] overflow-y-auto rounded-xl border border-border bg-surface plan-view-enter"
              onMouseLeave={() => setHoveredTier(null)}
            >
              <table className="w-full text-left text-xs border-separate border-spacing-0 min-w-[540px]">
                <thead>
                  <tr className="text-muted">
                    <th className="sticky top-0 z-20 bg-surface py-2.5 px-3 font-medium border-b border-border">
                      Capacidad
                    </th>
                    {plans.map((p) => {
                      const isColCurrent = p.tier === currentTier;
                      const isColHovered = hoveredTier === p.tier;
                      return (
                        <th
                          key={p.tier}
                          onMouseEnter={() => setHoveredTier(p.tier)}
                          className={`sticky top-0 z-20 py-2.5 px-3 font-semibold text-fg text-right border-b border-border transition-colors ${
                            isColCurrent
                              ? "bg-surface-2"
                              : isColHovered
                              ? "bg-surface-2/80"
                              : "bg-surface"
                          }`}
                        >
                          <div>
                            {p.name}
                            {isColCurrent && (
                              <span className="ml-1 text-[11px] font-normal text-muted">
                                (actual)
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-normal text-muted font-mono tabular-nums">
                            {p.price}
                            {p.period}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td
                      colSpan={4}
                      className="py-1.5 px-3 text-xs font-semibold text-muted bg-surface-2/60 border-b border-border"
                    >
                      Cobertura
                    </td>
                  </tr>
                  {[
                    { label: "Monitores de Uptime", key: "max_monitoring_targets" as const },
                    { label: "Certificados SSL", key: "max_ssl_certificates" as const },
                    { label: "API Checks", key: "max_api_checks" as const },
                    { label: "Registros DNS", key: "max_dns_records" as const },
                    { label: "Dominios", key: "max_domains" as const },
                    { label: "Cabeceras de seguridad", key: "max_security_headers" as const },
                    { label: "Páginas de estado", key: "max_status_pages" as const },
                    { label: "Canales de notificación", key: "max_notification_channels" as const },
                  ].map((row) => (
                    <tr key={row.key}>
                      <td className="py-2 px-3 text-fg border-b border-border/50">{row.label}</td>
                      {plans.map((p) => {
                        const isColCurrent = p.tier === currentTier;
                        const isColHovered = hoveredTier === p.tier;
                        return (
                          <td
                            key={p.tier}
                            onMouseEnter={() => setHoveredTier(p.tier)}
                            className={`py-2 px-3 text-right font-mono tabular-nums text-fg border-b border-border/50 transition-colors ${
                              isColCurrent
                                ? "bg-surface-2/60 font-medium"
                                : isColHovered
                                ? "bg-accent/5"
                                : ""
                            }`}
                          >
                            {formatLimitCell(p.limits[row.key])}
                          </td>
                        );
                      })}
                    </tr>
                  ))}

                  <tr>
                    <td
                      colSpan={4}
                      className="py-1.5 px-3 text-xs font-semibold text-muted bg-surface-2/60 border-b border-border"
                    >
                      Frecuencia e historial
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-fg border-b border-border/50">Frecuencia de chequeo</td>
                    {plans.map((p) => (
                      <td
                        key={p.tier}
                        onMouseEnter={() => setHoveredTier(p.tier)}
                        className={`py-2 px-3 text-right text-fg border-b border-border/50 transition-colors ${
                          p.tier === currentTier
                            ? "bg-surface-2/60 font-medium"
                            : hoveredTier === p.tier
                            ? "bg-accent/5"
                            : ""
                        }`}
                      >
                        {p.interval_label || formatInterval(p.limits.min_check_interval_seconds)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-fg border-b border-border/50">Historial de consulta</td>
                    {plans.map((p) => (
                      <td
                        key={p.tier}
                        onMouseEnter={() => setHoveredTier(p.tier)}
                        className={`py-2 px-3 text-right text-fg tabular-nums border-b border-border/50 transition-colors ${
                          p.tier === currentTier
                            ? "bg-surface-2/60 font-medium"
                            : hoveredTier === p.tier
                            ? "bg-accent/5"
                            : ""
                        }`}
                      >
                        {plural(p.limits.metrics_retention_days, "día", "días")}
                      </td>
                    ))}
                  </tr>

                  <tr>
                    <td
                      colSpan={4}
                      className="py-1.5 px-3 text-xs font-semibold text-muted bg-surface-2/60 border-b border-border"
                    >
                      Equipo e infraestructura
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-fg border-b border-border/50">Integrantes</td>
                    {plans.map((p) => (
                      <td
                        key={p.tier}
                        onMouseEnter={() => setHoveredTier(p.tier)}
                        className={`py-2 px-3 text-right font-mono tabular-nums text-fg border-b border-border/50 transition-colors ${
                          p.tier === currentTier
                            ? "bg-surface-2/60 font-medium"
                            : hoveredTier === p.tier
                            ? "bg-accent/5"
                            : ""
                        }`}
                      >
                        {formatLimitCell(p.limits.max_team_members)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-fg border-b border-border/50">Guardianes</td>
                    {plans.map((p) => (
                      <td
                        key={p.tier}
                        onMouseEnter={() => setHoveredTier(p.tier)}
                        className={`py-2 px-3 text-right font-mono tabular-nums text-fg border-b border-border/50 transition-colors ${
                          p.tier === currentTier
                            ? "bg-surface-2/60 font-medium"
                            : hoveredTier === p.tier
                            ? "bg-accent/5"
                            : ""
                        }`}
                      >
                        {p.limits.max_private_agents === 0 ? "—" : p.limits.max_private_agents}
                      </td>
                    ))}
                  </tr>

                  <tr>
                    <td
                      colSpan={4}
                      className="py-1.5 px-3 text-xs font-semibold text-muted bg-surface-2/60 border-b border-border"
                    >
                      Funciones
                    </td>
                  </tr>
                  {[
                    { label: "Dominio personalizado", key: "custom_domain_status_page" as const, minTier: "pro" as const, minLabel: "Pro" },
                    { label: "Reportes SLA", key: "sla_reports" as const, minTier: "pro" as const, minLabel: "Pro" },
                    { label: "Postmortem / RCA", key: "rca_postmortem" as const, minTier: "business" as const, minLabel: "Business" },
                    { label: "Mantenimientos programados", key: "maintenance_windows" as const, minTier: "business" as const, minLabel: "Business" },
                  ].map((row) => (
                    <tr key={row.key}>
                      <td className="py-2 px-3 text-fg border-b border-border/50">{row.label}</td>
                      {plans.map((p) => {
                        const included = Boolean(p.limits[row.key]);
                        return (
                          <td
                            key={p.tier}
                            onMouseEnter={() => setHoveredTier(p.tier)}
                            className={`py-2 px-3 text-right border-b border-border/50 transition-colors ${
                              p.tier === currentTier
                                ? "bg-surface-2/60"
                                : hoveredTier === p.tier
                                ? "bg-accent/5"
                                : ""
                            }`}
                          >
                            {included ? (
                              <Check size={14} className="text-ok inline-block" aria-label="Incluido" />
                            ) : (
                              <button
                                type="button"
                                onClick={() => openUpgradeRequest(row.minTier, row.minLabel, true)}
                                className="text-xs text-muted hover:text-accent hover:underline cursor-pointer"
                              >
                                Desde {row.minLabel}
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* 4. Custom Capacity Footer + Inline Custom Form */}
          <div className="pt-1 space-y-2.5 text-xs text-muted">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                ¿Necesitas más de 75 monitores o más Guardianes?{" "}
                {pendingRequest?.requested_tier === "custom" ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="text-ok font-medium inline-flex items-center gap-1">
                      <AnimatedCheckIcon className="shrink-0" />
                      <span>
                        Solicitud enviada ·{" "}
                        <RelativeTime
                          value={pendingRequest.requested_at}
                          className="font-sans tabular-nums"
                        />
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={cancelRequestMutation.isPending}
                      onClick={() => cancelRequestMutation.mutate()}
                      className="text-muted underline hover:text-fg cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => openUpgradeRequest("custom", "Capacidad a medida")}
                    className="text-accent font-medium hover:underline cursor-pointer"
                  >
                    Contáctanos
                  </button>
                )}
              </span>
            </div>

            {confirmAction?.kind === "request" && confirmAction.tier === "custom" && (
              <div className="p-3.5 rounded-xl bg-surface-2/60 border border-accent/40 space-y-2.5 plan-view-enter">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-fg">Solicitar capacidad a medida</p>
                    <p className="text-xs text-muted">
                      Cuéntanos cuántos monitores o Guardianes necesitas y un administrador te contactará
                      {contactEmail ? ` en ${contactEmail}.` : " por correo."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    aria-label="Cerrar solicitud a medida"
                    className="p-1 rounded-lg text-muted hover:text-fg cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    ref={noteInputRef}
                    type="text"
                    maxLength={500}
                    value={requestNote}
                    onChange={(e) => setRequestNote(e.target.value)}
                    placeholder="Ej. Necesitamos 150 monitores y 6 Guardianes"
                    aria-label="Detalle de capacidad requerida"
                    className="flex-1 rounded-xl bg-surface border border-border-input px-3 py-1.5 text-xs text-fg placeholder:text-muted focus-visible:outline-none focus-visible:border-accent"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="py-1.5 px-3 rounded-full border border-border-input bg-surface text-xs text-muted hover:text-fg transition-colors cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={requestPlanMutation.isPending}
                      onClick={() =>
                        requestPlanMutation.mutate({
                          plan_tier: "custom",
                          note: requestNote.trim() || undefined,
                        })
                      }
                      className="inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-full bg-accent text-accent-fg text-xs font-semibold hover:bg-accent/90 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {requestPlanMutation.isPending && (
                        <Loader2 size={12} className="animate-spin" />
                      )}
                      <span>Enviar solicitud</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
