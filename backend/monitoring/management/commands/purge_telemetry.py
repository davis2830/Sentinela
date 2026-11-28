from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from api_checks.models import APICheckResult
from dns_monitor.models import DNSChangeHistory
from monitoring.models import MonitoringCheck, AgentExecution
from organizations.models import Organization
from common.models import ResourceStateTransition, ScanExecution
from security_headers.models import SecurityHeaderResult


class Command(BaseCommand):
    help = "Purge historical telemetry using each organization's retention policy."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Report counts without deleting rows.")

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        total = 0
        for organization in Organization.objects.iterator():
            from common.retention_policy import retention_policy

            policy = retention_policy(organization)
            days = policy["planned_days"] if dry_run else policy["applied_days"]
            cutoff = timezone.now() - timedelta(days=days)
            querysets = {
                "cloud_execution_receipts": ScanExecution.objects.filter(
                    organization=organization, expires_at__lt=timezone.now() - timedelta(hours=24)
                ),
                "monitoring_checks": MonitoringCheck.objects.filter(
                    target__organization=organization, checked_at__lt=cutoff
                ),
                "api_check_results": APICheckResult.objects.filter(
                    target__organization=organization, checked_at__lt=cutoff
                ),
                "security_header_results": SecurityHeaderResult.objects.filter(
                    target__organization=organization, checked_at__lt=cutoff
                ),
                "dns_change_history": DNSChangeHistory.objects.filter(
                    record__organization=organization, changed_at__lt=cutoff
                ),
                "agent_execution_receipts": AgentExecution.objects.filter(
                    organization=organization, expires_at__lt=timezone.now()
                ),
                "state_transitions": ResourceStateTransition.objects.filter(
                    organization=organization, transitioned_at__lt=cutoff
                ),
            }
            counts = {name: queryset.count() for name, queryset in querysets.items()}
            org_total = sum(counts.values())
            total += org_total
            if not dry_run and org_total:
                with transaction.atomic():
                    for queryset in querysets.values():
                        queryset.delete()
            self.stdout.write(
                f"org={organization.id} retention_days={days} configured_days={policy['configured_days']} cap_enforced={policy['cap_enforced']} review_required={policy['review_required']} "
                + " ".join(f"{name}={count}" for name, count in counts.items())
            )

        mode = "DRY-RUN" if dry_run else "APPLY"
        self.stdout.write(self.style.SUCCESS(f"[{mode}] {total} registro(s) histórico(s) procesado(s)."))
