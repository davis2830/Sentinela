from rest_framework import serializers

from .models import (
    Incident,
    IncidentAlert,
    IncidentAttachment,
    IncidentResponder,
    IncidentTimelineEvent,
)


class IncidentAttachmentSerializer(serializers.ModelSerializer):
    """Serializer for tenant-scoped visual evidence attached to an incident."""

    file_url = serializers.SerializerMethodField()

    class Meta:
        model = IncidentAttachment
        fields = (
            "id",
            "incident",
            "timeline_event",
            "scope",
            "original_filename",
            "content_type",
            "size_bytes",
            "width",
            "height",
            "caption",
            "uploaded_by",
            "uploaded_by_name",
            "file_url",
            "created_at",
        )
        read_only_fields = fields

    def get_file_url(self, obj):
        return f"incidents/{obj.incident_id}/attachments/{obj.id}/file/"


class IncidentResponderSerializer(serializers.ModelSerializer):
    """Serializer for people assigned to an incident with individual response time."""

    response_minutes = serializers.SerializerMethodField()

    class Meta:
        model = IncidentResponder
        fields = (
            "id",
            "user",
            "user_name",
            "role",
            "assigned_at",
            "acknowledged_at",
            "response_minutes",
        )
        read_only_fields = ("id", "assigned_at", "acknowledged_at", "response_minutes")

    def get_response_minutes(self, obj):
        if obj.acknowledged_at and obj.assigned_at:
            diff = (obj.acknowledged_at - obj.assigned_at).total_seconds() / 60.0
            return round(max(0.0, diff), 1)
        return None


class IncidentSerializer(serializers.ModelSerializer):
    """Serializer for Incident model with enterprise tracking & SLA fields."""

    alerts_count = serializers.SerializerMethodField()
    duration_minutes = serializers.SerializerMethodField()
    mtta_minutes = serializers.SerializerMethodField()
    mttr_minutes = serializers.SerializerMethodField()
    assigned_team_color = serializers.SerializerMethodField()
    acknowledged_by_name = serializers.SerializerMethodField()
    resolved_by_name = serializers.SerializerMethodField()
    sla_summary = serializers.SerializerMethodField()
    responders = IncidentResponderSerializer(many=True, read_only=True)

    class Meta:
        model = Incident
        fields = (
            "id",
            "organization",
            "title",
            "description",
            "status",
            "priority",
            "assigned_to",
            "assigned_to_name",
            "assigned_team",
            "assigned_team_name",
            "assigned_team_color",
            "acknowledged_by",
            "acknowledged_by_name",
            "resolved_by",
            "resolved_by_name",
            "impacted_service",
            "target_type",
            "target_id",
            "probable_cause",
            "root_cause",
            "resolution_summary",
            "preventive_actions",
            "opened_at",
            "acknowledged_at",
            "mitigated_at",
            "resolved_at",
            "closed_at",
            "sla_response_target_minutes",
            "sla_resolution_target_minutes",
            "sla_at_risk_threshold_pct",
            "sla_response_due_at",
            "sla_resolution_due_at",
            "sla_response_breached_at",
            "sla_resolution_breached_at",
            "sla_paused_total_seconds",
            "sla_backfilled",
            "closed_by_system",
            "reopened_count",
            "sla_summary",
            "responders",
            "alerts_count",
            "duration_minutes",
            "mtta_minutes",
            "mttr_minutes",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "organization",
            "assigned_team_color",
            "acknowledged_by",
            "acknowledged_by_name",
            "resolved_by",
            "resolved_by_name",
            "probable_cause",
            "opened_at",
            "acknowledged_at",
            "mitigated_at",
            "resolved_at",
            "closed_at",
            "sla_response_target_minutes",
            "sla_resolution_target_minutes",
            "sla_at_risk_threshold_pct",
            "sla_response_due_at",
            "sla_resolution_due_at",
            "sla_response_breached_at",
            "sla_resolution_breached_at",
            "sla_paused_total_seconds",
            "sla_backfilled",
            "closed_by_system",
            "reopened_count",
            "sla_summary",
            "responders",
            "alerts_count",
            "duration_minutes",
            "mtta_minutes",
            "mttr_minutes",
            "created_at",
            "updated_at",
        )

    def get_acknowledged_by_name(self, obj):
        if obj.acknowledged_by:
            return obj.acknowledged_by.get_full_name() or obj.acknowledged_by.email
        return ""

    def get_resolved_by_name(self, obj):
        if obj.resolved_by:
            return obj.resolved_by.get_full_name() or obj.resolved_by.email
        return ""

    def _get_sla(self, obj):
        cache = getattr(self, "_sla_cache", None)
        if cache is None:
            cache = {}
            self._sla_cache = cache
        if obj.id not in cache:
            from .sla import evaluate_incident_sla

            cache[obj.id] = evaluate_incident_sla(
                obj,
                now=self.context.get("now"),
                maintenance_windows=self.context.get("maintenance_windows"),
            )
        return cache[obj.id]

    def get_sla_summary(self, obj):
        return self._get_sla(obj)

    def get_mtta_minutes(self, obj):
        if not obj.acknowledged_at:
            return None
        return self._get_sla(obj)["response"]["actual_minutes"]

    def get_mttr_minutes(self, obj):
        if not (obj.resolved_at or obj.closed_at or obj.status in ("resolved", "closed")):
            return None
        return self._get_sla(obj)["resolution"]["actual_minutes"]

    def get_assigned_team_color(self, obj):
        return obj.assigned_team.color if obj.assigned_team else None

    def get_alerts_count(self, obj):
        if hasattr(obj, "alerts_count_annotated"):
            return obj.alerts_count_annotated
        return obj.incident_alerts.count()

    def get_duration_minutes(self, obj):
        from django.utils import timezone
        end = obj.resolved_at or obj.closed_at or self.context.get("now") or timezone.now()
        if obj.opened_at:
            diff = (end - obj.opened_at).total_seconds() / 60.0
            return max(1, round(diff))
        return 0


