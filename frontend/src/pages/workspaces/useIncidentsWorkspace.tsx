import { useLinkedResource } from "../../hooks/useLinkedResource";
import { useUrlFilter } from "../../hooks/useUrlFilter";
import { useAuthStore } from "../../store/authStore";
import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../services/api";
import type {
  Incident,
  IncidentTimelineEvent,
  IncidentAlert,
  CreateIncidentData,
  IncidentStatus,
  IncidentStats,
} from "../../types/incidents";
import { useAutoRefresh } from "../../hooks/useAutoRefresh";
import { usePersistentViewMode } from "../../hooks/usePersistentViewMode";
import type { Team } from "../../types/users";
import {
  AlertOctagon,
  CheckCircle2,
  XCircle,
  Search,
  Wrench,
  ShieldAlert,
  Activity,
  Cpu,
  Globe,
  Lock,
  Plug,
  Shield,
  Server,
} from "lucide-react";

const LIFECYCLE_STEPS: {
  status: IncidentStatus;
  label: string;
  icon: import("lucide-react").LucideIcon;
}[] = [
    { status: "open", label: "Abierto", icon: AlertOctagon },
    { status: "investigating", label: "Investigando", icon: Search },
    { status: "identified", label: "Identificado", icon: Wrench },
    { status: "mitigated", label: "Mitigado", icon: ShieldAlert },
    { status: "resolved", label: "Resuelto", icon: CheckCircle2 },
    { status: "closed", label: "Cerrado", icon: XCircle },
  ];
