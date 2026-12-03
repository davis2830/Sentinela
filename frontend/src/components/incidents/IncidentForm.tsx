import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertOctagon,
  AlertTriangle,
  Flame,
  Layers,
  Loader2,
  Server,
  UserCheck,
  X,
} from "lucide-react";
import MemberPicker from "../users/MemberPicker";
import { api } from "../../services/api";
import { apiFailure } from "../../services/errors";
import type {
  CreateIncidentData,
  Incident,
  IncidentPriority,
} from "../../types/incidents";
import type { Team } from "../../types/users";
import { CONNECTIVITY_MODULES } from "./incidentFormatters";

interface IncidentFormProps {
  incident?: Incident | null;
  onSubmit: (data: CreateIncidentData) => Promise<void>;
  onClose: () => void;
}

interface ResourceOption {
  id: string;
  label: string;
  ownerTeamId?: string | null;
}

const PRIORITIES: { value: IncidentPriority; label: string }[] = [
  { value: "critical", label: "Crítica (P1)" },
  { value: "high", label: "Alta (P2)" },
  { value: "medium", label: "Media (P3)" },
  { value: "low", label: "Baja (P4)" },
];

function extractResourceLabel(row: Record<string, unknown>, targetType: string): string {
  if (targetType === "dns") {
    const dom = String(row.domain || "");
    const rtype = String(row.record_type || "");
    return rtype ? `${dom} (${rtype})` : dom;
  }
  return String(
    row.name || row.domain || row.url || row.endpoint || row.id || "Recurso"
  );
}

