"""Read-only availability snapshots: GET must never acquire a scan reservation."""

import math
from datetime import timedelta

from django.apps import apps
from django.db.models import Count, F, Prefetch, Q, QuerySet, Window
from django.db.models.functions import RowNumber
from django.utils import timezone
from rest_framework import serializers

from common.authorization import effective_permissions, uses_custom_permissions
from common.models import ScanLease, ScanExecution
from common.scan_limits import interval_for
from common.subscriptions import monitoring_allowed


def resource_key(resource):
    return f"{resource.organization_id}:{resource._meta.label_lower}:{resource.pk}"


def availability(resource, user, lease=None, now=None, capabilities=None):
    now = now or timezone.now()
    can_scan = bool(user and (user.is_staff or user.is_superuser))
    if user and uses_custom_permissions(user):
        can_scan = f"{resource._meta.app_label}.scan" in (
            capabilities if capabilities is not None else effective_permissions(user)
        )
    status = "ready"
    due = None
    if not monitoring_allowed(resource.organization):
        status = "subscription_required"
    elif not user or user.organization_id != resource.organization_id or not can_scan:
        status = "read_only"
    elif not getattr(resource, "enabled", True):
        status = "disabled"
    elif getattr(resource, "target_type", None) == "heartbeat":
        status = "passive"
    elif getattr(resource, "runner_type", None) == "agent":
        status = "agent_managed"
    elif lease and lease.pending_until and lease.pending_until > now:
        status = "pending"
    else:
        last = getattr(resource, "last_checked_at", None) or getattr(resource, "last_scanned_at", None)
        due = last + timedelta(seconds=interval_for(resource)) if last else now
        if lease and lease.next_allowed_at:
            due = max(due, lease.next_allowed_at)
        if due > now:
            status = "cooldown"
    return {
        "status": status,
        "next_allowed_at": due.isoformat() if status == "cooldown" else None,
        "retry_after_seconds": math.ceil((due - now).total_seconds()) if status == "cooldown" else None,
    }


