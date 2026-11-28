export type DashboardRange = "1h" | "6h" | "24h" | "7d";

export type DashboardModuleKey =
  | "uptime"
  | "api"
  | "ssl"
  | "dns"
  | "domain"
  | "security"
  | "guardian";

export type NormalizedResourceState =
  | "healthy"
  | "degraded"
  | "down"
  | "no_data"
  | "paused"
  | "maintenance";

export interface StoppedGap {
  from_ts: number;
  to_ts: number;
}

export interface DashboardKpis {
  healthy: number;
  degraded: number;
  down: number;
  no_data: number;
  paused: number;
  maintenance: number;
  total: number;
  total_all: number;
  availability: number | null;
  availability_status: "ok" | "partial" | "insufficient" | "none";
  downtime_min: number;
  downtime_resources: number;
  coverage_pct: number | null;
  p50_ms: number | null;
  p95_ms: number | null;
  p95_prev_ms: number | null;
  p95_delta_pct: number | null;
  latency_n: number;
  p95_by_module: {
    uptime: number | null;
    api: number | null;
  };
  pending: number;
  pending_with_incident: number;
  pending_acknowledged?: number;
}

export interface DashboardModuleSummary {
  key: DashboardModuleKey;
  label: string;
  path: string;
  healthy: number;
  degraded: number;
  down: number;
  no_data: number;
  total: number;
  subtitle: string;
  tone: "healthy" | "degraded" | "down" | "no_data" | "empty";
}

export interface DashboardAttentionItem {
  id: string;
  module: DashboardModuleKey | "incident";
  name: string;
  host?: string;
  is_stale?: boolean;
  state: NormalizedResourceState;
  state_reason: string;
  state_since: number | null;
  last_check_at: number | null;
  cadence_seconds: number;
  impact: number;
  acknowledged: boolean;
  acknowledged_by: string | null;
  alert_id: string | null;
  incident_id: string | null;
  incident_origin: "automatic" | "manual" | null;
  incident_title: string | null;
  link: string;
  can_scan: boolean;
  group_key: string;
  group_count?: number;
  grouped_names?: string[];
  meta?: Record<string, unknown>;
}

export interface DashboardChangeEvent {
  id: string;
  at: number;
  module: string;
  resource_id: string;
  resource: string;
  from: string;
  to: string;
  label: string;
  secondary?: string | null;
  badge?: string | null;
  detail?: string | null;
  link: string;
}

export interface DashboardSeriesBucket {
  ts: number;
  ok: number;
  degraded: number;
  fail: number;
  maintenance: number;
  ok_sec?: number;
  degraded_sec?: number;
  fail_sec?: number;
  maint_sec?: number;
  n: number;
  p50: number | null;
  p95: number | null;
  peak_ms?: number | null;
  peak_resource?: string | null;
  peak_ts?: number | null;
  gap_type?: "no_data" | "stopped" | null;
  gap_from_ts?: number | null;
  gap_to_ts?: number | null;
}

export interface DashboardExpiringItem {
  id: string;
  resource: string;
  type: "certificate" | "domain";
  days: number;
  expires_at: number;
  auto_renew: boolean | null;
  warning_threshold_days: number;
  severity: "down" | "degraded" | "healthy";
  link: string;
}

export interface DashboardContext {
  timezone: "UTC";
  has_destinations: boolean;
  destinations_count: number;
  scheduler_state: "ok" | "beat_stopped" | "worker_stopped";
  scheduler_reason: string | null;
  scheduler_stopped_since: number | null;
  scheduler_last_beat: number | null;
  last_check_at: number | null;
  primary_stopped_gap?: StoppedGap | null;
  stopped_gaps?: StoppedGap[];
  changes_scope?: DashboardRange;
  plan_tier: "free" | "pro" | "business";
  allowed_ranges: DashboardRange[];
}

export interface DashboardPayload {
  generated_at: number;
  range: DashboardRange;
  module_filter: DashboardModuleKey | null;
  status: "stopped" | "attention" | "degraded" | "operational" | "empty";
  kpis: DashboardKpis;
  modules: DashboardModuleSummary[];
  attention: DashboardAttentionItem[];
  changes: DashboardChangeEvent[];
  series: DashboardSeriesBucket[];
  bucket_seconds: number;
  latency_limit_ms: number | null;
  expiring: DashboardExpiringItem[];
  next_expiring_beyond_90d: DashboardExpiringItem | null;
  context: DashboardContext;
}