class IncidentCreateSerializer(serializers.Serializer):
    """Serializer for incident creation."""

    title = serializers.CharField(max_length=500)
    description = serializers.CharField(required=False, allow_blank=True, default="")
    priority = serializers.ChoiceField(
        choices=["critical", "high", "medium", "low"], default="medium"
    )
    impacted_service = serializers.CharField(required=False, allow_blank=True, default="")
    target_type = serializers.CharField(required=False, allow_blank=True, default="")
    target_id = serializers.UUIDField(required=False, allow_null=True)
    assigned_to = serializers.UUIDField(required=False, allow_null=True)
    assigned_team = serializers.UUIDField(required=False, allow_null=True)


class IncidentUpdateSerializer(serializers.Serializer):
    """Serializer for incident updates."""

    title = serializers.CharField(max_length=500, required=False)
    status = serializers.ChoiceField(
        choices=["open", "investigating", "identified", "mitigated", "resolved", "closed"],
        required=False,
    )
    priority = serializers.ChoiceField(
        choices=["critical", "high", "medium", "low"], required=False
    )
    description = serializers.CharField(required=False, allow_blank=True)
    impacted_service = serializers.CharField(required=False, allow_blank=True)
    target_type = serializers.CharField(required=False, allow_blank=True)
    target_id = serializers.UUIDField(required=False, allow_null=True)
    assigned_to = serializers.UUIDField(required=False, allow_null=True)
    assigned_team = serializers.UUIDField(required=False, allow_null=True)
    root_cause = serializers.CharField(required=False, allow_blank=True)
    resolution_summary = serializers.CharField(required=False, allow_blank=True)
    preventive_actions = serializers.CharField(required=False, allow_blank=True)


class IncidentRCASerializer(serializers.Serializer):
    """Serializer for updating Root Cause Analysis (RCA) and post-mortem."""

    root_cause = serializers.CharField(required=True)
    resolution_summary = serializers.CharField(required=False, allow_blank=True, default="")
    preventive_actions = serializers.CharField(required=False, allow_blank=True, default="")


class IncidentAssignSerializer(serializers.Serializer):
    """Serializer for assigning an incident to a user and/or team."""

    user_id = serializers.UUIDField(required=False, allow_null=True)
    team_id = serializers.UUIDField(required=False, allow_null=True)


class IncidentBulkActionSerializer(serializers.Serializer):
    """Serializer for bulk actions on incidents."""

    action = serializers.ChoiceField(choices=["status", "priority", "assign", "delete"])
    incident_ids = serializers.ListField(child=serializers.UUIDField(), min_length=1)
    status = serializers.ChoiceField(
        choices=["open", "investigating", "identified", "mitigated", "resolved", "closed"],
        required=False,
    )
    priority = serializers.ChoiceField(
        choices=["critical", "high", "medium", "low"], required=False
    )
    user_id = serializers.UUIDField(required=False, allow_null=True)


