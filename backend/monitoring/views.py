from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
from django.utils import timezone
from rest_framework.exceptions import APIException
from rest_framework import status
from common.scan_limits import enqueue_scan, enqueue_many, ScanLimited, limited_response
from rest_framework.permissions import IsAuthenticated
from common.subscriptions import OperationalAPIView as APIView
from common.diagnostics import ConfigurationDiagnosticAPIView
from common.client_ip import get_client_ip
from common.responses import error_response, queued_scan_response, success_response
from common.permissions import IsAdminOrReadOnly, IsOrgAdmin
from .serializers import (
    AgentProbeCreateSerializer,
    AgentProbeSerializer,
    MaintenanceWindowSerializer,
    MonitoringCheckSerializer,
    MonitoringTargetCreateSerializer,
    MonitoringTargetSerializer,
    MonitoringTargetUpdateSerializer,
)
from .models import MaintenanceWindow, MonitoringTarget
from .services import AgentProbeService, MonitoringService
import csv
from django.http import HttpResponse
import socket
import time
from uuid import UUID

from common import safe_http
from common.connectivity_directory import directory


class MonitoringTargetListView(APIView):
    """Endpoint for listing and creating monitoring targets.

    GET /api/v1/monitoring-targets/
    POST /api/v1/monitoring-targets/
    """

    permission_classes = (IsAdminOrReadOnly,)

    def get(self, request):
        org_id = request.user.organization_id
        targets = MonitoringService.list_targets(org_id)
        team_id = request.query_params.get("team_id")
        if team_id:
            targets = targets.filter(owner_team_id=team_id)

        return directory(targets, request, MonitoringTargetSerializer, "monitoring")

    def post(self, request):
        org_id = request.user.organization_id
        serializer = MonitoringTargetCreateSerializer(data=request.data, context={"request": request})
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        # Enforce quota limits & min interval
        if getattr(request.user, "organization", None):
            try:
                from organizations.services import QuotaService, QuotaExceededException

                QuotaService.check_quota(request.user.organization, "targets")
                if "interval" in serializer.validated_data:
                    QuotaService.check_min_interval(request.user.organization, serializer.validated_data["interval"])
            except QuotaExceededException as qe:
                return error_response(
                    str(qe),
                    errors={
                        "code": "QUOTA_EXCEEDED",
                        "resource": qe.resource_type,
                        "limit": qe.limit,
                        "plan": qe.plan_tier,
                    },
                    status_code=status.HTTP_403_FORBIDDEN,
                )

        try:
            target = MonitoringService.create_target(
                organization_id=org_id,
                name=serializer.validated_data["name"],
                target_type=serializer.validated_data["target_type"],
                endpoint=serializer.validated_data["endpoint"],
                interval=serializer.validated_data.get("interval", 60),
                enabled=serializer.validated_data.get("enabled", True),
                tags=serializer.validated_data.get("tags", []),
                owner_team=serializer.validated_data.get("owner_team"),
                runner_type=serializer.validated_data.get("runner_type", "cloud"),
                agent_probe=serializer.validated_data.get("agent_probe"),
                related_modules=serializer.validated_data.get("related_modules"),
                actor=request.user,
                http_method=serializer.validated_data.get("http_method", "GET"),
                expected_status=serializer.validated_data.get("expected_status", 200),
                custom_headers=serializer.validated_data.get("custom_headers", {}),
                request_body=serializer.validated_data.get("request_body", ""),
                keyword_text=serializer.validated_data.get("keyword_text", ""),
                keyword_condition=serializer.validated_data.get("keyword_condition", "contains"),
                heartbeat_grace_seconds=serializer.validated_data.get("heartbeat_grace_seconds", 60),
                max_latency_ms=serializer.validated_data.get("max_latency_ms", 2000),
                alert_after_failures=serializer.validated_data.get("alert_after_failures", 2),
            )
            from audit.services import AuditService

            AuditService.log_from_request(
                request,
                action="create",
                module="monitoring",
                description=f"El usuario creó el objetivo de monitoreo {target.name} ({target.target_type.upper()}: {target.endpoint}).",
                metadata={"target_id": str(target.pk)},
            )
            response_serializer = MonitoringTargetSerializer(target, context={"request": request})
            return success_response(
                response_serializer.data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class MonitoringTargetDetailView(APIView):
    """Endpoint for retrieving, updating, and deleting a target.

    GET /api/v1/monitoring-targets/{id}/
    PATCH /api/v1/monitoring-targets/{id}/
    DELETE /api/v1/monitoring-targets/{id}/
    """

    permission_classes = (IsAdminOrReadOnly,)

    def get(self, request, target_id):
        org_id = request.user.organization_id
        try:
            target = MonitoringService.get_target(target_id, org_id)
            serializer = MonitoringTargetSerializer(target, context={"request": request})
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response("Target not found.", status_code=status.HTTP_404_NOT_FOUND)

    def patch(self, request, target_id):
        org_id = request.user.organization_id
        try:
            current = MonitoringService.get_target(target_id, org_id)
        except MonitoringTarget.DoesNotExist:
            return error_response("Target not found.", status_code=404)
        serializer = MonitoringTargetUpdateSerializer(
            data=request.data, context={"target": current, "request": request}
        )
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        if "interval" in serializer.validated_data and getattr(request.user, "organization", None):
            try:
                from organizations.services import QuotaService, QuotaExceededException

                QuotaService.check_min_interval(request.user.organization, serializer.validated_data["interval"])
            except QuotaExceededException as qe:
                return error_response(
                    str(qe),
                    errors={
                        "code": "QUOTA_EXCEEDED",
                        "resource": qe.resource_type,
                        "limit": qe.limit,
                        "plan": qe.plan_tier,
                    },
                    status_code=status.HTTP_403_FORBIDDEN,
                )

        try:
            target = MonitoringService.update_target(target_id, org_id, **serializer.validated_data)
            from audit.services import AuditService

            AuditService.log_from_request(
                request,
                action="update",
                module="monitoring",
                description=f"El usuario actualizó el objetivo de monitoreo {target.name}.",
                metadata={"target_id": str(target.pk)},
            )
            response_serializer = MonitoringTargetSerializer(target, context={"request": request})
            return success_response(response_serializer.data)
        except ObjectDoesNotExist:
            return error_response("Target not found.", status_code=status.HTTP_404_NOT_FOUND)

    def delete(self, request, target_id):
        org_id = request.user.organization_id
        try:
            target = MonitoringService.get_target(target_id, org_id)
            target_name = target.name
            target_endpoint = target.endpoint
            MonitoringService.delete_target(target_id, org_id)
            from audit.services import AuditService

            AuditService.log_from_request(
                request,
                action="delete",
                module="monitoring",
                description=f"El usuario eliminó el objetivo de monitoreo {target_name} ({target_endpoint}).",
            )
            return success_response({"detail": "Target deleted."})
        except ObjectDoesNotExist:
            return error_response("Target not found.", status_code=status.HTTP_404_NOT_FOUND)


class MonitoringCheckListView(APIView):
    """Endpoint for listing checks for a target.

    GET /api/v1/monitoring-targets/{id}/checks/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, target_id):
        from common.query_params import parse_bounded_int

        org_id = request.user.organization_id
        limit = parse_bounded_int(
            request.query_params.get("limit"),
            default=100,
            min_value=1,
            max_value=500,
            param_name="limit",
        )
        try:
            checks = MonitoringService.list_checks(target_id, org_id, limit=limit)
            serializer = MonitoringCheckSerializer(checks, many=True)
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response("Target not found.", status_code=status.HTTP_404_NOT_FOUND)


class MonitoringUptimeView(APIView):
    """Endpoint for uptime statistics.

    GET /api/v1/monitoring-targets/{id}/uptime/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, target_id):
        from common.query_params import parse_bounded_int

        org_id = request.user.organization_id
        hours = parse_bounded_int(
            request.query_params.get("hours"),
            default=24,
            min_value=1,
            max_value=2160,
            param_name="hours",
        )
        try:
            stats = MonitoringService.get_uptime_stats(target_id, org_id, hours=hours)
            return success_response(stats)
        except ObjectDoesNotExist:
            return error_response("Target not found.", status_code=status.HTTP_404_NOT_FOUND)


