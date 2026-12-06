import { apiFailure } from '../services/errors';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import type { PublicStatusData, ServiceStatusItem, ScheduledMaintenanceItem } from '../types/status_page';
import UptimeBar90Days from '../components/status_page/UptimeBar90Days';
import SubscribeModal from '../components/status_page/SubscribeModal';
import StatusBadge from '../components/common/StatusBadge';
import {
  ShieldCheck,
  AlertTriangle,
  XCircle,
  Calendar,
  Clock,
  Mail,
  Activity,
  CheckCircle2,
  Search,
  ChevronDown,
  ChevronUp,
  Layers,
  History,
  Info,
  ExternalLink,
  Bell,
  Radio,
  Globe,
  Plug,
  Server,
} from 'lucide-react';

export default function PublicStatusPage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [showSubscribeModal, setShowSubscribeModal] = useState(false);

  const { data: statusData, isLoading, isError, error } = useQuery<PublicStatusData>({
    queryKey: ['public-status-page', slug],
    queryFn: async () => {
      if (!slug) throw new Error('Slug no provisto');
      const response = await api.get(`status-page/public/${slug}/`);
      const resData = response.data?.data;
      if (!resData) {
        throw new Error('Página de estado no encontrada.');
      }
      return resData as PublicStatusData;
    },
    enabled: !!slug,
    refetchInterval: 30000,
  });

  const toggleCategory = (category: string) => {
    setCollapsedCategories((prev) => ({ ...prev, [category]: !prev[category] }));
  };

  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="Consultando estado de servicios..."
        className="min-h-screen bg-bg text-fg font-sans px-4 py-10"
      >
        <div className="max-w-4xl mx-auto space-y-6 animate-pulse">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-surface-2" />
              <div className="space-y-2">
                <div className="h-5 w-44 rounded bg-surface-2" />
                <div className="h-3 w-64 rounded bg-surface-2/70" />
              </div>
            </div>
            <div className="h-9 w-28 rounded-full bg-surface-2" />
          </div>
          <div className="h-20 w-full rounded-2xl bg-surface border border-border" />
          <div className="bg-surface border border-border rounded-2xl divide-y divide-border/60">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="p-4 flex items-center justify-between gap-4">
                <div className="space-y-1.5 flex-1">
                  <div className="h-4 w-48 rounded bg-surface-2" />
                  <div className="h-3 w-32 rounded bg-surface-2/70" />
                </div>
                <div className="h-5 w-24 rounded-full bg-surface-2" />
              </div>
            ))}
          </div>
        </div>
        <span className="sr-only">Consultando estado de servicios...</span>
      </div>
    );
  }

  if (isError || !statusData) {
    return (
      <div className="min-h-screen bg-bg-dark text-fg flex flex-col items-center justify-center p-4 font-sans">
        <div className="bg-bg-card border border-border-base rounded-3xl p-8 max-w-md text-center shadow-2xl space-y-4">
          <div className="w-14 h-14 rounded-full bg-down/10 border border-down/30 text-down flex items-center justify-center mx-auto">
            <XCircle size={32} />
          </div>
          <div>
            <h2 className="text-xl font-bold">Status Page No Disponible</h2>
            <p className="text-muted text-xs mt-1.5 leading-relaxed">
              {apiFailure(error).response?.data.message ||
                apiFailure(error).message ||
                'La página de estado solicitada no existe, es privada o ha sido suspendida.'}
            </p>
          </div>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-bg-card-hover hover:bg-bg-card-hover border border-border-base text-xs text-muted hover:text-fg transition-colors"
          >
            Volver al Inicio
          </a>
        </div>
      </div>
    );
  }

  const isOperational = statusData.system_status === 'operational';
  const isDegraded = statusData.system_status === 'degraded';
  const isUnknown = statusData.system_status === 'unknown';

  // Filter and group services
  const filteredServices = statusData.services.filter((s: ServiceStatusItem) => {
    const query = searchQuery.toLowerCase();
    return (
      s.name.toLowerCase().includes(query) ||
      (s.category && s.category.toLowerCase().includes(query))
    );
  });

  const groupedServices: Record<string, ServiceStatusItem[]> = {};
  filteredServices.forEach((service: ServiceStatusItem) => {
    const cat = service.category || 'Servicios Generales';
    if (!groupedServices[cat]) groupedServices[cat] = [];
    groupedServices[cat].push(service);
  });

  const getServiceTypeIcon = (type: string) => {
    switch (type) {
      case 'uptime':
        return <Globe size={14} className="text-ok shrink-0" />;
      case 'api':
        return <Plug size={14} className="text-warn shrink-0" />;
      default:
        return <Server size={14} className="text-muted shrink-0" />;
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-bg-dark text-fg font-sans selection:bg-ok selection:text-accent-fg">
      {/* 1. Header Navigation Bar */}
      <header className="border-b border-border-base/80 bg-bg-card backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-4 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-4">
          {/* Logo & Company Title */}
          <div className="flex items-center gap-3">
            {statusData.logo_url ? (
              <img
                src={statusData.logo_url}
                alt={statusData.company_name}
                className="h-9 w-auto max-w-[140px] rounded-xl object-contain border border-border-base bg-bg-dark p-1"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-ok/10 border border-ok/30 text-ok flex items-center justify-center font-bold text-sm">
                <Activity size={18} />
              </div>
            )}

            <div>
              <h1 className="text-base font-bold text-fg tracking-tight">
                {statusData.company_name}
              </h1>
              {statusData.description && (
                <p className="text-xs text-muted line-clamp-1">{statusData.description}</p>
              )}
            </div>
          </div>

          {/* Quick External Links & Subscribe */}
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {statusData.website_url && (
              <a
                href={statusData.website_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-bg-dark border border-border-base text-xs text-muted hover:text-fg hover:border-ok/40 transition-colors"
                title="Visitar sitio oficial"
              >
                <span>Sitio Oficial</span>
                <ExternalLink size={11} />
              </a>
            )}

            {statusData.support_email && (
              <a
                href={`mailto:${statusData.support_email}`}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-bg-dark border border-border-base text-xs text-muted hover:text-fg hover:border-ok/40 transition-colors"
                title="Contactar soporte técnico"
              >
                <Mail size={12} />
                <span>Soporte</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => setShowSubscribeModal(true)}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-accent text-accent-fg font-semibold text-xs hover:bg-accent/90 transition-all shadow-sm cursor-pointer"
            >
              <Bell size={13} />
              <span>Suscribirse</span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. Main Content */}
      <main className="max-w-5xl mx-auto px-4 py-8 space-y-6">
        {/* Broadcast Announcement Banner (if active) */}
        {statusData.announcement_active && statusData.custom_announcement && (
          <div
            className={`p-4 rounded-2xl border shadow-lg flex items-start gap-3 text-xs animate-in fade-in duration-300 ${
              statusData.announcement_type === 'critical'
                ? 'bg-down/10 border-down/30 text-down'
                : statusData.announcement_type === 'warning'
                ? 'bg-warn/10 border-warn/30 text-warn'
                : 'bg-sky-500/10 border-sky-500/30 text-sky-400'
            }`}
          >
            <Radio size={16} className="shrink-0 mt-0.5 animate-pulse" />
            <div className="flex-1 min-w-0">
              <span className="font-bold uppercase tracking-wider text-xs block mb-0.5">
                Comunicado Oficial en Vivo
              </span>
              <p className="text-fg leading-relaxed text-xs">
                {statusData.custom_announcement}
              </p>
            </div>
          </div>
        )}

        {/* Global Health Status Hero */}
        <div
          className={`p-6 rounded-3xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl transition-all ${
            isOperational
              ? 'bg-ok/[0.07] border-ok/30 text-ok ring-1 ring-ok/20'
              : isDegraded
              ? 'bg-warn/[0.07] border-warn/30 text-warn ring-1 ring-warn/20'
              : isUnknown ? 'bg-nodata/[0.07] border-border-input/30 text-muted' : 'bg-down/[0.07] border-down/30 text-down ring-1 ring-down/20'
          }`}
        >
          <div className="flex items-center gap-4">
            <div
              className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 border ${
                isOperational
                  ? 'bg-ok/10 border-ok/30 text-ok'
                  : isDegraded
                  ? 'bg-warn/10 border-warn/30 text-warn'
                  : isUnknown ? 'bg-nodata/10 border-border-input/30 text-muted' : 'bg-down/10 border-down/30 text-down'
              }`}
            >
              {isOperational ? (
                <CheckCircle2 size={32} />
              ) : isDegraded ? (
                <AlertTriangle size={32} />
              ) : isUnknown ? <Info size={32} /> : (
                <XCircle size={32} />
              )}
            </div>

            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-fg tracking-tight">
                  {statusData.system_status_label}
                </h2>
                {isOperational && (
                  <span className="w-2.5 h-2.5 rounded-full bg-ok animate-ping inline-block" />
                )}
              </div>
              <p className="text-xs text-muted mt-1">
                Monitoreo continuo en tiempo real &bull; Auto-refresco cada 30 segundos
              </p>
            </div>
          </div>

          <div className="text-right text-xs text-muted sm:border-l sm:border-border-base sm:pl-6">
            <span>Última consulta:</span>
            <div className="text-fg font-mono font-bold mt-0.5 text-xs">
              {new Date(statusData.updated_at).toLocaleTimeString('es-ES', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </div>
          </div>
        </div>

        {/* High-Level KPI Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* KPI 1: Uptime 90d */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
            <div className="w-10 h-10 rounded-xl bg-ok/10 border border-ok/20 text-ok flex items-center justify-center shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div>
              <span className="text-xs font-medium text-muted block">Disponibilidad 90d</span>
              <div className="text-base font-bold text-ok font-mono">
                {statusData.global_uptime_pct == null ? 'Sin mediciones' : `${statusData.global_uptime_pct}%`}
              </div>
            </div>
          </div>

          {/* KPI 2: Global Latency 24h */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
            <div className="w-10 h-10 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
              <Clock size={18} />
            </div>
            <div>
              <span className="text-xs font-medium text-muted block">Latencia Media 24h</span>
              <div className="text-base font-bold text-sky-400 font-mono">
                {statusData.global_avg_latency_ms == null ? 'Sin mediciones' : `${statusData.global_avg_latency_ms}ms`}
              </div>
            </div>
          </div>

          {/* KPI 3: Operational Services */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
              <Activity size={18} />
            </div>
            <div>
              <span className="text-xs font-medium text-muted block">Servicios Activos</span>
              <div className="text-base font-bold text-fg font-mono">
                {statusData.operational_services_count} / {statusData.total_services_count}
              </div>
            </div>
          </div>

          {/* KPI 4: Maintenances */}
          <div className="bg-bg-card border border-border-base rounded-2xl p-4 flex items-center gap-3.5 shadow-sm">
            <div className="w-10 h-10 rounded-xl bg-warn/10 border border-warn/20 text-warn flex items-center justify-center shrink-0">
              <Calendar size={18} />
            </div>
            <div>
              <span className="text-xs font-medium text-muted block">Mantenimientos</span>
              <div className="text-base font-bold text-fg font-mono">
                {statusData.maintenances?.length || 0} Registrados
              </div>
            </div>
          </div>
        </div>

        {/* Active Incidents Section */}
        {statusData.active_incidents && statusData.active_incidents.length > 0 && (
          <div className="bg-bg-card border border-down/40 rounded-3xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-border-base pb-3">
              <h3 className="text-base font-bold text-down flex items-center gap-2">
                <AlertTriangle size={18} />
                Incidentes Operativos en Curso ({statusData.active_incidents.length})
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-down/10 text-down border border-down/30 animate-pulse">
                Investigación Activa
              </span>
            </div>

            <div className="space-y-3">
              {statusData.active_incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="bg-bg-dark border border-border-base rounded-2xl p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-fg text-sm">{inc.title}</h4>
                      {inc.impacted_service && (
                        <span className="inline-block px-2 py-0.5 rounded-full bg-bg-card text-xs text-muted border border-border-base mt-1">
                          Servicio: {inc.impacted_service}
                        </span>
                      )}
                    </div>
                    <StatusBadge status={inc.status} />
                  </div>

                  <p className="text-xs text-muted leading-relaxed">
                    {inc.description || 'El equipo de operaciones está conteniendo la incidencia.'}
                  </p>

                  <div className="text-xs font-mono text-muted pt-2 border-t border-border-base/60">
                    Reportado: {new Date(inc.opened_at).toLocaleString('es-ES')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Scheduled Maintenances Section */}
        {statusData.maintenances && statusData.maintenances.length > 0 && (
          <div className="bg-bg-card border border-warn/40 rounded-3xl p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-border-base pb-3">
              <h3 className="text-base font-bold text-warn flex items-center gap-2">
                <Calendar size={18} />
                Ventanas de Mantenimiento Programadas ({statusData.maintenances.length})
              </h3>
              <span className="text-xs text-muted">Intervención planificada</span>
            </div>

            <div className="space-y-4">
              {statusData.maintenances.map((m: ScheduledMaintenanceItem) => (
                <div
                  key={m.id}
                  className="bg-bg-dark border border-border-base rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-bold text-fg text-sm">{m.title}</h4>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                        m.status === 'in_progress'
                          ? 'bg-warn/10 text-warn border-warn/30 animate-pulse'
                          : 'bg-sky-500/10 text-sky-400 border-sky-500/30'
                      }`}
                    >
                      {m.status === 'in_progress' ? 'En Progreso Ahora' : 'Programado'}
                    </span>
                  </div>

                  {m.description && (
                    <p className="text-xs text-muted leading-relaxed">{m.description}</p>
                  )}

                  <div className="flex items-center gap-4 text-xs font-mono text-muted pt-2 border-t border-border-base/60 flex-wrap">
                    <span>
                      Inicio:{' '}
                      <strong className="text-fg">
                        {new Date(m.start_time).toLocaleString('es-ES')}
                      </strong>
                    </span>
                    <span>&bull;</span>
                    <span>
                      Fin estimado:{' '}
                      <strong className="text-fg">
                        {new Date(m.end_time).toLocaleString('es-ES')}
                      </strong>
                    </span>
                  </div>

                  {/* Nested Live Updates */}
                  {m.updates && m.updates.length > 0 && (
                    <div className="pt-2 border-t border-border-base/40 space-y-2">
                      <span className="text-xs uppercase tracking-wider font-semibold text-muted block">
                        Bitácora de Avance en Vivo:
                      </span>
                      <div className="space-y-1.5">
                        {m.updates.map((up) => (
                          <div
                            key={up.id}
                            className="bg-bg-card rounded-xl p-2.5 border border-border-base/60 text-xs"
                          >
                            <div className="flex items-center justify-between text-xs text-muted font-mono mb-0.5">
                              <span className="text-purple-400 font-semibold uppercase">
                                {up.status}
                              </span>
                              <span>{new Date(up.posted_at).toLocaleTimeString('es-ES')}</span>
                            </div>
                            <p className="text-muted text-xs leading-relaxed">
                              {up.message}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Services Grouped by Category */}
        <div className="bg-bg-card border border-border-base rounded-3xl p-6 shadow-xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border-base pb-4">
            <div>
              <h3 className="text-base font-bold text-fg flex items-center gap-2">
                <Layers size={18} className="text-ok" />
                Estado por Servicios & Disponibilidad Histórica
              </h3>
              <p className="text-xs text-muted mt-0.5">
                Desglose en tiempo real y porcentaje de disponibilidad acumulado en los últimos 90 días.
              </p>
            </div>

            {/* Quick Search */}
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-2.5 text-muted" size={14} />
              <input
                type="text"
                placeholder="Buscar servicio..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-bg-dark border border-border-base rounded-xl pl-9 pr-3 py-1.5 text-xs text-fg placeholder:text-muted focus:outline-none focus:border-accent font-sans"
              />
            </div>
          </div>

          {/* Color Legend */}
          <div className="flex flex-wrap items-center gap-4 bg-bg-dark p-3 rounded-2xl border border-border-base text-xs font-mono text-muted">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-ok inline-block" /> Operacional (&ge;99%)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-warn inline-block" /> Latencia / Degradado (80%-98%)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-down inline-block" /> Interrupción (&lt;80%)
            </span>
          </div>

          {/* Categorized List */}
          <div className="space-y-4">
            {Object.keys(groupedServices).length > 0 ? (
              Object.entries(groupedServices).map(([category, servicesList]) => {
                const isCollapsed = collapsedCategories[category];
                const catUpCount = servicesList.filter((s) => s.current_status === 'up').length;

                return (
                  <div
                    key={category}
                    className="border border-border-base rounded-2xl overflow-hidden bg-bg-dark/50"
                  >
                    {/* Category Header */}
                    <button
                      type="button"
                      onClick={() => toggleCategory(category)}
                      className="w-full bg-bg-dark px-5 py-3.5 flex items-center justify-between border-b border-border-base/70 text-left hover:bg-bg-card-hover/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="font-bold text-fg text-sm">{category}</span>
                        <span className="text-xs font-mono bg-ok/10 text-ok border border-ok/30 px-2.5 py-0.5 rounded-full font-semibold">
                          {catUpCount} de {servicesList.length} Operacionales
                        </span>
                      </div>
                      {isCollapsed ? (
                        <ChevronDown size={16} className="text-muted" />
                      ) : (
                        <ChevronUp size={16} className="text-muted" />
                      )}
                    </button>

                    {/* Category Services */}
                    {!isCollapsed && (
                      <div className="p-5 space-y-6 divide-y divide-border-base/50">
                        {servicesList.map((service) => (
                          <div key={service.id} className="pt-6 first:pt-0 space-y-3">
                            <div className="flex items-center justify-between gap-4 flex-wrap">
                              <div className="flex items-center gap-2">
                                {getServiceTypeIcon(service.type)}
                                <span className="font-bold text-fg text-sm">
                                  {service.name}
                                </span>
                              </div>

                              <span
                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                                  service.current_status === 'up'
                                    ? 'bg-ok/10 text-ok border-ok/30'
                                    : service.current_status === 'degraded' ? 'bg-warn/10 text-warn border-warn/30' : service.current_status === 'unknown' ? 'bg-nodata/10 text-muted border-border-input/30' : 'bg-down/10 text-down border-down/30'
                                }`}
                              >
                                {service.current_status === 'up' ? (
                                  <>
                                    <span className="w-1.5 h-1.5 rounded-full bg-ok" />
                                    Operacional
                                  </>
                                ) : (
                                  <>
                                    <span className="w-1.5 h-1.5 rounded-full bg-down" />
                                    {service.current_status === 'degraded' ? 'Servicio lento' : service.current_status === 'unknown' ? 'Sin mediciones' : 'Interrupción'}
                                  </>
                                )}
                              </span>
                            </div>

                            {/* 90-Day Uptime Bar with 24h Latency */}
                            <UptimeBar90Days
                              history={service.history_90_days}
                              overallPct={service.uptime_90_days_pct}
                              avgLatencyMs={
                                statusData.show_latency_24h ? service.avg_latency_24h_ms : undefined
                              }
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="py-8 text-center text-muted text-xs font-mono">
                No se encontraron servicios que coincidan con la búsqueda.
              </div>
            )}
          </div>
        </div>

        {/* Past Resolved Incidents History (Last 30 Days) */}
        {statusData.past_incidents && statusData.past_incidents.length > 0 && (
          <div className="bg-bg-card border border-border-base rounded-3xl p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-fg flex items-center gap-2 border-b border-border-base pb-3">
              <History size={18} className="text-sky-400" />
              Historial de Incidentes Resueltos (Últimos 30 días)
            </h3>
            <div className="space-y-3 text-xs">
              {statusData.past_incidents.map((pInc) => (
                <div
                  key={pInc.id}
                  className="bg-bg-dark border border-border-base rounded-2xl p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-bold text-fg text-sm">{pInc.title}</h4>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-ok/10 text-ok border border-ok/30">
                      Resuelto
                    </span>
                  </div>
                  {pInc.impacted_service && (
                    <span className="text-xs text-muted">
                      Servicio: {pInc.impacted_service}
                    </span>
                  )}
                  <p className="text-xs text-muted leading-relaxed">
                    {pInc.description || 'Incidente resuelto satisfactoriamente.'}
                  </p>
                  <div className="flex items-center justify-between text-xs text-muted border-t border-border-base/60 pt-2 font-mono">
                    <span>Abierto: {new Date(pInc.opened_at).toLocaleDateString('es-ES')}</span>
                    {pInc.closed_at && (
                      <span>Resuelto: {new Date(pInc.closed_at).toLocaleDateString('es-ES')}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* 3. Public Footer */}
      <footer className="border-t border-border-base py-8 mt-12 bg-bg-dark text-center text-xs font-mono text-muted space-y-2">
        <p>
          Powered by <strong className="text-fg">Sentinel Observability</strong> &bull; Monitorización continua
        </p>
        <p className="text-xs text-muted/80">
          Los datos de disponibilidad se actualizan cada 30 segundos automáticamente.
        </p>
      </footer>

      {/* Subscribe Modal */}
      {slug && (
        <SubscribeModal
          isOpen={showSubscribeModal}
          onClose={() => setShowSubscribeModal(false)}
          slug={slug}
          companyName={statusData.company_name}
        />
      )}
    </div>
  );
}