class IncidentAlertSerializer(serializers.ModelSerializer):
    """Serializer for IncidentAlert model."""

    alert_title = serializers.SerializerMethodField()
    alert_message = serializers.SerializerMethodField()
    alert_severity = serializers.SerializerMethodField()
    alert_status = serializers.SerializerMethodField()
    alert_target_type = serializers.SerializerMethodField()
    alert_rule_name = serializers.SerializerMethodField()
    alert_rule_threshold = serializers.SerializerMethodField()
    alert_triggered_at = serializers.SerializerMethodField()

    class Meta:
        model = IncidentAlert
        fields = (
            "id",
            "incident",
            "alert_id",
            "alert_title",
            "alert_message",
            "alert_severity",
            "alert_status",
            "alert_target_type",
            "alert_rule_name",
            "alert_rule_threshold",
            "alert_triggered_at",
            "added_at",
        )
        read_only_fields = ("id", "incident", "added_at")

    def _get_alert(self, obj):
        alerts_by_id = self.context.get("alerts_by_id")
        if alerts_by_id is not None:
            return alerts_by_id.get(obj.alert_id)
        cache = getattr(self, "_alert_cache", None)
        if cache is None:
            cache = {}
            self._alert_cache = cache
        if obj.alert_id not in cache:
            from alerts.models import Alert
            cache[obj.alert_id] = Alert.objects.select_related("rule").filter(id=obj.alert_id).first()
        return cache[obj.alert_id]

    def get_alert_title(self, obj):
        alert = self._get_alert(obj)
        return alert.title if alert else f"Alerta {str(obj.alert_id)[:8]}"

    def get_alert_message(self, obj):
        alert = self._get_alert(obj)
        return alert.message if alert else ""

    def get_alert_severity(self, obj):
        alert = self._get_alert(obj)
        return alert.severity if alert else "warning"

    def get_alert_status(self, obj):
        alert = self._get_alert(obj)
        return alert.status if alert else "active"

    def get_alert_target_type(self, obj):
        alert = self._get_alert(obj)
        return alert.target_type if alert else ""

    def get_alert_rule_name(self, obj):
        alert = self._get_alert(obj)
        return alert.rule.name if alert and alert.rule else ""

    def get_alert_rule_threshold(self, obj):
        alert = self._get_alert(obj)
        return alert.rule.threshold if alert and alert.rule else None

    def get_alert_triggered_at(self, obj):
        alert = self._get_alert(obj)
        return alert.triggered_at.isoformat() if alert and alert.triggered_at else obj.added_at.isoformat()


class AddAlertSerializer(serializers.Serializer):
    """Serializer for linking an alert to an incident."""

    alert_id = serializers.UUIDField()


class AddNoteSerializer(serializers.Serializer):
    """Serializer for adding a note to the timeline."""

    note = serializers.CharField(required=False, allow_blank=True, default="")


class IncidentDetailSerializer(IncidentSerializer):
    """Extended serializer for single incident detail including per-person activity and RCA evidence."""

    people_activity = serializers.SerializerMethodField()
    rca_attachments = serializers.SerializerMethodField()

    class Meta(IncidentSerializer.Meta):
        fields = IncidentSerializer.Meta.fields + ("people_activity", "rca_attachments")
        read_only_fields = IncidentSerializer.Meta.read_only_fields + (
            "people_activity",
            "rca_attachments",
        )

    def get_people_activity(self, obj):
        from .services import IncidentService

        return IncidentService.get_people_activity(obj)

    def get_rca_attachments(self, obj):
        items = [a for a in obj.attachments.all() if a.scope == IncidentAttachment.Scope.RCA]
        return IncidentAttachmentSerializer(items, many=True).data


class AddResponderSerializer(serializers.Serializer):
    """Serializer for adding/updating a responder on an incident."""

    user_id = serializers.UUIDField()
    role = serializers.ChoiceField(
        choices=["commander", "responder", "observer"], default="responder"
    )


class UpdateResponderRoleSerializer(serializers.Serializer):
    """Serializer for updating an existing responder's role."""

    role = serializers.ChoiceField(choices=["commander", "responder", "observer"])


class IncidentTimelineEventSerializer(serializers.ModelSerializer):
    """Serializer for IncidentTimelineEvent model."""

    actor_id = serializers.UUIDField(read_only=True)
    attachments = IncidentAttachmentSerializer(many=True, read_only=True)

    class Meta:
        model = IncidentTimelineEvent
        fields = (
            "id",
            "incident",
            "event_type",
            "description",
            "old_value",
            "new_value",
            "actor_id",
            "actor_name",
            "metadata",
            "attachments",
            "occurred_at",
        )
        read_only_fields = ("id", "incident", "actor_id", "attachments", "occurred_at")


class IncidentSLAPolicyRuleSerializer(serializers.Serializer):
    """Serializer for a single priority SLA rule."""

    priority = serializers.ChoiceField(choices=["critical", "high", "medium", "low"])
    response_target_minutes = serializers.IntegerField(min_value=1, max_value=43200)
    resolution_target_minutes = serializers.IntegerField(min_value=1, max_value=43200)
    at_risk_threshold_pct = serializers.IntegerField(min_value=50, max_value=95, default=80)
    calendar = serializers.ChoiceField(choices=["24x7"], default="24x7")
    enabled = serializers.BooleanField(default=True)

    def validate(self, attrs):
        if attrs["resolution_target_minutes"] < attrs["response_target_minutes"]:
            raise serializers.ValidationError(
                {"resolution_target_minutes": "La meta de resolución debe ser mayor o igual a la de respuesta."}
            )
        return attrs


class IncidentSLAPolicyUpdateSerializer(serializers.Serializer):
    """Serializer for updating organization SLA policy rules."""

    rules = IncidentSLAPolicyRuleSerializer(many=True, min_length=1, max_length=4)

    def validate_rules(self, value):
        seen = set()
        for item in value:
            prio = item["priority"]
            if prio in seen:
                raise serializers.ValidationError(f"Prioridad duplicada: {prio}.")
            seen.add(prio)
        return value
