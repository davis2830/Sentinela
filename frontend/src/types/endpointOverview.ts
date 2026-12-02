import type { ScanAvailability } from "./scan";

export type EndpointRange = "1h" | "6h" | "24h" | "7d";

export type ResourceStateValue =
  | "healthy"
  | "degraded"
  | "down"
  | "no_data"
  | "paused"
  | "maintenance";

export type CoverageModuleKey = "uptime" | "ssl" | "dns" | "domain" | "security";

export interface VerdictAction {
  kind: "acknowledge" | "link" | "scan" | "expand_coverage";
  label: string;
  href?: string;
  module?: CoverageModuleKey;
  payload?: {
    module: string;
    resource_id: string;
    incident_id?: string;
    alert_id?: string;
  };
}

export interface VerdictCause {
  id: string;
  module: string;
  severity: "down" | "degraded";
  shape: "circle" | "triangle" | "octagon";
  text: string;
  badge?: string | null;
  detail?: string | null;
  since: number | null;
  actions: VerdictAction[];
}

export interface EndpointSeriesBucket {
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

export interface EndpointGap {
  from: number;
  to: number;
  type: "no_data" | "stopped";
  label?: string;
}

export interface AllowedIntervalOption {
  seconds: number;
  label: string;
  short_label: string;
  plan_label: string;
  allowed: boolean;
}

export interface EndpointChartEvent {
  id: string;
  at: number;
  to: string;
  label: string;
  title: string;
  href?: string | null;
}

export interface Daily30dItem {
  date: string;
  label: string;
  status: "healthy" | "degraded" | "down" | "no_data";
  uptime_pct: number | null;
  coverage_pct?: number;
  total_checks: number;
  down_checks: number;
  slow_checks?: number;
  downtime_min?: number;
  avg_latency: number | null;
}

export interface CoverageOption {
  id: string;
  label: string;
}

export interface CoverageRow {
  module: CoverageModuleKey;
  label: string;
  linked: boolean;
  applicable: boolean;
  restricted: boolean;
  needs_review: boolean;
  state: ResourceStateValue | "unlinked" | "not_applicable";
  state_label?: string | null;
  key_value: string;
  module_href: string;
  linked_ids: string[];
  candidates: CoverageOption[];
  detail: Record<string, unknown> | null;
}

export interface ActivityTimelineItem {
  id: string;
  at: number;
  module: string;
  module_label: string;
  to: string;
  short_label: string;
  title: string;
  detail: string | null;
  badge: string | null;
  secondary: string | null;
  href: string | null;
}

export interface ActivityConfigChange {
  id: string;
  description: string;
  timestamp: string | null;
}

export interface DestinationChannel {
  id: string;
  name: string;
  channel_type: string;
  enabled: boolean;
}

export interface EndpointOverviewPayload {
  range: EndpointRange;
  generated_at: number;
  endpoint: {
    id: string;
    name: string;
    url: string;
    target_type: "http" | "https" | "tcp" | "dns" | "api" | "ssl" | "heartbeat" | string;
    method: string;
    expected_status: number;
    interval_s: number;
    allowed_intervals?: AllowedIntervalOption[];
    total_checks_count?: number;
    keyword_text?: string;
    keyword_condition?: "contains" | "not_contains" | string;
    heartbeat_grace_seconds?: number;
    last_heartbeat_at?: number | null;
    heartbeat_url?: string | null;
    max_latency_ms: number;
    timeout_s: number;
    alert_after_failures: number;
    custom_headers: Record<string, string>;
    request_body: string;
    origin: "cloud" | "agent";
    agent_probe_id: string | null;
    agent_probe_name: string | null;
    enabled: boolean;
    paused: boolean;
    destinations_count: number;
    scan_availability: ScanAvailability;
  };
  state: {
    value: ResourceStateValue;
    since: number | null;
    since_prefix?: string;
    reason: string;
    is_stale: boolean;
  };
  verdict: {
    level: "healthy" | "warning" | "danger" | "muted";
    headline: string;
    causes: VerdictCause[];
  };
  kpis: {
    availability: {
      pct: number | null;
      raw_pct: number | null;
      coverage_pct: number;
      expected_checks?: number;
      coverage_summary?: string;
      status: "complete" | "partial" | "insufficient";
      reason: string;
      total_checks: number;
      downtime_min: number;
    };
    latency_p95_ms: number | null;
    latency_p50_ms: number | null;
    latency_delta_pct: number | null;
    latency_n: number;
    latency_sample_warning?: boolean;
    latency_limit_ms: number | null;
    next_expiry: {
      module: "ssl" | "domain";
      label: string;
      days: number;
      state: ResourceStateValue;
    } | null;
    headers: {
      grade: string | null;
      score: number | null;
      state: ResourceStateValue;
    };
  };
  series: {
    bucket_seconds: number;
    latency_limit_ms: number | null;
    buckets: EndpointSeriesBucket[];
    gaps: EndpointGap[];
    events: EndpointChartEvent[];
  };
  daily_30d: {
    days_with_data: number;
    total_days: number;
    uptime_pct: number | null;
    days: Daily30dItem[];
  };
  coverage: CoverageRow[];
  activity: {
    timeline: ActivityTimelineItem[];
    config_changes: ActivityConfigChange[];
  };
  destinations: DestinationChannel[];
  last_check_at: number | null;
}

export interface EndpointCheckCursorItem {
  id: string;
  status: "up" | "slow" | "down" | "error";
  latency: number | null;
  checked_at: string;
  http_status: number | null;
  expected_status: number | null;
  applied_max_latency_ms: number | null;
  diagnostic: string | null;
  details: Record<string, unknown>;
}

export interface EndpointChecksCursorResponse {
  range: EndpointRange;
  status: "all" | "ok" | "slow" | "fail";
  counts: {
    all: number;
    ok: number;
    slow: number;
    fail: number;
  };
  items: EndpointCheckCursorItem[];
  next_cursor: string | null;
  has_more: boolean;
}
