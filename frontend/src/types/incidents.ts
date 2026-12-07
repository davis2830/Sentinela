export type IncidentStatus =
  | "open"
  | "investigating"
  | "identified"
  | "mitigated"
  | "resolved"
  | "closed";

export type IncidentPriority = "critical" | "high" | "medium" | "low";

export type SLAOverallStatus =
  | "met"
  | "partial"
  | "breached"
  | "on_track"
  | "at_risk"
  | "paused";

export type SLAMetricStatus = "met" | "on_track" | "at_risk" | "breached";

export interface SLAMetricEvaluation {
  target_minutes: number;
  actual_minutes: number;
  remaining_minutes: number;
  overdue_minutes: number;
  elapsed_pct: number;
  due_at: string | null;
  breached_at: string | null;
  status: SLAMetricStatus;
  is_paused: boolean;
  is_implicit?: boolean;
}

export interface IncidentSLASummary {
  overall_status: SLAOverallStatus;
  is_resolved: boolean;
  resolved_within_sla: boolean | null;
  resolution_met: boolean | null;
  response_met: boolean | null;
  verdict_label: string;
  is_paused: boolean;
  paused_seconds: number;
  is_estimated: boolean;
  using_default_policy: boolean;
  response: SLAMetricEvaluation;
  resolution: SLAMetricEvaluation;
}

export interface IncidentSLAPolicyRule {
  priority: IncidentPriority;
  response_target_minutes: number;
  resolution_target_minutes: number;
  at_risk_threshold_pct: number;
  calendar: string;
  enabled: boolean;
  is_custom?: boolean;
}

export interface IncidentSLAPolicyResponse {
  rules: IncidentSLAPolicyRule[];
  can_edit_policy: boolean;
  plan_tier: string;
}

export type IncidentResponderRole = "commander" | "responder" | "observer";

export interface IncidentResponder {
  id: string;
  user: string | null;
  user_name: string;
  role: IncidentResponderRole;
  assigned_at: string;
  acknowledged_at: string | null;
  response_minutes: number | null;
}

export interface IncidentPersonAction {
  id: string;
  event_type: string;
  description: string;
  occurred_at: string;
}

export interface IncidentPersonActivity {
  user_id: string | null;
  name: string;
  role: IncidentResponderRole | "contributor";
  is_deleted_user?: boolean;
  assigned_at: string | null;
  first_action_at: string | null;
  response_minutes: number | null;
  response_basis?: "assigned" | "opened";
  notes_count: number;
  status_changes_count: number;
  rca_updates_count: number;
  total_actions: number;
  actions: IncidentPersonAction[];
}

export interface ProbableCauseSignal {
  layer: string;
  title: string;
  detail: string;
  occurred_at: string | null;
  severity?: "high" | "medium" | "low";
  resource_id?: string | null;
  href?: string | null;
  weight?: number;
  route?: string | null;
}

export interface ProbableCauseAnalysis {
  summary: string;
  confidence: "high" | "medium" | "low" | "none";
  signals: ProbableCauseSignal[];
  analyzed_at?: string;
  evaluated_at?: string;
}

export interface PostmortemTimelineEntry {
  at: string | null;
  source: string;
  actor: string;
  event: string;
  detail: string;
}

export interface IncidentAttachment {
  id: string;
  incident: string;
  timeline_event?: string | null;
  scope: "timeline" | "rca";
  original_filename: string;
  content_type: string;
  size_bytes: number;
  width?: number | null;
  height?: number | null;
  caption?: string;
  uploaded_by?: string | null;
  uploaded_by_name?: string;
  file_url: string;
  created_at: string;
}

export interface PostmortemDraft {
  incident_id: string;
  title: string;
  status: IncidentStatus;
  priority: IncidentPriority;
  impacted_service: string;
  assigned_team: string | null;
  participants: string[];
  sla_summary?: IncidentSLASummary;
  people_activity?: IncidentPersonActivity[];
  attachments?: IncidentAttachment[];
  metrics: {
    opened_at: string | null;
    acknowledged_at: string | null;
    mitigated_at: string | null;
    resolved_at: string | null;
    closed_at: string | null;
    mtta_minutes: number | null;
    mttr_minutes: number | null;
    duration_minutes: number | null;
    alerts_count: number;
  };
  probable_cause: ProbableCauseAnalysis;
  timeline: PostmortemTimelineEntry[];
  suggested_root_cause: string;
  suggested_resolution_summary: string;
  suggested_preventive_actions: string;
  markdown: string;
  generated_at: string;
}