class AvailabilityListSerializer(serializers.ListSerializer):
    def to_representation(self, data):
        now = timezone.now()
        if isinstance(data, QuerySet):
            is_sliced = bool(getattr(getattr(data, "query", None), "is_sliced", False))
            if not is_sliced:
                data = data.select_related("organization")
                label = data.model._meta.label_lower
                if label == "monitoring.monitoringtarget":
                    data = data.select_related("owner_team", "agent_probe", "coverage", "coverage__ssl")
                    if "coverage__dns" not in data._prefetch_related_lookups:
                        data = data.prefetch_related("coverage__dns")
                    if "checks_24h_total" not in data.query.annotations:
                        since_24h = now - timedelta(hours=24)
                        data = data.annotate(
                            checks_24h_total=Count("checks", filter=Q(checks__checked_at__gte=since_24h)),
                            checks_24h_up=Count(
                                "checks",
                                filter=Q(checks__checked_at__gte=since_24h, checks__status__in=["up", "slow"]),
                            ),
                        )
                elif label == "api_checks.apichecktarget":
                    if "checks_24h_total" not in data.query.annotations:
                        since_24h = now - timedelta(hours=24)
                        data = data.annotate(
                            checks_24h_total=Count("results", filter=Q(results__checked_at__gte=since_24h)),
                            checks_24h_ok=Count(
                                "results",
                                filter=Q(results__checked_at__gte=since_24h, results__status__in=["pass", "slow"]),
                            ),
                            checks_24h_fail=Count(
                                "results",
                                filter=Q(results__checked_at__gte=since_24h, results__status__in=["fail", "error"]),
                            ),
                        )
        resources = list(data)
        if resources:
            self._attach_bounded_histories(resources, now)
        private = [row for row in resources if getattr(row, "runner_type", None) == "agent"]
        self.context["agent_executions"] = (
            {
                row.target_id: row
                for row in apps.get_model("monitoring", "AgentExecution")
                .objects.filter(
                    target_id__in=[row.pk for row in private],
                    organization_id__in={row.organization_id for row in private},
                )
                .annotate(
                    latest=Window(
                        expression=RowNumber(), partition_by=[F("target_id")], order_by=F("created_at").desc()
                    )
                )
                .filter(latest=1)
            }
            if private
            else {}
        )
        keys = [resource_key(resource) for resource in resources]
        self.context["scan_executions"] = {
            row.resource_key: row
            for row in ScanExecution.objects.filter(resource_key__in=keys)
            .annotate(
                latest=Window(expression=RowNumber(), partition_by=[F("resource_key")], order_by=F("created_at").desc())
            )
            .filter(latest=1)
        }
        self.context["scan_leases"] = {
            lease.resource_key: lease
            for lease in ScanLease.objects.filter(
                resource_key__in=keys,
                organization_id__in={resource.organization_id for resource in resources},
            )
        }
        self.context["scan_snapshot_at"] = now
        # Single source of truth: pre-compute unified dashboard classifier states once per org (O(1), zero N+1)
        org_ids = {getattr(resource, "organization_id", None) for resource in resources}
        org_ids.discard(None)
        if org_ids:
            from common.dashboard.classifier import classify_organization_resources

            unified_map = {}
            for oid in org_ids:
                classified = classify_organization_resources(oid, now=self.context["scan_snapshot_at"])
                for r in classified["resources"]:
                    unified_map[(r.module, str(r.id))] = {
                        "state": r.state,
                        "state_reason": r.state_reason,
                        "state_since": r.state_since,
                        "is_stale": r.is_stale,
                    }
            self.context["unified_states"] = unified_map
        return super().to_representation(resources)

    def _attach_bounded_histories(self, resources, now):
        """Batch-fetch bounded per-parent recent history for materialized page items without N+1."""
        label = resources[0]._meta.label_lower
        ids = [r.pk for r in resources]
        if label == "monitoring.monitoringtarget":
            if not all(hasattr(r, "prefetched_recent_checks") for r in resources):
                check_model = apps.get_model("monitoring", "MonitoringCheck")
                sub = (
                    check_model.objects.filter(target_id__in=ids)
                    .annotate(_rn=Window(expression=RowNumber(), partition_by=[F("target_id")], order_by=F("checked_at").desc()))
                    .filter(_rn__lte=20)
                    .values("id")
                )
                grouped = {}
                for row in (
                    check_model.objects.filter(id__in=sub)
                    .only("id", "target_id", "status", "latency", "checked_at", "details")
                    .order_by("target_id", "-checked_at")
                ):
                    grouped.setdefault(row.target_id, []).append(row)
                for r in resources:
                    if not hasattr(r, "prefetched_recent_checks"):
                        r.prefetched_recent_checks = grouped.get(r.pk, [])
        elif label == "api_checks.apichecktarget":
            since_24h = now - timedelta(hours=24)
            result_model = apps.get_model("api_checks", "APICheckResult")
            if not all(hasattr(r, "prefetched_recent_results") for r in resources):
                sub = (
                    result_model.objects.filter(target_id__in=ids)
                    .annotate(_rn=Window(expression=RowNumber(), partition_by=[F("target_id")], order_by=F("checked_at").desc()))
                    .filter(_rn__lte=50)
                    .values("id")
                )
                grouped = {}
                for row in (
                    result_model.objects.filter(id__in=sub)
                    .only(
                        "id",
                        "target_id",
                        "status",
                        "http_status",
                        "response_time_ms",
                        "schema_valid",
                        "schema_failures",
                        "headers_valid",
                        "error_message",
                        "checked_at",
                    )
                    .order_by("target_id", "-checked_at")
                ):
                    grouped.setdefault(row.target_id, []).append(row)
                for r in resources:
                    if not hasattr(r, "prefetched_recent_results"):
                        r.prefetched_recent_results = grouped.get(r.pk, [])
            lat_map = {}
            for tid, lat in result_model.objects.filter(
                target_id__in=ids,
                checked_at__gte=since_24h,
                response_time_ms__isnull=False,
            ).values_list("target_id", "response_time_ms"):
                lat_map.setdefault(tid, []).append(float(lat))
            self.context["api_latencies_24h"] = lat_map
            if not hasattr(resources[0], "checks_24h_total"):
                counts = {}
                for row in (
                    result_model.objects.filter(target_id__in=ids, checked_at__gte=since_24h)
                    .values("target_id")
                    .annotate(
                        total=Count("id"),
                        ok=Count("id", filter=Q(status__in=["pass", "slow"])),
                        fail=Count("id", filter=Q(status__in=["fail", "error"])),
                    )
                ):
                    counts[row["target_id"]] = row
                self.context["api_counts_24h"] = counts
        elif label == "security_headers.securityheadertarget":
            if not all(hasattr(r, "prefetched_recent_results") for r in resources):
                sec_model = apps.get_model("security_headers", "SecurityHeaderResult")
                sub = (
                    sec_model.objects.filter(target_id__in=ids)
                    .annotate(_rn=Window(expression=RowNumber(), partition_by=[F("target_id")], order_by=F("checked_at").desc()))
                    .filter(_rn__lte=12)
                    .values("id")
                )
                grouped = {}
                for row in (
                    sec_model.objects.filter(id__in=sub)
                    .only(
                        "id",
                        "target_id",
                        "score",
                        "grade",
                        "response_time_ms",
                        "headers_found",
                        "headers_missing",
                        "directives_analysis",
                        "info_leaks",
                        "error_message",
                        "checked_at",
                    )
                    .order_by("target_id", "-checked_at")
                ):
                    grouped.setdefault(row.target_id, []).append(row)
                for r in resources:
                    if not hasattr(r, "prefetched_recent_results"):
                        r.prefetched_recent_results = grouped.get(r.pk, [])
        elif label == "dns_monitor.dnsrecord":
            hist_model = apps.get_model("dns_monitor", "DNSChangeHistory")
            if not all(hasattr(r, "prefetched_latest_change") for r in resources):
                sub = (
                    hist_model.objects.filter(record_id__in=ids)
                    .annotate(_rn=Window(expression=RowNumber(), partition_by=[F("record_id")], order_by=F("changed_at").desc()))
                    .filter(_rn__lte=1)
                    .values("id")
                )
                latest_map = {
                    row.record_id: row
                    for row in hist_model.objects.filter(id__in=sub).only(
                        "id", "record_id", "old_value", "new_value", "changed_at"
                    )
                }
                for r in resources:
                    if not hasattr(r, "prefetched_latest_change"):
                        r.prefetched_latest_change = latest_map.get(r.pk)
            if not hasattr(resources[0], "changes_1h_count"):
                since_1h = now - timedelta(hours=1)
                count_map = {
                    row["record_id"]: row["cnt"]
                    for row in hist_model.objects.filter(record_id__in=ids, changed_at__gte=since_1h)
                    .values("record_id")
                    .annotate(cnt=Count("id"))
                }
                for r in resources:
                    r.changes_1h_count = count_map.get(r.pk, 0)


