"""Backfill IncidentResponder(role='commander') from existing Incident.assigned_to."""

from django.db import migrations


def backfill_commanders(apps, schema_editor):
    Incident = apps.get_model("incidents", "Incident")
    IncidentResponder = apps.get_model("incidents", "IncidentResponder")

    existing_incident_ids = set(
        IncidentResponder.objects.filter(role="commander").values_list("incident_id", flat=True)
    )
    to_create = []
    qs = Incident.objects.filter(assigned_to_id__isnull=False).select_related("assigned_to").iterator(chunk_size=200)
    for inc in qs:
        if inc.id in existing_incident_ids:
            continue
        user = inc.assigned_to
        name = inc.assigned_to_name or (f"{user.first_name} {user.last_name}".strip() if user else "") or (user.email if user else "")
        to_create.append(
            IncidentResponder(
                incident_id=inc.id,
                user_id=inc.assigned_to_id,
                user_name=name[:255],
                role="commander",
                acknowledged_at=inc.acknowledged_at,
            )
        )
        if len(to_create) >= 200:
            IncidentResponder.objects.bulk_create(to_create, ignore_conflicts=True)
            to_create.clear()
    if to_create:
        IncidentResponder.objects.bulk_create(to_create, ignore_conflicts=True)


def reverse_backfill_commanders(apps, schema_editor):
    # No-op on reverse to avoid losing manually added responders; schema drop handles full rollback.
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("incidents", "0009_responders_and_actor_tracking"),
    ]

    operations = [
        migrations.RunPython(backfill_commanders, reverse_backfill_commanders),
    ]