/** Data, mutations and transient workflow state; rendering stays in the page. */
export function useIncidentsWorkspace() {
  const currentUser = useAuthStore((state) => state.user);
  const organizationId = currentUser?.organization?.id;

  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // State
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(
    null,
  );
  const [showForm, setShowForm] = useState(false);
  const [showSlaPolicyModal, setShowSlaPolicyModal] = useState(false);
  const [editingIncident, setEditingIncident] = useState<Incident | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Incident | null>(null);
  const [noteInput, setNoteInput] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useUrlFilter("status", [
    "all",
    "active",
    "open",
    "investigating",
    "identified",
    "mitigated",
    "resolved",
    "closed",
  ] as const);
  const [priorityFilter, setPriorityFilter] = useUrlFilter("priority", [
    "all",
    "critical",
    "high",
    "medium",
    "low",
  ] as const);
  const [slaFilter, setSlaFilter] = useState<
    "all" | "breached" | "at_risk" | "paused" | "met" | "partial" | "on_track"
  >("all");
  const [moduleFilter, setModuleFilter] = useState<string>("all");
  const [onlyMine, setOnlyMine] = useState<boolean>(false);
  const [viewMode, setViewMode] = usePersistentViewMode("incidents", "table");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drawerTab, setDrawerTab] = useState<
    "timeline" | "rca" | "alerts" | "details"
  >("timeline");
  const [timelineFilterActor, setTimelineFilterActor] = useState<{
    userId?: string | null;
    name: string;
  } | null>(null);
  const [bulkProcessing, setBulkProcessing] = useState(false);

  // RCA Form State in Drawer
  const [rcaRootCause, setRcaRootCause] = useState("");
  const [rcaResolutionSummary, setRcaResolutionSummary] = useState("");
  const [rcaPreventiveActions, setRcaPreventiveActions] = useState("");
  const [assigneeState, setAssigneeState] = useState("");
  const [teamAssigneeState, setTeamAssigneeState] = useState("");

  // Shared area clock; only stored data is consulted.
  const autoRefresh = useAutoRefresh({
    scopeKey: "management",
    intervalSeconds: 30,
    initialEnabled: true,
  });

  // Sync RCA & Assignee states when selectedIncident changes
  useEffect(() => {
    if (selectedIncident) {
      setRcaRootCause(selectedIncident.root_cause || "");
      setRcaResolutionSummary(selectedIncident.resolution_summary || "");
      setRcaPreventiveActions(selectedIncident.preventive_actions || "");
      setAssigneeState(selectedIncident.assigned_to || "");
      setTeamAssigneeState(selectedIncident.assigned_team || "");
    }
  }, [selectedIncident]);

  // Incidents List Query
  const { data: incidents, isLoading } = useQuery<Incident[]>({
    queryKey: ["incidents-list", organizationId],
    queryFn: async () => {
      const response = await api.get("incidents/");
      return (response.data?.data || []) as Incident[];
    },
    refetchInterval: autoRefresh.refetchInterval,
  });

  // Incidents Stats Query (Real-time MTTA/MTTR and SLA metrics)
  const { data: stats } = useQuery<IncidentStats>({
    queryKey: ["incidents-stats", organizationId],
    queryFn: async () => {
      const response = await api.get("incidents/stats/");
      return response.data?.data as IncidentStats;
    },
    refetchInterval: autoRefresh.refetchInterval,
  });

  // Teams Query for quick assignment
  const { data: teams = [] } = useQuery<Team[]>({
    queryKey: ["teams-list-select", organizationId],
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

  // Lightweight cached check for active notification destinations (powers "Nadie será notificado")
  const { data: hasNotificationChannels = true } = useQuery<boolean>({
    queryKey: ["notification-channels-active-flag", organizationId],
    queryFn: async () => {
      try {
        const response = await api.get("notifications/channels/");
        const channels = (response.data?.data || []) as { enabled?: boolean }[];
        return channels.some((c) => c.enabled !== false);
      } catch {
        return true;
      }
    },
    staleTime: 60000,
  });

  // Clear timeline actor filter when switching incidents
  useEffect(() => {
    setTimelineFilterActor(null);
  }, [selectedIncident?.id]);

  // Full detail query for selected incident (includes people_activity & fresh responders)
  const { data: incidentDetail } = useQuery<Incident | null>({
    queryKey: ["incident-detail", organizationId, selectedIncident?.id],
    queryFn: async () => {
      if (!selectedIncident) return null;
      const response = await api.get(`incidents/${selectedIncident.id}/`);
      return (response.data?.data || null) as Incident | null;
    },
    enabled: !!selectedIncident,
    refetchInterval: autoRefresh.refetchInterval,
  });

  const activeIncident: Incident | null =
    selectedIncident && incidentDetail && incidentDetail.id === selectedIncident.id
      ? incidentDetail
      : selectedIncident;

  // Timeline events query for selected incident
  const { data: timelineEvents, isLoading: isLoadingTimeline } = useQuery<
    IncidentTimelineEvent[]
  >({
    queryKey: ["incident-timeline", organizationId, selectedIncident?.id],
    queryFn: async () => {
      if (!selectedIncident) return [];
      const response = await api.get(
        `incidents/${selectedIncident.id}/timeline/`,
      );
      return (response.data?.data || []) as IncidentTimelineEvent[];
    },
    enabled: !!selectedIncident,
    refetchInterval: autoRefresh.refetchInterval,
  });

  // Linked alerts query for selected incident
  const { data: linkedAlerts } = useQuery<IncidentAlert[]>({
    queryKey: ["incident-alerts", organizationId, selectedIncident?.id],
    queryFn: async () => {
      if (!selectedIncident) return [];
      const response = await api.get(
        `incidents/${selectedIncident.id}/alerts/`,
      );
      return (response.data?.data || []) as IncidentAlert[];
    },
    enabled: !!selectedIncident,
    refetchInterval: autoRefresh.refetchInterval,
  });

  // Mutations
  const createMutation = useMutation({
    mutationFn: async (data: CreateIncidentData) => {
      await api.post("incidents/", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["incidents-list", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incidents-stats", organizationId],
      });
      setEditingIncident(null);
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: Partial<
        CreateIncidentData & {
          status: IncidentStatus;
          resolution_summary?: string;
        }
      >;
    }) => {
      const response = await api.patch(`incidents/${id}/`, data);
      return response.data?.data as Incident;
    },
    onSuccess: (updatedIncident) => {
      queryClient.invalidateQueries({
        queryKey: ["incidents-list", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incidents-stats", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incident-detail", organizationId, selectedIncident?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["incident-timeline", organizationId, selectedIncident?.id],
      });
      if (selectedIncident && updatedIncident) {
        setSelectedIncident(updatedIncident);
      }
      setShowForm(false);
      setEditingIncident(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`incidents/${id}/`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["incidents-list", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incidents-stats", organizationId],
      });
      if (selectedIncident?.id === deleteTarget?.id) {
        setSelectedIncident(null);
      }
      setDeleteTarget(null);
    },
  });

  // Add Note Mutation (supports JSON or multipart/form-data with image attachments)
  const addNoteMutation = useMutation({
    mutationFn: async ({
      id,
      note,
      images,
    }: {
      id: string;
      note: string;
      images?: File[];
    }) => {
      if (images && images.length > 0) {
        const formData = new FormData();
        formData.append("note", note);
        images.forEach((file) => formData.append("images", file));
        await api.post(`incidents/${id}/timeline/`, formData, {
          headers: { "Content-Type": "multipart/form-data" },
        });
      } else {
        await api.post(`incidents/${id}/timeline/`, {
          note: note,
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["incident-timeline", organizationId, selectedIncident?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["incident-detail", organizationId, selectedIncident?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["incidents-list", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incidents-stats", organizationId],
      });
      setNoteInput("");
    },
  });

  // Explicit Acknowledge Mutation (POST /incidents/{id}/acknowledge/)
  const acknowledgeMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post(`incidents/${id}/acknowledge/`);
      return response.data?.data as Incident;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({
        queryKey: ["incidents-list", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incidents-stats", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incident-detail", organizationId, updated.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["incident-timeline", organizationId, updated.id],
      });
      setSelectedIncident(updated);
    },
  });

  // RCA Post-Mortem Mutation
  const rcaMutation = useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: {
        root_cause?: string;
        resolution_summary?: string;
        preventive_actions?: string;
      };
    }) => {
      const response = await api.post(`incidents/${id}/rca/`, data);
      return response.data?.data as Incident;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({
        queryKey: ["incidents-list", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incident-timeline", organizationId, selectedIncident?.id],
      });
      if (selectedIncident && updated) {
        setSelectedIncident(updated);
      }
    },
  });

  // Quick Assign Mutation (backend IncidentAssignSerializer expects user_id & team_id)
  const assignMutation = useMutation({
    mutationFn: async ({
      id,
      assigned_to,
      assigned_team,
      teamOnly = false,
    }: {
      id: string;
      assigned_to?: string | null;
      assigned_team?: string | null;
      teamOnly?: boolean;
    }) => {
      const payload = teamOnly
        ? { team_id: assigned_team || null }
        : {
            user_id: assigned_to || null,
            team_id: assigned_team || null,
          };
      const response = await api.post(`incidents/${id}/assign/`, payload);
      return response.data?.data as Incident;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({
        queryKey: ["incidents-list", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incidents-stats", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incident-detail", organizationId, updated?.id ?? selectedIncident?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["incident-timeline", organizationId, updated?.id ?? selectedIncident?.id],
      });
      if (selectedIncident && updated) {
        setSelectedIncident(updated);
      }
    },
  });

  // Bulk Actions
  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSelectAllToggle = () => {
    if (!filteredIncidents || filteredIncidents.length === 0) return;
    if (selectedIds.length === filteredIncidents.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredIncidents.map((i: Incident) => i.id));
    }
  };

  const handleBulkAction = async (
    action: "resolve" | "mitigate" | "close" | "delete",
  ) => {
    if (selectedIds.length === 0) return;
    setBulkProcessing(true);
    try {
      const statusMap: Record<"resolve" | "mitigate" | "close", IncidentStatus> = {
        resolve: "resolved",
        mitigate: "mitigated",
        close: "closed",
      };
      const payload =
        action === "delete"
          ? { action: "delete", incident_ids: selectedIds }
          : {
            action: "status",
            status: statusMap[action],
            incident_ids: selectedIds,
          };
      await api.post("incidents/bulk-action/", payload);
      setSelectedIds([]);
      queryClient.invalidateQueries({
        queryKey: ["incidents-list", organizationId],
      });
      queryClient.invalidateQueries({
        queryKey: ["incidents-stats", organizationId],
      });
    } catch (err) {
      console.error("Error en acción masiva de incidentes:", err);
    } finally {
      setBulkProcessing(false);
    }
  };

  // Form Handlers
  const handleFormSubmit = async (data: CreateIncidentData) => {
    if (editingIncident) {
      await updateMutation.mutateAsync({ id: editingIncident.id, data });
    } else {
      await createMutation.mutateAsync(data);
    }
  };

  const handleAddNote = (e: React.FormEvent, images?: File[]) => {
    e.preventDefault();
    const hasImages = Boolean(images && images.length > 0);
    if (!selectedIncident || (!noteInput.trim() && !hasImages)) return;
    addNoteMutation.mutate({
      id: selectedIncident.id,
      note: noteInput.trim(),
      images,
    });
  };

  const handleSaveRca = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIncident) return;
    rcaMutation.mutate({
      id: selectedIncident.id,
      data: {
        root_cause: rcaRootCause.trim(),
        resolution_summary: rcaResolutionSummary.trim(),
        preventive_actions: rcaPreventiveActions.trim(),
      },
    });
  };

  const handleSaveAssignee = () => {
    if (!selectedIncident) return;
    assignMutation.mutate({
      id: selectedIncident.id,
      assigned_to: assigneeState || null,
      assigned_team: teamAssigneeState || null,
    });
  };

  const handleQuickTeamChange = async (teamId: string) => {
    if (!selectedIncident) return;
    setTeamAssigneeState(teamId);
    await assignMutation.mutateAsync({
      id: selectedIncident.id,
      assigned_team: teamId || null,
      teamOnly: true,
    });
  };

  const handleStatusChange = (
    newStatus: IncidentStatus,
    resolutionSummary?: string,
  ) => {
    if (!selectedIncident) return;
    const trimmedSummary = resolutionSummary?.trim();
    updateMutation.mutate({
      id: selectedIncident.id,
      data: {
        status: newStatus,
        ...(trimmedSummary ? { resolution_summary: trimmedSummary } : {}),
      },
    });
  };

  const handleOpenCreate = () => {
    setEditingIncident(null);
    setShowForm(true);
  };

  const handleOpenEdit = (incident: Incident, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingIncident(incident);
    setShowForm(true);
  };

  // Export CSV Function with UTF-8 BOM
  const handleExportCSV = () => {
    if (!incidents || incidents.length === 0) return;
    const headers = [
      "ID",
      "Titulo",
      "Prioridad",
      "Estado",
      "Veredicto SLA",
      "MTTA (min)",
      "MTTR (min)",
      "Servicio Afectado",
      "Tipo Modulo",
      "Responsable",
      "Participantes",
      "Alertas Vinculadas",
      "Duracion (minutos)",
      "Fecha Apertura",
      "Fecha Mitigacion",
      "Fecha Resolucion",
      "Fecha Cierre",
      "Causa Raiz",
      "Acciones Preventivas",
    ];
    const rows = incidents.map((i) => [
      `"${i.id}"`,
      `"${(i.title || "").replace(/"/g, '""')}"`,
      `"${i.priority}"`,
      `"${i.status}"`,
      `"${(i.sla_summary?.verdict_label || "").replace(/"/g, '""')}"`,
      i.mtta_minutes ?? "",
      i.mttr_minutes ?? "",
      `"${(i.impacted_service || "").replace(/"/g, '""')}"`,
      `"${i.target_type || ""}"`,
      `"${(i.assigned_to_name || "Sin asignar").replace(/"/g, '""')}"`,
      `"${(i.responders || []).map((r) => r.user_name).join("; ").replace(/"/g, '""')}"`,
      i.alerts_count,
      i.duration_minutes || 0,
      `"${i.opened_at}"`,
      `"${i.mitigated_at || ""}"`,
      `"${i.resolved_at || ""}"`,
      `"${i.closed_at || ""}"`,
      `"${(i.root_cause || "").replace(/"/g, '""')}"`,
      `"${(i.preventive_actions || "").replace(/"/g, '""')}"`,
    ]);
    const csvContent =
      "data:text/csv;charset=utf-8,\uFEFF" +
      [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `sentinel_incidentes_${new Date().toISOString().split("T")[0]}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Helper for navigating to affected module across all 7 connectivity modules
  const getModuleRoute = (targetType?: string, targetId?: string | null) => {
    switch (targetType) {
      case "monitoring":
        return targetId ? `/monitoring/${targetId}` : "/monitoring";
      case "ssl":
        return "/ssl";
      case "dns":
        return "/dns";
      case "domain":
        return "/domains";
      case "api_check":
        return "/api-checks";
      case "security_headers":
        return "/security-headers";
      case "agent_probe":
        return "/senti9";
      default:
        return null;
    }
  };

  const getModuleIcon = (targetType?: string) => {
    switch (targetType) {
      case "monitoring":
        return <Globe size={14} className="text-ok" />;
      case "ssl":
        return <Lock size={14} className="text-down" />;
      case "dns":
        return <Activity size={14} className="text-accent" />;
      case "domain":
        return <Globe size={14} className="text-accent" />;
      case "api_check":
        return <Plug size={14} className="text-warn" />;
      case "security_headers":
        return <Shield size={14} className="text-accent" />;
      case "agent_probe":
        return <Cpu size={14} className="text-accent" />;
      default:
        return <Server size={14} className="text-muted" />;
    }
  };

  // KPI Calculations (fallback to local if stats is loading)
  const allIncidents = useMemo(() => incidents || [], [incidents]);
  const totalCount = allIncidents.length;
  const criticalCount =
    stats?.critical_incidents ??
    stats?.active_critical ??
    allIncidents.filter(
      (i: Incident) =>
        i.priority === "critical" &&
        i.status !== "resolved" &&
        i.status !== "closed",
    ).length;
  const inProgressCount =
    stats?.in_mitigation ??
    stats?.in_progress_count ??
    allIncidents.filter(
      (i: Incident) =>
        i.status === "investigating" ||
        i.status === "identified" ||
        i.status === "mitigated",
    ).length;
  const resolvedCount = allIncidents.filter(
    (i: Incident) => i.status === "resolved" || i.status === "closed",
  ).length;

  // Filtered & Searched Incidents (Memoized)
  const filteredIncidents = useMemo(() => {
    return allIncidents.filter((incident: Incident) => {
      const term = searchTerm.toLowerCase();
      const matchesSearch =
        incident.title.toLowerCase().includes(term) ||
        (incident.description &&
          incident.description.toLowerCase().includes(term)) ||
        (incident.impacted_service &&
          incident.impacted_service.toLowerCase().includes(term)) ||
        (incident.assigned_to_name &&
          incident.assigned_to_name.toLowerCase().includes(term));

      if (!matchesSearch) return false;
      if (
        statusFilter === "active" &&
        ["resolved", "closed"].includes(incident.status)
      )
        return false;
      if (
        statusFilter !== "all" &&
        statusFilter !== "active" &&
        incident.status !== statusFilter
      )
        return false;
      if (priorityFilter !== "all" && incident.priority !== priorityFilter)
        return false;
      if (slaFilter !== "all") {
        if (incident.sla_summary?.overall_status !== slaFilter) return false;
      }
      if (moduleFilter !== "all") {
        if (moduleFilter === "other") {
          if (incident.target_type && incident.target_type !== "other") return false;
        } else if (incident.target_type !== moduleFilter) {
          return false;
        }
      }
      if (onlyMine && currentUser?.id) {
        const isCommander = incident.assigned_to === currentUser.id;
        const isResponder = (incident.responders || []).some(
          (r) => r.user === currentUser.id,
        );
        if (!isCommander && !isResponder) return false;
      }

      return true;
    });
  }, [
    allIncidents,
    searchTerm,
    statusFilter,
    priorityFilter,
    slaFilter,
    moduleFilter,
    onlyMine,
    currentUser?.id,
  ]);

  const currentStepIndex = selectedIncident
    ? LIFECYCLE_STEPS.findIndex((s) => s.status === selectedIncident.status)
    : -1;

  useLinkedResource(incidents, selectedIncident, setSelectedIncident);
  return {
    navigate,
    organizationId,
    selectedIncident,
    activeIncident,
    setSelectedIncident,
    timelineFilterActor,
    setTimelineFilterActor,
    acknowledgeMutation,
    showForm,
    setShowForm,
    showSlaPolicyModal,
    setShowSlaPolicyModal,
    editingIncident,
    setEditingIncident,
    deleteTarget,
    setDeleteTarget,
    noteInput,
    setNoteInput,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    priorityFilter,
    setPriorityFilter,
    slaFilter,
    setSlaFilter,
    moduleFilter,
    setModuleFilter,
    onlyMine,
    setOnlyMine,
    viewMode,
    setViewMode,
    selectedIds,
    setSelectedIds,
    drawerTab,
    setDrawerTab,
    bulkProcessing,
    rcaRootCause,
    setRcaRootCause,
    rcaResolutionSummary,
    setRcaResolutionSummary,
    rcaPreventiveActions,
    setRcaPreventiveActions,
    assigneeState,
    setAssigneeState,
    teamAssigneeState,
    setTeamAssigneeState,
    autoRefresh,
    incidents,
    stats,
    hasNotificationChannels,
    isLoading,
    teams,
    timelineEvents,
    isLoadingTimeline,
    linkedAlerts,
    updateMutation,
    deleteMutation,
    addNoteMutation,
    rcaMutation,
    assignMutation,
    handleToggleSelect,
    handleSelectAllToggle,
    handleBulkAction,
    handleFormSubmit,
    handleAddNote,
    handleSaveRca,
    handleSaveAssignee,
    handleQuickTeamChange,
    handleStatusChange,
    handleOpenCreate,
    handleOpenEdit,
    handleExportCSV,
    getModuleRoute,
    getModuleIcon,
    allIncidents,
    totalCount,
    criticalCount,
    inProgressCount,
    resolvedCount,
    filteredIncidents,
    currentStepIndex,
  };
}
