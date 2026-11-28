import uuid

from django.db import models


class BaseModel(models.Model):
    """Base model with UUID primary key and audit timestamps.

    All entities in Sentinel must inherit from this model to ensure
    consistency across the platform.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True
        ordering = ["-created_at"]


class OrganizationOwnedModel(BaseModel):
    """Base model for entities that belong to an Organization.

    Enforces multi-tenancy by requiring every entity to have
    an organization reference.
    """

    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        related_name="%(class)ss",
    )

    class Meta:
        abstract = True
        ordering = ["-created_at"]


class ScanLease(OrganizationOwnedModel):
    """Durable per-resource reservation shared by API, Beat and workers."""

    resource_key = models.CharField(max_length=255, unique=True)
    token = models.UUIDField(null=True)
    started = models.BooleanField(default=False)
    pending_until = models.DateTimeField(null=True)
    next_allowed_at = models.DateTimeField(null=True)


class ScanExecution(OrganizationOwnedModel):
    configuration_hash = models.CharField(max_length=64, blank=True)
    """Bounded cloud execution receipt; never stores task arguments or credentials."""
    resource_key = models.CharField(max_length=255, db_index=True)
    module = models.CharField(max_length=40)
    task_id = models.CharField(max_length=255, blank=True)
    state = models.CharField(max_length=20, default="queued")
    error_code = models.CharField(max_length=40, blank=True)
    started_at = models.DateTimeField(null=True)
    finished_at = models.DateTimeField(null=True)
    expires_at = models.DateTimeField()


class ResourceStateTransition(OrganizationOwnedModel):
    """Records real state transitions (from_state -> to_state) across all modules.

    Created only when a resource actually changes normalized state, powering
    real state_since durations and the dashboard 'Cambios recientes' feed.
    """

    class NormalizedState(models.TextChoices):
        HEALTHY = "healthy", "Saludable"
        DEGRADED = "degraded", "Degradado"
        DOWN = "down", "Caído"
        NO_DATA = "no_data", "Sin datos"
        PAUSED = "paused", "Pausado"
        MAINTENANCE = "maintenance", "Mantenimiento"

    module = models.CharField(max_length=30, db_index=True)
    resource_id = models.UUIDField(db_index=True)
    resource_name = models.CharField(max_length=255)
    from_state = models.CharField(max_length=20, choices=NormalizedState.choices)
    to_state = models.CharField(max_length=20, choices=NormalizedState.choices)
    reason = models.CharField(max_length=255, blank=True, default="")
    transitioned_at = models.DateTimeField(db_index=True)

    class Meta:
        db_table = "common_resource_state_transition"
        ordering = ["-transitioned_at"]
        indexes = [
            models.Index(fields=["organization", "-transitioned_at"]),
            models.Index(fields=["organization", "module", "resource_id", "-transitioned_at"]),
        ]

    def __str__(self):
        return f"[{self.module}] {self.resource_name}: {self.from_state} -> {self.to_state}"