class MonitoringTimeseriesView(APIView):
    """Endpoint for high-resolution downsampled timeseries, availability heatmap and downtime incidents.

    GET /api/v1/monitoring-targets/{id}/timeseries/?period=24h|7d|30d|90d
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, target_id):
        from common.retention_policy import PlanRetentionExceeded

        org_id = request.user.organization_id
        raw_period = request.query_params.get("period")
        period = (raw_period if raw_period is not None else "24h").strip().lower() or "24h"
        if period not in ("24h", "7d", "30d", "60d", "90d"):
            return error_response(
                "Período inválido. Valores permitidos: 24h, 7d, 30d, 60d, 90d.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        try:
            data = MonitoringService.get_timeseries_metrics(target_id, org_id, period=period)
            return success_response(data)
        except PlanRetentionExceeded as exc:
            return error_response(
                str(exc),
                errors={
                    "code": "PLAN_RETENTION_EXCEEDED",
                    "allowed_ranges": exc.allowed_ranges,
                    "retention_days": exc.retention_days,
                    "plan": exc.plan_tier,
                },
                status_code=status.HTTP_403_FORBIDDEN,
            )
        except ObjectDoesNotExist:
            return error_response("Target not found.", status_code=status.HTTP_404_NOT_FOUND)
        except (ValueError, APIException, DjangoValidationError) as exc:
            return error_response(
                f"Error retrieving timeseries: {str(exc)}",
                status_code=status.HTTP_400_BAD_REQUEST,
            )


class MonitoringGlobalPerformanceView(APIView):
    """Endpoint for organization-wide aggregate performance metrics and subservice breakdown.

    GET /api/v1/monitoring/global-performance/?period=1h|6h|24h|7d|30d
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        org_id = request.user.organization_id
        period = request.query_params.get("period", "24h").strip().lower()
        if period not in ("1h", "6h", "24h", "7d", "30d"):
            period = "24h"
        scope = request.query_params.get("scope", "monitoring").strip().lower()
        if scope not in ("all", "monitoring", "api"):
            scope = "monitoring"
        try:
            data = MonitoringService.get_organization_global_performance(org_id, period=period, scope=scope)
            return success_response(data)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(
                f"Error retrieving global performance: {str(exc)}",
                status_code=status.HTTP_400_BAD_REQUEST,
            )


