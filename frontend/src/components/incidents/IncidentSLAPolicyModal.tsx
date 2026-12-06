import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  ShieldCheck,
  X,
} from "lucide-react";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import type {
  IncidentPriority,
  IncidentSLAPolicyResponse,
  IncidentSLAPolicyRule,
} from "../../types/incidents";
import { PRIORITY_LABELS, formatIncidentDuration } from "./incidentFormatters";

interface IncidentSLAPolicyModalProps {
  onClose: () => void;
  onNavigate?: (path: string) => void;
}

export default function IncidentSLAPolicyModal({
  onClose,
  onNavigate,
}: IncidentSLAPolicyModalProps) {
  const queryClient = useQueryClient();
  const [draftRules, setDraftRules] = useState<IncidentSLAPolicyRule[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);

  const { data, isLoading } = useQuery<IncidentSLAPolicyResponse>({
    queryKey: ["incident-sla-policy"],
    queryFn: async () => {
      const res = await api.get("incidents/sla-policy/");
      return res.data?.data as IncidentSLAPolicyResponse;
    },
  });

  useEffect(() => {
    if (data?.rules) {
      setDraftRules(data.rules);
    }
  }, [data]);

  const saveMutation = useMutation({
    mutationFn: async (rules: IncidentSLAPolicyRule[]) => {
      const res = await api.put("incidents/sla-policy/", {
        rules: rules.map((r) => ({
          priority: r.priority,
          response_target_minutes: Number(r.response_target_minutes),
          resolution_target_minutes: Number(r.resolution_target_minutes),
          at_risk_threshold_pct: Number(r.at_risk_threshold_pct),
          calendar: r.calendar || "24x7",
          enabled: r.enabled,
        })),
      });
      return res.data?.data as IncidentSLAPolicyResponse;
    },
    onSuccess: (updated) => {
      setDraftRules(updated.rules);
      setErrorMsg(null);
      setSavedOk(true);
      void queryClient.invalidateQueries({ queryKey: ["incident-sla-policy"] });
      setTimeout(() => setSavedOk(false), 2500);
    },
    onError: (err) => {
      const parsed = apiFailure(err);
      setErrorMsg(
        parsed?.response?.data?.message ||
          "No se pudo guardar la política SLA. Verifica que la resolución sea mayor o igual a la respuesta."
      );
    },
  });

  const canEdit = Boolean(data?.can_edit_policy);

  const updateField = (
    priority: IncidentPriority,
    field: "response_target_minutes" | "resolution_target_minutes" | "at_risk_threshold_pct",
    raw: string
  ) => {
    const val = Math.max(1, Number(raw) || 0);
    setDraftRules((prev) =>
      prev.map((rule) =>
        rule.priority === priority ? { ...rule, [field]: val } : rule
      )
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setErrorMsg(null);
    for (const r of draftRules) {
      if (r.resolution_target_minutes < r.response_target_minutes) {
        setErrorMsg(
          `En ${PRIORITY_LABELS[r.priority]}, la resolución debe ser mayor o igual a la respuesta.`
        );
        return;
      }
    }
    saveMutation.mutate(draftRules);
  };

  const modal = (
    <div
      className="fixed inset-0 bg-[rgb(0_0_0/var(--overlay-alpha))] backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Política de SLA de Incidentes"
        className="bg-surface border border-border rounded-3xl p-6 w-full max-w-2xl shadow-xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-4 mb-4 border-b border-border">
          <div>
            <h2 className="text-base font-bold text-fg flex items-center gap-2">
              <ShieldCheck size={18} className="text-accent" />
              Política de SLA por prioridad
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Define las metas de respuesta (MTTA) y resolución (MTTR). Los cambios aplican a nuevos incidentes sin alterar los ya abiertos.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="p-1.5 rounded-full text-muted hover:text-fg hover:bg-surface-2 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {isLoading ? (
          <div
            role="status"
            aria-label="Cargando política SLA..."
            className="space-y-3 py-2 animate-pulse"
          >
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="grid grid-cols-3 gap-3 items-center rounded-xl border border-border bg-surface-2/50 p-3"
              >
                <div className="h-4 w-20 rounded bg-surface-2" />
                <div className="h-9 w-full rounded-lg bg-surface-2" />
                <div className="h-9 w-full rounded-lg bg-surface-2" />
              </div>
            ))}
            <span className="sr-only">Cargando política SLA...</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {!canEdit && (
              <div className="p-3 rounded-xl bg-surface-2 border border-border flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-fg">
                  <Lock size={14} className="text-warn shrink-0" />
                  <span>
                    Estás usando las metas SLA estándar. <strong>Editar metas desde Pro</strong>.
                  </span>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate("/organization?tab=billing");
                    }}
                    className="inline-flex items-center gap-1 text-accent font-semibold hover:underline shrink-0 cursor-pointer"
                  >
                    <span>Ver planes</span>
                    <ExternalLink size={12} />
                  </button>
                )}
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-down/10 border border-down/30 text-down text-xs flex items-center gap-2">
                <AlertTriangle size={14} className="shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {savedOk && (
              <div className="p-3 rounded-xl bg-ok/10 border border-ok/30 text-ok text-xs flex items-center gap-2">
                <Check size={14} className="shrink-0" />
                <span>Política SLA actualizada para nuevos incidentes.</span>
              </div>
            )}

            <div className="overflow-x-auto border border-border rounded-2xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-surface-2 text-muted border-b border-border">
                    <th className="px-3 py-2.5 font-semibold">Prioridad</th>
                    <th className="px-3 py-2.5 font-semibold">Respuesta (min)</th>
                    <th className="px-3 py-2.5 font-semibold">Resolución (min)</th>
                    <th className="px-3 py-2.5 font-semibold">Aviso riesgo (%)</th>
                    <th className="px-3 py-2.5 font-semibold">Calendario</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {draftRules.map((rule) => (
                    <tr key={rule.priority} className="bg-surface">
                      <td className="px-3 py-2.5 font-semibold text-fg whitespace-nowrap">
                        {PRIORITY_LABELS[rule.priority]}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={43200}
                            disabled={!canEdit}
                            value={rule.response_target_minutes}
                            onChange={(e) =>
                              updateField(rule.priority, "response_target_minutes", e.target.value)
                            }
                            className="w-20 px-2 py-1 rounded-lg bg-surface-2 border border-border-input font-mono text-fg disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          />
                          <span className="text-[11px] text-muted font-mono">
                            ({formatIncidentDuration(rule.response_target_minutes)})
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={43200}
                            disabled={!canEdit}
                            value={rule.resolution_target_minutes}
                            onChange={(e) =>
                              updateField(rule.priority, "resolution_target_minutes", e.target.value)
                            }
                            className="w-20 px-2 py-1 rounded-lg bg-surface-2 border border-border-input font-mono text-fg disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          />
                          <span className="text-[11px] text-muted font-mono">
                            ({formatIncidentDuration(rule.resolution_target_minutes)})
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="number"
                          min={50}
                          max={95}
                          disabled={!canEdit}
                          value={rule.at_risk_threshold_pct}
                          onChange={(e) =>
                            updateField(rule.priority, "at_risk_threshold_pct", e.target.value)
                          }
                          className="w-16 px-2 py-1 rounded-lg bg-surface-2 border border-border-input font-mono text-fg disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-2 border border-border text-[11px] font-mono text-muted">
                          <Clock size={10} />
                          {rule.calendar || "24x7"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-[11px] text-muted">
              El estado <strong>En riesgo</strong> se activa al alcanzar el porcentaje configurado o cuando faltan 2 minutos para el límite, lo que ocurra primero. El reloj se pausa automáticamente durante ventanas de mantenimiento del recurso.
            </p>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-full border border-border bg-surface-2 text-muted hover:text-fg text-xs font-medium cursor-pointer"
              >
                Cerrar
              </button>
              {canEdit && (
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-accent text-accent-fg font-semibold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {saveMutation.isPending ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Check size={13} />
                  )}
                  Guardar política
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(modal, document.body);
}
