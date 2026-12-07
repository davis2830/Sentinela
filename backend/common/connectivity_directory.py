"""Compatible, tenant-scoped directories: paginate before serializing relations."""

import io
from datetime import timedelta
from urllib.parse import urlsplit, urlunsplit

from django.db.models import Case, Count, F, IntegerField, OuterRef, Q, Subquery, Value, When
from django.http import HttpResponse
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .csv_utils import SafeCSVWriter
from .pagination import directory_response, paginate

FIELDS = {
    "monitoring": ("name", "endpoint", "target_type", "last_status", "last_checked_at"),
    "ssl_monitor": ("domain", "port", "is_valid", "days_remaining", "last_scanned_at"),
    "dns_monitor": ("domain", "record_type", "value", "last_attempt_status", "last_scanned_at"),
    "domain": ("domain", "registrar", "expiration_date", "last_scanned_at", "error_message"),
    "api_checks": ("name", "url", "method", "last_status", "last_checked_at"),
    "security_headers": ("name", "url", "last_score", "last_grade", "last_checked_at"),
    "probe": ("name", "hostname", "version", "last_heartbeat", "revoked_at"),
}

SEARCHABLE_BY_MODULE = {
    "monitoring": ("name", "endpoint"),
    "ssl_monitor": ("domain", "issuer", "algorithm"),
    "dns_monitor": ("domain", "value"),
    "domain": ("domain", "registrar"),
    "api_checks": ("name", "url"),
    "security_headers": ("name", "url", "server_header", "powered_by_header"),
    "probe": ("name", "hostname", "ip_address", "version"),
}

ALLOWED_ORDERING = {
    "name",
    "-name",
    "created_at",
    "-created_at",
    "domain",
    "-domain",
    "days_remaining",
    "-days_remaining",
    "expiration_date",
    "-expiration_date",
    "last_latency",
    "-last_latency",
    "last_response_time_ms",
    "-last_response_time_ms",
    "last_checked_at",
    "-last_checked_at",
    "method",
    "-method",
    "last_status",
    "-last_status",
}


def _filter_monitoring(rows, params):
    if params.get("type") and params["type"] != "all":
        rows = rows.filter(target_type=params["type"].lower())
    state = params.get("status", "all")
    if state != "all":
        guardian_paused = Q(runner_type="agent", agent_probe__enabled=False)
        if state in ("disabled", "paused"):
            rows = rows.filter(Q(enabled=False) | guardian_paused)
        else:
            rows = rows.filter(
                enabled=True,
                last_status__in=["down", "error"] if state == "down" else [state],
            ).exclude(guardian_paused)
    if params.get("tag") not in (None, "", "all"):
        rows = rows.filter(tags__contains=[params["tag"]])
    if params.get("agent"):
        from rest_framework.serializers import UUIDField

        rows = rows.filter(agent_probe_id=UUIDField().run_validation(params["agent"]))
    return rows


def _filter_api_checks(rows, params):
    from api_checks.models import APICheckResult
    from api_checks.services import extract_api_host, is_target_stale

    if params.get("method") and params["method"] != "all":
        rows = rows.filter(method=params["method"].upper())

    host = str(params.get("host") or "").strip().lower()
    if host and host != "all":
        matching_ids = [
            t.pk
            for t in rows.filter(url__icontains=host).only("pk", "url")
            if extract_api_host(t.url) == host
        ]
        rows = rows.filter(pk__in=matching_ids)

    schema_filter = str(params.get("schema") or "all").strip().lower()
    if schema_filter == "with_schema":
        rows = rows.exclude(expected_schema={})
    elif schema_filter == "without_schema":
        rows = rows.filter(expected_schema={})
    elif schema_filter == "schema_fail":
        latest_schema_valid = Subquery(
            APICheckResult.objects.filter(target_id=OuterRef("pk"))
            .order_by("-checked_at")
            .values("schema_valid")[:1]
        )
        rows = rows.exclude(expected_schema={}).annotate(_latest_schema_valid=latest_schema_valid).filter(
            _latest_schema_valid=False
        )

    state = params.get("status", "all")
    if state != "all":
        now = timezone.now()
        if state in ("disabled", "paused"):
            rows = rows.filter(enabled=False)
        elif state in ("pending", "no_data"):
            rows = rows.filter(enabled=True, last_checked_at__isnull=True)
        elif state == "stale":
            stale_ids = [
                t.pk
                for t in rows.filter(enabled=True, last_checked_at__isnull=False).only(
                    "pk", "enabled", "check_interval", "last_checked_at"
                )
                if is_target_stale(t, now)
            ]
            rows = rows.filter(pk__in=stale_ids)
        else:
            # Exclude stale targets so active buckets stay mutually exclusive with `stale`
            stale_ids = [
                t.pk
                for t in rows.filter(enabled=True, last_checked_at__isnull=False).only(
                    "pk", "enabled", "check_interval", "last_checked_at"
                )
                if is_target_stale(t, now)
            ]
            rows = rows.filter(
                enabled=True,
                last_checked_at__isnull=False,
                last_status__in=["fail", "error"]
                if state in ("fail", "down")
                else ["slow", "rate_limited"]
                if state == "degraded"
                else [state],
            )
            if stale_ids:
                rows = rows.exclude(pk__in=stale_ids)
    return rows


