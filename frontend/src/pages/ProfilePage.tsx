import { useProfileWorkspace } from './workspaces/useProfileWorkspace';
import { useTheme } from '../hooks/useTheme';
import ConfirmDelete from '../components/common/ConfirmDelete';
import NOCPageHeader from '../components/common/noc/NOCPageHeader';
import {
  ModuleListSkeleton,
  StatusPill,
  formatExactDate,
  formatUserDateTime,
} from '../components/common/module';
import PasswordStrengthMeter from '../components/profile/PasswordStrengthMeter';
import CreateTokenModal from '../components/profile/CreateTokenModal';
import ChangeEmailForm from '../components/profile/ChangeEmailForm';
import UserActivityTab from '../components/profile/UserActivityTab';
import TwoFactorModal from '../components/profile/TwoFactorModal';
import Disable2FAModal from '../components/profile/Disable2FAModal';
import {
  User as UserIcon,
  Lock,
  Key,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Plus,
  Trash2,
  ShieldCheck,
  RefreshCw,
  Clock,
  Sliders,
  Volume2,
  Users,
  Crown,
  Eye,
  EyeOff,
  LogOut,
  Laptop,
  Activity,
  ShieldAlert,
  Phone,
  Mail,
  Check,
  Palette,
} from 'lucide-react';


const TIMEZONES = [
  'America/Guatemala',
  'America/Mexico_City',
  'America/Bogota',
  'America/Lima',
  'America/Santiago',
  'America/Buenos_Aires',
  'America/New_York',
  'UTC',
  'Europe/Madrid',
  'Asia/Tokyo',
];

