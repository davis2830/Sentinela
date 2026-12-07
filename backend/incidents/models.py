import uuid

from django.conf import settings
from django.db import models

from common.models import BaseModel, OrganizationOwnedModel


def incident_attachment_upload_to(instance, filename: str) -> str:
    """Opaque tenant-scoped storage path preventing path traversal or collisions."""
    ext = (filename.rsplit(".", 1)[-1].lower() if "." in filename else "png")[:8]
    safe_ext = ext if ext in ("png", "jpg", "jpeg", "webp", "gif") else "png"
    return f"incidents/{instance.organization_id}/{instance.incident_id}/{uuid.uuid4().hex}.{safe_ext}"


class Incident(OrganizationOwnedModel):
    """Groups multiple related alerts into a single incident.

    Represents a disruption or issue that requires attention,
    tracking, and resolution. Has an enterprise ITIL/SRE lifecycle
    from open to closed.
    """

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        INVESTIGATING = "investigating", "Investigating"
        IDENTIFIED = "identified", "Identified"
        MITIGATED = "mitigated", "Mitigated"
        RESOLVED = "resolved", "Resolved"
        CLOSED = "closed", "Closed"

    class Priority(models.TextChoices):
        CRITICAL = "critical", "Critical"
        HIGH = "high", "High"
        MEDIUM = "medium", "Medium"
        LOW = "low", "Low"

    title = models.CharField(max_length=500)
    description = models.TextField(blank=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.OPEN,
    )
    priority = models.CharField(
        max_length=20,
        choices=Priority.choices,
        default=Priority.MEDIUM,
    )

    # Ownership & Assignment
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_incidents",
    )
    assigned_to_name = models.CharField(max_length=255, blank=True, default="")
    assigned_team = models.ForeignKey(
        "users.Team",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_incidents",
    )
    assigned_team_name = models.CharField(max_length=255, blank=True, default="")

    # Impacted Service & Correlation
    impacted_service = models.CharField(max_length=255, blank=True, default="")
    target_type = models.CharField(max_length=50, blank=True, default="")
    target_id = models.UUIDField(null=True, blank=True)

    # Root Cause Analysis (RCA) & Post-Mortem
    probable_cause = models.JSONField(default=dict, blank=True)
    root_cause = models.TextField(blank=True, default="")
    resolution_summary = models.TextField(blank=True, default="")
    preventive_actions = models.TextField(blank=True, default="")

    # SLA Milestones & Tracking (MTTA / MTTR)
    opened_at = models.DateTimeField(auto_now_add=True)
    acknowledged_at = models.DateTimeField(null=True, blank=True)
    acknowledged_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="acknowledged_incidents",
    )
    mitigated_at = models.DateTimeField(null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="resolved_incidents",
    )
    closed_at = models.DateTimeField(null=True, blank=True)

    # SLA Policy Snapshot & Compliance Tracking
    sla_response_target_minutes = models.PositiveIntegerField(null=True, blank=True)
    sla_resolution_target_minutes = models.PositiveIntegerField(null=True, blank=True)
    sla_at_risk_threshold_pct = models.PositiveSmallIntegerField(default=80)
    sla_response_due_at = models.DateTimeField(null=True, blank=True)
    sla_resolution_due_at = models.DateTimeField(null=True, blank=True)
    sla_response_breached_at = models.DateTimeField(null=True, blank=True)
    sla_resolution_breached_at = models.DateTimeField(null=True, blank=True)
    sla_paused_total_seconds = models.PositiveIntegerField(default=0)
    sla_backfilled = models.BooleanField(default=False)
    closed_by_system = models.BooleanField(default=False)
    reopened_count = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["-opened_at"]
        db_table = "incidents_incident"
        indexes = [
            models.Index(fields=["organization", "-opened_at"]),
            models.Index(fields=["status"]),
            models.Index(fields=["priority"]),
            models.Index(fields=["target_type", "target_id"]),
            models.Index(fields=["status", "sla_response_due_at"], name="inc_status_resp_due_idx"),
            models.Index(fields=["status", "sla_resolution_due_at"], name="inc_status_res_due_idx"),
        ]

    def __str__(self):
        return f"{self.title} ({self.status} / {self.priority})"


class IncidentAlert(BaseModel):
    """Links an alert to an incident.

    Many-to-many relationship between incidents and alerts
    that allows tracking which alerts contributed to each incident.
    """

    incident = models.ForeignKey(
        Incident,
        on_delete=models.CASCADE,
        related_name="incident_alerts",
    )
    alert_id = models.UUIDField(db_index=True)
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-added_at"]
        db_table = "incidents_incident_alert"
        unique_together = ("incident", "alert_id")

    def __str__(self):
        return f"Incident {self.incident_id} <- Alert {self.alert_id}"