def _filter_ssl_monitor(rows, params):
    state = params.get("status", "all")
    if state == "expiring":
        return rows.filter(is_valid=True, days_remaining__gte=0, days_remaining__lte=30)
    if state == "critical":
        return rows.filter(is_valid=True, days_remaining__gte=0, days_remaining__lte=7)
    if state == "expired":
        return rows.filter(days_remaining__lt=0)
    if state == "invalid":
        return rows.filter(is_valid=False, last_scanned_at__isnull=False)
    if state == "unmeasured":
        return rows.filter(last_scanned_at__isnull=True)
    return rows


def _filter_domain(rows, params):
    state = params.get("status", "all")
    if state == "expiring":
        return rows.filter(days_until_expiration__gte=0, days_until_expiration__lte=30, error_message="")
    if state == "expired":
        return rows.filter(days_until_expiration__lt=0, error_message="")
    if state == "error":
        return rows.exclude(error_message="")
    if state == "unmeasured":
        return rows.filter(last_scanned_at__isnull=True)
    return rows


def _filter_dns_monitor(rows, params):
    if params.get("type") and params["type"] != "all":
        rows = rows.filter(record_type=params["type"].upper())
    state = params.get("status", "all")
    if state != "all":
        if state == "mismatch":
            rows = rows.filter(matches_expected=False).exclude(propagation_status="rotating")
        elif state == "rotating":
            rows = rows.filter(propagation_status="rotating")
        elif state == "propagating":
            rows = rows.filter(propagation_status="propagating")
        elif state in ("degraded", "warning"):
            rows = rows.filter(Q(matches_expected=False) | Q(propagation_status="propagating")).exclude(
                propagation_status="rotating"
            )
        elif state in ("down", "error"):
            rows = rows.filter(Q(last_attempt_status="error") | ~Q(last_error_message=""))
        else:
            rows = rows.filter(last_attempt_status=state)
    return rows


def _filter_security_headers(rows, params):
    grade = params.get("grade", "all")
    if grade in ("paused", "disabled"):
        return rows.filter(enabled=False)
    if grade == "healthy":
        return rows.filter(enabled=True, last_score__gte=70, info_leak_detected=False, last_checked_at__isnull=False)
    if grade in ("warning", "degraded"):
        return rows.filter(enabled=True, last_checked_at__isnull=False, last_score__isnull=False).filter(
            Q(last_score__lt=70) | Q(last_score__gte=70, info_leak_detected=True)
        )
    if grade in ("critical", "down"):
        return rows.filter(enabled=True, last_checked_at__isnull=False).filter(
            Q(last_score__isnull=True) | Q(last_score__lt=50)
        )
    if grade == "unmeasured":
        return rows.filter(enabled=True, last_checked_at__isnull=True)
    if grade == "grade_a":
        return rows.filter(enabled=True, last_score__gte=80, last_checked_at__isnull=False)
    if grade == "grade_bc":
        return rows.filter(enabled=True, last_score__gte=60, last_score__lt=80, last_checked_at__isnull=False)
    if grade == "grade_df":
        return rows.filter(enabled=True, last_score__lt=60, last_checked_at__isnull=False)
    return rows


