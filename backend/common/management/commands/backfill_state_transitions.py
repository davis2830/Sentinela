from django.core.management.base import BaseCommand
from django.db import transaction

from api_checks.models import APICheckResult, APICheckTarget
from common.models import ResourceStateTransition
from common.state_transitions import normalize_api_state, normalize_uptime_state
from monitoring.models import MonitoringCheck, MonitoringTarget


class Command(BaseCommand):
    help = "Backfill ResourceStateTransition rows from existing MonitoringCheck and APICheckResult history."

    def add_arguments(self, parser):
        parser.add_argument("--organization-id", default=None, help="Limit backfill to a single organization UUID.")

    def handle(self, *args, **options):
        org_id = options.get("organization_id")
        created_total = 0

        uptime_targets = MonitoringTarget.objects.all()
        api_targets = APICheckTarget.objects.all()
        if org_id:
            uptime_targets = uptime_targets.filter(organization_id=org_id)
            api_targets = api_targets.filter(organization_id=org_id)

        with transaction.atomic():
            for target in uptime_targets.iterator():
                if ResourceStateTransition.objects.filter(
                    organization_id=target.organization_id,
                    module="uptime",
                    resource_id=target.id,
                ).exists():
                    continue
                prev = ResourceStateTransition.NormalizedState.NO_DATA
                batch = []
                for chk in (
                    MonitoringCheck.objects.filter(target_id=target.id)
                    .order_by("checked_at")
                    .only("status", "latency", "checked_at", "details")
                    .iterator(chunk_size=1000)
                ):
                    curr = normalize_uptime_state(chk.status)
                    if curr != prev:
                        det = chk.details or {}
                        reason = ""
                        if curr == "down":
                            code = det.get("status_code") or det.get("http_status")
                            reason = f"{code} ≠ {target.expected_status}" if code else str(det.get("error") or "sin respuesta")[:120]
                        elif curr == "degraded" and chk.latency is not None:
                            reason = f"{round(chk.latency)} ms > {target.max_latency_ms} ms"
                        batch.append(
                            ResourceStateTransition(
                                organization_id=target.organization_id,
                                module="uptime",
                                resource_id=target.id,
                                resource_name=target.name[:255],
                                from_state=prev,
                                to_state=curr,
                                reason=reason[:255],
                                transitioned_at=chk.checked_at,
                            )
                        )
                        prev = curr
                if batch:
                    ResourceStateTransition.objects.bulk_create(batch, batch_size=500)
                    created_total += len(batch)

            for target in api_targets.iterator():
                if ResourceStateTransition.objects.filter(
                    organization_id=target.organization_id,
                    module="api",
                    resource_id=target.id,
                ).exists():
                    continue
                prev = ResourceStateTransition.NormalizedState.NO_DATA
                batch = []
                for res in (
                    APICheckResult.objects.filter(target_id=target.id)
                    .order_by("checked_at")
                    .only("status", "http_status", "response_time_ms", "error_message", "checked_at")
                    .iterator(chunk_size=1000)
                ):
                    curr = normalize_api_state(res.status)
                    if curr != prev:
                        reason = ""
                        if curr == "down":
                            if res.http_status and target.expected_status and res.http_status != target.expected_status:
                                reason = f"{res.http_status} ≠ {target.expected_status}"
                            else:
                                reason = (res.error_message or "sin respuesta")[:120]
                        elif res.status == "rate_limited":
                            reason = f"{res.http_status or 429} límite de tasa"
                        elif curr == "degraded" and res.response_time_ms is not None:
                            reason = f"{round(res.response_time_ms)} ms > {target.expected_response_time_ms} ms"
                        batch.append(
                            ResourceStateTransition(
                                organization_id=target.organization_id,
                                module="api",
                                resource_id=target.id,
                                resource_name=target.name[:255],
                                from_state=prev,
                                to_state=curr,
                                reason=reason[:255],
                                transitioned_at=res.checked_at,
                            )
                        )
                        prev = curr
                if batch:
                    ResourceStateTransition.objects.bulk_create(batch, batch_size=500)
                    created_total += len(batch)

        self.stdout.write(self.style.SUCCESS(f"Backfilled {created_total} ResourceStateTransition records."))
