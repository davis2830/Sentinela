"""Seed incidents covering every SLA state (on_track, at_risk, breached, met, partial, resolved breached)."""

from datetime import timedelta
from django.core.management.base import BaseCommand
from django.utils import timezone

from accounts.models import User
from incidents.models import Incident
from incidents.services import IncidentService
from organizations.models import Organization


class Command(BaseCommand):
    help = "Create sample incidents across all 6 SLA states for visual QA across Dark/Light/Midnight themes."

    def add_arguments(self, parser):
        parser.add_argument("--org-slug", type=str, default="", help="Organization slug (defaults to first org)")

    def handle(self, *args, **options):
        slug = options.get("org_slug")
        org = Organization.objects.filter(slug=slug).first() if slug else Organization.objects.first()
        if not org:
            self.stderr.write("No organization found.")
            return
        user = User.objects.filter(organization=org, is_active=True).first()
        now = timezone.now()

        specs = [
            ("Demo SLA · En curso (P1)", "critical", "open", 4, None, None),
            ("Demo SLA · En riesgo (P1)", "critical", "open", 13, None, None),
            ("Demo SLA · Fuera de SLA activo (P1)", "critical", "investigating", 25, 20, None),
            ("Demo SLA · Resuelto dentro de SLA (P1)", "critical", "resolved", 45, 5, 35),
            ("Demo SLA · Resuelto SLA parcial (P1)", "critical", "resolved", 55, 22, 48),
            ("Demo SLA · Resuelto fuera de SLA (P1)", "critical", "resolved", 90, 5, 80),
        ]

        created = 0
        for title, prio, status_val, opened_ago, ack_after, res_after in specs:
            if Incident.objects.filter(organization=org, title=title).exists():
                continue
            inc = IncidentService.create_incident(
                org.id,
                title,
                description="Incidente de muestra para verificación visual de estados SLA.",
                priority=prio,
                impacted_service="checkout.demo.local",
                target_type="monitoring",
                assigned_to_id=user.id if user else None,
                actor=user,
            )
            opened = now - timedelta(minutes=opened_ago)
            updates = {
                "opened_at": opened,
                "status": status_val,
                "sla_response_due_at": opened + timedelta(minutes=15),
                "sla_resolution_due_at": opened + timedelta(minutes=60),
            }
            if ack_after is not None:
                updates["acknowledged_at"] = opened + timedelta(minutes=ack_after)
                if user:
                    updates["acknowledged_by"] = user
            if res_after is not None:
                updates["resolved_at"] = opened + timedelta(minutes=res_after)
                if user:
                    updates["resolved_by"] = user
            Incident.objects.filter(id=inc.id).update(**updates)
            created += 1

        IncidentService.invalidate_stats_cache(org.id)
        self.stdout.write(self.style.SUCCESS(f"Seeded {created} SLA demo incidents in {org.name}."))