class IncidentTimelineEvent(BaseModel):
    """Represents an event in the incident timeline.

    Tracks all actions taken during an incident: status changes,
    notes, alert additions, assignment, RCA updates, etc.
    Provides a full audit trail of the incident response.
    """

    class EventType(models.TextChoices):
        CREATED = "created", "Created"
        ACKNOWLEDGED = "acknowledged", "Acknowledged"
        STATUS_CHANGED = "status_changed", "Status Changed"
        PRIORITY_CHANGED = "priority_changed", "Priority Changed"
        ALERT_ADDED = "alert_added", "Alert Added"
        NOTE_ADDED = "note_added", "Note Added"
        ASSIGNED = "assigned", "Assigned"
        RESPONDER_ADDED = "responder_added", "Responder Added"
        RESPONDER_REMOVED = "responder_removed", "Responder Removed"
        RCA_UPDATED = "rca_updated", "RCA Updated"
        MITIGATED = "mitigated", "Mitigated"
        RESOLVED = "resolved", "Resolved"
        CLOSED = "closed", "Closed"
        REOPENED = "reopened", "Reopened"
        SLA_BREACHED = "sla_breached", "SLA Breached"

    incident = models.ForeignKey(
        Incident,
        on_delete=models.CASCADE,
        related_name="timeline_events",
    )
    event_type = models.CharField(
        max_length=30,
        choices=EventType.choices,
    )
    description = models.TextField(blank=True)
    old_value = models.CharField(max_length=100, blank=True)
    new_value = models.CharField(max_length=100, blank=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="incident_timeline_events",
    )
    actor_name = models.CharField(max_length=255, blank=True, default="Sistema")
    metadata = models.JSONField(default=dict, blank=True)
    occurred_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-occurred_at"]
        db_table = "incidents_timeline_event"

    def __str__(self):
        return f"{self.incident.title} - {self.event_type} @ {self.occurred_at}"


class IncidentResponder(BaseModel):
    """Tracks people assigned to an incident, their role, and individual response time."""

    class Role(models.TextChoices):
        COMMANDER = "commander", "Responsable"
        RESPONDER = "responder", "Participante"
        OBSERVER = "observer", "Observador"

    incident = models.ForeignKey(
        Incident,
        on_delete=models.CASCADE,
        related_name="responders",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="incident_participations",
    )
    user_name = models.CharField(max_length=255, blank=True, default="")
    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.RESPONDER,
    )
    assigned_at = models.DateTimeField(auto_now_add=True)
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_incident_responders",
    )
    acknowledged_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "incidents_responder"
        ordering = ["assigned_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["incident", "user"],
                condition=models.Q(user__isnull=False),
                name="uniq_incident_responder_user",
            ),
            models.UniqueConstraint(
                fields=["incident"],
                condition=models.Q(role="commander"),
                name="uniq_incident_single_commander",
            ),
        ]

    def __str__(self):
        return f"{self.incident_id} · {self.user_name or 'Usuario eliminado'} ({self.role})"


class IncidentSLAPolicy(OrganizationOwnedModel):
    """Per-organization, per-priority SLA targets for incident response (MTTA) and resolution (MTTR)."""

    priority = models.CharField(
        max_length=20,
        choices=Incident.Priority.choices,
    )
    response_target_minutes = models.PositiveIntegerField()
    resolution_target_minutes = models.PositiveIntegerField()
    at_risk_threshold_pct = models.PositiveSmallIntegerField(default=80)
    calendar = models.CharField(max_length=20, default="24x7")
    enabled = models.BooleanField(default=True)

    class Meta:
        db_table = "incidents_sla_policy"
        unique_together = ("organization", "priority")
        ordering = ["priority"]

    def __str__(self):
        return f"{self.organization_id} · {self.priority} ({self.response_target_minutes}m/{self.resolution_target_minutes}m)"


class IncidentAttachment(OrganizationOwnedModel):
    """Tenant-isolated visual evidence attached to an incident timeline note or RCA."""

    class Scope(models.TextChoices):
        TIMELINE = "timeline", "Bitácora"
        RCA = "rca", "RCA y Postmortem"

    incident = models.ForeignKey(
        Incident,
        on_delete=models.CASCADE,
        related_name="attachments",
    )
    timeline_event = models.ForeignKey(
        IncidentTimelineEvent,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="attachments",
    )
    scope = models.CharField(
        max_length=20,
        choices=Scope.choices,
        default=Scope.TIMELINE,
        db_index=True,
    )
    file = models.FileField(upload_to=incident_attachment_upload_to)
    original_filename = models.CharField(max_length=255)
    content_type = models.CharField(max_length=64)
    size_bytes = models.PositiveIntegerField()
    width = models.PositiveIntegerField(null=True, blank=True)
    height = models.PositiveIntegerField(null=True, blank=True)
    caption = models.CharField(max_length=300, blank=True, default="")
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="incident_attachments",
    )
    uploaded_by_name = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        db_table = "incidents_attachment"
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["incident", "scope", "created_at"]),
        ]

    def __str__(self):
        return f"{self.incident_id} · {self.scope} · {self.original_filename}"
