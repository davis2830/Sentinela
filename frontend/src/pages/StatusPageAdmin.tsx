import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStatusPageAdminWorkspace } from './workspaces/useStatusPageAdminWorkspace';
import AdminButton from '../components/common/AdminButton';
import { createPortal } from 'react-dom';
import type {
  ScheduledMaintenanceItem,
  MaintenanceStatus,
  ComponentSettingItem,
  AnnouncementType,
} from '../types/status_page';
import ConfirmDelete from '../components/common/ConfirmDelete';
import ComponentPickerModal from '../components/status_page/ComponentPickerModal';
import CreateStatusPageModal from '../components/status_page/CreateStatusPageModal';
import StatusPageDirectoryModal from '../components/status_page/StatusPageDirectoryModal';
import MaintenanceTableView from '../components/status_page/MaintenanceTableView';
import MaintenanceUpdateModal from '../components/status_page/MaintenanceUpdateModal';
import {
  ModuleListSkeleton,
  formatExactDate,
  formatUserDateTime,
} from '../components/common/module';
import {
  NOCPageHeader,
  NOCBulkActionBar,
} from '../components/common/noc';
import {
  Save,
  Plus,
  Loader2,
  Calendar,
  ExternalLink,
  Trash2,
  X,
  Check,
  Activity,
  Mail,
  Building,
  Radio,
  Layers,
  Users,
  Download,
  Info,
  Sliders,
  Wrench,
} from 'lucide-react';