export default function IncidentForm({
  incident,
  onSubmit,
  onClose,
}: IncidentFormProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<IncidentPriority>("medium");
  const [impactedService, setImpactedService] = useState("");
  const [targetType, setTargetType] = useState("monitoring");
  const [targetId, setTargetId] = useState<string>("");
  const [assignedTo, setAssignedTo] = useState<string>("");
  const [assignedTeam, setAssignedTeam] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const selectedModule = CONNECTIVITY_MODULES.find((m) => m.value === targetType);

  const { data: teams = [] } = useQuery<Team[]>({
    queryKey: ["teams-list-select"],
    queryFn: async () => {
      try {
        const response = await api.get("users/teams/");
        return (response.data?.data || []) as Team[];
      } catch {
        return [];
      }
    },
    staleTime: 60000,
  });

  const { data: resourceOptions = [], isLoading: loadingResources } = useQuery<
    ResourceOption[]
  >({
    queryKey: ["incident-form-resources", targetType],
    queryFn: async () => {
      if (!selectedModule?.apiPath) return [];
      try {
        const response = await api.get(selectedModule.apiPath);
        const rows = (response.data?.data || []) as Record<string, unknown>[];
        return rows.map((row) => ({
          id: String(row.id),
          label: extractResourceLabel(row, targetType),
          ownerTeamId: row.owner_team ? String(row.owner_team) : null,
        }));
      } catch {
        return [];
      }
    },
    enabled: Boolean(selectedModule?.apiPath),
    staleTime: 30000,
  });

  useEffect(() => {
    if (incident) {
      setTitle(incident.title);
      setDescription(incident.description || "");
      setPriority(incident.priority);
      setImpactedService(incident.impacted_service || "");
      setTargetType(incident.target_type || "monitoring");
      setTargetId(incident.target_id || "");
      setAssignedTo(incident.assigned_to || "");
      setAssignedTeam(incident.assigned_team || "");
    } else {
      setTitle("");
      setDescription("");
      setPriority("medium");
      setImpactedService("");
      setTargetType("monitoring");
      setTargetId("");
      setAssignedTo("");
      setAssignedTeam("");
    }
  }, [incident]);

  const handleModuleChange = (nextType: string) => {
    setTargetType(nextType);
    setTargetId("");
  };

  const handleResourceChange = (nextId: string) => {
    setTargetId(nextId);
    const chosen = resourceOptions.find((r) => r.id === nextId);
    if (chosen) {
      setImpactedService(chosen.label);
      if (chosen.ownerTeamId && !assignedTeam) {
        setAssignedTeam(chosen.ownerTeamId);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmit({
        title: title.trim(),
        description: description.trim(),
        priority,
        impacted_service: impactedService.trim() || undefined,
        target_type: targetType === "other" ? "" : targetType,
        target_id: targetType === "other" || !targetId ? null : targetId,
        assigned_to: assignedTo || null,
        assigned_team: assignedTeam || null,
      });
      onClose();
    } catch (caughtError: unknown) {
      const err = apiFailure(caughtError);
      setSubmitError(
        err?.response?.data?.message ||
          err?.message ||
          "Error al guardar el incidente."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const content = (
    <div
      className="fixed inset-0 bg-[rgb(0_0_0/var(--overlay-alpha))] backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={incident ? "Editar incidente" : "Abrir incidente"}
        className="bg-surface border border-border rounded-3xl p-6 w-full max-w-xl shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-border">
          <h2 className="text-base font-bold text-fg flex items-center gap-2">
            <AlertOctagon size={18} className="text-accent" />
            {incident ? "Editar incidente" : "Abrir incidente"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="text-muted hover:text-fg p-1.5 rounded-full hover:bg-surface-2 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs font-sans">
          {submitError && (
            <div className="p-3 bg-down/10 border border-down/30 rounded-xl text-down flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-muted mb-1.5">
              Título <span className="text-down">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="ej. Sitio caído · Portal Pagos"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-surface-2 border border-border-input rounded-xl px-3.5 py-2 text-sm text-fg placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-muted mb-1.5 flex items-center gap-1.5">
                <Flame size={13} className="text-warn" />
                Prioridad (define SLA)
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as IncidentPriority)}
                className="w-full bg-surface-2 border border-border-input rounded-xl px-3 py-2 text-xs text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
              >
                {PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-muted mb-1.5 flex items-center gap-1.5">
                <Server size={13} className="text-accent" />
                Módulo de conectividad
              </label>
              <select
                value={targetType}
                onChange={(e) => handleModuleChange(e.target.value)}
                className="w-full bg-surface-2 border border-border-input rounded-xl px-3 py-2 text-xs text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
              >
                {CONNECTIVITY_MODULES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedModule?.apiPath && (
            <div>
              <label className="block text-xs font-semibold text-muted mb-1.5">
                Recurso vinculado (opcional · activa causa probable y pausa por mantenimiento)
              </label>
              <select
                value={targetId}
                onChange={(e) => handleResourceChange(e.target.value)}
                disabled={loadingResources}
                className="w-full bg-surface-2 border border-border-input rounded-xl px-3 py-2 text-xs text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer disabled:opacity-60"
              >
                <option value="">
                  {loadingResources
                    ? "Cargando recursos..."
                    : "-- Sin recurso específico --"}
                </option>
                {resourceOptions.map((res) => (
                  <option key={res.id} value={res.id}>
                    {res.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-muted mb-1.5">
              Servicio o activo afectado
            </label>
            <input
              type="text"
              placeholder="ej. https://api.empresa.com o nombre del servicio"
              value={impactedService}
              onChange={(e) => setImpactedService(e.target.value)}
              className="w-full bg-surface-2 border border-border-input rounded-xl px-3.5 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-muted mb-1.5 flex items-center gap-1.5">
                <UserCheck size={13} className="text-accent" />
                Responsable
              </label>
              <MemberPicker
                value={assignedTo}
                onChange={setAssignedTo}
                placeholder="Sin asignar"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-muted mb-1.5 flex items-center gap-1.5">
                <Layers size={13} className="text-accent" />
                Equipo
              </label>
              <select
                value={assignedTeam}
                onChange={(e) => setAssignedTeam(e.target.value)}
                className="w-full bg-surface-2 border border-border-input rounded-xl px-3 py-2 text-xs text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer"
              >
                <option value="">-- Sin equipo --</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-muted mb-1.5">
              Descripción y diagnóstico inicial
            </label>
            <textarea
              rows={3}
              placeholder="Síntomas detectados, impacto observado y primer diagnóstico..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-surface-2 border border-border-input rounded-xl px-3.5 py-2 text-xs text-fg placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent resize-none"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-4 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-border bg-surface-2 rounded-full text-xs text-muted hover:text-fg transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 bg-accent text-accent-fg font-semibold rounded-full text-xs hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="animate-spin" size={14} />
              ) : incident ? (
                "Guardar cambios"
              ) : (
                "Abrir incidente"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(content, document.body);
}