export default function ProfilePage() {
  const { preference: themePreference, setPreference: setThemePreference, options: themeOptions } = useTheme();
 const {logout, activeTab, setActiveTab, firstName, setFirstName, lastName, setLastName, email, phoneNumber, setPhoneNumber, profileMsg, oldPassword, setOldPassword, newPassword, setNewPassword, confirmPassword, setConfirmPassword, showOldPassword, setShowOldPassword, showNewPassword, setShowNewPassword, showConfirmPassword, setShowConfirmPassword, securityMsg, revokeSessionsMsg, soundAlerts, setSoundAlerts, userTimezone, setUserTimezone, preferencesMsg, liveTime, showTokenModal, setShowTokenModal, deleteTokenTarget, setDeleteTokenTarget, show2FAModal, setShow2FAModal, showDisable2FAModal, setShowDisable2FAModal, totpSetupData, setTotpSetupData, isSettingUp2FA, enrollmentPassword, setEnrollmentPassword, meData, isLoadingMe, refetchMe, apiTokens, isLoadingTokens, playNOCChime, updateProfileMutation, changePasswordMutation, revokeSessionsMutation, handleInitiate2FA, verify2FAMutation, disable2FAMutation, updatePreferencesMutation, createTokenMutation, deleteTokenMutation, handlePasswordSubmit, userInitials, isAdmin, isTeamLeadInAny} = useProfileWorkspace();


  if (isLoadingMe) {
    return (
      <div
        role="status"
        aria-label="Cargando perfil operativo..."
        className="compact-workspace space-y-5 font-sans pb-12 animate-pulse"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="h-6 w-48 rounded-md bg-surface-2" />
            <div className="h-3.5 w-80 rounded-md bg-surface-2/70" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-28 rounded-full bg-surface-2" />
            <div className="h-8 w-28 rounded-full bg-surface-2" />
          </div>
        </div>
        <div className="flex gap-4 border-b border-border pb-3">
          <div className="h-4 w-32 rounded bg-surface-2" />
          <div className="h-4 w-28 rounded bg-surface-2" />
          <div className="h-4 w-28 rounded bg-surface-2" />
          <div className="h-4 w-24 rounded bg-surface-2" />
        </div>
        <div className="bg-surface border border-border rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-surface-2 shrink-0" />
            <div className="space-y-2 flex-1">
              <div className="h-4 w-48 rounded bg-surface-2" />
              <div className="h-3 w-64 rounded bg-surface-2/70" />
            </div>
          </div>
        </div>
        <div className="bg-surface border border-border rounded-2xl p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="h-11 rounded-xl bg-surface-2" />
            <div className="h-11 rounded-xl bg-surface-2" />
            <div className="h-11 rounded-xl bg-surface-2" />
            <div className="h-11 rounded-xl bg-surface-2" />
          </div>
        </div>
        <span className="sr-only">Cargando perfil operativo...</span>
      </div>
    );
  }


  return (
    <div className="compact-workspace space-y-5 w-full font-sans pb-12 animate-in fade-in duration-300">
      {/* 1. Header con NOCPageHeader */}
      <NOCPageHeader
        title="Mi perfil"
        description="Gestión de credenciales, cuadrillas operativas, preferencias del sistema y tokens de integración."
        icon={<UserIcon size={22} />}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => refetchMe()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-border-input bg-surface hover:border-accent text-fg text-xs font-medium transition-colors cursor-pointer"
              title="Refrescar datos del perfil"
            >
              <RefreshCw size={13} />
              <span>Sincronizar</span>
            </button>
            <button
              type="button"
              onClick={() => logout()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-down/30 bg-down/10 text-down hover:bg-down/20 text-xs font-semibold transition-colors cursor-pointer"
              title="Cerrar sesión en este dispositivo"
            >
              <LogOut size={13} />
              <span>Cerrar sesión</span>
            </button>
          </div>
        }
      />

      {/* 2. Selector de 5 Pestañas Subrayadas */}
      <div
        role="tablist"
        aria-label="Secciones de perfil"
        className="flex items-center gap-1 border-b border-border overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'personal'}
          onClick={() => setActiveTab('personal')}
          className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
            activeTab === 'personal'
              ? 'border-accent text-fg font-semibold'
              : 'border-transparent text-muted hover:text-fg font-medium'
          }`}
        >
          <UserIcon size={14} />
          <span>Datos personales</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'security'}
          onClick={() => setActiveTab('security')}
          className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
            activeTab === 'security'
              ? 'border-accent text-fg font-semibold'
              : 'border-transparent text-muted hover:text-fg font-medium'
          }`}
        >
          <Lock size={14} />
          <span>Seguridad y contraseña</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'preferences'}
          onClick={() => setActiveTab('preferences')}
          className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
            activeTab === 'preferences'
              ? 'border-accent text-fg font-semibold'
              : 'border-transparent text-muted hover:text-fg font-medium'
          }`}
        >
          <Sliders size={14} />
          <span>Preferencias</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tokens'}
          onClick={() => setActiveTab('tokens')}
          className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
            activeTab === 'tokens'
              ? 'border-accent text-fg font-semibold'
              : 'border-transparent text-muted hover:text-fg font-medium'
          }`}
        >
          <Key size={14} />
          <span>API Tokens ({apiTokens.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'activity'}
          onClick={() => setActiveTab('activity')}
          className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs border-0 border-b-2 transition-colors cursor-pointer shrink-0 ${
            activeTab === 'activity'
              ? 'border-accent text-fg font-semibold'
              : 'border-transparent text-muted hover:text-fg font-medium'
          }`}
        >
          <Activity size={14} />
          <span>Bitácora de actividad</span>
        </button>
      </div>

      {/* 3. CONTENIDO DE PESTAÑAS */}

      {/* TAB 1: DATOS PERSONALES & CUADRILLAS */}
      {activeTab === 'personal' && (
        <div className="space-y-6">
          {/* Banner Horizontal Compacto del Usuario */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-linear-to-br from-accent-green/20 to-accent-blue/20 border-2 border-accent-green/30 flex items-center justify-center text-xl font-black text-accent-green font-mono shadow-md shrink-0">
                {userInitials}
              </div>

              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-lg font-bold text-text-main">
                    {firstName} {lastName}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                      isAdmin
                        ? 'bg-accent-purple/10 border-accent-purple/30 text-accent-purple'
                        : 'bg-accent-blue/10 border-accent-blue/30 text-accent-blue'
                    }`}
                  >
                    <ShieldCheck size={12} />
                    {isAdmin ? 'Administrador' : 'Operador de Turno'}
                  </span>
                  {isTeamLeadInAny && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-warn/10 border border-warn/30 text-warn">
                      <Crown size={12} />
                      Team Lead
                    </span>
                  )}
                </div>
                <p className="text-xs text-text-dim font-mono mt-1">{email}</p>
              </div>
            </div>

            <div className="flex items-center gap-5 sm:gap-7 text-xs text-text-dim border-t md:border-t-0 md:border-l border-border-base pt-3 md:pt-0 md:pl-6 w-full md:w-auto justify-between md:justify-start">
              <div>
                <span className="text-xs uppercase font-mono tracking-wider text-text-dim block">
                  Organización
                </span>
                <span className="text-xs font-semibold text-text-main mt-0.5 block truncate max-w-[130px]">
                  {meData?.organization?.name || 'Sentinel'}
                </span>
              </div>
              <div>
                <span className="text-xs uppercase font-mono tracking-wider text-text-dim block">
                  Huso Horario
                </span>
                <span className="text-xs font-mono text-text-main mt-0.5 block truncate max-w-[140px]">
                  {userTimezone}
                </span>
              </div>
              <div>
                <span className="text-xs uppercase font-mono tracking-wider text-text-dim block">
                  Estado
                </span>
                <span className="text-xs font-semibold text-accent-green mt-0.5 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent-green animate-pulse" />
                  {meData?.is_active ? 'Activo' : 'Inactivo'}
                </span>
              </div>
            </div>
          </div>

          {/* Formulario Unificado de Información Personal & Contacto */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-6 sm:p-7 shadow-sm space-y-6">
            <div>
              <h2 className="text-base font-bold text-text-main flex items-center gap-2">
                <UserIcon size={18} className="text-accent-green" />
                Información Personal & Contacto Operativo
              </h2>
              <p className="text-xs text-text-dim mt-0.5">
                Datos identificatorios utilizados en la asignación de incidentes y bitácoras del sistema
              </p>
            </div>

            {profileMsg && (
              <div
                className={`p-3.5 rounded-xl flex items-center gap-2.5 text-xs border font-sans ${
                  profileMsg.type === 'success'
                    ? 'bg-accent-green/10 border-accent-green/30 text-accent-green'
                    : 'bg-accent-red/10 border-accent-red/30 text-accent-red'
                }`}
              >
                {profileMsg.type === 'success' ? (
                  <CheckCircle2 size={16} className="shrink-0" />
                ) : (
                  <AlertCircle size={16} className="shrink-0" />
                )}
                <span>{profileMsg.text}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateProfileMutation.mutate();
              }}
              className="space-y-6 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5">
                    Nombre <span className="text-accent-red">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5">
                    Apellido <span className="text-accent-red">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-sm text-text-main focus:outline-none focus:border-accent-green"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5 flex items-center gap-1.5">
                    <Mail size={13} /> Correo Electrónico <span className="text-accent-red">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    readOnly
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                  />
                  <ChangeEmailForm />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5 flex items-center gap-1.5">
                    <Phone size={13} className="text-accent-yellow" /> Teléfono / Pager On-Call (Guardia)
                  </label>
                  <input
                    type="tel"
                    placeholder="ej. +502 5555-1234 / Ext 402"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                  />
                  <p className="text-xs text-text-dim mt-1">
                    Número de escalación para avisos telefónicos o guardias 24/7 de incidentes P1.
                  </p>
                </div>
              </div>

              {/* Sección Mis Cuadrillas de Trabajo */}
              <div className="pt-4 border-t border-border-base">
                <label className="block text-xs font-semibold text-text-muted mb-2 flex items-center gap-1.5">
                  <Users size={14} className="text-accent-blue" />
                  Mis Cuadrillas de Trabajo Asignadas
                </label>

                {meData?.teams && meData.teams.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {meData.teams.map((t) => (
                      <div
                        key={t.id}
                        className="p-3 bg-bg-dark border border-border-base rounded-xl flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="w-3.5 h-3.5 rounded-full shrink-0 shadow-xs"
                            style={{ backgroundColor: t.color || '#10b981' }}
                          />
                          <div className="min-w-0">
                            <span className="font-semibold text-text-main text-xs truncate block">
                              {t.name}
                            </span>
                            <span className="text-xs text-text-dim font-mono">
                              ID: {t.id.slice(0, 8)}
                            </span>
                          </div>
                        </div>

                        {t.is_lead ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-warn/10 border border-warn/30 text-warn shrink-0">
                            <Crown size={11} />
                            Team Lead
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-bg-card border border-border-base text-text-dim shrink-0">
                            Miembro
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3.5 bg-bg-dark border border-border-base rounded-xl text-text-dim text-xs">
                    No estás asignado a ninguna cuadrilla de guardia actualmente. Los administradores pueden asignarte en el módulo de Gestión de Cuadrillas.
                  </div>
                )}
              </div>

              {/* Matriz de Permisos RBAC Explicativa */}
              <div className="pt-4 border-t border-border-base">
                <label className="block text-xs font-semibold text-text-muted mb-2 flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-accent-purple" />
                  Matriz de Permisos del Rol ({isAdmin ? 'Administrador' : 'Operador'})
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-sans">
                  {[
                    { label: 'Monitoreo de Red & Uptime', desc: 'Ver métricas, gráficos e histórico', granted: true },
                    { label: 'Gestión de Incidentes & RCA', desc: 'Crear, investigar y documentar post-mortem', granted: true },
                    { label: 'Reconocimiento de Alertas', desc: 'Acknowledge, silenciar y resolver', granted: true },
                    { label: 'API Tokens Personales', desc: 'Generación y revocación de credenciales', granted: true },
                    { label: 'Configuración de Reglas de Alerta', desc: 'Crear y editar umbrales de detección', granted: isAdmin },
                    { label: 'Gestión de Cuadrillas & Usuarios', desc: 'Crear equipos y asignar roles', granted: isAdmin },
                  ].map((perm, idx) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded-xl border flex items-start gap-2 ${
                        perm.granted
                          ? 'bg-bg-dark/80 border-border-base text-text-main'
                          : 'bg-bg-dark/30 border-border-base/40 text-text-dim opacity-60'
                      }`}
                    >
                      <CheckCircle2
                        size={14}
                        className={`shrink-0 mt-0.5 ${perm.granted ? 'text-accent-green' : 'text-text-dim'}`}
                      />
                      <div>
                        <div className="font-semibold">{perm.label}</div>
                        <div className="text-xs text-text-dim mt-0.5">{perm.desc}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-border-base flex justify-end">
                <button
                  type="submit"
                  disabled={updateProfileMutation.isPending}
                  className="flex items-center gap-2 px-5 py-2.5 bg-accent-green text-accent-fg font-bold rounded-full text-xs hover:bg-accent-green/90 transition-all shadow-md shadow-accent-green/20 disabled:opacity-50 cursor-pointer"
                >
                  {updateProfileMutation.isPending ? (
                    <Loader2 className="animate-spin" size={15} />
                  ) : (
                    <Save size={15} />
                  )}
                  Guardar Cambios de Perfil
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TAB 2: SEGURIDAD, CONTRASEÑA & SESIONES */}
      {activeTab === 'security' && (
        <div className="space-y-6">
          {/* Tarjeta de Autenticación en Dos Pasos (2FA / TOTP) */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-6 sm:p-7 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div
                  className={`p-3 rounded-2xl border ${
                    meData?.is_2fa_enabled
                      ? 'bg-accent-green/10 border-accent-green/30 text-accent-green'
                      : 'bg-accent-yellow/10 border-accent-yellow/30 text-accent-yellow'
                  }`}
                >
                  <ShieldCheck size={26} />
                </div>
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-base font-bold text-text-main">
                      Autenticación en Dos Pasos (2FA / TOTP)
                    </h3>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                        meData?.is_2fa_enabled
                          ? 'bg-accent-green/10 border-accent-green/30 text-accent-green'
                          : 'bg-accent-yellow/10 border-accent-yellow/30 text-accent-yellow'
                      }`}
                    >
                      {meData?.is_2fa_enabled ? 'Activado & Protegido' : 'Desactivado'}
                    </span>
                    {meData?.organization?.require_2fa && !meData?.is_2fa_enabled && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold border bg-accent-red/10 border-accent-red/30 text-accent-red">
                        Obligatorio por Organización
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-text-dim mt-0.5">
                    {meData?.is_2fa_enabled
                      ? `Tu cuenta está blindada con códigos temporales RFC 6238. Códigos de recuperación restantes: ${meData?.backup_codes_remaining ?? 10}`
                      : meData?.organization?.require_2fa
                      ? 'Tu organización exige activar 2FA de forma obligatoria para proteger el acceso a los servicios.'
                      : 'Protege tu acceso contra ataques de fuerza bruta requiriendo un código de 6 dígitos en tu móvil al iniciar sesión'}
                  </p>
                </div>
              </div>

              <div>
                {meData?.is_2fa_enabled && meData?.is_superuser ? (
                  <p className="text-xs text-text-muted">El 2FA es obligatorio para administrar la plataforma.</p>
                ) : meData?.is_2fa_enabled ? (
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setShowDisable2FAModal(true)}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-accent-red bg-accent-red/10 border border-accent-red/30 hover:bg-accent-red/20 transition-colors cursor-pointer"
                    >
                      Desactivar 2FA
                    </button>
                    <button
                      type="button"
                      onClick={() => handleInitiate2FA(true)}
                      disabled={isSettingUp2FA}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-text-main bg-surface-2 border border-border-base hover:bg-fg/10 transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      {isSettingUp2FA && <Loader2 className="animate-spin" size={13} />}
                      <span>Reconfigurar / Nuevos Códigos</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {meData?.is_superuser && <label className="block space-y-1 text-xs text-text-muted">
                      <span>Contraseña actual</span>
                      <input type="password" autoComplete="current-password" maxLength={256}
                        className="block w-full rounded-xl border border-border-base bg-bg-dark px-3 text-sm text-text-main"
                        value={enrollmentPassword} onChange={event => setEnrollmentPassword(event.target.value)} />
                    </label>}
                  <button
                    type="button"
                    onClick={() => handleInitiate2FA(false)}
                    disabled={isSettingUp2FA || (meData?.is_superuser && !enrollmentPassword)}
                    className="flex items-center gap-2 px-5 py-2.5 bg-accent-green text-accent-fg font-bold rounded-xl text-xs hover:bg-accent-green/90 transition-all shadow-md shadow-accent-green/20 cursor-pointer disabled:opacity-50"
                  >
                    {isSettingUp2FA ? (
                      <Loader2 className="animate-spin" size={15} />
                    ) : (
                      <ShieldCheck size={15} />
                    )}
                    <span>Configurar Autenticación 2FA</span>
                  </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* Formulario de Cambio de Contraseña */}
            <div className="lg:col-span-2 bg-bg-card border border-border-base rounded-2xl p-6 sm:p-7 shadow-sm space-y-6">
              <div>
                <h2 className="text-base font-bold text-text-main flex items-center gap-2">
                  <Lock size={18} className="text-accent-green" />
                  Actualización de Contraseña
                </h2>
                <p className="text-xs text-text-dim mt-0.5">
                  Ingresa tu contraseña actual y define una nueva clave con alta entropía criptográfica
                </p>
              </div>

              {securityMsg && (
                <div
                  className={`p-3.5 rounded-xl flex items-center gap-2.5 text-xs border font-sans ${
                    securityMsg.type === 'success'
                      ? 'bg-accent-green/10 border-accent-green/30 text-accent-green'
                      : 'bg-accent-red/10 border-accent-red/30 text-accent-red'
                  }`}
                >
                  {securityMsg.type === 'success' ? (
                    <CheckCircle2 size={16} className="shrink-0" />
                  ) : (
                    <AlertCircle size={16} className="shrink-0" />
                  )}
                  <span>{securityMsg.text}</span>
                </div>
              )}

              <form onSubmit={handlePasswordSubmit} className="space-y-4 text-xs">
                {/* Old Password */}
                <div>
                  <label className="block text-xs font-semibold text-text-muted mb-1.5">
                    Contraseña Actual <span className="text-accent-red">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showOldPassword ? 'text' : 'password'}
                      required
                      value={oldPassword}
                      onChange={(e) => setOldPassword(e.target.value)}
                      className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOldPassword(!showOldPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-text-dim hover:text-text-main transition-colors"
                    >
                      {showOldPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* New Password */}
                  <div>
                    <label className="block text-xs font-semibold text-text-muted mb-1.5">
                      Nueva Contraseña <span className="text-accent-red">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-text-dim hover:text-text-main transition-colors"
                      >
                        {showNewPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  {/* Confirm Password */}
                  <div>
                    <label className="block text-xs font-semibold text-text-muted mb-1.5">
                      Confirmar Nueva Contraseña <span className="text-accent-red">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-text-dim hover:text-text-main transition-colors"
                      >
                        {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Reactive Password Strength Meter */}
                <PasswordStrengthMeter password={newPassword} />

                <div className="pt-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={changePasswordMutation.isPending || !newPassword || newPassword !== confirmPassword}
                    className="flex items-center gap-2 px-5 py-2.5 bg-accent-green text-accent-fg font-bold rounded-full text-xs hover:bg-accent-green/90 transition-all shadow-md shadow-accent-green/20 disabled:opacity-50 cursor-pointer"
                  >
                    {changePasswordMutation.isPending ? (
                      <Loader2 className="animate-spin" size={15} />
                    ) : (
                      <Key size={15} />
                    )}
                    Actualizar Contraseña
                  </button>
                </div>
              </form>
            </div>

            {/* Sesión & Dispositivos */}
            <div className="bg-bg-card border border-border-base rounded-2xl p-6 sm:p-7 shadow-sm flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div>
                  <h3 className="text-base font-bold text-text-main flex items-center gap-2">
                    <Laptop size={18} className="text-accent-blue" />
                    Sesión & Dispositivos
                  </h3>
                  <p className="text-xs text-text-dim mt-0.5">
                    Control de sesiones abiertas y tokens de refresco
                  </p>
                </div>

                {revokeSessionsMsg && (
                  <div
                    className={`p-3 rounded-xl flex items-center gap-2 text-xs border ${
                      revokeSessionsMsg.type === 'success'
                        ? 'bg-accent-green/10 border-accent-green/30 text-accent-green'
                        : 'bg-accent-red/10 border-accent-red/30 text-accent-red'
                    }`}
                  >
                    <CheckCircle2 size={15} className="shrink-0" />
                    <span>{revokeSessionsMsg.text}</span>
                  </div>
                )}

                <div className="p-3.5 bg-bg-dark border border-border-base rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-text-main flex items-center gap-1.5">
                      <Laptop size={13} className="text-accent-green" /> Este Navegador
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-accent-green/10 text-accent-green border border-accent-green/30">
                      En línea
                    </span>
                  </div>
                  <div className="text-xs text-muted font-mono">
                    Último login:{' '}
                    {meData?.last_login ? (
                      <span title={formatExactDate(meData.last_login)}>
                        {formatUserDateTime(meData.last_login)}
                      </span>
                    ) : (
                      'Sesión activa'
                    )}
                  </div>
                </div>

                <div className="p-3 bg-bg-dark/60 border border-border-base/70 rounded-xl text-xs text-text-dim leading-relaxed">
                  Si detectas actividad inusual o utilizaste una computadora compartida, puedes invalidar de inmediato todas las sesiones remotas fuera de este navegador.
                </div>
              </div>

              <div className="pt-2 border-t border-border-base">
                <button
                  type="button"
                  onClick={() => revokeSessionsMutation.mutate()}
                  disabled={revokeSessionsMutation.isPending}
                  className="w-full py-2.5 px-4 rounded-full border border-accent-red/40 bg-accent-red/10 text-accent-red hover:bg-accent-red/20 text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  {revokeSessionsMutation.isPending ? (
                    <Loader2 className="animate-spin" size={14} />
                  ) : (
                    <ShieldAlert size={14} />
                  )}
                  Cerrar Otras Sesiones Remotas
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PREFERENCIAS OPERATIVAS */}
      {activeTab === 'preferences' && (
        <div className="bg-bg-card border border-border-base rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
          <div>
            <h2 className="text-base font-bold text-text-main flex items-center gap-2">
              <Sliders size={18} className="text-accent-green" />
              Preferencias Operativas del Operador
            </h2>
            <p className="text-xs text-text-dim mt-0.5">
              Personaliza el comportamiento sonoro de alertas de consola y el huso horario de visualización
            </p>
          </div>

          {preferencesMsg && (
            <div
              className={`p-3.5 rounded-xl flex items-center gap-2.5 text-xs border font-sans ${
                preferencesMsg.type === 'success'
                  ? 'bg-accent-green/10 border-accent-green/30 text-accent-green'
                  : 'bg-accent-red/10 border-accent-red/30 text-accent-red'
              }`}
            >
              {preferencesMsg.type === 'success' ? (
                <CheckCircle2 size={16} className="shrink-0" />
              ) : (
                <AlertCircle size={16} className="shrink-0" />
              )}
              <span>{preferencesMsg.text}</span>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              updatePreferencesMutation.mutate();
            }}
            className="space-y-6 text-xs"
          >
            {/* 0. Apariencia y Tema Personal */}
            <div className="p-4 bg-bg-dark border border-border-base rounded-2xl space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-accent/15 border border-accent/30 flex items-center justify-center text-accent shrink-0">
                  <Palette size={20} />
                </div>
                <div>
                  <div className="font-bold text-sm text-fg">
                    Apariencia de la consola
                  </div>
                  <p className="text-xs text-muted mt-0.5 leading-relaxed">
                    Elige el tema visual para tu cuenta. Se aplica al instante y se sincroniza en todos tus dispositivos.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {themeOptions.map((opt) => {
                  const active = themePreference === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => void setThemePreference(opt.value)}
                      aria-pressed={active}
                      className={`flex items-center justify-between gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-accent bg-accent/15 text-accent'
                          : 'border-border bg-surface hover:bg-surface-2 text-fg'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="inline-flex h-6 w-6 shrink-0 items-end justify-end overflow-hidden rounded-full border border-border-input p-0.5"
                          style={{ background: opt.swatchBg }}
                          aria-hidden="true"
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: opt.swatchAccent }}
                          />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold truncate">{opt.label}</span>
                          <span className="block text-[11px] text-muted truncate">{opt.description}</span>
                        </span>
                      </span>
                      {active ? <Check size={14} className="shrink-0 text-accent" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 1. Alerta Sonora del NOC */}
            <div className="p-4 bg-bg-dark border border-border-base rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-accent-green/10 border border-accent-green/20 flex items-center justify-center text-accent-green shrink-0">
                  <Volume2 size={20} />
                </div>
                <div>
                  <div className="font-bold text-sm text-text-main flex items-center gap-2">
                    Sonido de Alerta (Audio Chime)
                    <span className="px-2 py-0.2 rounded-full text-xs font-bold bg-accent-green/10 text-accent-green border border-accent-green/30">
                      Sintetizador Web Audio
                    </span>
                  </div>
                  <p className="text-xs text-text-dim mt-1 leading-relaxed max-w-lg">
                    Emite un tono acústico dual-tone en el navegador cuando se detecten caídas de servicio o incidentes críticos mientras tienes la consola abierta.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 self-end sm:self-auto shrink-0">
                <button
                  type="button"
                  onClick={playNOCChime}
                  className="px-3 py-1.5 rounded-full border border-border-base bg-bg-card hover:bg-bg-card-hover text-text-main text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="Reproducir muestra de sonido"
                >
                  <Volume2 size={13} className="text-accent-green" />
                  Probar Tono
                </button>

                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={soundAlerts}
                    onChange={(e) => setSoundAlerts(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-border-input peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-accent-fg after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-accent-fg after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-accent"></div>
                </label>
              </div>
            </div>

            {/* 3. Huso Horario Personal con Reloj en Vivo */}
            <div className="space-y-3 pt-2">
              <label className="block text-xs font-bold text-text-muted flex items-center gap-1.5">
                <Clock size={14} className="text-accent-blue" />
                Huso Horario Personal del Operador
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <select
                    value={userTimezone}
                    onChange={(e) => setUserTimezone(e.target.value)}
                    className="w-full bg-bg-dark border border-border-base rounded-xl px-3.5 py-2.5 text-sm text-text-main font-mono focus:outline-none focus:border-accent-green"
                  >
                    {TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-text-dim mt-1.5">
                    Se utilizará para proyectar gráficos, líneas de tiempo y bitácoras en tu zona local.
                  </p>
                </div>

                <div className="bg-bg-dark border border-border-base rounded-xl p-3 flex flex-col justify-center items-center text-center">
                  <span className="text-xs text-text-dim font-mono">Reloj en Vivo ({userTimezone}):</span>
                  <span className="text-base font-bold font-mono text-accent-green mt-0.5">
                    {liveTime || '--:--:--'}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-border-base flex justify-end">
              <button
                type="submit"
                disabled={updatePreferencesMutation.isPending}
                className="flex items-center gap-2 px-5 py-2.5 bg-accent-green text-accent-fg font-bold rounded-full text-xs hover:bg-accent-green/90 transition-all shadow-md shadow-accent-green/20 disabled:opacity-50 cursor-pointer"
              >
                {updatePreferencesMutation.isPending ? (
                  <Loader2 className="animate-spin" size={15} />
                ) : (
                  <Save size={15} />
                )}
                Guardar Preferencias Operativas
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 4: API TOKENS */}
      {activeTab === 'tokens' && (
        <div className="bg-bg-card border border-border-base rounded-2xl p-6 sm:p-7 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-border-base pb-4">
            <div>
              <h2 className="text-base font-bold text-text-main flex items-center gap-2">
                <Key size={18} className="text-accent-yellow" />
                API Tokens de Acceso Programático
              </h2>
              <p className="text-xs text-text-dim mt-0.5">
                Credenciales secretas para integrar scripts de monitoreo, bots o exportadores de métricas
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowTokenModal(true)}
              className="flex items-center gap-2 bg-accent-green text-accent-fg font-bold px-4 py-2 rounded-full text-xs hover:bg-accent-green/90 transition-all shadow-md shadow-accent-green/20 cursor-pointer"
            >
              <Plus size={15} />
              Generar Nuevo Token
            </button>
          </div>

          {isLoadingTokens ? (
            <ModuleListSkeleton
              embedded
              viewMode="table"
              density="compact"
              count={3}
              columns={2}
              hasCheckbox={false}
              label="Cargando API tokens..."
            />
          ) : apiTokens.length > 0 ? (
            <div className="space-y-3 font-sans text-xs">
              {apiTokens.map((t) => {
                return (
                  <div
                    key={t.id}
                    className="p-4 bg-surface-2/60 border border-border rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors hover:border-border-input"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-fg text-sm">{t.name}</span>

                        <StatusPill
                          tone={t.scope === 'read' ? 'neutral' : 'success'}
                          shape={t.scope === 'read' ? 'clock' : 'check'}
                          label={t.scope === 'read' ? 'Solo lectura' : 'Full access'}
                          size="xs"
                        />

                        {t.is_expired ? (
                          <StatusPill tone="danger" shape="error" label="Expirado" size="xs" />
                        ) : t.expires_at ? (
                          <span
                            className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-warn/10 border border-warn/30 text-warn"
                            title={formatExactDate(t.expires_at)}
                          >
                            Vence: {formatUserDateTime(t.expires_at)}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-surface border border-border text-muted">
                            Permanente
                          </span>
                        )}
                      </div>

                      <div className="text-muted text-xs flex items-center gap-3 flex-wrap">
                        <span title={formatExactDate(t.created_at)}>
                          Creado: {formatUserDateTime(t.created_at)}
                        </span>
                        <span>·</span>
                        <span title={t.last_used_at ? formatExactDate(t.last_used_at) : undefined}>
                          Último uso:{' '}
                          {t.last_used_at
                            ? formatUserDateTime(t.last_used_at)
                            : 'Nunca utilizado'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-start md:self-auto shrink-0">
                      <div className="bg-surface border border-border px-3 py-1.5 rounded-xl font-mono text-xs text-accent select-all truncate max-w-[240px]">
                        {t.token_prefix}••••••••••••••••
                      </div>

                      <button
                        type="button"
                        onClick={() => setDeleteTokenTarget(t)}
                        className="p-2 bg-down/10 border border-down/30 text-down hover:bg-down hover:text-accent-fg rounded-xl transition-colors cursor-pointer"
                        title="Revocar token"
                        aria-label={`Revocar token ${t.name}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-14 text-center text-text-dim font-mono text-xs border border-dashed border-border-base rounded-2xl">
              No tienes ningún API Token generado. Haz clic en "Generar Nuevo Token" para crear uno.
            </div>
          )}

          {/* Modal de Creación */}
          <CreateTokenModal
            isOpen={showTokenModal}
            onClose={() => setShowTokenModal(false)}
            onSubmit={async (payload) => {
              return await createTokenMutation.mutateAsync(payload);
            }}
            isLoading={createTokenMutation.isPending}
          />

          {/* Modal de Confirmación de Borrado */}
          <ConfirmDelete
            isOpen={!!deleteTokenTarget}
            itemName={deleteTokenTarget?.name || ''}
            isDeleting={deleteTokenMutation.isPending}
            onConfirm={() => deleteTokenTarget && deleteTokenMutation.mutate(deleteTokenTarget.id)}
            onClose={() => setDeleteTokenTarget(null)}
          />
        </div>
      )}

      {/* TAB 5: BITÁCORA DE ACTIVIDAD (AUDIT LOG) */}
      {activeTab === 'activity' && <UserActivityTab userId={meData?.id || ''} />}

      {/* MODALES DE 2FA */}
      <TwoFactorModal
        isOpen={show2FAModal}
        onClose={() => {
          setShow2FAModal(false);
          setEnrollmentPassword('');
          setTotpSetupData(null);
        }}
        setupData={totpSetupData}
        onVerify={async (code) => {
          return await verify2FAMutation.mutateAsync(code);
        }}
        onRegenerate={async () => {
          await handleInitiate2FA(true);
        }}
        isVerifying={verify2FAMutation.isPending}
        isRegenerating={isSettingUp2FA}
      />

      <Disable2FAModal
        isOpen={showDisable2FAModal}
        onClose={() => setShowDisable2FAModal(false)}
        onConfirm={async (password) => {
          await disable2FAMutation.mutateAsync(password);
        }}
        isLoading={disable2FAMutation.isPending}
      />
    </div>
  );
}