export interface Incident {
  id: string;
  organization: string;
  title: string;
  description: string;
  status: IncidentStatus;
  priority: IncidentPriority;
  assigned_to?: string | null;
  assigned_to_name?: string;
  assigned_team?: string | null;
  assigned_team_name?: string;
  assigned_team_color?: string | null;
  acknowledged_by?: string | null;
  acknowledged_by_name?: string;
  resolved_by?: string | null;
  resolved_by_name?: string;
  impacted_service?: string;
  target_type?: string;
  target_id?: string | null;
  probable_cause?: ProbableCauseAnalysis | null;
  root_cause?: string;
  resolution_summary?: string;
  preventive_actions?: string;
  opened_at: string;
  acknowledged_at?: string | null;
  mitigated_at?: string | null;
  resolved_at?: string | null;
  closed_at?: string | null;
  sla_response_target_minutes?: number | null;
  sla_resolution_target_minutes?: number | null;
  sla_at_risk_threshold_pct?: number;
  sla_response_due_at?: string | null;
  sla_resolution_due_at?: string | null;
  sla_response_breached_at?: string | null;
  sla_resolution_breached_at?: string | null;
  sla_paused_total_seconds?: number;
  sla_backfilled?: boolean;
  closed_by_system?: boolean;
  reopened_count?: number;
  sla_summary?: IncidentSLASummary;
  responders?: IncidentResponder[];
  people_activity?: IncidentPersonActivity[];
  rca_attachments?: IncidentAttachment[];
  alerts_count: number;
  duration_minutes: number;
  mtta_minutes?: number | null;
  mttr_minutes?: number | null;
  created_at: string;
  updated_at: string;
}

export interface IncidentTimelineEvent {
  id: string;
  incident: string;
  event_type:
  | "created"
  | "acknowledged"
  | "status_changed"
  | "priority_changed"
  | "alert_added"
  | "note_added"
  | "assigned"
  | "responder_added"
  | "responder_removed"
  | "rca_updated"
  | "mitigated"
  | "resolved"
  | "closed"
  | "reopened"
  | "sla_breached";
  description: string;
  old_value: string;
  new_value: string;
  actor_id?: string | null;
  actor_name: string;
  metadata?: Record<string, unknown>;
  attachments?: IncidentAttachment[];
  occurred_at: string;
}

export interface IncidentAlert {
  id: string;
  incident: string;
  alert_id: string;
  alert_title: string;
  alert_message?: string;
  alert_severity: "info" | "warning" | "critical";
  alert_status: "active" | "acknowledged" | "resolved";
  alert_target_type?: string;
  alert_rule_name?: string;
  alert_rule_threshold?: number | null;
  alert_triggered_at?: string;
  added_at: string;
}

export interface IncidentStats {
  total: number;
  open_count: number;
  investigating_count?: number;
  identified_count?: number;
  in_progress_count: number;
  in_mitigation: number;
  mitigated_count?: number;
  resolved_only_count?: number;
  closed_only_count?: number;
  resolved_count: number;
  active_critical: number;
  critical_incidents: number;
  unassigned_active_count?: number;
  closed_by_system_count?: number;
  resolution_rate: number | null;
  avg_mttr_minutes: number | null;
  median_mttr_minutes?: number | null;
  mttr_sample_size?: number;
  avg_mtta_minutes: number | null;
  median_mtta_minutes?: number | null;
  mtta_sample_size?: number;
  sla_compliance_rate: number | null;
  sla_compliance_estimated_only?: boolean;
  sla_estimated_resolved_count?: number;
  sla_real_resolved_count?: number;
  response_sla_compliance_rate?: number | null;
  resolution_sla_compliance_rate?: number | null;
  resolved_within_sla_count?: number;
  resolved_partial_sla_count?: number;
  resolved_outside_sla_count?: number;
  active_sla_breached_count?: number;
  active_sla_at_risk_count?: number;
  active_sla_paused_count?: number;
}

export interface CreateIncidentData {
  title: string;
  description?: string;
  priority?: IncidentPriority;
  impacted_service?: string;
  target_type?: string;
  target_id?: string | null;
  assigned_to?: string | null;
  assigned_team?: string | null;
}
