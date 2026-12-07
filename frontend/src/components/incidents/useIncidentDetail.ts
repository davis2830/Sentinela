import React, { useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../services/api";
import { useAuthStore } from "../../store/authStore";
import { useAutoRefresh } from "../../hooks/useAutoRefresh";
import type {
  CreateIncidentData,
  Incident,
  IncidentAlert,
  IncidentStatus,
  IncidentTimelineEvent,
} from "../../types/incidents";
import type { Team } from "../../types/users";
import { LIFECYCLE_STEPS } from "./incidentMeta";

export interface UseIncidentDetailOptions {
  incidentId?: string | null;
  initialIncident?: Incident | null;
  onUpdated?: (updated: Incident) => void;
  onDeleted?: () => void;
}

export function useIncidentDetail({
  incidentId,
  initialIncident = null,
  onUpdated,
  onDeleted,
}: UseIncidentDetailOptions) {
  const organizationId = useAuthStore((s) => s.user?.organization?.id);
  const queryClient = useQueryClient();
  const autoRefresh = useAutoRefresh();

  const resolvedId = incidentId || initialIncident?.id || null;

  const [noteInput, setNoteInput] = useState("");
  const [rcaRootCause, setRcaRootCause] = useState("");
  const [rcaResolutionSummary, setRcaResolutionSummary] = useState("");
  const [rcaPreventiveActions, setRcaPreventiveActions] = useState("");
  const [assigneeState, setAssigneeState] = useState("");
  const [teamAssigneeState, setTeamAssigneeState] = useState("");
  const [timelineFilterActor, setTimelineFilterActor] = useState<{
    userId?: string | null;
    name: string;
  } | null>(null);

  const invalidateIncidentCaches = useCallback(
    (targetId?: string | null) => {
      const idToInvalidate = targetId ?? resolvedId;
      void queryClient.invalidateQueries({
        queryKey: ["incidents-list", organizationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["incidents-stats", organizationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["org-nav-summary", organizationId],
      });
      if (idToInvalidate) {
        void queryClient.invalidateQueries({
          queryKey: ["incident-detail", organizationId, idToInvalidate],
        });
        void queryClient.invalidateQueries({
          queryKey: ["incident-timeline", organizationId, idToInvalidate],
        });
        void queryClient.invalidateQueries({
          queryKey: ["incident-alerts", organizationId, idToInvalidate],
        });
      }
    },
    [organizationId, queryClient, resolvedId],
  );

  const {
    data: incidentDetail,
    isLoading: isLoadingIncident,
    isError: isIncidentError,
    error: incidentError,
    refetch: refetchIncident,
  } = useQuery<Incident | null>({
    queryKey: ["incident-detail", organizationId, resolvedId],
    queryFn: async () => {
      if (!resolvedId) return null;
      const response = await api.get(`incidents/${resolvedId}/`);
      return (response.data?.data || null) as Incident | null;
    },
    enabled: Boolean(resolvedId),
    refetchInterval: autoRefresh.refetchInterval,
  });

  const incident: Incident | null =
    incidentDetail && incidentDetail.id === resolvedId
      ? incidentDetail
      : initialIncident && initialIncident.id === resolvedId
        ? initialIncident
        : null;

  const { data: timelineEvents = [], isLoading: isLoadingTimeline } = useQuery<
    IncidentTimelineEvent[]
  >({
    queryKey: ["incident-timeline", organizationId, resolvedId],
    queryFn: async () => {
      if (!resolvedId) return [];
      const response = await api.get(`incidents/${resolvedId}/timeline/`);
      return (response.data?.data || []) as IncidentTimelineEvent[];
    },
    enabled: Boolean(resolvedId),
    refetchInterval: autoRefresh.refetchInterval,
  });

  const { data: linkedAlerts = [], isLoading: isLoadingAlerts } = useQuery<
    IncidentAlert[]
  >({
    queryKey: ["incident-alerts", organizationId, resolvedId],
    queryFn: async () => {
      if (!resolvedId) return [];
      const response = await api.get(`incidents/${resolvedId}/alerts/`);
      return (response.data?.data || []) as IncidentAlert[];
    },
    enabled: Boolean(resolvedId),
    refetchInterval: autoRefresh.refetchInterval,
  });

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

  useEffect(() => {
    setTimelineFilterActor(null);
    setNoteInput("");
  }, [resolvedId]);

  useEffect(() => {
    if (!incident) return;
    setRcaRootCause(incident.root_cause || "");
    setRcaResolutionSummary(incident.resolution_summary || "");
    setRcaPreventiveActions(incident.preventive_actions || "");
    setAssigneeState(incident.assigned_to || "");
    setTeamAssigneeState(incident.assigned_team || "");
  }, [incident]);

  const applyIncidentUpdate = useCallback(
    (updated: Incident) => {
      queryClient.setQueryData(
        ["incident-detail", organizationId, updated.id],
        updated,
      );
      invalidateIncidentCaches(updated.id);
      onUpdated?.(updated);
    },
    [invalidateIncidentCaches, onUpdated, organizationId, queryClient],
  );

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
    onSuccess: (updated) => {
      if (updated) {
        applyIncidentUpdate(updated);
      } else {
        invalidateIncidentCaches();
      }
    },
  });

  const acknowledgeMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post(`incidents/${id}/acknowledge/`);
      return response.data?.data as Incident;
    },
    onSuccess: (updated) => {
      if (updated) {
        applyIncidentUpdate(updated);
      } else {
        invalidateIncidentCaches();
      }
    },
  });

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
        await api.post(`incidents/${id}/timeline/`, { note });
      }
    },
    onSuccess: () => {
      setNoteInput("");
      invalidateIncidentCaches();
    },
  });

  const uploadAttachmentMutation = useMutation({
    mutationFn: async ({
      id,
      file,
      scope = "rca",
      caption = "",
    }: {
      id: string;
      file: File;
      scope?: "rca" | "timeline";
      caption?: string;
    }) => {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("scope", scope);
      if (caption.trim()) {
        formData.append("caption", caption.trim());
      }
      const response = await api.post(`incidents/${id}/attachments/`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      return response.data?.data;
    },
    onSuccess: () => {
      invalidateIncidentCaches();
    },
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: async ({
      id,
      attachmentId,
    }: {
      id: string;
      attachmentId: string;
    }) => {
      await api.delete(`incidents/${id}/attachments/${attachmentId}/`);
    },
    onSuccess: () => {
      invalidateIncidentCaches();
    },
  });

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
      if (updated) {
        applyIncidentUpdate(updated);
      } else {
        invalidateIncidentCaches();
      }
    },
  });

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
      if (updated) {
        applyIncidentUpdate(updated);
      } else {
        invalidateIncidentCaches();
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`incidents/${id}/`);
    },
    onSuccess: () => {
      invalidateIncidentCaches();
      onDeleted?.();
    },
  });

  const handleStatusChange = (
    newStatus: IncidentStatus,
    resolutionSummary?: string,
  ) => {
    if (!incident) return;
    const trimmedSummary = resolutionSummary?.trim();
    updateMutation.mutate({
      id: incident.id,
      data: {
        status: newStatus,
        ...(trimmedSummary ? { resolution_summary: trimmedSummary } : {}),
      },
    });
  };

  const handleAcknowledge = () => {
    if (!incident) return;
    acknowledgeMutation.mutate(incident.id);
  };

  const handleAddNote = (e: React.FormEvent, images?: File[]) => {
    e.preventDefault();
    const hasImages = Boolean(images && images.length > 0);
    if (!incident || (!noteInput.trim() && !hasImages)) return;
    addNoteMutation.mutate({ id: incident.id, note: noteInput.trim(), images });
  };

  const handleUploadRcaAttachment = async (file: File, caption?: string) => {
    if (!incident) return;
    await uploadAttachmentMutation.mutateAsync({
      id: incident.id,
      file,
      scope: "rca",
      caption: caption || "",
    });
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!incident) return;
    await deleteAttachmentMutation.mutateAsync({
      id: incident.id,
      attachmentId,
    });
  };

  const handleSaveRca = (e: React.FormEvent) => {
    e.preventDefault();
    if (!incident) return;
    rcaMutation.mutate({
      id: incident.id,
      data: {
        root_cause: rcaRootCause.trim(),
        resolution_summary: rcaResolutionSummary.trim(),
        preventive_actions: rcaPreventiveActions.trim(),
      },
    });
  };

  const handleSaveAssignee = () => {
    if (!incident) return;
    assignMutation.mutate({
      id: incident.id,
      assigned_to: assigneeState || null,
      assigned_team: teamAssigneeState || null,
    });
  };

  const handleQuickTeamChange = async (teamId: string) => {
    if (!incident) return;
    setTeamAssigneeState(teamId);
    await assignMutation.mutateAsync({
      id: incident.id,
      assigned_team: teamId || null,
      teamOnly: true,
    });
  };

  const handleEditSubmit = async (data: CreateIncidentData) => {
    if (!incident) return;
    await updateMutation.mutateAsync({ id: incident.id, data });
  };

  const handleDelete = () => {
    if (!incident) return;
    deleteMutation.mutate(incident.id);
  };

  const currentStepIndex = incident
    ? LIFECYCLE_STEPS.findIndex((s) => s.status === incident.status)
    : 0;

  return {
    incident,
    isLoadingIncident: isLoadingIncident && !incident,
    isIncidentError,
    incidentError,
    refetchIncident,
    currentStepIndex,
    timelineEvents,
    isLoadingTimeline,
    linkedAlerts,
    isLoadingAlerts,
    teams,
    hasNotificationChannels,
    noteInput,
    setNoteInput,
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
    timelineFilterActor,
    setTimelineFilterActor,
    applyIncidentUpdate,
    handleStatusChange,
    handleAcknowledge,
    handleAddNote,
    handleUploadRcaAttachment,
    handleDeleteAttachment,
    handleSaveRca,
    handleSaveAssignee,
    handleQuickTeamChange,
    handleEditSubmit,
    handleDelete,
    isUpdatingStatus: updateMutation.isPending,
    isAcknowledging: acknowledgeMutation.isPending,
    isAddingNote: addNoteMutation.isPending,
    isUploadingAttachment: uploadAttachmentMutation.isPending,
    deletingAttachmentId: deleteAttachmentMutation.isPending
      ? deleteAttachmentMutation.variables?.attachmentId ?? null
      : null,
    isSavingRca: rcaMutation.isPending,
    isSavingAssignee: assignMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
}