class MonitoringTargetScanView(APIView):
    """Endpoint for manual execution of a monitoring target check.

    POST /api/v1/monitoring/{id}/scan/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request, target_id):
        org_id = request.user.organization_id
        try:
            target = MonitoringService.get_target(target_id, org_id)
            from .tasks import run_monitoring_check

            task = enqueue_scan(target, run_monitoring_check)
            return queued_scan_response(task, target.id)
        except ScanLimited as exc:
            return limited_response(exc)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class GlobalSearchView(APIView):
    """Unified search endpoint for Omnibar Ctrl+K.

    GET /api/v1/monitoring/search/?q=query
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        query = request.query_params.get("q", "").strip()
        if not query or len(query) < 2:
            return success_response([])

        org_id = request.user.organization_id
        results = []

        # 1. Monitoring Targets
        from .models import MonitoringTarget

        targets = MonitoringTarget.objects.filter(organization_id=org_id, name__icontains=query)[:5]
        for t in targets:
            results.append(
                {
                    "id": str(t.id),
                    "title": t.name,
                    "subtitle": t.endpoint,
                    "category": "Uptime & Servidores",
                    "url": "/monitoring",
                }
            )

        # 2. SSL Certificates
        from ssl_monitor.models import SSLCertificate

        certs = SSLCertificate.objects.filter(organization_id=org_id, domain__icontains=query)[:5]
        for c in certs:
            results.append(
                {
                    "id": str(c.id),
                    "title": c.domain,
                    "subtitle": f"Emisor: {c.issuer or 'Desconocido'}",
                    "category": "Certificados SSL",
                    "url": "/ssl",
                }
            )

        # 3. DNS Records
        from dns_monitor.models import DNSRecord

        dns_recs = DNSRecord.objects.filter(organization_id=org_id, domain__icontains=query)[:5]
        for d in dns_recs:
            results.append(
                {
                    "id": str(d.id),
                    "title": f"{d.domain} ({d.record_type})",
                    "subtitle": d.value or "",
                    "category": "Registros DNS",
                    "url": "/dns",
                }
            )

        # 4. API Endpoints
        from api_checks.models import APICheckTarget

        api_t = APICheckTarget.objects.filter(organization_id=org_id, name__icontains=query)[:5]
        for a in api_t:
            results.append(
                {
                    "id": str(a.id),
                    "title": a.name,
                    "subtitle": a.url,
                    "category": "API Endpoints",
                    "url": "/api-checks",
                }
            )

        # 5. Alerts
        from alerts.models import Alert

        alerts = Alert.objects.filter(organization_id=org_id, title__icontains=query)[:5]
        for al in alerts:
            results.append(
                {
                    "id": str(al.id),
                    "title": al.title,
                    "subtitle": f"Severidad: {al.severity.upper()}",
                    "category": "Smart Alerts",
                    "url": "/alerts",
                }
            )

        # 6. Incidents
        from incidents.models import Incident

        incidents = Incident.objects.filter(organization_id=org_id, title__icontains=query)[:5]
        for inc in incidents:
            results.append(
                {
                    "id": str(inc.id),
                    "title": inc.title,
                    "subtitle": f"Estado: {inc.status.upper()}",
                    "category": "Incidentes",
                    "url": "/incidents",
                }
            )

        return success_response(results)


