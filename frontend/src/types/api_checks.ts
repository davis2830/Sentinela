export type HTTPMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";

export interface APICheckSchemaFailure {
  field: string;
  expected: string;
  received: string;
  code: string;
}

export interface APICheckRecentResult {
  id: string;
  status: "pass" | "fail" | "slow" | "rate_limited" | "error" | string;
  http_status: number | null;
  response_time_ms: number | null;
  schema_valid: boolean | null;
  headers_valid: boolean | null;
  reason?: string | null;
  checked_at: string | null;
}

export interface APICheckAlertSummary {
  rules: {
    id: string;
    name: string;
    condition: string;
    threshold: number | null;
    severity: string;
    snoozed_until: string | null;
  }[];
  destinations: {
    id: string;
    name: string;
    channel_type: string;
  }[];
}

export interface APICheckTarget {
  scan_availability?: import("./scan").ScanAvailability;
  id: string;
  organization: string;
  name: string;
  url: string;
  method: HTTPMethod;
  expected_status: number;
  expected_response_time_ms: number;
  expected_headers?: Record<string, string>;
  expected_schema?: Record<string, unknown>;
  request_headers?: Record<string, string>;
  request_body?: Record<string, unknown>;
  check_interval: number;
  alert_after_failures?: number;
  enabled: boolean;
  last_checked_at: string | null;
  last_status: string | null;
  last_response_time_ms?: number | null;
  last_http_status?: number | null;
  failure_reason?: string | null;
  consecutive_failures?: number;
  failing_since?: string | null;
  last_schema_valid?: boolean | null;
  last_schema_failures?: APICheckSchemaFailure[];
  recent_results?: APICheckRecentResult[];
  uptime_24h?: number | null;
  p95_latency_24h?: number | null;
  failures_24h?: number;
  checks_24h?: number;
  alert_summary?: APICheckAlertSummary;
  created_at: string;
  updated_at: string;
}

export interface CreateAPICheckTargetData {
  name: string;
  url: string;
  method: HTTPMethod;
  expected_status: number;
  expected_response_time_ms: number;
  check_interval?: number;
  alert_after_failures?: number;
  enabled?: boolean;
  request_headers?: Record<string, string>;
  request_body?: Record<string, unknown>;
  expected_headers?: Record<string, string>;
  expected_schema?: Record<string, unknown>;
}

export interface APICheckResult {
  id: string;
  target: string;
  status: "pass" | "fail" | "slow" | "rate_limited" | "error" | string;
  http_status: number | null;
  response_time_ms: number | null;
  schema_failures?: APICheckSchemaFailure[];
  json_valid: boolean | null;
  schema_valid: boolean | null;
  headers_valid: boolean | null;
  response_headers?: Record<string, string>;
  response_preview?: string;
  error_message: string | null;
  checked_at: string;
  created_at: string;
}

export type APICheckMetricRange = "1h" | "6h" | "24h" | "7d" | "30d" | "60d" | "90d";

export interface APICheckMetricPoint {
  ts: string;
  ok: number;
  degraded: number;
  fail: number;
  n: number;
  p50: number | null;
  p95: number | null;
  max: number | null;
}

export interface APICheckMetrics {
  target_id: string;
  range: APICheckMetricRange;
  allowed_ranges: APICheckMetricRange[];
  plan_tier: string;
  retention_days: number;
  bucket_seconds: number;
  total_checks: number;
  passed_checks: number;
  degraded_checks: number;
  failed_checks: number;
  uptime_pct: number | null;
  p50_ms: number | null;
  p95_ms: number | null;
  avg_ms: number | null;
  max_ms: number | null;
  first_sample_at: string | null;
  last_sample_at: string | null;
  series: APICheckMetricPoint[];
}

export interface APICheckStats {
  total: number;
  pass_count: number;
  slow_count: number;
  fail_count: number;
  rate_limited_count?: number;
  stale_count?: number;
  paused_count?: number;
  pending_count?: number;
  avg_latency: number | null;
  hosts?: string[];
}

export interface APITestRequestResult {
  success: boolean;
  status_code: number | null;
  response_time_ms: number | null;
  headers: Record<string, string>;
  redirect_location?: string | null;
  body: unknown;
  is_json: boolean;
  size_bytes: number;
  schema_inferred?: Record<string, string>;
  error?: string | null;
}
