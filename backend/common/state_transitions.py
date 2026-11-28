"""Helpers for recording normalized resource state transitions without noise."""

import logging
from django.utils import timezone

from .models import ResourceStateTransition

logger = logging.getLogger(__name__)


def normalize_uptime_state(status: str | None) -> str:
    val = (status or "").strip().lower()
    if val == "up":
        return ResourceStateTransition.NormalizedState.HEALTHY
    if val == "slow":
        return ResourceStateTransition.NormalizedState.DEGRADED
    if val in ("down", "error"):
        return ResourceStateTransition.NormalizedState.DOWN
    return ResourceStateTransition.NormalizedState.NO_DATA


def normalize_api_state(status: str | None) -> str:
    val = (status or "").strip().lower()
    if val == "pass":
        return ResourceStateTransition.NormalizedState.HEALTHY
    if val in ("slow", "rate_limited"):
        return ResourceStateTransition.NormalizedState.DEGRADED
    if val in ("fail", "error"):
        return ResourceStateTransition.NormalizedState.DOWN
    return ResourceStateTransition.NormalizedState.NO_DATA


def normalize_security_state(grade: str | None, info_leak: bool = False, error_message: str = "") -> str:
    if error_message:
        return ResourceStateTransition.NormalizedState.DOWN
    g = (grade or "").strip().upper()
    if not g:
        return ResourceStateTransition.NormalizedState.NO_DATA
    # Closed decision: F grade is degraded (never down); only connection/HTTP failure is down.
    if g in ("A+", "A", "B") and not info_leak:
        return ResourceStateTransition.NormalizedState.HEALTHY
    return ResourceStateTransition.NormalizedState.DEGRADED


def record_state_transition(
    *,
    organization_id,
    module: str,
    resource_id,
    resource_name: str,
    from_state: str,
    to_state: str,
    reason: str = "",
    at=None,
):
    """Persist a transition row only when normalized state actually changes."""
    if not organization_id or not resource_id:
        return None
    from_val = (from_state or ResourceStateTransition.NormalizedState.NO_DATA).strip().lower()
    to_val = (to_state or ResourceStateTransition.NormalizedState.NO_DATA).strip().lower()
    if from_val == to_val:
        return None
    try:
        return ResourceStateTransition.objects.create(
            organization_id=organization_id,
            module=module,
            resource_id=resource_id,
            resource_name=(resource_name or "")[:255],
            from_state=from_val,
            to_state=to_val,
            reason=(reason or "")[:255],
            transitioned_at=at or timezone.now(),
        )
    except Exception:
        logger.debug("Skipping state transition write for %s/%s", module, resource_id, exc_info=True)
        return None
