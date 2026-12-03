import hashlib
import secrets
from datetime import timedelta

from django.db import models
from django.utils import timezone

from common.models import BaseModel, OrganizationOwnedModel


class AgentProbe(OrganizationOwnedModel):
    """Represents an on-premise / private network satellite runner (Probe).

    Installed in a customer's private datacenter, VPC, or LAN.
    Polls Sentinel via outbound HTTPS to receive local check targets.
    """

    class ProbeStatus(models.TextChoices):
        ONLINE = "online", "Online"
        OFFLINE = "offline", "Offline"

    name = models.CharField(
        max_length=150,
        help_text="Human-readable probe identifier (e.g. Datacenter Santiago)",
    )
    enabled = models.BooleanField(default=True, db_index=True)
    token_hash = models.CharField(max_length=128, unique=True, db_index=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revocation_reason = models.CharField(max_length=500, blank=True)
    status = models.CharField(
        max_length=20,
        choices=ProbeStatus.choices,
        default=ProbeStatus.OFFLINE,
    )
    last_heartbeat = models.DateTimeField(null=True, blank=True)
    operational_snapshot = models.JSONField(null=True, blank=True)
    telemetry_received_at = models.DateTimeField(null=True, blank=True)
    ip_address = models.CharField(max_length=45, blank=True, default="")
    hostname = models.CharField(max_length=255, blank=True, default="")
    version = models.CharField(max_length=20, default="1.0.0")
    os_info = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ["-created_at"]
        db_table = "monitoring_agent_probe"

    def __str__(self):
        return f"{self.name} [{self.status}]"

    @property
    def is_online(self):
        if self.revoked_at or not self.last_heartbeat:
            return False
        return timezone.now() - self.last_heartbeat <= timedelta(seconds=45)

    @classmethod
    def generate_token(cls):
        raw_token = f"snt_live_{secrets.token_urlsafe(32)}"
        token_hash = hashlib.sha256(raw_token.encode()).hexdigest()
        return raw_token, token_hash


class AgentExecution(OrganizationOwnedModel):
    """Protocol v2 receipt ledger; IDs are also the originating scan lease token."""

    probe = models.ForeignKey(AgentProbe, on_delete=models.CASCADE)
    target = models.ForeignKey("MonitoringTarget", on_delete=models.CASCADE)
    payload = models.JSONField(default=dict)
    expires_at = models.DateTimeField(db_index=True)
    accepted_at = models.DateTimeField(null=True)


class MonitoringTarget(OrganizationOwnedModel):
    """Represents a resource being monitored.

    Can be a domain, IP, API endpoint, service, or port.
    Each target has a type, endpoint, check interval, and enabled flag.
    """

    class TargetType(models.TextChoices):
        HTTP = "http", "HTTP"
        HTTPS = "https", "HTTPS"
        TCP = "tcp", "TCP"
        DNS = "dns", "DNS"
        API = "api", "API"
        SSL = "ssl", "SSL"
        HEARTBEAT = "heartbeat", "Heartbeat / Cron"

    class KeywordCondition(models.TextChoices):
        CONTAINS = "contains", "Debe contener"
        NOT_CONTAINS = "not_contains", "No debe contener"

    coverage_status = models.JSONField(default=dict, blank=True)
    name = models.CharField(max_length=255)
    target_type = models.CharField(
        max_length=20,
        choices=TargetType.choices,
        default=TargetType.HTTP,
    )
    endpoint = models.CharField(max_length=500)
    interval = models.PositiveIntegerField(
        default=60,
        help_text="Check interval in seconds.",
    )
    enabled = models.BooleanField(default=True)
    http_method = models.CharField(max_length=10, default="GET")
    expected_status = models.PositiveIntegerField(default=200)
    custom_headers = models.JSONField(default=dict, blank=True)
    request_body = models.TextField(blank=True, default="")
    keyword_text = models.CharField(max_length=255, blank=True, default="")
    keyword_condition = models.CharField(
        max_length=20,
        choices=KeywordCondition.choices,
        default=KeywordCondition.CONTAINS,
    )
    max_latency_ms = models.PositiveIntegerField(default=2000)
    alert_after_failures = models.PositiveSmallIntegerField(
        default=2,
        help_text="Consecutive failed checks required before triggering a down alert.",
    )
    heartbeat_token = models.CharField(
        max_length=64,
        unique=True,
        null=True,
        blank=True,
        db_index=True,
    )
    heartbeat_grace_seconds = models.PositiveIntegerField(default=60)
    last_heartbeat_at = models.DateTimeField(null=True, blank=True)
    last_checked_at = models.DateTimeField(null=True, blank=True)
    last_status = models.CharField(max_length=20, null=True, blank=True)
    last_latency = models.FloatField(null=True, blank=True)
    tags = models.JSONField(default=list, blank=True)
    owner_team = models.ForeignKey(
        "users.Team",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="monitoring_targets",
    )
    runner_type = models.CharField(
        max_length=20,
        default="cloud",
        choices=[("cloud", "Sentinel Cloud"), ("agent", "Private Agent")],
        help_text="Where the check is executed from.",
    )
    agent_probe = models.ForeignKey(
        AgentProbe,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_targets",
        help_text="Assigned private probe if runner_type is agent.",
    )

    class Meta:
        ordering = ["-created_at"]
        db_table = "monitoring_target"

    def __str__(self):
        return f"{self.name} ({self.target_type})"

    @classmethod
    def generate_heartbeat_token(cls) -> str:
        return f"hb_{secrets.token_urlsafe(24)}"


class TargetCoverage(BaseModel):
    """Explicit resource associations, scoped through the owning target."""

    target = models.OneToOneField(MonitoringTarget, on_delete=models.CASCADE, related_name="coverage")
    ssl = models.ForeignKey("ssl_monitor.SSLCertificate", null=True, blank=True, on_delete=models.SET_NULL)
    domain = models.ForeignKey("domain.DomainInfo", null=True, blank=True, on_delete=models.SET_NULL)
    security = models.ForeignKey(
        "security_headers.SecurityHeaderTarget", null=True, blank=True, on_delete=models.SET_NULL
    )
    dns = models.ManyToManyField("dns_monitor.DNSRecord", blank=True)


class MonitoringCheck(BaseModel):
    """Represents a single execution of a monitoring check.

    Stores the result, latency, and details of each check.
    Retention policies should be applied to avoid unbounded growth.
    """

    class CheckStatus(models.TextChoices):
        UP = "up", "Up"
        DOWN = "down", "Down"
        SLOW = "slow", "Slow"
        ERROR = "error", "Error"

    target = models.ForeignKey(
        MonitoringTarget,
        on_delete=models.CASCADE,
        related_name="checks",
    )
    status = models.CharField(
        max_length=20,
        choices=CheckStatus.choices,
    )
    latency = models.FloatField(null=True, blank=True)
    checked_at = models.DateTimeField()
    details = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-checked_at"]
        db_table = "monitoring_check"
        indexes = [
            models.Index(fields=["target", "-checked_at"]),
            models.Index(fields=["status"]),
        ]

    def __str__(self):
        return f"{self.target.name} - {self.status} @ {self.checked_at}"


class MaintenanceWindow(BaseModel):
    """Represents a scheduled period where alerts are suppressed for a target."""

    target = models.ForeignKey(
        MonitoringTarget,
        on_delete=models.CASCADE,
        related_name="maintenance_windows",
    )
    name = models.CharField(max_length=255)
    start_time = models.DateTimeField()
    end_time = models.DateTimeField()
    active = models.BooleanField(default=True)

    class Meta:
        ordering = ["-start_time"]
        db_table = "monitoring_maintenance_window"

    def __str__(self):
        return f"Mantenimiento {self.name} para {self.target.name} ({self.start_time} - {self.end_time})"


class DeploymentMarker(OrganizationOwnedModel):
    """Records a software deployment event for time-series markers and incident RCA correlation."""

    class Source(models.TextChoices):
        CI = "ci", "CI/CD"
        MANUAL = "manual", "Manual"
        WEBHOOK = "webhook", "Webhook"

    target_type = models.CharField(max_length=50, blank=True, default="")
    target_id = models.UUIDField(null=True, blank=True, db_index=True)
    service_name = models.CharField(max_length=255, blank=True, default="")
    version = models.CharField(max_length=120)
    commit_sha = models.CharField(max_length=64, blank=True, default="")
    environment = models.CharField(max_length=40, default="production")
    author = models.CharField(max_length=150, blank=True, default="")
    summary = models.TextField(blank=True, default="")
    url = models.URLField(max_length=1000, blank=True, default="")
    source = models.CharField(max_length=32, choices=Source.choices, default=Source.CI)
    deployed_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ["-deployed_at"]
        db_table = "monitoring_deployment_marker"
        indexes = [
            models.Index(fields=["organization", "-deployed_at"]),
            models.Index(fields=["organization", "target_type", "target_id", "-deployed_at"]),
        ]

    def __str__(self):
        svc = self.service_name or self.target_type or "global"
        return f"Deploy {self.version} ({self.environment}) - {svc}"