MODEL_TO_DASHBOARD_MODULE = {
    "monitoring.monitoringtarget": "uptime",
    "api_checks.apichecktarget": "api",
    "ssl_monitor.sslcertificate": "ssl",
    "dns_monitor.dnsrecord": "dns",
    "domain.domaininfo": "domain",
    "security_headers.securityheadertarget": "security",
    "monitoring.agentprobe": "guardian",
}


def resolve_unified_state(instance, context: dict) -> dict | None:
    """Return canonical {state, state_reason, state_since, is_stale} from the single classifier."""
    mod = MODEL_TO_DASHBOARD_MODULE.get(instance._meta.label_lower)
    if not mod:
        return None
    unified_map = context.get("unified_states")
    if unified_map is None:
        org_id = getattr(instance, "organization_id", None)
        if not org_id:
            return None
        from common.dashboard.classifier import classify_organization_resources

        classified = classify_organization_resources(org_id, now=context.get("scan_snapshot_at"))
        unified_map = {
            (r.module, str(r.id)): {
                "state": r.state,
                "state_reason": r.state_reason,
                "state_since": r.state_since,
                "is_stale": r.is_stale,
            }
            for r in classified["resources"]
        }
        context["unified_states"] = unified_map
    return unified_map.get((mod, str(instance.pk)))


class ScanAvailabilitySerializer(serializers.ModelSerializer):
    scan_availability = serializers.SerializerMethodField()

    def to_representation(self, instance):
        data = super().to_representation(instance)
        unified = resolve_unified_state(instance, self.context)
        if unified is not None:
            data["unified_state"] = unified
        return data

    def get_scan_availability(self, obj):
        leases = self.context.get("scan_leases")
        lease = (
            leases.get(resource_key(obj))
            if leases is not None
            else ScanLease.objects.filter(
                organization_id=obj.organization_id,
                resource_key=resource_key(obj),
            ).first()
        )
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if getattr(getattr(request, "auth", None), "scope", None) == "read":
            user = None
        if user and uses_custom_permissions(user) and "scan_capabilities" not in self.context:
            self.context["scan_capabilities"] = set(effective_permissions(user))
        result = availability(
            obj, user, lease, self.context.get("scan_snapshot_at"), self.context.get("scan_capabilities")
        )
        executions = self.context.get("scan_executions")
        execution = (
            executions.get(resource_key(obj))
            if executions is not None
            else ScanExecution.objects.filter(organization_id=obj.organization_id, resource_key=resource_key(obj))
            .order_by("-created_at")
            .first()
        )
        if execution:
            result["execution"] = {
                "id": str(execution.pk),
                "state": "expired"
                if execution.state in ("queued", "running") and execution.expires_at <= timezone.now()
                else execution.state,
                "error_code": execution.error_code,
            }
        if getattr(obj, "runner_type", None) == "agent":
            from common.executions import agent_receipt

            receipts = self.context.get("agent_executions")
            receipt = (
                receipts.get(obj.pk)
                if receipts is not None
                else (
                    apps.get_model("monitoring", "AgentExecution")
                    .objects.filter(organization_id=obj.organization_id, target_id=obj.pk)
                    .order_by("-created_at")
                    .first()
                )
            )
            if receipt:
                result["execution"] = agent_receipt(receipt)
        last = (
            obj.last_successful_at
            if hasattr(obj, "last_successful_at")
            else getattr(obj, "last_checked_at", None) or getattr(obj, "last_scanned_at", None)
        )
        cadence = max(
            interval_for(obj),
            {"ssl_monitor": 300, "dns_monitor": 300, "domain": 43200, "security_headers": 3600}.get(
                obj._meta.app_label, 0
            ),
        )
        result["measurement"] = {
            "at": last,
            "origin": "agent" if getattr(obj, "runner_type", None) == "agent" else "cloud",
            "cadence_seconds": cadence,
            "freshness": "unmeasured"
            if not last
            else "stale"
            if (timezone.now() - last).total_seconds() > cadence * 2
            else "current",
        }
        return result
