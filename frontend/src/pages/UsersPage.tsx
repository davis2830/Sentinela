import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../services/api";
import { apiFailure } from "../services/errors";
import { useAuthStore } from "../store/authStore";
import { useMemberDirectory } from "../hooks/useMemberDirectory";
import { usePersistentDensity, usePersistentViewMode } from "../hooks/usePersistentViewMode";
import AdminButton from "../components/common/AdminButton";
import ConfirmDelete from "../components/common/ConfirmDelete";
import EmptyState from "../components/common/EmptyState";
import NOCPageHeader from "../components/common/noc/NOCPageHeader";
import NOCBulkActionBar from "../components/common/noc/NOCBulkActionBar";
import {
  DirectoryPagination,
  ModuleListSkeleton,
  ModuleToolbar,
  type ToolbarStatusChip,
} from "../components/common/module";
import RolesPermissions from "../components/users/RolesPermissions";
import TeamDetailDrawer from "../components/users/TeamDetailDrawer";
import TeamFormModal from "../components/users/TeamFormModal";
import TeamsView from "../components/users/TeamsView";
import UserCard from "../components/users/UserCard";
import UserDetailDrawer from "../components/users/UserDetailDrawer";
import UserFormModal from "../components/users/UserFormModal";
import UserTableView from "../components/users/UserTableView";
import type {
  CreateDirectUserPayload,
  CreateTeamPayload,
  InviteMemberPayload,
  Team,
  TeamMember,
  UpdateTeamPayload,
  UpdateUserPayload,
} from "../types/users";
import {
  Layers,
  Power,
  Send,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";

export default function UsersPage() {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuthStore();
  const canManage = Boolean(currentUser?.is_staff || currentUser?.is_superuser);

  const [activeSection, setActiveSection] = useState<"members" | "teams" | "roles">("members");
  const [viewMode, setViewMode] = usePersistentViewMode("users", "table");
  const [density, setDensity] = usePersistentDensity("users", "compact");

  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [teamFilter, setTeamFilter] = useState("all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
    setSelectedIds([]);
  }, [searchTerm, roleFilter, statusFilter, teamFilter]);

  useEffect(() => {
    setSelectedIds([]);
  }, [page]);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedMemberForDrawer, setSelectedMemberForDrawer] = useState<TeamMember | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [selectedTeamForDrawer, setSelectedTeamForDrawer] = useState<Team | null>(null);
  const [isTeamDrawerOpen, setIsTeamDrawerOpen] = useState(false);

  const [userModal, setUserModal] = useState<{
    isOpen: boolean;
    mode: "invite" | "direct" | "edit";
    member: TeamMember | null;
  }>({ isOpen: false, mode: "invite", member: null });

  const [teamModal, setTeamModal] = useState<{ isOpen: boolean; team: Team | null }>({
    isOpen: false,
    team: null,
  });

  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    type: "member" | "team";
    targetId: string;
    targetName: string;
    isInvitation?: boolean;
  }>({ isOpen: false, type: "member", targetId: "", targetName: "" });

  const [resendingId, setResendingId] = useState<string | null>(null);
  const [isExportingCSV, setIsExportingCSV] = useState(false);

  const {
    data: directory,
    isLoading: isLoadingMembers,
    isFetching: isFetchingMembers,
    isError: isErrorMembers,
  } = useMemberDirectory({
    page,
    search: searchTerm,
    role: roleFilter,
    status: statusFilter,
    team: teamFilter,
  });
  const members = directory?.data || [];

  const { data: teams = [], isLoading: isLoadingTeams } = useQuery<Team[]>({
    queryKey: ["teams-list", currentUser?.organization?.id],
    queryFn: async () => {
      const response = await api.get("users/teams/");
      return (response.data?.data || []) as Team[];
    },
  });

  const inviteMutation = useMutation({
    mutationFn: async (payload: InviteMemberPayload) => {
      await api.post("organizations/members/", payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org-members-unified"] });
      queryClient.invalidateQueries({ queryKey: ["teams-list"] });
      setUserModal({ isOpen: false, mode: "invite", member: null });
    },
    onError: (_caughtError: unknown) => {
      const err = apiFailure(_caughtError);
      alert(err.response?.data?.message || err.response?.data?.detail || "Error al enviar invitación.");
    },
  });

  const createDirectMutation = useMutation({
    mutationFn: async (payload: CreateDirectUserPayload) => {
      await api.post("users/", payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org-members-unified"] });
      queryClient.invalidateQueries({ queryKey: ["teams-list"] });
      setUserModal({ isOpen: false, mode: "direct", member: null });
    },
    onError: (_caughtError: unknown) => {
      const err = apiFailure(_caughtError);
      alert(err.response?.data?.message || err.response?.data?.detail || "Error al crear usuario.");
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: UpdateUserPayload }) => {
      await api.patch(`users/${id}/`, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org-members-unified"] });
      queryClient.invalidateQueries({ queryKey: ["teams-list"] });
      setUserModal({ isOpen: false, mode: "edit", member: null });
    },
    onError: (_caughtError: unknown) => {
      const err = apiFailure(_caughtError);
      alert(err.response?.data?.message || err.response?.data?.detail || "Error al actualizar usuario.");
    },
  });

  const deleteMemberMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`organizations/members/${id}/`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org-members-unified"] });
      queryClient.invalidateQueries({ queryKey: ["teams-list"] });
      setDeleteConfirm({ isOpen: false, type: "member", targetId: "", targetName: "" });
      setSelectedIds((prev) => prev.filter((id) => id !== deleteConfirm.targetId));
    },
    onError: (_caughtError: unknown) => {
      const err = apiFailure(_caughtError);
      alert(
        err.response?.data?.message ||
          err.response?.data?.detail ||
          "Error al eliminar usuario o revocar invitación."
      );
    },
  });

  const resendInviteMutation = useMutation({
    mutationFn: async (memberId: string) => {
      setResendingId(memberId);
      const response = await api.post(`organizations/members/${memberId}/resend/`);
      return response.data;
    },
    onSuccess: (data) => {
      setResendingId(null);
      alert(data?.message || "Invitación reenviada correctamente con nuevo enlace.");
    },
    onError: (_caughtError: unknown) => {
      const err = apiFailure(_caughtError);
      setResendingId(null);
      alert(err.response?.data?.message || err.response?.data?.detail || "Error al reenviar invitación.");
    },
  });

  const bulkActionMutation = useMutation({
    mutationFn: async ({
      action,
      ids,
    }: {
      action: "activate" | "deactivate" | "delete";
      ids: string[];
    }) => {
      const response = await api.post("organizations/members/bulk-action/", {
        action,
        member_ids: ids,
      });
      return response.data;
    },
    onSuccess: () => {
      setSelectedIds([]);
      queryClient.invalidateQueries({ queryKey: ["org-members-unified"] });
      queryClient.invalidateQueries({ queryKey: ["teams-list"] });
    },
    onError: (_caughtError: unknown) => {
      const err = apiFailure(_caughtError);
      alert(err.response?.data?.message || err.response?.data?.detail || "Error al ejecutar acción en lote.");
    },
  });

  const createTeamMutation = useMutation({
    mutationFn: async (payload: CreateTeamPayload) => {
      await api.post("users/teams/", payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["teams-list"] });
      queryClient.invalidateQueries({ queryKey: ["org-members-unified"] });
      setTeamModal({ isOpen: false, team: null });
    },
    onError: (_caughtError: unknown) => {
      const err = apiFailure(_caughtError);
      alert(err.response?.data?.message || err.response?.data?.detail || "Error al crear equipo.");
    },
  });

  const updateTeamMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: UpdateTeamPayload }) => {
      await api.patch(`users/teams/${id}/`, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["teams-list"] });
      queryClient.invalidateQueries({ queryKey: ["org-members-unified"] });
      setTeamModal({ isOpen: false, team: null });
    },
    onError: (_caughtError: unknown) => {
      const err = apiFailure(_caughtError);
      alert(err.response?.data?.message || err.response?.data?.detail || "Error al actualizar equipo.");
    },
  });

  const deleteTeamMutation = useMutation({
    mutationFn: async (teamId: string) => {
      await api.delete(`users/teams/${teamId}/`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["teams-list"] });
      queryClient.invalidateQueries({ queryKey: ["org-members-unified"] });
      setDeleteConfirm({ isOpen: false, type: "team", targetId: "", targetName: "" });
      if (selectedTeamForDrawer?.id === deleteConfirm.targetId) {
        setIsTeamDrawerOpen(false);
        setSelectedTeamForDrawer(null);
      }
    },
    onError: (_caughtError: unknown) => {
      const err = apiFailure(_caughtError);
      alert(err.response?.data?.message || err.response?.data?.detail || "Error al eliminar equipo.");
    },
  });

  const seedTeamsMutation = useMutation({
    mutationFn: async () => {
      const response = await api.post("users/teams/seed-defaults/");
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["teams-list"] });
      queryClient.invalidateQueries({ queryKey: ["org-members-unified"] });
      if (data?.message) {
        alert(data.message);
      }
    },
    onError: (_caughtError: unknown) => {
      const err = apiFailure(_caughtError);
      alert(
        err.response?.data?.message ||
          err.response?.data?.detail ||
          "Error al aprovisionar cuadrillas sugeridas."
      );
    },
  });

  const totalMembers = directory?.meta?.total ?? members.length;
  const activeMembers =
    directory?.meta?.counts?.active ?? members.filter((m) => m.status_code === "active").length;
  const pendingMembers =
    directory?.meta?.counts?.pending ?? members.filter((m) => m.status_code === "pending").length;
  const revokedMembers =
    directory?.meta?.counts?.revoked ?? members.filter((m) => m.status_code === "revoked").length;
  const totalTeams = teams.length;
  const assignedTeamMembers = teams.reduce((acc, t) => acc + (t.member_count || 0), 0);

  const filteredMembers = members;

  const handleToggleSelect = (m: TeamMember) => {
    if (m.id === currentUser?.id) return;
    setSelectedIds((prev) =>
      prev.includes(m.id) ? prev.filter((id) => id !== m.id) : [...prev, m.id]
    );
  };

  const handleSelectAllToggle = () => {
    const selectable = filteredMembers.filter((m) => m.id !== currentUser?.id);
    if (selectable.length > 0 && selectable.every((m) => selectedIds.includes(m.id))) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectable.map((m) => m.id));
    }
  };

  const handleBulkAction = (action: "activate" | "deactivate" | "delete") => {
    if (selectedIds.length === 0) return;
    const actionText =
      action === "activate"
        ? "activar"
        : action === "deactivate"
        ? "suspender / desactivar"
        : "eliminar o revocar";
    if (
      confirm(
        `¿Estás seguro de que deseas ${actionText} los ${selectedIds.length} integrantes seleccionados?`
      )
    ) {
      bulkActionMutation.mutate({ action, ids: selectedIds });
    }
  };

  const handleExportCSV = async () => {
    if (isExportingCSV) return;
    setIsExportingCSV(true);
    try {
      const response = await api.get("organizations/members/export-csv/", {
        responseType: "blob",
      });
      const blob = new Blob([response.data], { type: "text/csv;charset=utf-8;" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        `sentinel_usuarios_equipos_${new Date().toISOString().slice(0, 10)}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch {
      alert("Error al exportar inventario de usuarios y equipos a formato CSV.");
    } finally {
      setIsExportingCSV(false);
    }
  };

  const handleToggleActive = (m: TeamMember) => {
    if (currentUser?.email === m.email) {
      alert("No puedes desactivar tu propia cuenta actual.");
      return;
    }
    if (m.is_invitation) {
      alert("Esta es una invitación pendiente. Puedes revocarla o reenviarla por correo.");
      return;
    }
    updateMutation.mutate({
      id: m.id,
      payload: { is_active: !m.is_active },
    });
  };

  const handleDeleteMember = (m: TeamMember) => {
    if (currentUser?.email === m.email) {
      alert("No puedes eliminar tu propio usuario de la organización.");
      return;
    }
    setDeleteConfirm({
      isOpen: true,
      type: "member",
      targetId: m.id,
      targetName: m.email,
      isInvitation: m.is_invitation,
    });
  };

  const handleDeleteTeam = (t: Team) => {
    setDeleteConfirm({
      isOpen: true,
      type: "team",
      targetId: t.id,
      targetName: t.name,
    });
  };

  const handleSelectMemberForDrawer = (m: TeamMember) => {
    setSelectedMemberForDrawer(m);
    setIsDrawerOpen(true);
  };

  const handleDrawerUpdateMember = async (memberId: string, payload: UpdateUserPayload) => {
    await updateMutation.mutateAsync({ id: memberId, payload });
    setSelectedMemberForDrawer((prev) => (prev ? { ...prev, ...payload } : null));
  };

  const handleDrawerUpdateTeam = async (teamId: string, payload: UpdateTeamPayload) => {
    await updateTeamMutation.mutateAsync({ id: teamId, payload });
  };

  const statusChips: ToolbarStatusChip[] = [
    { key: "all", label: "Todos", count: totalMembers, tone: "neutral" },
    { key: "active", label: "Activos", count: activeMembers, tone: "success" },
    { key: "pending", label: "Pendientes", count: pendingMembers, tone: "warning" },
    { key: "revoked", label: "Inactivos", count: revokedMembers, tone: "danger" },
  ];

  const activeFiltersCount =
    (roleFilter !== "all" ? 1 : 0) + (teamFilter !== "all" ? 1 : 0);

  const handleResetFilters = () => {
    setSearchTerm("");
    setRoleFilter("all");
    setStatusFilter("all");
    setTeamFilter("all");
  };

  const memberDrawerIndex = selectedMemberForDrawer
    ? filteredMembers.findIndex((m) => m.id === selectedMemberForDrawer.id)
    : -1;

  const teamDrawerIndex = selectedTeamForDrawer
    ? teams.findIndex((t) => t.id === selectedTeamForDrawer.id)
    : -1;

  return (
    <div className="compact-workspace space-y-5 font-sans pb-12 animate-in fade-in duration-300">
      <NOCPageHeader
        queryKeys={["org-members-unified", "teams-list"]}
        title="Usuarios y equipos"
        description="Administración de operadores, cuadrillas de trabajo, invitaciones y permisos RBAC."
        icon={<Users size={22} />}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <AdminButton
              type="button"
              onClick={() => setTeamModal({ isOpen: true, team: null })}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-input bg-surface px-3.5 py-2 text-xs font-medium text-fg hover:border-accent transition-colors cursor-pointer"
            >
              <Layers size={14} />
              <span>Nuevo equipo</span>
            </AdminButton>

            <AdminButton
              type="button"
              onClick={() => setUserModal({ isOpen: true, mode: "direct", member: null })}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-input bg-surface px-3.5 py-2 text-xs font-medium text-fg hover:border-accent transition-colors cursor-pointer"
            >
              <UserPlus size={14} />
              <span>Crear usuario</span>
            </AdminButton>

            <AdminButton
              type="button"
              onClick={() => setUserModal({ isOpen: true, mode: "invite", member: null })}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent/90 transition-colors cursor-pointer"
            >
              <Send size={14} />
              <span>Invitar por correo</span>
            </AdminButton>
          </div>
        }
      />

      {/* Compact KPI Strip (~64px) */}
      <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border">
        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Integrantes</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold text-fg tabular-nums">{totalMembers}</span>
            <span className="text-xs text-muted">{activeMembers} activos</span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Cuentas activas</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold text-ok tabular-nums">{activeMembers}</span>
            <span className="text-xs text-muted">
              {revokedMembers > 0 ? `${revokedMembers} inactivos` : "Sin suspendidos"}
            </span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Invitaciones pendientes</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span
              className={`text-lg font-semibold tabular-nums ${
                pendingMembers > 0 ? "text-warn" : "text-fg"
              }`}
            >
              {pendingMembers}
            </span>
            <span className="text-xs text-muted">
              {pendingMembers > 0 ? "Por confirmar" : "Al día"}
            </span>
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Equipos de trabajo</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold text-fg tabular-nums">{totalTeams}</span>
            <span className="text-xs text-muted">{assignedTeamMembers} asignaciones</span>
          </div>
        </div>
      </div>

      {/* Pure Underline Section Tabs */}
      <div
        role="tablist"
        aria-label="Secciones de usuarios y equipos"
        className="w-full max-w-[1400px] mx-auto flex items-center gap-1 border-b border-border overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === "members"}
          onClick={() => setActiveSection("members")}
          className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
            activeSection === "members"
              ? "border-accent text-fg font-semibold"
              : "border-transparent text-muted hover:text-fg font-medium"
          }`}
        >
          <Users size={14} />
          <span>Integrantes</span>
          <span className="font-mono text-[11px] text-muted tabular-nums">({totalMembers})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSection === "teams"}
          onClick={() => setActiveSection("teams")}
          className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
            activeSection === "teams"
              ? "border-accent text-fg font-semibold"
              : "border-transparent text-muted hover:text-fg font-medium"
          }`}
        >
          <Layers size={14} />
          <span>Equipos de trabajo</span>
          <span className="font-mono text-[11px] text-muted tabular-nums">({totalTeams})</span>
        </button>

        {canManage && (
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === "roles"}
            onClick={() => setActiveSection("roles")}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
              activeSection === "roles"
                ? "border-accent text-fg font-semibold"
                : "border-transparent text-muted hover:text-fg font-medium"
            }`}
          >
            <Shield size={14} />
            <span>Roles y permisos</span>
          </button>
        )}
      </div>

      {activeSection === "roles" ? (
        <RolesPermissions />
      ) : activeSection === "teams" ? (
        isLoadingTeams ? (
          <ModuleListSkeleton
            viewMode="grid"
            count={6}
            hasCheckbox={false}
            label="Cargando equipos de trabajo..."
          />
        ) : (
          <TeamsView
            teams={teams}
            onSelectTeam={(team) => {
              setSelectedTeamForDrawer(team);
              setIsTeamDrawerOpen(true);
            }}
            onCreateTeam={() => setTeamModal({ isOpen: true, team: null })}
            onEditTeam={(team) => setTeamModal({ isOpen: true, team })}
            onDeleteTeam={handleDeleteTeam}
            onManageMembers={(team) => setTeamModal({ isOpen: true, team })}
            onSeedDefaults={() => seedTeamsMutation.mutate()}
            isSeeding={seedTeamsMutation.isPending}
          />
        )
      ) : (
        <div className="space-y-4">
          <ModuleToolbar
            testId="users-toolbar"
            search={searchTerm}
            onSearchChange={setSearchTerm}
            searchPlaceholder="Buscar por nombre, correo o equipo..."
            searchAriaLabel="Buscar integrantes"
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            statusChips={statusChips}
            activeFiltersCount={activeFiltersCount}
            onResetFilters={handleResetFilters}
            density={density}
            onDensityChange={setDensity}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onExportCSV={handleExportCSV}
            canExport={!isExportingCSV && totalMembers > 0}
            filterContent={
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-muted">Rol</span>
                  <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    className="w-full rounded-xl bg-surface-2 border border-border-input px-3 py-1.5 text-xs text-fg focus-visible:outline-none focus-visible:border-accent"
                  >
                    <option value="all">Todos los roles</option>
                    <option value="admin">Administrador</option>
                    <option value="operator">Operador</option>
                    <option value="viewer">Visualizador</option>
                  </select>
                </label>

                {teams.length > 0 && (
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted">Equipo</span>
                    <select
                      value={teamFilter}
                      onChange={(e) => setTeamFilter(e.target.value)}
                      className="w-full rounded-xl bg-surface-2 border border-border-input px-3 py-1.5 text-xs text-fg focus-visible:outline-none focus-visible:border-accent"
                    >
                      <option value="all">Todos los equipos</option>
                      {teams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            }
          />

          <NOCBulkActionBar
            selectedCount={selectedIds.length}
            onClearSelection={() => setSelectedIds([])}
            itemLabel="integrante"
            actions={
              <>
                <AdminButton
                  type="button"
                  onClick={() => handleBulkAction("activate")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-ok/10 text-ok hover:bg-ok/20 transition-colors border border-ok/30 cursor-pointer"
                >
                  <Power size={12} /> Habilitar
                </AdminButton>
                <AdminButton
                  type="button"
                  onClick={() => handleBulkAction("deactivate")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-warn/10 text-warn hover:bg-warn/20 transition-colors border border-warn/30 cursor-pointer"
                >
                  <Power size={12} /> Suspender
                </AdminButton>
                <AdminButton
                  type="button"
                  onClick={() => handleBulkAction("delete")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-down/10 text-down hover:bg-down/20 transition-colors border border-down/30 cursor-pointer"
                >
                  <Trash2 size={12} /> Eliminar / Revocar
                </AdminButton>
              </>
            }
          />

          {isLoadingMembers ? (
            <ModuleListSkeleton
              viewMode={viewMode}
              density={density}
              count={6}
              columns={4}
              hasCheckbox
              label="Cargando directorio de usuarios y equipos..."
            />
          ) : filteredMembers.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No se encontraron integrantes"
              description={
                searchTerm || roleFilter !== "all" || statusFilter !== "all" || teamFilter !== "all"
                  ? "No hay registros que coincidan con los filtros aplicados."
                  : "Aún no hay integrantes registrados en esta organización."
              }
              actionLabel={
                searchTerm || roleFilter !== "all" || statusFilter !== "all" || teamFilter !== "all"
                  ? "Limpiar filtros"
                  : undefined
              }
              onAction={handleResetFilters}
            />
          ) : viewMode === "table" ? (
            <UserTableView
              members={filteredMembers}
              selectedIds={selectedIds}
              density={density}
              onToggleSelect={handleToggleSelect}
              onSelectAllToggle={handleSelectAllToggle}
              onSelectMember={handleSelectMemberForDrawer}
              onToggleActive={handleToggleActive}
              onEdit={(m) => setUserModal({ isOpen: true, mode: "edit", member: m })}
              onDelete={handleDeleteMember}
              onResendInvite={(m) => resendInviteMutation.mutate(m.id)}
              currentUserId={currentUser?.id}
              resendingId={resendingId}
            />
          ) : (
            <div className="w-full max-w-[1400px] mx-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredMembers.map((member) => (
                <UserCard
                  key={member.id}
                  member={member}
                  isSelected={selectedIds.includes(member.id)}
                  onToggleSelect={handleToggleSelect}
                  onSelectMember={handleSelectMemberForDrawer}
                  onToggleActive={handleToggleActive}
                  onEdit={(m) => setUserModal({ isOpen: true, mode: "edit", member: m })}
                  onDelete={handleDeleteMember}
                  onResendInvite={(m) => resendInviteMutation.mutate(m.id)}
                  currentUserId={currentUser?.id}
                  isResending={resendingId === member.id}
                />
              ))}
            </div>
          )}

          <div className="w-full max-w-[1400px] mx-auto">
            <DirectoryPagination
              directory={{
                page,
                setPage,
                meta: directory?.meta,
                isFetching: isFetchingMembers,
                isError: isErrorMembers,
              }}
            />
          </div>
        </div>
      )}

      <UserDetailDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        member={selectedMemberForDrawer}
        availableTeams={teams}
        onUpdateMember={handleDrawerUpdateMember}
        onToggleActive={handleToggleActive}
        onResendInvite={(m) => resendInviteMutation.mutate(m.id)}
        onDelete={handleDeleteMember}
        currentUserId={currentUser?.id}
        isResending={resendingId === selectedMemberForDrawer?.id}
        hasPrev={memberDrawerIndex > 0}
        hasNext={memberDrawerIndex >= 0 && memberDrawerIndex < filteredMembers.length - 1}
        onPrev={() => {
          if (memberDrawerIndex > 0) {
            setSelectedMemberForDrawer(filteredMembers[memberDrawerIndex - 1]);
          }
        }}
        onNext={() => {
          if (memberDrawerIndex >= 0 && memberDrawerIndex < filteredMembers.length - 1) {
            setSelectedMemberForDrawer(filteredMembers[memberDrawerIndex + 1]);
          }
        }}
      />

      <TeamDetailDrawer
        isOpen={isTeamDrawerOpen}
        onClose={() => setIsTeamDrawerOpen(false)}
        team={teams.find((t) => t.id === selectedTeamForDrawer?.id) || selectedTeamForDrawer}
        availableMembers={members}
        onUpdateTeam={handleDrawerUpdateTeam}
        onDeleteTeam={handleDeleteTeam}
        onEditTeam={(team) => {
          setIsTeamDrawerOpen(false);
          setTeamModal({ isOpen: true, team });
        }}
        hasPrev={teamDrawerIndex > 0}
        hasNext={teamDrawerIndex >= 0 && teamDrawerIndex < teams.length - 1}
        onPrev={() => {
          if (teamDrawerIndex > 0) setSelectedTeamForDrawer(teams[teamDrawerIndex - 1]);
        }}
        onNext={() => {
          if (teamDrawerIndex >= 0 && teamDrawerIndex < teams.length - 1) {
            setSelectedTeamForDrawer(teams[teamDrawerIndex + 1]);
          }
        }}
      />

      <UserFormModal
        isOpen={userModal.isOpen}
        onClose={() => setUserModal({ isOpen: false, mode: "invite", member: null })}
        mode={userModal.mode}
        editingMember={userModal.member}
        availableTeams={teams}
        onSubmitInvite={async (payload) => {
          await inviteMutation.mutateAsync(payload);
        }}
        onSubmitDirect={async (payload) => {
          await createDirectMutation.mutateAsync(payload);
        }}
        onSubmitEdit={async (id, payload) => {
          await updateMutation.mutateAsync({ id, payload });
        }}
        isLoading={
          inviteMutation.isPending ||
          createDirectMutation.isPending ||
          updateMutation.isPending
        }
      />

      <TeamFormModal
        isOpen={teamModal.isOpen}
        onClose={() => setTeamModal({ isOpen: false, team: null })}
        team={teamModal.team}
        availableMembers={members}
        onSubmit={async (data) => {
          if (teamModal.team) {
            await updateTeamMutation.mutateAsync({
              id: teamModal.team.id,
              payload: data,
            });
          } else {
            await createTeamMutation.mutateAsync(data);
          }
        }}
        isLoading={createTeamMutation.isPending || updateTeamMutation.isPending}
      />

      <ConfirmDelete
        isOpen={deleteConfirm.isOpen}
        title={
          deleteConfirm.type === "team"
            ? "Eliminar equipo de trabajo"
            : deleteConfirm.isInvitation
            ? "Revocar invitación"
            : "Eliminar usuario"
        }
        itemName={deleteConfirm.targetName}
        isDeleting={
          deleteConfirm.type === "team"
            ? deleteTeamMutation.isPending
            : deleteMemberMutation.isPending
        }
        onConfirm={() => {
          if (deleteConfirm.type === "team") {
            deleteTeamMutation.mutate(deleteConfirm.targetId);
          } else {
            deleteMemberMutation.mutate(deleteConfirm.targetId);
          }
        }}
        onClose={() =>
          setDeleteConfirm({ isOpen: false, type: "member", targetId: "", targetName: "" })
        }
      />
    </div>
  );
}