def _filter_probe(rows, params):
    lifecycle = params.get("lifecycle", "active")
    if lifecycle == "revoked":
        rows = rows.filter(revoked_at__isnull=False)
    elif lifecycle != "all":
        rows = rows.filter(revoked_at__isnull=True)
    cutoff = timezone.now() - timedelta(seconds=45)
    if lifecycle == "paused":
        rows = rows.filter(enabled=False)
    elif lifecycle == "connected":
        rows = rows.filter(enabled=True, last_heartbeat__gte=cutoff)
    elif lifecycle == "disconnected":
        rows = rows.filter(enabled=True, last_heartbeat__lt=cutoff)
    elif lifecycle == "pending_connection":
        rows = rows.filter(enabled=True, last_heartbeat__isnull=True)
    return rows


# Open/Closed registry: register new connectivity modules here without modifying `filtered()`.
MODULE_FILTERS = {
    "monitoring": _filter_monitoring,
    "api_checks": _filter_api_checks,
    "ssl_monitor": _filter_ssl_monitor,
    "domain": _filter_domain,
    "dns_monitor": _filter_dns_monitor,
    "security_headers": _filter_security_headers,
    "probe": _filter_probe,
}


def filtered(rows, params, module):
    search = params.get("search", "").strip()
    if len(search) > 254:
        raise ValidationError({"search": "Búsqueda demasiado larga."})
    if search:
        lookup = Q()
        for field in SEARCHABLE_BY_MODULE.get(module, ()):
            lookup |= Q(**{field + "__icontains": search})
        if lookup:
            rows = rows.filter(lookup)

    module_filter = MODULE_FILTERS.get(module)
    if module_filter is not None:
        rows = module_filter(rows, params)

    ordering = params.get("ordering", "-created_at")
    if module == "api_checks" and ordering in ("last_status", "-last_status"):
        severity_rank = Case(
            When(enabled=False, then=Value(5)),
            When(last_checked_at__isnull=True, then=Value(6)),
            When(last_status__in=["fail", "error"], then=Value(0)),
            When(last_status="rate_limited", then=Value(1)),
            When(last_status="slow", then=Value(2)),
            When(last_status="pass", then=Value(3)),
            default=Value(4),
            output_field=IntegerField(),
        )
        rows = rows.annotate(_status_rank=severity_rank)
        rank_order = "_status_rank" if ordering == "last_status" else "-_status_rank"
        return rows.order_by(rank_order, "name", "id")

    if ordering not in ALLOWED_ORDERING or ordering.lstrip("-") not in {f.name for f in rows.model._meta.fields}:
        ordering = "-created_at"
    if ordering in ("last_response_time_ms", "-last_response_time_ms", "last_checked_at", "-last_checked_at"):
        field_name = ordering.lstrip("-")
        order_expr = F(field_name).desc(nulls_last=True) if ordering.startswith("-") else F(field_name).asc(nulls_last=True)
        return rows.order_by(order_expr, "name", "id")
    return rows.order_by(ordering, "id")


def directory(rows, request, serializer, module):
    summary = None
    if module == "monitoring" and "page" in request.query_params:
        guardian_paused = Q(runner_type="agent", agent_probe__enabled=False)
        active_q = Q(enabled=True) & ~guardian_paused
        summary = rows.aggregate(
            total=Count("pk"),
            up=Count("pk", filter=active_q & Q(last_status="up")),
            slow=Count("pk", filter=active_q & Q(last_status="slow")),
            down=Count("pk", filter=active_q & Q(last_status__in=["down", "error"])),
            paused=Count("pk", filter=Q(enabled=False) | guardian_paused),
        )
    rows = filtered(rows, request.query_params, module)
    if request.query_params.get("export") == "csv":
        stream = io.StringIO()
        writer = SafeCSVWriter(stream)
        fields = FIELDS[module]
        writer.writerow(fields)
        for item in rows.iterator(chunk_size=250):
            values = []
            for field in fields:
                value = getattr(item, field, None)
                if value is None:
                    value = ""
                if field in ("url", "endpoint") and str(value).startswith(("https://", "http://")):
                    p = urlsplit(str(value))
                    value = urlunsplit((p.scheme, p.netloc, p.path, "", ""))
                values.append(value)
            writer.writerow(values)
        response = HttpResponse(stream.getvalue(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="sentinel-{module}.csv"'
        return response
    meta = None
    if "page" in request.query_params:
        rows, meta = paginate(rows, request)
        if summary:
            meta["summary"] = summary
            meta["summary_scope"] = "organization_before_filters"
    return directory_response(serializer(rows, many=True, context={"request": request}).data, meta)
