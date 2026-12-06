from django.conf import settings

METRIC_RANGE_DAYS = {
    "1h": 1 / 24,
    "6h": 6 / 24,
    "24h": 1,
    "7d": 7,
    "30d": 30,
    "60d": 60,
    "90d": 90,
}


class PlanRetentionExceeded(Exception):
    """Raised when a requested metric range exceeds the organization's plan retention."""

    def __init__(self, requested_range: str, retention_days: int, allowed_ranges: list[str], plan_tier: str):
        self.requested_range = requested_range
        self.retention_days = retention_days
        self.allowed_ranges = allowed_ranges
        self.plan_tier = plan_tier
        super().__init__(
            f"El rango '{requested_range}' excede la retención de tu plan ({retention_days} días)."
        )


def allowed_metric_ranges(
    org,
    supported_ranges=("1h", "6h", "24h", "7d", "30d", "60d", "90d"),
) -> tuple[list[str], int]:
    """Return allowed metric ranges and retention_days for an organization plan."""
    retention_days = max(1, int(org.get_plan_limits()["metrics_retention_days"]))
    allowed = [k for k in supported_ranges if METRIC_RANGE_DAYS.get(k, 1) <= retention_days]
    if not allowed:
        allowed = [supported_ranges[0]]
    return allowed, retention_days


def retention_policy(org):
    configured = max(int(org.metrics_retention_days or 90), 1)
    contractual = int(org.get_plan_limits()['metrics_retention_days'])
    capped = min(configured, contractual)
    enabled = settings.RETENTION_PLAN_CAP_ENFORCED
    return {'configured_days': configured, 'contractual_days': contractual,
            'applied_days': capped if enabled else configured, 'planned_days': capped,
            'cap_enforced': enabled, 'review_required': not enabled and configured > contractual}
