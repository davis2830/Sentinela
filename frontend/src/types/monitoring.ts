export interface MonitoringTarget {
  coverage_status?: {
    state?: string;
    requested?: string[];
    created?: string[];
    existing?: string[];
    failed?: Record<string, string>;
    code?: string;
  };
  scan_availability?: import("./scan").ScanAvailability;
  id: string;
  organization: string;
  name: string;
  target_type: "http" | "https" | "tcp" | "dns" | "api" | "ssl" | "heartbeat";
  endpoint: string;
  interval: number;
  enabled: boolean;
  http_method?: string;
  expected_status?: number;
  custom_headers?: Record<string, string>;
  request_body?: string;
  keyword_text?: string;
  keyword_condition?: "contains" | "not_contains";
  heartbeat_grace_seconds?: number;
  last_heartbeat_at?: string | null;
  heartbeat_url?: string | null;
  max_latency_ms?: number;
  alert_after_failures?: number;
  last_checked_at: string | null;
  last_status: string | null;
  last_latency: number | null;
  tags?: string[];
  owner_team?: string | null;
  owner_team_name?: string | null;
  owner_team_color?: string | null;
  runner_type?: "cloud" | "agent";
  agent_probe?: string | null;
  agent_probe_name?: string | null;
  agent_probe_status?: "online" | "offline" | null;
  agent_probe_online?: boolean | null;
  agent_probe_enabled?: boolean | null;
  linked_ssl_count?: number;
  linked_ssl_domain?: string | null;
  linked_dns_count?: number;
  recent_checks?: RecentCheckItem[];
  uptime_24h?: number | null;
  checks_24h?: number;
  coverage_24h_pct?: number;
  monitored_minutes_24h?: number;
  down_since?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecentCheckItem {
  diagnostic?: string | null;
  applied_max_latency_ms?: number | null;
  status: "up" | "down" | "slow" | "error";
  latency: number | null;
  checked_at: string;
}

export interface MonitoringCheck {
  diagnostic?: string | null;
  applied_max_latency_ms?: number | null;
  id: string;
  target: string;
  status: "up" | "down" | "slow" | "error";
  latency: number | null;
  checked_at: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface UptimeStats {
  target_id: string;
  hours: number;
  total_checks: number;
  up_checks: number;
  uptime_percentage: number | null;
}

export interface CreateTargetData {
  auto_coverage?: boolean;
  related_modules?: string[];
  name: string;
  target_type: "http" | "https" | "tcp" | "dns" | "api" | "ssl" | "heartbeat";
  endpoint: string;
  interval: number;
  enabled: boolean;
  http_method?: string;
  expected_status?: number;
  custom_headers?: Record<string, string>;
  request_body?: string;
  keyword_text?: string;
  keyword_condition?: "contains" | "not_contains";
  heartbeat_grace_seconds?: number;
  max_latency_ms?: number;
  alert_after_failures?: number;
  tags?: string[];
  owner_team?: string | null;
  runner_type?: "cloud" | "agent";
  agent_probe?: string | null;
}

export interface UpdateTargetData {
  name?: string;
  target_type?: "http" | "https" | "tcp" | "dns" | "api" | "ssl" | "heartbeat";
  endpoint?: string;
  interval?: number;
  enabled?: boolean;
  http_method?: string;
  expected_status?: number;
  custom_headers?: Record<string, string>;
  request_body?: string;
  keyword_text?: string;
  keyword_condition?: "contains" | "not_contains";
  heartbeat_grace_seconds?: number;
  max_latency_ms?: number;
  alert_after_failures?: number;
  tags?: string[];
  owner_team?: string | null;
  runner_type?: "cloud" | "agent";
  agent_probe?: string | null;
}

export interface TimeseriesPoint {
  timestamp: string;
  label: string;
  latency: number | null;
  max_latency: number | null;
  status: "up" | "down" | "slow" | "no_data";
  is_down: boolean;
  down_count: number;
  total_count: number;
}

export interface DailyAvailabilityItem {
  date: string;
  label: string;
  uptime_percentage: number | null;
  total_checks: number;
  down_checks: number;
  status: "operational" | "degraded" | "down" | "no_data";
  avg_latency: number | null;
}

export type TimeseriesPeriod = "24h" | "7d" | "30d" | "60d" | "90d";

export interface DowntimeIncident {
  id: string;
  started_at: string;
  resolved_at: string | null;
  ongoing?: boolean;
  duration_seconds: number;
  duration_formatted: string;
  error_message: string;
  status_code: number | null;
  checks_failed: number;
}

export interface TimeseriesSummary {
  uptime_percentage: number | null;
  total_checks: number;
  up_checks: number;
  down_checks: number;
  avg_latency: number | null;
  p50_latency: number | null;
  p90_latency: number | null;
  p99_latency: number | null;
  max_latency: number | null;
  min_latency: number | null;
  total_downtime_seconds: number;
  incidents_count: number;
}

export interface TimeseriesData {
  period: TimeseriesPeriod;
  allowed_periods?: TimeseriesPeriod[];
  retention_days?: number;
  plan_tier?: string;
  target_id: string;
  summary: TimeseriesSummary;
  timeseries: TimeseriesPoint[];
  daily_availability: DailyAvailabilityItem[];
  incidents: DowntimeIncident[];
}
