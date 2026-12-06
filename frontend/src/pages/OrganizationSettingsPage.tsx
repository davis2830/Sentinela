import { useOrganizationSettingsWorkspace } from './workspaces/useOrganizationSettingsWorkspace';
import { createPortal } from 'react-dom';
import NOCPageHeader from '../components/common/noc/NOCPageHeader';
import {
  DirectoryPagination,
  ModuleListSkeleton,
  StatusPill,
  TABLE_ACTION_BTN,
  TABLE_CELL,
  TABLE_HEAD_CELL,
  TABLE_HEAD_ROW,
  formatExactDate,
  formatUserDateTime,
  getTableRowClass,
} from '../components/common/module';
import UpgradePlanModal from '../components/organization/UpgradePlanModal';
import {
  Building,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Download,
  Sparkles,
  Zap,
  Shield,
  Lock,
  Users,
  UserPlus,
  Trash2,
  Mail,
  Globe,
  Check,
  Server,
  ShieldAlert,
  Database,
  FileText,
  Network,
  Bell,
} from 'lucide-react';


export default function OrganizationSettingsPage() {
  const {currentUser, activeTab, setActiveTab, showUpgradeModal, setShowUpgradeModal, showInviteModal, setShowInviteModal, name, setName, slug, timezoneVal, setTimezoneVal, billingEmail, setBillingEmail, taxId, setTaxId, contactPhone, setContactPhone, website, setWebsite, slaTarget, setSlaTarget, flappingThreshold, setFlappingThreshold, defaultInterval, setDefaultInterval, metricsRetention, setMetricsRetention, auditRetention, setAuditRetention, incidentsRetention, setIncidentsRetention, sessionTimeout, setSessionTimeout, require2fa, setRequire2fa, allowedIpRanges, setAllowedIpRanges, inviteEmail, setInviteEmail, inviteFirstName, setInviteFirstName, inviteLastName, setInviteLastName, inviteRole, setInviteRole, saveMsg, orgData, subData, memberPage, setMemberPage, memberSearch, setMemberSearch, memberDirectory, isLoadingMembers, isFetchingMembers, isErrorMembers, members, isLoadingInvoices, updateOrgMutation, inviteMutation, revokeMutation, handleSaveSettings, handleDownloadBackup, usage, totalUsed, totalLimit, overallPct} = useOrganizationSettingsWorkspace();



  return (
    <div className="compact-workspace space-y-5 font-sans animate-in fade-in duration-300 pb-12">
      {/* 1. Header with NOC Standard */}
      <NOCPageHeader
        queryKeys={["current-organization", "org-subscription"]}
        title="Organización y planes"
        description="Identidad corporativa, límites de plan, políticas de observabilidad y directorio de equipo."
        icon={<Building size={22} />}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-1.5 rounded-full border border-border-input bg-surface px-3.5 py-2 text-xs font-medium text-fg hover:border-accent transition-colors cursor-pointer"
              title="Descargar copia de respaldo en formato JSON"
            >
              <Download size={14} />
              <span className="hidden sm:inline">Exportar backup</span>
            </button>

            <button
              type="button"
              onClick={() => setShowUpgradeModal(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3.5 py-2 text-xs font-semibold text-accent hover:bg-accent/20 transition-colors cursor-pointer"
            >
              <Sparkles size={14} />
              <span>Cambiar plan</span>
            </button>

            <button
              type="button"
              onClick={handleSaveSettings}
              disabled={updateOrgMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent/90 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {updateOrgMutation.isPending ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              <span>Guardar cambios</span>
            </button>
          </div>
        }
      />

      {/* Save Notification */}
      {saveMsg && (
        <div
          className={`w-full max-w-[1400px] mx-auto p-3.5 rounded-2xl flex items-center gap-2.5 text-xs animate-in slide-in-from-top duration-200 border ${
            saveMsg.type === 'success'
              ? 'bg-ok/10 border-ok/30 text-ok'
              : 'bg-down/10 border-down/30 text-down'
          }`}
        >
          {saveMsg.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span className="font-medium">{saveMsg.text}</span>
        </div>
      )}

      {/* 2. Compact KPI Strip (~64px) */}
      <div className="w-full max-w-[1400px] mx-auto bg-surface border border-border rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border">
        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Plan activo</div>
          <div className="mt-0.5 flex items-baseline gap-2 min-w-0">
            <span className="text-base font-semibold text-fg truncate">
              {subData?.plan_name || 'Consultando...'}
            </span>
            <span className="text-xs text-muted shrink-0">
              {subData?.is_in_trial
                ? `${subData.trial_days_remaining}d prueba`
                : subData?.monitoring_allowed === false
                ? 'Bloqueado'
                : subData?.plan_tier?.toUpperCase() || ''}
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Consumo de cuotas</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold text-fg tabular-nums">
              {totalUsed} / {totalLimit >= 9999 ? '∞' : totalLimit}
            </span>
            <span
              className={`text-xs font-medium tabular-nums ${
                overallPct > 80 ? 'text-down' : overallPct > 50 ? 'text-warn' : 'text-ok'
              }`}
            >
              {overallPct}%
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Meta SLA corporativo</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="text-lg font-semibold text-fg tabular-nums">
              {orgData?.sla_target_percentage ?? '99.90'}%
            </span>
            <span className="text-xs text-muted">
              {orgData?.metrics_retention_days ?? 90} días retención
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-xs text-muted font-medium">Seguridad y acceso</div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span
              className={`text-base font-semibold ${
                orgData?.require_2fa ? 'text-ok' : 'text-fg'
              }`}
            >
              {orgData?.require_2fa ? '2FA obligatorio' : '2FA opcional'}
            </span>
            <span className="text-xs text-muted tabular-nums">
              {orgData?.session_timeout_minutes ?? 120} min
            </span>
          </div>
        </div>
      </div>

      {/* 3. Pure Underline Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Secciones de organización"
        className="w-full max-w-[1400px] mx-auto flex items-center gap-1 border-b border-border overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'company'}
          onClick={() => setActiveTab('company')}
          className={`inline-flex items-center gap-2 py-2.5 px-3.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
            activeTab === 'company'
              ? 'border-accent text-fg font-semibold'
              : 'border-transparent text-muted hover:text-fg font-medium'
          }`}
        >
          <Building size={14} />
          <span>Empresa y cumplimiento</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'billing'}
          onClick={() => setActiveTab('billing')}
          className={`inline-flex items-center gap-2 py-2.5 px-3.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
            activeTab === 'billing'
              ? 'border-accent text-fg font-semibold'
              : 'border-transparent text-muted hover:text-fg font-medium'
          }`}
        >
          <Sparkles size={14} />
          <span>Plan y límites</span>
          {subData?.is_in_trial && (
            <StatusPill tone="warning" shape="clock" label="Trial" size="xs" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'team'}
          onClick={() => setActiveTab('team')}
          className={`inline-flex items-center gap-2 py-2.5 px-3.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
            activeTab === 'team'
              ? 'border-accent text-fg font-semibold'
              : 'border-transparent text-muted hover:text-fg font-medium'
          }`}
        >
          <Users size={14} />
          <span>Equipo y accesos ({members?.length || 0})</span>
        </button>
      </div>

      {/* 4. Tab 1: Empresa & Cumplimiento */}
      {activeTab === 'company' && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          {/* General Information Card */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-6 shadow-sm">
            <h3 className="text-base font-bold text-text-main mb-4 flex items-center gap-2">
              <Building size={18} className="text-accent-blue" />
              Identidad de la Organización
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Nombre de la Empresa / Organización
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="Ej. Banco Industrial S.A."
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Slug / Identificador URL
                </label>
                <input
                  type="text"
                  value={slug}
                  disabled
                  className="w-full bg-bg-dark/50 border border-border-base/50 rounded-xl px-4 py-2.5 text-sm text-text-dim cursor-not-allowed font-mono"
                />
                <p className="text-xs text-text-dim mt-1.5">
                  El slug identifica a tu empresa en portales y status pages públicas.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Huso Horario Predeterminado
                </label>
                <select
                  value={timezoneVal}
                  onChange={(e) => setTimezoneVal(e.target.value)}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                >
                  <option value="America/Guatemala">America/Guatemala (UTC-6)</option>
                  <option value="America/Mexico_City">America/Mexico_City (UTC-6)</option>
                  <option value="America/Bogota">America/Bogota (UTC-5)</option>
                  <option value="America/Lima">America/Lima (UTC-5)</option>
                  <option value="America/Santiago">America/Santiago (UTC-3 / UTC-4)</option>
                  <option value="America/Buenos_Aires">America/Buenos_Aires (UTC-3)</option>
                  <option value="America/New_York">America/New_York (UTC-5 / UTC-4)</option>
                  <option value="UTC">UTC (Tiempo Universal)</option>
                  <option value="Europe/Madrid">Europe/Madrid (UTC+1 / UTC+2)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Identificación Fiscal (RUT / RFC / NIF / CIF)
                </label>
                <input
                  type="text"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                  placeholder="Ej. RFC: BCO980201-XYZ"
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                />
              </div>
            </div>
          </div>

          {/* Contact & Billing Card */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-6 shadow-sm">
            <h3 className="text-base font-bold text-text-main mb-4 flex items-center gap-2">
              <Mail size={18} className="text-accent-purple" />
              Contacto Operativo & Facturación
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Correo de Facturación
                </label>
                <input
                  type="email"
                  value={billingEmail}
                  onChange={(e) => setBillingEmail(e.target.value)}
                  placeholder="facturas@empresa.com"
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Teléfono de Contacto de Guardia
                </label>
                <input
                  type="text"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+502 2345 6789"
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Sitio Web Principal
                </label>
                <input
                  type="url"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://empresa.com"
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                />
              </div>
            </div>
          </div>

          {/* Policies & Compliance Card */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-6 shadow-sm">
            <h3 className="text-base font-bold text-text-main mb-4 flex items-center gap-2">
              <ShieldAlert size={18} className="text-accent-yellow" />
              Políticas de Observabilidad & SLA (SRE)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Meta Mensual de SLA (%)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="90.00"
                  max="99.99"
                  value={slaTarget}
                  onChange={(e) => setSlaTarget(e.target.value)}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                />
                <p className="text-xs text-text-dim mt-1.5">
                  Estándar para contratos corporativos (ej. 99.90% o 99.95%).
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Umbral Anti-Flapping (Oscilaciones)
                </label>
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={flappingThreshold}
                  onChange={(e) => setFlappingThreshold(Number(e.target.value))}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                />
                <p className="text-xs text-text-dim mt-1.5">
                  Cambios de estado en 15m para escalar a alerta crítica anti-ruido.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Frecuencia Base de Chequeo (s)
                </label>
                <input
                  type="number"
                  min="15"
                  max="600"
                  value={defaultInterval}
                  onChange={(e) => setDefaultInterval(Number(e.target.value))}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                />
                <p className="text-xs text-text-dim mt-1.5">
                  Intervalo sugerido al registrar nuevos objetivos (segundos).
                </p>
              </div>
            </div>
          </div>

          {/* Retention & ISO 27001 Card */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-6 shadow-sm">
            <h3 className="text-base font-bold text-text-main mb-4 flex items-center gap-2">
              <Database size={18} className="text-accent-green" />
              Retención histórica y auditoría
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Retención de Métricas (Días)
                </label>
                <input
                  type="number"
                  min="1"
                  max={Math.max(subData?.limits.metrics_retention_days ?? 1, orgData?.metrics_retention_days ?? 1)}
                  value={metricsRetention}
                  onChange={(e) => setMetricsRetention(Number(e.target.value))}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                />
                <p className="text-xs text-text-dim mt-1.5">
                  Configurada: {orgData?.metrics_retention_days ?? '—'} días. Límite del plan: {subData?.limits.metrics_retention_days ?? '—'} días. Purga aplicada: {subData?.retention_policy?.applied_days ?? '—'} días.
                    {subData?.retention_policy?.review_required && ' Ajuste histórico pendiente de revisión y respaldo; no se ha activado automáticamente.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Retención de Auditoría (Días)
                </label>
                <input
                  type="number"
                  min="30"
                  max="3650"
                  value={auditRetention}
                  onChange={(e) => setAuditRetention(Number(e.target.value))}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                />
                <p className="text-xs text-text-dim mt-1.5">
                  Bitácora inmutable de eventos y cambios de configuración.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Retención de Incidentes (Días)
                </label>
                <input
                  type="number"
                  min="30"
                  max="3650"
                  value={incidentsRetention}
                  onChange={(e) => setIncidentsRetention(Number(e.target.value))}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                />
                <p className="text-xs text-text-dim mt-1.5">
                  Historial de RCA, post-mortems y análisis de incidentes resueltos.
                </p>
              </div>
            </div>
          </div>

          {/* Security & Access Policies Card */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-6 shadow-sm">
            <h3 className="text-base font-bold text-text-main mb-4 flex items-center gap-2">
              <Lock size={18} className="text-accent-red" />
              Seguridad & Controles de Acceso
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Timeout de Inactividad de Sesión (Minutos)
                </label>
                <input
                  type="number"
                  min="15"
                  max="1440"
                  value={sessionTimeout}
                  onChange={(e) => setSessionTimeout(Number(e.target.value))}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                />
                <p className="text-xs text-text-dim mt-1.5">
                  Tiempo de espera antes de invalidar la sesión por inactividad.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Exigir Autenticación 2FA Obligatoria
                </label>
                <div className="flex items-center gap-3 mt-3">
                  <input
                    type="checkbox"
                    id="require2fa"
                    checked={require2fa}
                    onChange={(e) => setRequire2fa(e.target.checked)}
                    className="w-4 h-4 rounded text-accent-green border-border-base bg-bg-dark focus:ring-accent-green"
                  />
                  <label htmlFor="require2fa" className="text-sm font-medium text-text-main cursor-pointer">
                    Obligatorio para todos los miembros y operadores
                  </label>
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                  Lista Blanca de IPs / Rangos CIDR Permitidos
                </label>
                <textarea
                  value={allowedIpRanges}
                  onChange={(e) => setAllowedIpRanges(e.target.value)}
                  rows={2}
                  placeholder="Ej. 190.148.20.0/24, 200.50.10.15 (dejar en blanco para permitir acceso global)"
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                />
                <p className="text-xs text-text-dim mt-1.5">
                  Restringe el acceso a la plataforma únicamente desde las VPNs o IPs corporativas de tu empresa.
                </p>
              </div>
            </div>
          </div>

          {/* Bottom Save Bar */}
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={updateOrgMutation.isPending}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-semibold bg-accent-green text-accent-fg hover:bg-accent-green-glow transition-all shadow-lg shadow-accent-green/20"
            >
              {updateOrgMutation.isPending ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Save size={16} />
              )}
              <span>Guardar Configuración Corporativa</span>
            </button>
          </div>
        </form>
      )}

      {/* 5. Tab 2: Plan SaaS & Cuotas en Vivo */}
      {activeTab === 'billing' && (
        <div className="space-y-6">
          {/* Subscription Banner */}
          <div className="bg-gradient-to-r from-bg-card via-bg-card-hover to-bg-card border border-border-base rounded-2xl p-6 md:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 shadow-lg">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-accent-green/10 text-accent-green border border-accent-green/30 uppercase tracking-wider">
                  Nivel de Suscripción
                </span>
                {subData?.is_in_trial && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-accent-yellow/10 text-accent-yellow border border-accent-yellow/30 uppercase tracking-wider">
                    Prueba Pro (14 Días)
                  </span>
                )}
              </div>
              <h2 className="text-2xl md:text-3xl font-extrabold text-text-main">
                {subData?.plan_name || 'Consultando plan…'}
              </h2>
              <p className="text-text-muted text-sm mt-1 max-w-xl">
                {subData?.is_in_trial
                  ? `Tu prueba gratuita concluye en ${subData.trial_days_remaining} días. Puedes actualizar a Business o Enterprise en cualquier momento para desbloquear más agentes satélite y ventanas de mantenimiento.`
                  : subData?.monitoring_allowed === false ? 'La operación está bloqueada. Contacta al administrador para confirmar tu contratación.' : subData?.plan_tier === 'free' ? 'Free permanente: monitoreo cada 5 minutos, sin prueba Pro automática. Contrata un plan superior desde Planes si necesitas mayor frecuencia.' : 'Plan contratado. La integración de pagos en línea está pendiente; la activación requiere confirmación administrativa.'}
              </p>
            </div>

            <button
              onClick={() => setShowUpgradeModal(true)}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-accent-green text-accent-fg hover:bg-accent-green-glow transition-all shadow-lg shadow-accent-green/20 whitespace-nowrap"
            >
              <Sparkles size={16} />
              <span>Ver Todos los Planes & Upgrade</span>
            </button>
          </div>

          {/* Live Quota Meters Grid */}
          <div>
            <h3 className="text-sm font-bold text-text-main uppercase tracking-wider mb-4 flex items-center gap-2">
              <Zap size={16} className="text-accent-green" />
              Consumo de Cuotas del Plan en Tiempo Real
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {/* Metric 1: Uptime Targets */}
              <div className="bg-bg-card border border-border-base rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Server size={16} className="text-accent-blue" />
                    <span className="text-xs font-semibold text-text-muted">Monitores de Uptime</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-text-main">
                    {usage?.targets?.current ?? 0} / {(usage?.targets?.limit ?? 9999) >= 9999 ? '∞' : usage?.targets?.limit}
                  </span>
                </div>
                <div className="w-full bg-bg-dark h-2 rounded-full overflow-hidden mb-2 border border-border-base/40">
                  <div
                    className={`h-full transition-all duration-500 ${
                      (usage?.targets?.percentage || 0) > 80
                        ? 'bg-accent-red'
                        : (usage?.targets?.percentage || 0) > 50
                        ? 'bg-accent-yellow'
                        : 'bg-accent-blue'
                    }`}
                    style={{ width: `${usage?.targets?.percentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-dim">
                  <span>{usage?.targets?.percentage ?? 0}% consumido</span>
                  <span>Frecuencia: {subData?.limits?.min_check_interval_seconds ?? 60}s</span>
                </div>
              </div>

              {/* Metric 2: SSL Certificates */}
              <div className="bg-bg-card border border-border-base rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Shield size={16} className="text-accent-green" />
                    <span className="text-xs font-semibold text-text-muted">Certificados SSL</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-text-main">
                    {usage?.ssl_certificates?.current ?? 0} /{' '}
                    {(usage?.ssl_certificates?.limit ?? 9999) >= 9999 ? '∞' : usage?.ssl_certificates?.limit}
                  </span>
                </div>
                <div className="w-full bg-bg-dark h-2 rounded-full overflow-hidden mb-2 border border-border-base/40">
                  <div
                    className="h-full bg-accent-green transition-all duration-500"
                    style={{ width: `${usage?.ssl_certificates?.percentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-dim">
                  <span>{usage?.ssl_certificates?.percentage ?? 0}% consumido</span>
                  <span>Multi-puerto activo</span>
                </div>
              </div>

              {/* Metric 3: API Checks */}
              <div className="bg-bg-card border border-border-base rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Globe size={16} className="text-accent-purple" />
                    <span className="text-xs font-semibold text-text-muted">API Checks Sintéticos</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-text-main">
                    {usage?.api_checks?.current ?? 0} /{' '}
                    {(usage?.api_checks?.limit ?? 9999) >= 9999 ? '∞' : usage?.api_checks?.limit}
                  </span>
                </div>
                <div className="w-full bg-bg-dark h-2 rounded-full overflow-hidden mb-2 border border-border-base/40">
                  <div
                    className="h-full bg-accent-purple transition-all duration-500"
                    style={{ width: `${usage?.api_checks?.percentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-dim">
                  <span>{usage?.api_checks?.percentage ?? 0}% consumido</span>
                  <span>JSON Schema</span>
                </div>
              </div>

              {/* Metric: DNS Records */}
              <div className="bg-bg-card border border-border-base rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Network size={16} className="text-accent-blue" />
                    <span className="text-xs font-semibold text-text-muted">Registros DNS Monitoreados</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-text-main">
                    {usage?.dns_records?.current ?? 0} /{' '}
                    {(usage?.dns_records?.limit ?? 9999) >= 9999 ? '∞' : usage?.dns_records?.limit}
                  </span>
                </div>
                <div className="w-full bg-bg-dark h-2 rounded-full overflow-hidden mb-2 border border-border-base/40">
                  <div
                    className="h-full bg-accent-blue transition-all duration-500"
                    style={{ width: `${usage?.dns_records?.percentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-dim">
                  <span>{usage?.dns_records?.percentage ?? 0}% consumido</span>
                  <span>SPF / DMARC / Latencia</span>
                </div>
              </div>

              {/* Metric: WHOIS Domains */}
              <div className="bg-bg-card border border-border-base rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Globe size={16} className="text-accent-yellow" />
                    <span className="text-xs font-semibold text-text-muted">Dominios Monitoreados (WHOIS)</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-text-main">
                    {usage?.domains?.current ?? 0} /{' '}
                    {(usage?.domains?.limit ?? 9999) >= 9999 ? '∞' : usage?.domains?.limit}
                  </span>
                </div>
                <div className="w-full bg-bg-dark h-2 rounded-full overflow-hidden mb-2 border border-border-base/40">
                  <div
                    className="h-full bg-accent-yellow transition-all duration-500"
                    style={{ width: `${usage?.domains?.percentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-dim">
                  <span>{usage?.domains?.percentage ?? 0}% consumido</span>
                  <span>Protección Anti-Robo</span>
                </div>
              </div>

              {/* Metric: Security Headers */}
              <div className="bg-bg-card border border-border-base rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Shield size={16} className="text-accent-green" />
                    <span className="text-xs font-semibold text-text-muted">Cabeceras de Seguridad</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-text-main">
                    {usage?.security_headers?.current ?? 0} /{' '}
                    {(usage?.security_headers?.limit ?? 9999) >= 9999 ? '∞' : usage?.security_headers?.limit}
                  </span>
                </div>
                <div className="w-full bg-bg-dark h-2 rounded-full overflow-hidden mb-2 border border-border-base/40">
                  <div
                    className="h-full bg-accent-green transition-all duration-500"
                    style={{ width: `${usage?.security_headers?.percentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-dim">
                  <span>{usage?.security_headers?.percentage ?? 0}% consumido</span>
                  <span>Auditoría CSP / HSTS</span>
                </div>
              </div>

              {/* Metric: Notification Channels */}
              <div className="bg-bg-card border border-border-base rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Bell size={16} className="text-accent-purple" />
                    <span className="text-xs font-semibold text-text-muted">Canales de Notificación</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-text-main">
                    {usage?.notification_channels?.current ?? 0} /{' '}
                    {(usage?.notification_channels?.limit ?? 9999) >= 9999 ? '∞' : usage?.notification_channels?.limit}
                  </span>
                </div>
                <div className="w-full bg-bg-dark h-2 rounded-full overflow-hidden mb-2 border border-border-base/40">
                  <div
                    className="h-full bg-accent-purple transition-all duration-500"
                    style={{ width: `${usage?.notification_channels?.percentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-dim">
                  <span>{usage?.notification_channels?.percentage ?? 0}% consumido</span>
                  <span>Slack / Email / Webhooks</span>
                </div>
              </div>

              {/* Metric 4: Team Members */}
              <div className="bg-bg-card border border-border-base rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Users size={16} className="text-accent-blue" />
                    <span className="text-xs font-semibold text-text-muted">Miembros de Equipo</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-text-main">
                    {usage?.team_members?.current ?? 0} /{' '}
                    {(usage?.team_members?.limit ?? 9999) >= 9999 ? '∞' : usage?.team_members?.limit}
                  </span>
                </div>
                <div className="w-full bg-bg-dark h-2 rounded-full overflow-hidden mb-2 border border-border-base/40">
                  <div
                    className="h-full bg-accent-blue transition-all duration-500"
                    style={{ width: `${usage?.team_members?.percentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-dim">
                  <span>{usage?.team_members?.percentage ?? 0}% consumido</span>
                  <span>Roles RBAC</span>
                </div>
              </div>

              {/* Metric 5: Status Pages */}
              <div className="bg-bg-card border border-border-base rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Globe size={16} className="text-accent-yellow" />
                    <span className="text-xs font-semibold text-text-muted">Status Pages Públicas</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-text-main">
                    {usage?.status_pages?.current ?? 0} /{' '}
                    {(usage?.status_pages?.limit ?? 9999) >= 9999 ? '∞' : usage?.status_pages?.limit}
                  </span>
                </div>
                <div className="w-full bg-bg-dark h-2 rounded-full overflow-hidden mb-2 border border-border-base/40">
                  <div
                    className="h-full bg-accent-yellow transition-all duration-500"
                    style={{ width: `${usage?.status_pages?.percentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-dim">
                  <span>{usage?.status_pages?.percentage ?? 0}% consumido</span>
                  <span>Dominio custom</span>
                </div>
              </div>

              {/* Metric 6: Private Agents */}
              <div className="bg-bg-card border border-border-base rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Server size={16} className="text-accent-green" />
                    <span className="text-xs font-semibold text-text-muted">Agentes Satélite (On-Premise)</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-text-main">
                    {usage?.private_agents?.current ?? 0} /{' '}
                    {(usage?.private_agents?.limit ?? 9999) >= 9999 ? '∞' : usage?.private_agents?.limit}
                  </span>
                </div>
                <div className="w-full bg-bg-dark h-2 rounded-full overflow-hidden mb-2 border border-border-base/40">
                  <div
                    className="h-full bg-accent-green transition-all duration-500"
                    style={{ width: `${usage?.private_agents?.percentage || 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-text-dim">
                  <span>{usage?.private_agents?.percentage ?? 0}% consumido</span>
                  <span>Red Privada / LAN</span>
                </div>
              </div>
            </div>
          </div>

          {/* Capabilities Comparison Banner */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-6 shadow-sm">
            <h3 className="text-sm font-bold text-text-main uppercase tracking-wider mb-4">
              Capacidades Habilitadas en tu Plan
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-bg-dark border border-border-base flex items-start gap-3">
                <Check size={18} className="text-accent-green shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-text-main">Frecuencia de Escaneo</h4>
                  <p className="text-xs text-text-muted mt-0.5">
                    Chequeos automáticos cada {subData?.limits.min_check_interval_seconds} segundos.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-bg-dark border border-border-base flex items-start gap-3">
                <Check size={18} className="text-accent-green shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-bold text-text-main">Retención PostgreSQL</h4>
                  <p className="text-xs text-text-muted mt-0.5">
                    {subData?.limits.metrics_retention_days} días de historial de latencia y disponibilidad.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-bg-dark border border-border-base flex items-start gap-3">
                {subData?.limits.maintenance_windows ? (
                  <Check size={18} className="text-accent-green shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle size={18} className="text-accent-yellow shrink-0 mt-0.5" />
                )}
                <div>
                  <h4 className="text-xs font-bold text-text-main">Ventanas de Mantenimiento</h4>
                  <p className="text-xs text-text-muted mt-0.5">
                    {subData?.limits.maintenance_windows
                      ? 'Supresión inteligente de alertas habilitada.'
                      : 'Disponible a partir del plan Business.'}
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-bg-dark border border-border-base flex items-start gap-3">
                {subData?.limits.rca_postmortem ? (
                  <Check size={18} className="text-accent-green shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle size={18} className="text-accent-yellow shrink-0 mt-0.5" />
                )}
                <div>
                  <h4 className="text-xs font-bold text-text-main">Análisis Causa Raíz (RCA)</h4>
                  <p className="text-xs text-text-muted mt-0.5">
                    {subData?.limits.rca_postmortem
                      ? 'Gestión estructurada de incidentes y post-mortem.'
                      : 'Disponible a partir del plan Pro.'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Historial de Facturación & Comprobantes */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-text-main uppercase tracking-wider flex items-center gap-2">
                  <FileText size={16} className="text-accent-blue" />
                  Historial de Facturación & Recibos
                </h3>
                <p className="text-xs text-text-dim mt-0.5">
                  La integración de facturación todavía no está configurada.
                </p>
              </div>
            </div>

            {isLoadingInvoices ? (
              <ModuleListSkeleton
                embedded
                viewMode="table"
                density="compact"
                count={3}
                columns={2}
                hasCheckbox={false}
                label="Cargando historial de facturación..."
              />
            ) : (
              <div className="p-8 text-center text-xs text-text-dim border border-dashed border-border-base rounded-xl">
                Facturación no disponible. No hay comprobantes ni pagos confirmados.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. Tab 3: Equipo & Accesos */}
      {activeTab === 'team' && (
        <div className="space-y-6">
          {/* Quota Exceeded Banner */}
          {usage?.team_members?.is_exceeded && (
            <div className="p-4 rounded-2xl bg-warn/10 border border-warn/30 flex items-start justify-between gap-4 animate-in fade-in">
              <div className="flex items-start gap-3">
                <AlertCircle className="text-warn shrink-0 mt-0.5" size={18} />
                <div>
                  <h4 className="text-xs font-bold text-text-main">
                    Límite de Miembros de Equipo Alcanzado ({usage.team_members.current} / {usage.team_members.limit})
                  </h4>
                  <p className="text-xs text-text-muted mt-0.5">
                    Tu plan {subData?.plan_name || 'Free'} ha alcanzado la cuota máxima de miembros permitida.
                    Para invitar a nuevos operadores o ingenieros, actualiza a un plan superior.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowUpgradeModal(true)}
                className="shrink-0 px-4 py-1.5 rounded-xl text-xs font-bold bg-warn text-accent-fg hover:bg-warn transition-colors shadow-sm cursor-pointer"
              >
                Subir de Plan
              </button>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-text-main">Directorio de Operadores & Miembros</h3>
              <p className="text-xs text-text-muted mt-0.5">
                Gestiona los ingenieros con acceso a esta organización y asigna roles RBAC.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                if (usage?.team_members?.is_exceeded) {
                  setShowUpgradeModal(true);
                } else {
                  setShowInviteModal(true);
                }
              }}
              className="inline-flex items-center gap-1.5 bg-accent text-accent-fg font-semibold px-4 py-2 rounded-full text-xs hover:bg-accent/90 transition-colors cursor-pointer"
            >
              <UserPlus size={14} />
              <span>Invitar miembro</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <input
              type="search"
              aria-label="Buscar integrante"
              placeholder="Buscar integrante por nombre o correo..."
              className="w-full sm:max-w-sm bg-surface border border-border-input rounded-full px-4 py-2 text-xs text-fg placeholder:text-muted focus-visible:outline-none focus-visible:border-accent"
              value={memberSearch}
              onChange={(e) => {
                setMemberSearch(e.target.value);
                setMemberPage(1);
              }}
            />
          </div>

          {/* Members Table */}
          <div className="bg-surface border border-border rounded-2xl overflow-hidden shadow-sm">
            {isLoadingMembers ? (
              <ModuleListSkeleton
                embedded
                viewMode="table"
                density="compact"
                count={5}
                columns={3}
                hasCheckbox={false}
                label="Cargando miembros de la organización..."
              />
            ) : members?.length === 0 ? (
              <div className="p-12 text-center text-muted text-xs">
                No hay otros miembros registrados en esta organización.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className={`${TABLE_HEAD_ROW} border-b border-border text-muted font-medium`}>
                      <th className={`${TABLE_HEAD_CELL} w-full`}>Usuario</th>
                      <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Rol RBAC</th>
                      <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Estado</th>
                      <th className={`${TABLE_HEAD_CELL} whitespace-nowrap`}>Fecha de alta</th>
                      <th className={`${TABLE_HEAD_CELL} text-right whitespace-nowrap`}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {members?.map((m) => (
                      <tr
                        key={m.id}
                        className={`${getTableRowClass('compact')} [&_td]:py-0 hover:bg-surface-2/60 transition-colors group`}
                      >
                        <td className={`${TABLE_CELL} w-full max-w-0`}>
                          <div className="py-1 min-w-0">
                            <div className="font-medium text-sm text-fg truncate">
                              {m.first_name || m.last_name
                                ? `${m.first_name} ${m.last_name}`.trim()
                                : m.email}
                            </div>
                            <div className="text-xs text-muted font-mono truncate">{m.email}</div>
                          </div>
                        </td>
                        <td className={`${TABLE_CELL} whitespace-nowrap`}>
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-medium border ${
                              m.role === 'admin'
                                ? 'bg-accent/10 text-accent border-accent/30'
                                : 'bg-surface-2 text-muted border-border-input'
                            }`}
                          >
                            {m.role === 'admin' ? 'Administrador' : 'Operador'}
                          </span>
                        </td>
                        <td className={`${TABLE_CELL} whitespace-nowrap`}>
                          <StatusPill
                            tone={m.status_code === 'active' ? 'success' : 'warning'}
                            shape={m.status_code === 'active' ? 'check' : 'clock'}
                            label={
                              m.status_label || (m.status_code === 'active' ? 'Activo' : 'Pendiente')
                            }
                            size="xs"
                          />
                        </td>
                        <td className={`${TABLE_CELL} whitespace-nowrap text-xs text-muted tabular-nums`}>
                          {m.date_joined ? (
                            <span title={formatExactDate(m.date_joined)}>
                              {formatUserDateTime(m.date_joined)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className={`${TABLE_CELL} text-right whitespace-nowrap`}>
                          {currentUser?.id !== m.id && (
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  confirm(
                                    `¿Estás seguro de revocar y eliminar el acceso para ${m.email}?`
                                  )
                                ) {
                                  revokeMutation.mutate(m.id);
                                }
                              }}
                              className={`${TABLE_ACTION_BTN} ml-auto text-muted hover:text-down hover:bg-down/10`}
                              title="Revocar acceso"
                              aria-label={`Revocar acceso a ${m.email}`}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <DirectoryPagination
            directory={{
              page: memberPage,
              setPage: setMemberPage,
              meta: memberDirectory?.meta,
              isFetching: isFetchingMembers,
              isError: isErrorMembers,
            }}
          />
        </div>
      )}
      {/* Upgrade Plan Modal */}
      <UpgradePlanModal
        isOpen={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        currentTier={subData?.plan_tier || 'pro'}
        subscriptionSummary={subData}
      />



      {/* Invite Member Modal */}
      {showInviteModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[rgb(0_0_0/var(--overlay-alpha))] backdrop-blur-md">
          <div className="bg-bg-card border border-border-base rounded-3xl w-full max-w-md p-6 shadow-2xl animate-in zoom-in-95 duration-150">
            <h3 className="text-lg font-bold text-text-main mb-1 flex items-center gap-2">
              <UserPlus size={18} className="text-accent-green" />
              Invitar Nuevo Miembro
            </h3>
            <p className="text-xs text-text-muted mb-4">
              Se enviará un enlace de activación por correo para unirse a esta organización.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                inviteMutation.mutate({
                  email: inviteEmail.trim(),
                  first_name: inviteFirstName.trim(),
                  last_name: inviteLastName.trim(),
                  role: inviteRole,
                });
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">
                  Correo Electrónico *
                </label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="operador@empresa.com"
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5">Nombre</label>
                  <input
                    type="text"
                    value={inviteFirstName}
                    onChange={(e) => setInviteFirstName(e.target.value)}
                    placeholder="Juan"
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5">Apellido</label>
                  <input
                    type="text"
                    value={inviteLastName}
                    onChange={(e) => setInviteLastName(e.target.value)}
                    placeholder="Pérez"
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-text-muted mb-1.5">Rol de Acceso</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="w-full bg-bg-dark border border-border-base rounded-xl px-4 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                >
                  <option value="member">Operador (Monitoreo & Acciones)</option>
                  <option value="admin">Administrador (Control total de la Organización)</option>
                </select>
              </div>

              <div className="flex justify-end gap-2.5 pt-4 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  className="px-4 py-2 text-xs font-medium text-fg rounded-full border border-border-input bg-surface hover:border-accent transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={inviteMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-accent text-accent-fg rounded-full hover:bg-accent/90 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {inviteMutation.isPending && <Loader2 size={14} className="animate-spin" />}
                  <span>Enviar invitación</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
