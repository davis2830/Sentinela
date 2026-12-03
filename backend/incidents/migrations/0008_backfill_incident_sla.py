"""Idempotent and reversible backfill of SLA targets on historical incidents."""

from datetime import timedelta
from django.db import migrations


DEFAULT_TARGETS = {
    "critical": (15, 60),
    "high": (30, 240),
    "medium": (60, 480),
    "low": (240, 4320),
}


def backfill_sla(apps, schema_editor):
    Incident = apps.get_model("incidents", "Incident")
    to_update = []
    qs = Incident.objects.filter(sla_response_target_minutes__isnull=True).iterator(chunk_size=200)
    for inc in qs:
        resp_min, res_min = DEFAULT_TARGETS.get(inc.priority, (60, 480))
        anchor = inc.opened_at or inc.created_at
        inc.sla_response_target_minutes = resp_min
        inc.sla_resolution_target_minutes = res_min
        inc.sla_at_risk_threshold_pct = 80
        if anchor:
            inc.sla_response_due_at = anchor + timedelta(minutes=resp_min)
            inc.sla_resolution_due_at = anchor + timedelta(minutes=res_min)
        inc.sla_backfilled = True
        to_update.append(inc)
        if len(to_update) >= 200:
            Incident.objects.bulk_update(
                to_update,
                [
                    "sla_response_target_minutes",
                    "sla_resolution_target_minutes",
                    "sla_at_risk_threshold_pct",
                    "sla_response_due_at",
                    "sla_resolution_due_at",
                    "sla_backfilled",
                ],
            )
            to_update.clear()
    if to_update:
        Incident.objects.bulk_update(
            to_update,
            [
                "sla_response_target_minutes",
                "sla_resolution_target_minutes",
                "sla_at_risk_threshold_pct",
                "sla_response_due_at",
                "sla_resolution_due_at",
                "sla_backfilled",
            ],
        )


def reverse_backfill_sla(apps, schema_editor):
    Incident = apps.get_model("incidents", "Incident")
    Incident.objects.filter(sla_backfilled=True).update(
        sla_response_target_minutes=None,
        sla_resolution_target_minutes=None,
        sla_response_due_at=None,
        sla_resolution_due_at=None,
        sla_backfilled=False,
    )


class Migration(migrations.Migration):

    dependencies = [
        ("incidents", "0007_sla_policy_and_tracking"),
    ]

    operations = [
        migrations.RunPython(backfill_sla, reverse_backfill_sla),
    ]
