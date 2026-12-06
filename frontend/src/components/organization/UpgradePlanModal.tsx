import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Minus,
  X,
} from "lucide-react";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import { useDialogFocus } from "../../hooks/useDialogFocus";
import { RelativeTime } from "../common/module";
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

type ConfirmAction =
  | { kind: "request"; tier: "pro" | "business" | "custom"; label: string }
  | { kind: "downgrade"; tier: "free"; label: string };

type RequestOverride =
  | { state: "unset" }
  | { state: "cancelled" }
  | { state: "sent"; request: PendingPlanRequest };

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

  const [showComparison, setShowComparison] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [requestNote, setRequestNote] = useState("");
  const [requestOverride, setRequestOverride] = useState<RequestOverride>({ state: "unset" });
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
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

  // Compute exact blockers if downgrading / ending trial to Starter
  const starterPlan = useMemo(() => plans.find((p) => p.tier === "free"), [plans]);
  const currentPlan = useMemo(() => plans.find((p) => p.tier === currentTier), [plans, currentTier]);

  const downgradeBlockers = useMemo(() => {
    if (!usage || !starterPlan?.limits) return [];
    const lim = starterPlan.limits;
    const checks: Array<{
      current: number;
      limit: number;
      singular: string;
      pluralWord: string;
    }> = [
      { current: usage.targets.current, limit: lim.max_monitoring_targets, singular: "monitor", pluralWord: "monitores" },
      { current: usage.team_members.current, limit: lim.max_team_members, singular: "integrante", pluralWord: "integrantes" },
      { current: usage.private_agents.current, limit: lim.max_private_agents, singular: "Guardián", pluralWord: "Guardianes" },
      { current: usage.ssl_certificates.current, limit: lim.max_ssl_certificates, singular: "certificado SSL", pluralWord: "certificados SSL" },
      { current: usage.api_checks.current, limit: lim.max_api_checks, singular: "API Check", pluralWord: "API Checks" },
      { current: usage.dns_records.current, limit: lim.max_dns_records, singular: "registro DNS", pluralWord: "registros DNS" },
      { current: usage.domains.current, limit: lim.max_domains, singular: "dominio", pluralWord: "dominios" },
      { current: usage.security_headers.current, limit: lim.max_security_headers, singular: "cabecera de seguridad", pluralWord: "cabeceras de seguridad" },
      { current: usage.status_pages.current, limit: lim.max_status_pages, singular: "página de estado", pluralWord: "páginas de estado" },
      { current: usage.notification_channels.current, limit: lim.max_notification_channels, singular: "canal de notificación", pluralWord: "canales de notificación" },
    ];
    return checks.filter((item) => item.limit < 9999 && item.current > item.limit);
  }, [usage, starterPlan]);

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
    scrollToCard = false
  ) => {
    setFeedback(null);
    setRequestNote("");
    setConfirmAction({ kind: "request", tier, label });
    if (scrollToCard && tier !== "custom") {
      window.requestAnimationFrame(() => {
        cardRefs.current[tier]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
  };

  // Labeled critical usage meters for header context band
  const headerMeters = usage
    ? [
        { label: "Monitores", metric: usage.targets },
        { label: "Integrantes", metric: usage.team_members },
        ...(usage.private_agents.limit > 0 || usage.private_agents.current > 0
          ? [{ label: "Guardianes", metric: usage.private_agents }]
          : []),
      ]
    : [];

  const starterTargetLimit = starterPlan?.limits.max_monitoring_targets ?? 5;
  const currentTargets = usage?.targets.current ?? 0;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[rgb(0_0_0/var(--overlay-alpha))] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="plans-modal-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden bg-surface border border-border rounded-2xl shadow-2xl animate-in fade-in duration-150 focus:outline-none font-sans"
      >
        {/* 1. Compact Header */}
        <header className="shrink-0 px-5 pt-4 pb-3 border-b border-border space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-wrap min-w-0">
              <h2 id="plans-modal-title" className="text-lg font-semibold text-fg">
                Planes
              </h2>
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

          {/* Unified plan + trial status + labeled usage meters */}
          <div className="flex flex-col gap-2 text-xs">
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
                  {headerMeters.map(({ label, metric }) => {
                    const pct = metric.is_unlimited ? 0 : Math.min(100, metric.percentage);
                    const tone =
                      !metric.is_unlimited && (metric.is_exceeded || pct >= 100)
                        ? "bg-down"
                        : !metric.is_unlimited && pct >= 80
                        ? "bg-warn"
                        : "bg-accent";
                    return (
                      <div key={label} className="flex items-center gap-1.5 text-xs tabular-nums">
                        <span className="text-muted">{label}</span>
                        <span className="text-fg font-medium">
                          {metric.current}/{metric.is_unlimited ? "∞" : metric.limit}
                        </span>
                        {!metric.is_unlimited && metric.limit > 0 && (
                          <span
                            aria-hidden="true"
                            className="w-10 h-1.5 rounded-full bg-surface-2 overflow-hidden inline-block"
                          >
                            <span
                              className={`block h-full ${tone}`}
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

            {isInTrial && (
              <p className="text-xs text-muted">
                Al terminar pasarás a Starter. Hoy usas{" "}
                <strong className="text-fg font-medium">
                  {plural(currentTargets, "monitor", "monitores")}
                </strong>{" "}
                (Starter permite {starterTargetLimit}).
              </p>
            )}
          </div>

          {initialReason && (
            <div className="px-3 py-2 rounded-xl bg-warn/10 border border-warn/30 text-xs text-warn flex items-center gap-2">
              <AlertCircle size={14} className="shrink-0" />
              <span>{initialReason}</span>
            </div>
          )}

          <div className="flex items-center gap-2 text-xs text-muted bg-surface-2/60 border border-border rounded-xl px-3 py-2">
            <Info size={14} className="text-muted shrink-0" />
            <span>
              Los pagos en línea aún no están disponibles. Los cambios de plan los activa un administrador.
            </span>
          </div>
        </header>

        {/* 2. Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {feedback && (
            <div
              role="status"
              className={`px-3.5 py-2.5 rounded-xl border flex items-center gap-2.5 text-xs ${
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

          {/* 3. Three Decision Cards */}
          {!catalog.isLoading && plans.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              {plans.map((plan) => {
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

                return (
                  <article
                    key={plan.tier}
                    ref={(el) => {
                      cardRefs.current[plan.tier] = el;
                    }}
                    className={`rounded-2xl p-4 border flex flex-col justify-between gap-4 transition-colors ${
                      isCurrent
                        ? "order-first md:order-none bg-surface-2/60 border-border-input"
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
                        <div className="space-y-2.5">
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
                        <div className="space-y-2.5">
                          <p className="text-xs text-muted">
                            {downgradeBlockers.length > 0
                              ? "Reduce estos recursos antes de cambiar a Starter (no borramos datos automáticamente):"
                              : "Perderás Reportes SLA, dominio personalizado y Guardianes. El historial consultará hasta 7 días."}
                          </p>
                          {downgradeBlockers.length > 0 && (
                            <ul className="space-y-1 rounded-xl bg-surface-2/60 border border-down/30 p-2.5 text-xs text-fg">
                              {downgradeBlockers.map((b) => (
                                <li key={b.pluralWord} className="flex items-start gap-1.5">
                                  <AlertCircle size={13} className="text-down shrink-0 mt-0.5" />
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
                        <div className="space-y-2">
                          <div className="w-full py-2 px-3 rounded-xl text-xs font-medium bg-ok/10 text-ok border border-ok/30 text-center flex items-center justify-center gap-1.5">
                            <CheckCircle2 size={13} className="shrink-0" />
                            <span>
                              Solicitud enviada ·{" "}
                              <RelativeTime value={pendingRequest.requested_at} />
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

          {/* 4. Collapsible Full Comparison */}
          {plans.length === 3 && (
            <div className="border-t border-border pt-3 space-y-3">
              <button
                type="button"
                onClick={() => setShowComparison((prev) => !prev)}
                aria-expanded={showComparison}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline cursor-pointer"
              >
                <span>Ver comparación completa</span>
                {showComparison ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>

              {showComparison && (
                <div className="overflow-x-auto max-h-[340px] overflow-y-auto rounded-xl border border-border bg-surface">
                  <table className="w-full text-left text-xs border-collapse min-w-[540px]">
                    <thead className="sticky top-0 z-10 bg-surface border-b border-border shadow-xs">
                      <tr className="text-muted">
                        <th className="py-2.5 px-3 font-medium">Capacidad</th>
                        {plans.map((p) => {
                          const isColCurrent = p.tier === currentTier;
                          return (
                            <th
                              key={p.tier}
                              className={`py-2.5 px-3 font-semibold text-fg text-right ${
                                isColCurrent ? "bg-surface-2/70" : ""
                              }`}
                            >
                              {p.name}
                              {isColCurrent && (
                                <span className="ml-1 text-[11px] font-normal text-muted">
                                  (actual)
                                </span>
                              )}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      <tr className="bg-surface-2/50">
                        <td colSpan={4} className="py-1.5 px-3 text-xs font-semibold text-muted">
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
                          <td className="py-2 px-3 text-fg">{row.label}</td>
                          {plans.map((p) => (
                            <td
                              key={p.tier}
                              className={`py-2 px-3 text-right font-mono tabular-nums text-fg ${
                                p.tier === currentTier ? "bg-surface-2/60 font-medium" : ""
                              }`}
                            >
                              {formatLimitCell(p.limits[row.key])}
                            </td>
                          ))}
                        </tr>
                      ))}

                      <tr className="bg-surface-2/50">
                        <td colSpan={4} className="py-1.5 px-3 text-xs font-semibold text-muted">
                          Frecuencia e historial
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-fg">Frecuencia de chequeo</td>
                        {plans.map((p) => (
                          <td
                            key={p.tier}
                            className={`py-2 px-3 text-right text-fg ${
                              p.tier === currentTier ? "bg-surface-2/60 font-medium" : ""
                            }`}
                          >
                            {p.interval_label || formatInterval(p.limits.min_check_interval_seconds)}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-fg">Historial de consulta</td>
                        {plans.map((p) => (
                          <td
                            key={p.tier}
                            className={`py-2 px-3 text-right text-fg tabular-nums ${
                              p.tier === currentTier ? "bg-surface-2/60 font-medium" : ""
                            }`}
                          >
                            {plural(p.limits.metrics_retention_days, "día", "días")}
                          </td>
                        ))}
                      </tr>

                      <tr className="bg-surface-2/50">
                        <td colSpan={4} className="py-1.5 px-3 text-xs font-semibold text-muted">
                          Equipo e infraestructura
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-fg">Integrantes</td>
                        {plans.map((p) => (
                          <td
                            key={p.tier}
                            className={`py-2 px-3 text-right font-mono tabular-nums text-fg ${
                              p.tier === currentTier ? "bg-surface-2/60 font-medium" : ""
                            }`}
                          >
                            {formatLimitCell(p.limits.max_team_members)}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="py-2 px-3 text-fg">Guardianes</td>
                        {plans.map((p) => (
                          <td
                            key={p.tier}
                            className={`py-2 px-3 text-right font-mono tabular-nums text-fg ${
                              p.tier === currentTier ? "bg-surface-2/60 font-medium" : ""
                            }`}
                          >
                            {p.limits.max_private_agents === 0 ? "—" : p.limits.max_private_agents}
                          </td>
                        ))}
                      </tr>

                      <tr className="bg-surface-2/50">
                        <td colSpan={4} className="py-1.5 px-3 text-xs font-semibold text-muted">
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
                          <td className="py-2 px-3 text-fg">{row.label}</td>
                          {plans.map((p) => {
                            const included = Boolean(p.limits[row.key]);
                            return (
                              <td
                                key={p.tier}
                                className={`py-2 px-3 text-right ${
                                  p.tier === currentTier ? "bg-surface-2/60" : ""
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
            </div>
          )}

          {/* 5. Custom Capacity Footer + Inline Custom Form */}
          <div className="pt-1 space-y-2.5 text-xs text-muted">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                ¿Necesitas más de 75 monitores o más Guardianes?{" "}
                {pendingRequest?.requested_tier === "custom" ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="text-ok font-medium">
                      Solicitud enviada · <RelativeTime value={pendingRequest.requested_at} />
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
              <div className="p-3.5 rounded-xl bg-surface-2/60 border border-accent/40 space-y-2.5">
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