export default function StatusPageAdmin() {
 const [confirmBulkMaintDelete, setConfirmBulkMaintDelete] = useState(false);
 const {autoRefresh, activeTab, setActiveTab, companyName, setCompanyName, slug, setSlug, description, setDescription, logoUrl, setLogoUrl, websiteUrl, setWebsiteUrl, supportEmail, setSupportEmail, isPublic, setIsPublic, showUptimePct, setShowUptimePct, showLatency24h, setShowLatency24h, customAnnouncement, setCustomAnnouncement, announcementType, setAnnouncementType, announcementActive, setAnnouncementActive, showComponentPicker, setShowComponentPicker, showMaintModal, setShowMaintModal, editingMaint, maintTitle, setMaintTitle, maintDesc, setMaintDesc, maintStart, setMaintStart, maintEnd, setMaintEnd, initialUpdate, setInitialUpdate, selectedMaintIds, setSelectedMaintIds, bulkProcessing, updatingMaint, setUpdatingMaint, pages, isLoadingPages, isPagesError, activePageId, showCreatePageModal, setShowCreatePageModal, showDirectoryModal, setShowDirectoryModal, pageToDelete, setPageToDelete, handleSelectPage, activePage, deleteTarget, setDeleteTarget, subscriberToDelete, setSubscriberToDelete, config, stats, availableTargets, maintenances, subscribers, saveConfigMutation, createPageMutation, setDefaultPageMutation, deletePageMutation, saveMaintMutation, deleteMaintMutation, postUpdateMutation, deleteSubscriberMutation, handleSaveBranding, handleSaveAnnouncement, handleSaveComponentSettings, handleOpenCreateMaint, handleOpenEditMaint, handleSaveMaint, handleToggleSelectMaint, handleSelectAllMaint, handleBulkMaintAction, handleExportSubscribersCSV, publicUrl} = useStatusPageAdminWorkspace();



  return (
    <div className="compact-workspace space-y-6 animate-in fade-in duration-300 font-sans">
      {/* 1. TOP HEADER (Standard NOC Header) */}
      <NOCPageHeader autoRefresh={{enabled:autoRefresh.enabled,countdown:autoRefresh.countdown,onToggle:autoRefresh.toggle}} queryKeys={["status-page-pages","status-page-stats","status-page-maintenances","status-page-subscribers"]}
        title="Página de estado"
        badgeText="ESTADO PÚBLICO"
        description="Portales de transparencia multi-empresa, publicación de componentes, mantenimientos y suscriptores."
        icon={<Activity size={26} />}
        actions={
          <div className="flex items-center gap-2">

            <button
              type="button"
              onClick={() => setShowDirectoryModal(true)}
              className="flex items-center gap-1.5 bg-bg-card border border-border-base text-text-main hover:border-accent-green font-semibold px-3.5 py-2 rounded-full text-xs transition-all shadow-xs cursor-pointer"
            >
              <Layers size={14} className="text-accent-blue" />
              Directorio ({pages.length})
            </button>
            <AdminButton capability="status_page.create"
              type="button"
              onClick={() => setShowCreatePageModal(true)}
              className="flex items-center gap-1.5 bg-accent-green text-accent-fg font-semibold px-4 py-2 rounded-full text-xs hover:bg-accent-green/90 transition-all shadow-xs cursor-pointer"
            >
              <Plus size={14} />
              Nueva Status Page
            </AdminButton>
            {activePage && <a
              href={publicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 bg-accent-green/10 border border-accent-green/30 text-accent-green hover:bg-accent-green hover:text-accent-fg font-semibold px-4 py-2 rounded-full text-xs transition-all shadow-xs cursor-pointer"
            >
              <ExternalLink size={14} />
              Ver en Vivo
            </a>}
          </div>
        }
      />

      {isLoadingPages && pages.length === 0 ? (
        <div className="space-y-4 animate-pulse" role="status" aria-label="Cargando páginas de estado...">
          <div className="bg-surface border border-border rounded-2xl p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-surface-2 shrink-0" />
              <div className="space-y-2">
                <div className="h-4 w-44 rounded bg-surface-2" />
                <div className="h-3 w-64 rounded bg-surface-2/70" />
              </div>
            </div>
            <div className="h-8 w-28 rounded-full bg-surface-2" />
          </div>
          <ModuleListSkeleton
            viewMode="table"
            density="compact"
            count={4}
            columns={3}
            hasCheckbox={false}
            label="Cargando páginas de estado..."
          />
          <span className="sr-only">Cargando páginas de estado...</span>
        </div>
      ) : null}

      {!isLoadingPages && !isPagesError && pages.length === 0 && (
        <p role="status" className="rounded-xl border border-border-base bg-bg-card p-4 text-sm text-text-main">
          No hay páginas configuradas. Un administrador puede crear una con «Nueva Status Page» y elegir qué servicios publicar. Nada se publica automáticamente.
        </p>
      )}

      {/* 2. ACTIVE STATUS PAGE SELECTOR BAR */}
      <div className="bg-bg-card border border-border-base/80 rounded-2xl p-4 shadow-sm font-sans flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-bg-dark border border-border-base flex items-center justify-center text-accent-green shrink-0 overflow-hidden">
            {activePage?.logo_url ? (
              <img
                src={activePage.logo_url}
                alt={activePage.company_name}
                className="w-full h-full object-contain p-1"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            ) : (
              <Building size={20} />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-text-dim font-mono uppercase tracking-wider">
                Portal Activo:
              </span>
              <h2 className="text-sm font-bold text-text-main">
                {activePage?.company_name || companyName || (isLoadingPages ? 'Cargando...' : 'Sin páginas configuradas')}
              </h2>
              {activePage?.is_default && (
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-warn/10 text-warn border border-warn/20">
                  Principal
                </span>
              )}
              {activePage?.is_public ? (
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-ok/10 text-ok border border-ok/20">
                  Pública
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-nodata/10 text-text-muted border border-border-base">
                  Privada
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 mt-1 text-xs">
              <a
                href={publicUrl}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-accent-green hover:underline flex items-center gap-1"
              >
                /status/{activePage?.slug || slug}
                <ExternalLink size={11} />
              </a>
              <span className="text-text-dim text-xs">
                {activePage?.published_components_count ?? 0} componentes publicados
              </span>
            </div>
          </div>
        </div>

        {/* Switcher selector */}
        <div className="flex items-center gap-2 shrink-0">
          <label className="text-xs text-text-muted font-medium shrink-0">Cambiar Empresa:</label>
          <select
            value={activePageId}
            onChange={(e) => handleSelectPage(e.target.value)}
            className="bg-bg-dark border border-border-base rounded-xl px-3 py-2 text-xs text-text-main focus:outline-none focus:border-accent-green cursor-pointer w-full sm:w-auto min-w-0"
          >
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.company_name} {p.is_default ? '(Principal)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 3. NAVIGATION TABS (Underline pattern aligned with 360 & Incidents) */}
      <div
        role="tablist"
        className="flex items-center gap-1 border-b border-border overflow-x-auto text-xs font-sans"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "branding"}
          onClick={() => setActiveTab("branding")}
          className={`flex items-center gap-2 px-3.5 py-2.5 border-0 border-b-2 bg-transparent font-medium whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === "branding"
              ? "border-accent text-accent font-semibold"
              : "border-transparent text-muted hover:text-fg"
          }`}
        >
          <Building size={14} />
          Marca & Configuración
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "components"}
          onClick={() => setActiveTab("components")}
          className={`flex items-center gap-2 px-3.5 py-2.5 border-0 border-b-2 bg-transparent font-medium whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === "components"
              ? "border-accent text-accent font-semibold"
              : "border-transparent text-muted hover:text-fg"
          }`}
        >
          <Layers size={14} />
          Componentes Públicos ({stats?.published_components || 0})
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "maintenances"}
          onClick={() => setActiveTab("maintenances")}
          className={`flex items-center gap-2 px-3.5 py-2.5 border-0 border-b-2 bg-transparent font-medium whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === "maintenances"
              ? "border-accent text-accent font-semibold"
              : "border-transparent text-muted hover:text-fg"
          }`}
        >
          <Calendar size={14} />
          Mantenimientos ({maintenances.length})
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "broadcast"}
          onClick={() => setActiveTab("broadcast")}
          className={`flex items-center gap-2 px-3.5 py-2.5 border-0 border-b-2 bg-transparent font-medium whitespace-nowrap transition-colors cursor-pointer ${
            activeTab === "broadcast"
              ? "border-accent text-accent font-semibold"
              : "border-transparent text-muted hover:text-fg"
          }`}
        >
          <Radio size={14} />
          Anuncio Broadcast & Suscriptores ({subscribers.length})
        </button>
      </div>

      {/* 4. TAB CONTENTS */}

      {/* Tab 1: Branding & General Configuration */}
      {activeTab === 'branding' && (
        <div className="bg-bg-card border border-border-base/70 rounded-3xl p-6 shadow-sm w-full font-sans space-y-6">
          <div className="border-b border-border-base/60 pb-3">
            <h3 className="text-base font-bold text-text-main flex items-center gap-2">
              <Building size={18} className="text-accent-green" />
              Identidad de Marca & Enlaces Corporativos
            </h3>
            <p className="text-xs text-text-muted mt-0.5">
              Personaliza el nombre, logo, slug público y visibilidad de tu portal de transparencia.
            </p>
          </div>

          <form onSubmit={handleSaveBranding} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">
                  Nombre de la Empresa o Portal <span className="text-accent-red">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="ej. Mi Empresa en Línea"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-xs text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">
                  Slug / URL Pública <span className="text-accent-red">*</span>
                </label>
                <div className="flex items-center gap-2 bg-bg-dark border border-border-base rounded-xl px-3.5 py-2">
                  <span className="text-text-dim font-mono text-xs">/status/</span>
                  <input
                    type="text"
                    required
                    placeholder="mi-empresa"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    className="w-full bg-transparent text-xs font-mono text-accent-green focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-text-muted mb-1.5">
                Descripción & Propósito del Portal
              </label>
              <textarea
                rows={2}
                placeholder="Descripción visible en el encabezado para clientes y usuarios..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-xs text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green resize-none"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">
                  URL del Logo (Opcional)
                </label>
                <input
                  type="text"
                  placeholder="https://empresa.com/logo.png"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-xs font-mono text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">
                  Sitio Web Principal (Website URL)
                </label>
                <input
                  type="url"
                  placeholder="https://empresa.com"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-xs font-mono text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">
                  Email de Soporte Técnico
                </label>
                <input
                  type="email"
                  placeholder="soporte@empresa.com"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-xs font-mono text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green"
                />
              </div>
            </div>

            {/* Toggles */}
            <div className="pt-3 border-t border-border-base/50 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-bg-dark/80 border border-border-base cursor-pointer hover:border-accent-green/40 transition-colors">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="rounded accent-accent-green"
                />
                <div>
                  <span className="font-semibold text-text-main block">Acceso Público</span>
                  <span className="text-xs text-text-dim">Visible sin autenticación</span>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-bg-dark/80 border border-border-base cursor-pointer hover:border-accent-green/40 transition-colors">
                <input
                  type="checkbox"
                  checked={showUptimePct}
                  onChange={(e) => setShowUptimePct(e.target.checked)}
                  className="rounded accent-accent-green"
                />
                <div>
                  <span className="font-semibold text-text-main block">Porcentaje Uptime</span>
                  <span className="text-xs text-text-dim">Muestra % en barra de 90d</span>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-bg-dark/80 border border-border-base cursor-pointer hover:border-accent-green/40 transition-colors">
                <input
                  type="checkbox"
                  checked={showLatency24h}
                  onChange={(e) => setShowLatency24h(e.target.checked)}
                  className="rounded accent-accent-green"
                />
                <div>
                  <span className="font-semibold text-text-main block">Latencia 24h</span>
                  <span className="text-xs text-text-dim">Muestra badge ms de respuesta</span>
                </div>
              </label>
            </div>

            <div className="flex justify-end pt-3">
              <AdminButton capability="status_page.update"
                type="submit"
                disabled={saveConfigMutation.isPending}
                className="px-6 py-2.5 bg-accent-green text-accent-fg font-semibold rounded-full text-xs hover:bg-accent-green/90 transition-all flex items-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {saveConfigMutation.isPending ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Save size={14} />
                )}
                Guardar Configuración de Marca
              </AdminButton>
            </div>
          </form>
        </div>
      )}

      {/* Tab 2: Public Components & Categories */}
      {activeTab === 'components' && (
        <div className="bg-bg-card border border-border-base/70 rounded-3xl p-6 shadow-sm space-y-5 font-sans">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border-base/60 pb-4">
            <div>
              <h3 className="text-base font-bold text-text-main flex items-center gap-2">
                <Layers size={18} className="text-accent-blue" />
                Componentes de Monitoreo Publicados
              </h3>
              <p className="text-xs text-text-muted mt-0.5">
                Controla con precisión qué servicios de Uptime y API Checks son visibles para los clientes.
              </p>
            </div>

            <AdminButton capability="status_page.update"
              type="button"
              onClick={() => setShowComponentPicker(true)}
              className="flex items-center gap-2 px-4 py-2 bg-accent-blue/10 border border-accent-blue/30 text-accent-blue hover:bg-accent-blue hover:text-accent-fg font-semibold rounded-full text-xs transition-all shadow-xs cursor-pointer"
            >
              <Sliders size={14} />
              Gestionar Componentes & Categorías
            </AdminButton>
          </div>

          {config?.component_settings && config.component_settings.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {config.component_settings.map((comp: ComponentSettingItem) => (
                <div
                  key={comp.id}
                  className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                    comp.is_visible
                      ? 'bg-bg-dark/80 border-border-base'
                      : 'bg-bg-dark/30 border-border-base/40 opacity-50'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-text-main text-xs truncate block">
                      {comp.display_name}
                    </span>
                    <span className="text-xs text-text-dim block mt-0.5">
                      Categoría: <strong className="text-accent-green">{comp.category}</strong>
                    </span>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${
                      comp.is_visible
                        ? 'bg-accent-green/10 text-accent-green border-accent-green/30'
                        : 'bg-bg-dark text-text-dim border-border-base'
                    }`}
                  >
                    {comp.is_visible ? 'Visible' : 'Oculto'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-bg-dark/50 border border-border-base rounded-2xl p-8 text-center space-y-3">
              <Layers size={32} className="text-text-dim mx-auto opacity-50" />
              <p className="text-xs text-text-muted max-w-md mx-auto leading-relaxed">
                Aún no has configurado reglas personalizadas de visibilidad. Por defecto, todos los monitores activos se publican automáticamente.
              </p>
              <AdminButton capability="status_page.update"
                type="button"
                onClick={() => setShowComponentPicker(true)}
                className="px-4 py-2 bg-accent-green text-accent-fg font-semibold rounded-full text-xs hover:bg-accent-green/90 transition-all shadow-xs cursor-pointer inline-flex items-center gap-1.5"
              >
                <Sliders size={14} />
                Seleccionar Servicios Específicos
              </AdminButton>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Scheduled Maintenances */}
      {activeTab === 'maintenances' && (
        <div className="space-y-4 font-sans">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-text-main flex items-center gap-2">
                <Calendar size={18} className="text-warn" />
                Ventanas de Mantenimiento Programadas
              </h3>
              <p className="text-xs text-text-muted mt-0.5">
                Informa a los clientes de interrupciones planificadas y publica avances en tiempo real.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Link
                to="/maintenance"
                className="flex items-center gap-1.5 px-3.5 py-2 bg-bg-card border border-border-base text-text-muted hover:text-text-main hover:bg-bg-card-hover font-semibold rounded-full text-xs transition-all cursor-pointer"
              >
                <Wrench size={14} className="text-accent-blue" />
                <span>Gestión de Mantenimientos</span>
              </Link>
              <AdminButton capability="status_page.create"
                type="button"
                onClick={handleOpenCreateMaint}
                className="flex items-center gap-2 px-4 py-2 bg-warn text-accent-fg font-semibold rounded-full text-xs hover:bg-warn transition-all shadow-sm cursor-pointer"
              >
                <Plus size={15} />
                Nuevo Mantenimiento
              </AdminButton>
            </div>
          </div>

          {/* Banner de Sincronización NOC */}
          <div className="p-3.5 bg-accent-blue/10 border border-accent-blue/30 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <Wrench size={18} className="text-accent-blue shrink-0" />
              <div>
                <span className="font-bold text-text-main block">
                  Sincronización Automática con Monitoreo
                </span>
                <span className="text-xs text-text-dim">
                  Cualquier mantenimiento técnico programado en <strong className="text-text-main">/maintenance</strong> con la opción "Publicar en Status Page" activa se refleja aquí en tiempo real, silenciando alertas y protegiendo el SLA.
                </span>
              </div>
            </div>
            <Link
              to="/maintenance"
              className="px-3 py-1.5 rounded-full bg-accent-blue/20 hover:bg-accent-blue/30 text-accent-blue border border-accent-blue/40 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <span>Abrir en /maintenance</span>
              <ExternalLink size={12} />
            </Link>
          </div>

          {/* Maintenance Table View */}
          <MaintenanceTableView
            maintenances={maintenances}
            selectedIds={selectedMaintIds}
            onToggleSelect={handleToggleSelectMaint}
            onSelectAll={handleSelectAllMaint}
            onAddUpdate={(m: ScheduledMaintenanceItem) => setUpdatingMaint(m)}
            onEdit={(m: ScheduledMaintenanceItem) => handleOpenEditMaint(m)}
            onDelete={(m: ScheduledMaintenanceItem) => setDeleteTarget(m)}
          />

          {/* Floating Bulk Action Bar */}
          <NOCBulkActionBar
            selectedCount={selectedMaintIds.length}
            onClearSelection={() => setSelectedMaintIds([])}
            itemLabel="mantenimientos"
            actions={
              <>
                <AdminButton capability="status_page.complete"
                  type="button"
                  onClick={() => handleBulkMaintAction('completed')}
                  disabled={bulkProcessing}
                  className="px-3.5 py-1.5 bg-accent-green text-accent-fg font-semibold rounded-full text-xs hover:bg-accent-green/90 transition-all disabled:opacity-50 cursor-pointer"
                >
                  Marcar Completados
                </AdminButton>
                <AdminButton capability="status_page.cancel"
                  type="button"
                  onClick={() => handleBulkMaintAction('cancelled')}
                  disabled={bulkProcessing}
                  className="px-3.5 py-1.5 bg-bg-card border border-border-base text-text-muted hover:text-text-main font-semibold rounded-full text-xs transition-all disabled:opacity-50 cursor-pointer"
                >
                  Cancelar
                </AdminButton>
                <AdminButton capability="status_page.delete"
                  type="button"
                  onClick={() => setConfirmBulkMaintDelete(true)}
                  disabled={bulkProcessing}
                  className="px-3.5 py-1.5 bg-accent-red text-accent-fg font-semibold rounded-full text-xs hover:bg-accent-red/90 transition-all disabled:opacity-50 cursor-pointer"
                >
                  {bulkProcessing ? 'Eliminando...' : 'Eliminar'}
                </AdminButton>
              </>
            }
          />
        </div>
      )}

      {/* Tab 4: Broadcast Announcement & Subscribers */}
      {activeTab === 'broadcast' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 font-sans">
          {/* Sub-section 1: Broadcast Announcement Banner */}
          <div className="bg-bg-card border border-border-base/70 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="border-b border-border-base/60 pb-3">
              <h3 className="text-base font-bold text-text-main flex items-center gap-2">
                <Radio size={18} className="text-warn" />
                Banner de Anuncio Global (Broadcast)
              </h3>
              <p className="text-xs text-text-muted mt-0.5">
                Publica un comunicado destacado en la parte superior de la Status Page pública.
              </p>
            </div>

            <form onSubmit={handleSaveAnnouncement} className="space-y-4 text-xs">
              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">
                  Mensaje del Comunicado
                </label>
                <textarea
                  rows={3}
                  placeholder="ej. Estamos monitoreando una intermitencia con nuestro proveedor de nube en la región US-East..."
                  value={customAnnouncement}
                  onChange={(e) => setCustomAnnouncement(e.target.value)}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-xs text-text-main placeholder:text-text-dim focus:outline-none focus:border-accent-green resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5">
                    Nivel de Severidad
                  </label>
                  <select
                    value={announcementType}
                    onChange={(e) => setAnnouncementType(e.target.value as AnnouncementType)}
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-3 py-2 text-xs text-text-main focus:outline-none focus:border-accent-green cursor-pointer"
                  >
                    <option value="info">Informativo (Azul)</option>
                    <option value="warning">Advertencia (Amarillo)</option>
                    <option value="critical">Alerta Crítica (Rojo)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5">
                    Estado del Banner
                  </label>
                  <label className="flex items-center gap-2 h-10 px-3.5 bg-bg-dark border border-border-base rounded-xl cursor-pointer">
                    <input
                      type="checkbox"
                      checked={announcementActive}
                      onChange={(e) => setAnnouncementActive(e.target.checked)}
                      className="rounded accent-accent-green"
                    />
                    <span className="font-semibold text-text-main text-xs">
                      {announcementActive ? 'Activo en Vivo' : 'Inactivo / Oculto'}
                    </span>
                  </label>
                </div>
              </div>

              {/* Live Preview Box */}
              {customAnnouncement && announcementActive && (
                <div className="space-y-1.5 pt-2">
                  <span className="text-xs text-text-dim font-mono">Previsualización en vivo:</span>
                  <div
                    className={`p-3.5 rounded-2xl border flex items-center gap-2.5 text-xs ${
                      announcementType === 'critical'
                        ? 'bg-accent-red/10 border-accent-red/30 text-accent-red'
                        : announcementType === 'warning'
                        ? 'bg-accent-yellow/10 border-accent-yellow/30 text-accent-yellow'
                        : 'bg-accent-blue/10 border-accent-blue/30 text-accent-blue'
                    }`}
                  >
                    <Info size={16} className="shrink-0" />
                    <span className="font-medium text-text-main">{customAnnouncement}</span>
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-2">
                <AdminButton capability="status_page.update"
                  type="submit"
                  disabled={saveConfigMutation.isPending}
                  className="px-5 py-2 bg-warn hover:bg-warn text-accent-fg font-semibold rounded-full text-xs transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {saveConfigMutation.isPending ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Check size={14} />
                  )}
                  Actualizar Anuncio
                </AdminButton>
              </div>
            </form>
          </div>

          {/* Sub-section 2: Subscribers Management */}
          <div className="bg-bg-card border border-border-base/70 rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-border-base/60 pb-3">
              <div>
                <h3 className="text-base font-bold text-fg flex items-center gap-2">
                  <Users size={18} className="text-accent" />
                  Suscriptores por Correo ({subscribers.length})
                </h3>
                <p className="text-xs text-text-muted mt-0.5">
                  Lista de usuarios y clientes que reciben avisos de incidentes.
                </p>
              </div>

              <button
                type="button"
                onClick={handleExportSubscribersCSV}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-bg-dark border border-border-base text-text-muted hover:text-text-main rounded-full text-xs transition-colors cursor-pointer"
                title="Exportar a CSV"
              >
                <Download size={13} />
                Exportar CSV
              </button>
            </div>

            {subscribers.length > 0 ? (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {subscribers.map((sub) => (
                  <div
                    key={sub.id}
                    className="p-3 bg-bg-dark/80 border border-border-base/70 rounded-2xl flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <Mail size={14} className="text-accent shrink-0" />
                      <div>
                        <span className="font-semibold text-fg font-mono text-xs block">
                          {sub.email}
                        </span>
                        <span
                          className="text-xs text-muted"
                          title={formatExactDate(sub.created_at)}
                        >
                          Suscrito el: {formatUserDateTime(sub.created_at)}
                        </span>
                      </div>
                    </div>

                    <AdminButton capability="status_page.delete"
                      type="button"
                      onClick={() => setSubscriberToDelete(sub.id)}
                      className="p-1.5 text-text-dim hover:text-accent-red hover:bg-accent-red/10 rounded-full transition-colors cursor-pointer"
                      title="Dar de baja suscriptor"
                    >
                      <Trash2 size={13} />
                    </AdminButton>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-10 text-center text-text-dim text-xs">
                <Users size={28} className="mx-auto mb-2 opacity-50" />
                Aún no hay clientes suscritos a través de la Status Page pública.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. MODALS */}

      {/* Component Picker Modal */}
      <ComponentPickerModal
        isOpen={showComponentPicker}
        onClose={() => setShowComponentPicker(false)}
        availableTargets={availableTargets}
        currentSettings={config?.component_settings || []}
        onSave={handleSaveComponentSettings}
      />

      {/* Maintenance Create / Edit Modal */}
      {showMaintModal && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 bg-[rgb(0_0_0/var(--overlay-alpha))] backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in duration-200 font-sans"
          onClick={() => setShowMaintModal(false)}
        >
          <div
            className="bg-bg-card border border-border-base rounded-3xl p-6 w-full max-w-lg shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-border-base/60">
              <h3 className="text-base font-bold text-text-main flex items-center gap-2">
                <Calendar size={18} className="text-warn" />
                {editingMaint ? 'Editar Mantenimiento' : 'Programar Nueva Ventana de Mantenimiento'}
              </h3>
              <button
                type="button"
                onClick={() => setShowMaintModal(false)}
                className="text-text-muted hover:text-text-main p-1.5 rounded-full hover:bg-bg-dark transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveMaint} className="space-y-4 text-xs">
              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">
                  Título del Mantenimiento <span className="text-accent-red">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="ej. Migración de Base de Datos y Actualización de Parches"
                  value={maintTitle}
                  onChange={(e) => setMaintTitle(e.target.value)}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-xs text-text-main focus:outline-none focus:border-accent-green"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">
                  Detalles & Alcance Técnico
                </label>
                <textarea
                  rows={3}
                  placeholder="Descripción del impacto anticipado para usuarios..."
                  value={maintDesc}
                  onChange={(e) => setMaintDesc(e.target.value)}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-xs text-text-main focus:outline-none focus:border-accent-green resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5">
                    Fecha y Hora de Inicio
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={maintStart}
                    onChange={(e) => setMaintStart(e.target.value)}
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-3 py-2 text-xs font-mono text-text-main focus:outline-none focus:border-accent-green"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5">
                    Fecha y Hora de Fin Estimada
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={maintEnd}
                    onChange={(e) => setMaintEnd(e.target.value)}
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-3 py-2 text-xs font-mono text-text-main focus:outline-none focus:border-accent-green"
                  />
                </div>
              </div>

              {!editingMaint && (
                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5">
                    Nota Inicial para Bitácora Pública
                  </label>
                  <input
                    type="text"
                    placeholder="ej. Mantenimiento planificado registrado en la plataforma."
                    value={initialUpdate}
                    onChange={(e) => setInitialUpdate(e.target.value)}
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2 text-xs text-text-main focus:outline-none focus:border-accent-green"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border-base/60">
                <button
                  type="button"
                  onClick={() => setShowMaintModal(false)}
                  className="px-4 py-2 border border-border-base rounded-full text-xs text-text-muted hover:text-text-main hover:bg-bg-dark transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <AdminButton capability={editingMaint ? "status_page.update" : "status_page.create"}
                  type="submit"
                  disabled={saveMaintMutation.isPending}
                  className="px-5 py-2 bg-warn hover:bg-warn text-accent-fg font-semibold rounded-full text-xs transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-sm"
                >
                  {saveMaintMutation.isPending ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Check size={14} />
                  )}
                  {editingMaint ? 'Guardar Cambios' : 'Programar Mantenimiento'}
                </AdminButton>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Maintenance Live Update Modal */}
      <MaintenanceUpdateModal
        maintenance={updatingMaint}
        onClose={() => setUpdatingMaint(null)}
        onSubmit={async (data: { message: string; status?: MaintenanceStatus }) => {
          if (updatingMaint) {
            await postUpdateMutation.mutateAsync({ id: updatingMaint.id, data });
          }
        }}
      />

      {/* Delete Maintenance Confirmation */}
      <ConfirmDelete
        isOpen={!!deleteTarget}
        itemName={deleteTarget?.title || 'este mantenimiento'}
        isDeleting={deleteMaintMutation.isPending}
        onConfirm={() => deleteTarget && deleteMaintMutation.mutate(deleteTarget.id)}
        onClose={() => setDeleteTarget(null)}
      />

      {/* Delete Subscriber Confirmation */}
      <ConfirmDelete
        isOpen={!!subscriberToDelete}
        itemName="este suscriptor"
        isDeleting={deleteSubscriberMutation.isPending}
        onConfirm={() => subscriberToDelete && deleteSubscriberMutation.mutate(subscriberToDelete)}
        onClose={() => setSubscriberToDelete(null)}
      />

      {/* Create Status Page Modal */}
      <CreateStatusPageModal
        isOpen={showCreatePageModal}
        onClose={() => setShowCreatePageModal(false)}
        existingPages={pages}
        onCreate={async (payload) => {
          await createPageMutation.mutateAsync(payload);
        }}
      />

      {/* Status Page Directory Modal */}
      <StatusPageDirectoryModal
        isOpen={showDirectoryModal}
        onClose={() => setShowDirectoryModal(false)}
        pages={pages}
        activePageId={activePageId}
        onSelectPage={handleSelectPage}
        onOpenCreate={() => setShowCreatePageModal(true)}
        onSetDefault={async (pageId) => {
          await setDefaultPageMutation.mutateAsync(pageId);
        }}
        onDeletePage={async (pageId) => {
          setPageToDelete(pageId);
        }}
      />

      {/* Delete Status Page Confirmation */}
      <ConfirmDelete
        isOpen={!!pageToDelete}
        itemName="esta Status Page y toda su configuración"
        isDeleting={deletePageMutation.isPending}
        onConfirm={() => pageToDelete && deletePageMutation.mutate(pageToDelete)}
        onClose={() => setPageToDelete(null)}
      />

      {/* Bulk Delete Maintenances Confirmation */}
      <ConfirmDelete
        isOpen={confirmBulkMaintDelete}
        itemName={`${selectedMaintIds.length} mantenimientos seleccionados`}
        isDeleting={bulkProcessing}
        onConfirm={async () => {
          await handleBulkMaintAction('delete');
          setConfirmBulkMaintDelete(false);
        }}
        onClose={() => setConfirmBulkMaintDelete(false)}
      />
    </div>
  );
}