class MonitoringTargetBulkScanView(APIView):
    """Endpoint to trigger bulk check for all enabled targets.

    POST /api/v1/monitoring/scan-all/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        try:
            from .tasks import run_monitoring_check
            from .models import MonitoringTarget

            return success_response(
                enqueue_many(
                    MonitoringTarget.objects.filter(
                        organization_id=request.user.organization_id, enabled=True
                    ).exclude(target_type="heartbeat"),
                    run_monitoring_check,
                    report=True,
                )
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class MonitoringTargetExportView(APIView):
    """Endpoint to export a target's monitoring history as CSV.

    GET /api/v1/monitoring-targets/{id}/export/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, target_id):
        from common.csv_utils import SafeCSVWriter, safe_csv_filename

        org_id = request.user.organization_id
        try:
            target = MonitoringService.get_target(target_id, org_id)
            checks = target.checks.all().order_by("-checked_at").iterator(chunk_size=500)

            response = HttpResponse(content_type="text/csv; charset=utf-8")
            response["Content-Disposition"] = (
                f'attachment; filename="monitoring_history_{safe_csv_filename(target.name)}.csv"'
            )
            response.write("\ufeff")

            writer = SafeCSVWriter(response)
            writer.writerow(["ID", "Fecha (UTC)", "Estado", "Latencia (ms)", "Detalles"])

            for check in checks:
                writer.writerow(
                    [
                        str(check.id),
                        check.checked_at.isoformat(),
                        check.status.upper(),
                        check.latency if check.latency is not None else "",
                        str(check.details),
                    ]
                )

            return response
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class MaintenanceWindowListView(APIView):
    """Endpoint for listing and creating maintenance windows for a target.

    GET /api/v1/monitoring-targets/{target_id}/maintenance-windows/
    POST /api/v1/monitoring-targets/{target_id}/maintenance-windows/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, target_id):
        org_id = request.user.organization_id
        try:
            target = MonitoringService.get_target(target_id, org_id)
            windows = target.maintenance_windows.all()
            serializer = MaintenanceWindowSerializer(windows, many=True)
            return success_response(serializer.data)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)

    def post(self, request, target_id):
        org_id = request.user.organization_id
        try:
            target = MonitoringService.get_target(target_id, org_id)
            serializer = MaintenanceWindowSerializer(data=request.data)
            if not serializer.is_valid():
                return error_response(
                    "Invalid input.",
                    errors=serializer.errors,
                    status_code=status.HTTP_400_BAD_REQUEST,
                )

            serializer.save(target=target)
            return success_response(
                serializer.data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class MaintenanceWindowDetailView(APIView):
    """Endpoint for retrieving, updating, and deleting a maintenance window.

    PATCH /api/v1/monitoring-targets/maintenance-windows/{window_id}/
    DELETE /api/v1/monitoring-targets/maintenance-windows/{window_id}/
    """

    permission_classes = (IsAuthenticated,)

    def patch(self, request, window_id):
        try:
            window = MaintenanceWindow.objects.get(id=window_id, target__organization_id=request.user.organization_id)

            serializer = MaintenanceWindowSerializer(window, data=request.data, partial=True)
            if not serializer.is_valid():
                return error_response(
                    "Invalid input.",
                    errors=serializer.errors,
                    status_code=status.HTTP_400_BAD_REQUEST,
                )

            serializer.save()
            return success_response(serializer.data)
        except MaintenanceWindow.DoesNotExist:
            return error_response("Not found.", status_code=status.HTTP_404_NOT_FOUND)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, window_id):
        try:
            window = MaintenanceWindow.objects.get(id=window_id, target__organization_id=request.user.organization_id)

            window.delete()
            return success_response({"detail": "Maintenance window deleted."})
        except MaintenanceWindow.DoesNotExist:
            return error_response("Not found.", status_code=status.HTTP_404_NOT_FOUND)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class TestConnectionView(ConfigurationDiagnosticAPIView):
    """Diagnose and test target connection on the fly without persistence."""

    permission_classes = (IsAuthenticated,)

    def perform_diagnostic(self, request):
        from common.query_params import parse_bounded_int
        from common.crypto import decrypt_secrets_dict

        endpoint = request.data.get("endpoint", "").strip()
        target_type = request.data.get("target_type", "http").lower()
        http_method = request.data.get("http_method", "GET").upper()
        expected_status = parse_bounded_int(
            request.data.get("expected_status"),
            default=200,
            min_value=100,
            max_value=599,
            param_name="expected_status",
        )
        custom_headers = request.data.get("custom_headers", {})
        target_id = request.data.get("target_id")
        request_body = request.data.get("request_body", "")
        raw_max_latency = request.data.get("max_latency_ms", 2000)
        try:
            max_latency_ms = float(2000 if raw_max_latency is None or str(raw_max_latency).strip() == "" else raw_max_latency)
        except (TypeError, ValueError):
            return error_response({"max_latency_ms": ["Parámetro 'max_latency_ms' debe ser numérico."]}, status_code=status.HTTP_400_BAD_REQUEST)
        if max_latency_ms <= 0 or max_latency_ms > 120000:
            return error_response({"max_latency_ms": ["Parámetro 'max_latency_ms' debe estar entre 1 y 120000."]}, status_code=status.HTTP_400_BAD_REQUEST)

        if target_id and isinstance(custom_headers, dict):
            from api_checks.services import merge_redacted_headers

            existing_target = MonitoringTarget.objects.filter(
                id=target_id, organization_id=request.user.organization_id
            ).first()
            if existing_target:
                custom_headers = merge_redacted_headers(custom_headers, existing_target.custom_headers or {})
        if isinstance(custom_headers, dict):
            custom_headers = decrypt_secrets_dict(custom_headers)

        if not endpoint:
            return error_response("Endpoint es requerido.", status_code=status.HTTP_400_BAD_REQUEST)

        from common.security import validate_safe_public_url, SSRFSecurityException

        try:
            validate_safe_public_url(endpoint)
        except SSRFSecurityException as s_exc:
            return error_response(" ".join(str(detail) for detail in s_exc.detail), status_code=status.HTTP_400_BAD_REQUEST)

        start = time.perf_counter()
        try:
            if target_type in ("http", "https", "api"):
                default_scheme = "https" if target_type == "https" else "http"
                url = endpoint if endpoint.startswith(("http://", "https://")) else f"{default_scheme}://{endpoint}"
                headers = {"User-Agent": "Sentinel-Diagnostic/1.0"}
                if isinstance(custom_headers, dict):
                    headers.update(custom_headers)

                resp = safe_http.request(
                    method=http_method,
                    url=url,
                    headers=headers,
                    data=request_body if request_body else None,
                    timeout=5,
                )
                latency = round((time.perf_counter() - start) * 1000, 2)
                code_match = resp.status_code == expected_status
                is_slow = latency > max_latency_ms
                check_status = "up" if code_match and not is_slow else ("slow" if code_match and is_slow else "down")
                return success_response(
                    {
                        "status": check_status,
                        "latency_ms": latency,
                        "status_code": resp.status_code,
                        "expected_status": expected_status,
                        "message": f"Respondió HTTP {resp.status_code} en {latency}ms."
                        if code_match
                        else f"Código inesperado: HTTP {resp.status_code} (esperaba {expected_status}).",
                        "headers": dict(resp.headers),
                        "redirect_location": resp.headers.get("Location") if resp.is_redirect else None,
                    }
                )
            elif target_type == "ssl":
                from ssl_monitor.services import SSLMonitorService

                ssl_res = SSLMonitorService.perform_ssl_scan(endpoint)
                latency = round((time.perf_counter() - start) * 1000, 2)
                is_valid = bool(ssl_res.get("is_valid"))
                days_rem = ssl_res.get("days_remaining")
                if is_valid:
                    msg = f"Certificado TLS válido ({ssl_res.get('tls_version') or 'TLS'}"
                    if days_rem is not None:
                        msg += f", vence en {days_rem} d"
                    msg += ")."
                else:
                    msg = ssl_res.get("error_message") or "Certificado SSL inválido."
                return success_response(
                    {
                        "status": "up" if is_valid else "down",
                        "latency_ms": latency,
                        "status_code": 0,
                        "message": msg,
                        "ssl": ssl_res,
                    }
                )
            elif target_type == "tcp":
                from common.security import resolve_safe_target_endpoint

                _, host, port, resolved_ips = resolve_safe_target_endpoint(
                    endpoint,
                    allow_private=False,
                )
                sock = socket.create_connection((resolved_ips[0], port), timeout=5)
                sock.close()
                latency = round((time.perf_counter() - start) * 1000, 2)
                return success_response(
                    {
                        "status": "slow" if latency > max_latency_ms else "up",
                        "latency_ms": latency,
                        "status_code": 0,
                        "message": f"Conexión TCP establecida con {host}:{port} en {latency}ms.",
                    }
                )
            elif target_type == "dns":
                from common.security import resolve_safe_target_endpoint

                _, _, _, resolved_ips = resolve_safe_target_endpoint(
                    endpoint,
                    allow_private=False,
                )
                latency = round((time.perf_counter() - start) * 1000, 2)
                ips = list(resolved_ips)
                return success_response(
                    {
                        "status": "up",
                        "latency_ms": latency,
                        "status_code": 0,
                        "message": f"DNS resuelto ({len(ips)} IPs encontradas) en {latency}ms.",
                        "ips": ips,
                    }
                )
            else:
                return error_response(
                    f"Tipo {target_type} no soportado para test rápido.", status_code=status.HTTP_400_BAD_REQUEST
                )
        except Exception as exc:
            latency = round((time.perf_counter() - start) * 1000, 2)
            return success_response(
                {
                    "status": "down",
                    "latency_ms": latency,
                    "status_code": 0,
                    "message": f"Fallo de conexión: {str(exc)[:200]}",
                }
            )


class BulkActionView(APIView):
    """Execute bulk operations on multiple targets."""

    permission_classes = (IsAdminOrReadOnly,)

    def post(self, request):
        action = request.data.get("action")
        target_ids = request.data.get("target_ids", [])
        org_id = request.user.organization_id

        if not target_ids or not action:
            return error_response("Acción y target_ids son requeridos.", status_code=status.HTTP_400_BAD_REQUEST)

        from common.bulk import operate
        from .tasks import run_monitoring_check

        return success_response(operate(MonitoringTarget, org_id, action, target_ids, run_monitoring_check))


class AgentProbeListView(APIView):
    """Endpoint for listing and creating private satellite runners (Probes).

    GET /api/v1/agent-probes/
    POST /api/v1/agent-probes/
    """

    permission_classes = (IsAuthenticated,)

    def get_permissions(self):
        return [IsAuthenticated(), IsOrgAdmin()] if self.request.method == "POST" else super().get_permissions()

    def get(self, request):
        org_id = request.user.organization_id
        probes = AgentProbeService.list_probes(org_id)
        from common.connectivity_directory import directory

        return directory(probes, request, AgentProbeSerializer, "probe")

    def post(self, request):
        org = getattr(request.user, "organization", None)
        if not org:
            return error_response(
                "El usuario no tiene una organización asignada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        # Enforce quota limits for private probes
        try:
            from organizations.services import QuotaService, QuotaExceededException

            QuotaService.check_quota(org, "private_agents")
        except QuotaExceededException as qe:
            return error_response(
                str(qe),
                errors={
                    "code": "QUOTA_EXCEEDED",
                    "resource": qe.resource_type,
                    "limit": qe.limit,
                    "plan": qe.plan_tier,
                },
                status_code=status.HTTP_403_FORBIDDEN,
            )

        serializer = AgentProbeCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Nombre de agente inválido.", errors=serializer.errors, status_code=status.HTTP_400_BAD_REQUEST
            )

        name = serializer.validated_data["name"]
        from .probe_installation import profile
        from .models import AgentProbe

        profile(
            AgentProbe(),
            serializer.validated_data.get("platform", "linux"),
            serializer.validated_data.get("distribution", "registry"),
        )
        probe, raw_token = AgentProbeService.create_probe(org.id, name)

        from .probe_installation import profile

        probe_data = AgentProbeSerializer(probe).data
        probe_data["raw_token"] = raw_token
        probe_data["installation"] = profile(
            probe, serializer.validated_data["platform"], serializer.validated_data["distribution"]
        )
        probe_data["docker_command"] = probe_data["installation"]["command"]

        # Audit log
        try:
            from audit.services import AuditService

            AuditService.log_from_request(
                request,
                action="create",
                module="monitoring",
                description=f"Se registró un nuevo Guardián Sentinine: {probe.name}",
            )
        except ObjectDoesNotExist:
            pass

        response = success_response(probe_data, status_code=status.HTTP_201_CREATED)
        response["Cache-Control"] = "no-store"
        return response


class AgentProbeDetailView(APIView):
    """Endpoint for toggling or deleting/revoking a private satellite runner.

    PATCH /api/v1/agent-probes/{id}/
    DELETE /api/v1/agent-probes/{id}/
    """

    permission_classes = (IsAuthenticated,)

    def patch(self, request, probe_id):
        from common.permissions import IsOrgAdmin
        from rest_framework.exceptions import PermissionDenied
        from .models import AgentProbe

        if not IsOrgAdmin().has_permission(request, self):
            raise PermissionDenied()

        org_id = request.user.organization_id
        try:
            probe = AgentProbe.objects.get(pk=probe_id, organization_id=org_id)
        except AgentProbe.DoesNotExist:
            return error_response("Guardián no encontrado.", status_code=status.HTTP_404_NOT_FOUND)

        if probe.revoked_at:
            return error_response(
                "No se puede activar ni pausar un guardián revocado.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        enabled = request.data.get("enabled")
        if not isinstance(enabled, bool):
            return error_response(
                "El campo 'enabled' debe ser booleano.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        probe.enabled = enabled
        update_fields = ["enabled", "updated_at"]
        if not enabled:
            probe.status = AgentProbe.ProbeStatus.OFFLINE
            update_fields.append("status")
        probe.save(update_fields=update_fields)

        if not enabled:
            from alerts.models import Alert
            from incidents.services import IncidentService

            IncidentService.close_incidents_for_resource(
                organization_id=org_id,
                target_type="agent_probe",
                target_id=probe.id,
                reason="Recurso pausado",
            )
            Alert.objects.filter(
                organization_id=org_id,
                target_type="agent_probe",
                target_id=probe.id,
                status__in=[Alert.Status.ACTIVE, Alert.Status.ACKNOWLEDGED],
            ).update(status=Alert.Status.RESOLVED, resolved_at=timezone.now())

        try:
            from audit.services import AuditService

            AuditService.log_from_request(
                request,
                action="update",
                module="monitoring",
                description=(
                    f"Guardián Senti9 {'activado' if enabled else 'pausado'}: {probe.name}"
                ),
            )
        except ObjectDoesNotExist:
            pass

        return success_response(AgentProbeSerializer(probe).data)

    def delete(self, request, probe_id):
        org_id = request.user.organization_id
        try:
            from common.permissions import IsOrgAdmin

            if not IsOrgAdmin().has_permission(request, self):
                from rest_framework.exceptions import PermissionDenied

                raise PermissionDenied()
            from .probe_management import revoke

            revoke(probe_id, org_id, request.data.get("reason"), request.user)
            return success_response({"message": "Agente satélite eliminado exitosamente."})
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_404_NOT_FOUND)


class AgentProbeRotateTokenView(APIView):
    permission_classes = (IsAuthenticated, IsOrgAdmin)

    def post(self, request, probe_id):
        from .probe_security import rotate_probe_token
        from .models import AgentProbe

        try:
            raw = rotate_probe_token(request.user.organization_id, probe_id, request.user)
        except AgentProbe.DoesNotExist:
            return error_response("Agente no encontrado.", status_code=404)
        response = success_response({"raw_token": raw, "message": "Token rotado; el anterior quedó revocado."})
        response["Cache-Control"] = "no-store"
        return response


class AgentProbeHeartbeatView(APIView):
    """Endpoint for private satellite runner heartbeat and task fetching.

    POST /api/v1/agent-probes/heartbeat/
    Headers: X-Probe-Token: prb_live_...
    """

    permission_classes = ()
    authentication_classes = ()

    def post(self, request):
        token = request.headers.get("X-Probe-Token") or request.data.get("token")
        if not token:
            return error_response("Token de agente ausente.", status_code=status.HTTP_401_UNAUTHORIZED)

        probe = AgentProbeService.authenticate_token(token)
        if not probe:
            return error_response("Token de agente no válido o revocado.", status_code=status.HTTP_401_UNAUTHORIZED)

        hostname = request.data.get("hostname", "")
        ip_address = get_client_ip(request)
        os_info = request.data.get("os_info", "")
        version = request.data.get("version", "")

        protocol = request.data.get("delivery_protocol", 1)
        capacity = request.data.get("capacity", 10)
        known = request.data.get("known_executions", [])

        try:
            if (
                protocol not in (1, 2)
                or isinstance(capacity, bool)
                or not isinstance(capacity, int)
                or not 0 <= capacity <= 10
            ):
                raise ValueError()
            if not isinstance(known, list) or len(known) > 1000:
                raise ValueError()
            known = [UUID(str(value)) for value in known]
        except (ValueError, TypeError, AttributeError):
            return error_response("Capacidad o protocolo de entrega no válido.", status_code=400)

        telemetry = request.data.get("telemetry")
        if telemetry is not None:
            if protocol != 2:
                return error_response("La telemetría interna requiere protocolo de entrega v2.", status_code=400)
            from .probe_telemetry import ProbeTelemetrySerializer

            telemetry_serializer = ProbeTelemetrySerializer(data=telemetry)
            telemetry_serializer.is_valid(raise_exception=True)
            telemetry = telemetry_serializer.validated_data
            if (
                telemetry["draining"]
                or telemetry["queue"] is None
                or any(error["component"] == "storage" for error in telemetry["errors"])
            ):
                capacity = 0
        tasks = AgentProbeService.process_heartbeat(
            probe=probe,
            hostname=hostname,
            ip_address=ip_address,
            os_info=os_info,
            version=version,
            delivery_protocol=protocol,
            capacity=capacity,
            known_executions=known,
            telemetry=telemetry,
        )

        return success_response(
            {
                "probe_id": str(probe.id),
                "probe_name": probe.name,
                "tasks": tasks,
                "poll_interval_seconds": 10,
                "delivery_protocol": protocol,
            }
        )


class AgentProbeSubmitResultsView(APIView):
    """Endpoint for receiving local check results from a private satellite runner.

    POST /api/v1/agent-probes/submit-results/
    Headers: X-Probe-Token: prb_live_...
    """

    permission_classes = ()
    authentication_classes = ()

    def post(self, request):
        token = request.headers.get("X-Probe-Token") or request.data.get("token")
        if not token:
            return error_response("Token de agente ausente.", status_code=status.HTTP_401_UNAUTHORIZED)

        probe = AgentProbeService.authenticate_token(token)
        if not probe:
            return error_response("Token de agente no válido o revocado.", status_code=status.HTTP_401_UNAUTHORIZED)

        results = request.data.get("results", [])
        if not isinstance(results, list):
            return error_response(
                "El payload de resultados debe ser una lista.", status_code=status.HTTP_400_BAD_REQUEST
            )

        if request.data.get("delivery_protocol") == 2:
            if len(results) > 100:
                return error_response("Máximo 100 resultados por lote v2.", status_code=400)
            from .agent_delivery import ingest_batch

            acknowledgements = ingest_batch(probe, results)
            return success_response(
                {
                    "acknowledgements": acknowledgements,
                    "ingested_count": sum(a["status"] == "accepted" for a in acknowledgements),
                }
            )
        ingested_count = AgentProbeService.ingest_results(probe, results)
        return success_response(
            {
                "ingested_count": ingested_count,
                "message": f"Se procesaron {ingested_count} chequeos exitosamente.",
            }
        )
