from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
from rest_framework.exceptions import APIException
from rest_framework import status
from common.scan_limits import enqueue_scan, enqueue_many, ScanLimited, limited_response
from rest_framework.permissions import IsAuthenticated
from common.subscriptions import OperationalAPIView as APIView
from common.diagnostics import ConfigurationDiagnosticAPIView

from common.responses import error_response, queued_scan_response, success_response

from .serializers import (
    APICheckResultSerializer,
    APICheckTargetCreateSerializer,
    APICheckTargetSerializer,
    APICheckTargetUpdateSerializer,
)
from .services import APICheckService


class APICheckTargetListView(APIView):
    """Endpoint for listing and creating API check targets.

    GET /api/v1/api-checks/
    POST /api/v1/api-checks/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        org_id = request.user.organization_id
        targets = APICheckService.list_targets(org_id)
        from common.connectivity_directory import directory

        return directory(targets, request, APICheckTargetSerializer, "api_checks")

    def post(self, request):
        org_id = request.user.organization_id
        serializer = APICheckTargetCreateSerializer(data=request.data, context={"request": request})
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        # Enforce quota limits
        if getattr(request.user, "organization", None):
            try:
                from organizations.services import QuotaService, QuotaExceededException

                if "check_interval" in serializer.validated_data:
                    QuotaService.check_min_interval(
                        request.user.organization, serializer.validated_data["check_interval"]
                    )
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
            target = APICheckService.create_target(
                organization_id=org_id,
                **serializer.validated_data,
            )
            updated_target = APICheckService.get_target(target.id, org_id)
            response_serializer = APICheckTargetSerializer(updated_target, context={"request": request})
            return success_response(
                response_serializer.data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class APICheckTargetDetailView(APIView):
    """Endpoint for retrieving, updating, and deleting an API check target.

    GET /api/v1/api-checks/{id}/
    PATCH /api/v1/api-checks/{id}/
    DELETE /api/v1/api-checks/{id}/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, target_id):
        org_id = request.user.organization_id
        try:
            target = APICheckService.get_target(target_id, org_id)
            serializer = APICheckTargetSerializer(target, context={"request": request})
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response(
                "API check target not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

    def patch(self, request, target_id):
        org_id = request.user.organization_id
        try:
            existing = APICheckService.get_target(target_id, org_id)
        except ObjectDoesNotExist:
            return error_response(
                "API check target not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        serializer = APICheckTargetUpdateSerializer(
            data=request.data,
            context={"request": request, "existing_url": existing.url},
        )
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        if "check_interval" in serializer.validated_data and getattr(request.user, "organization", None):
            try:
                from organizations.services import QuotaService, QuotaExceededException

                QuotaService.check_min_interval(request.user.organization, serializer.validated_data["check_interval"])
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
            target = APICheckService.update_target(target_id, org_id, **serializer.validated_data)
            response_serializer = APICheckTargetSerializer(target, context={"request": request})
            return success_response(response_serializer.data)
        except ObjectDoesNotExist:
            return error_response(
                "API check target not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

    def delete(self, request, target_id):
        org_id = request.user.organization_id
        try:
            APICheckService.delete_target(target_id, org_id)
            return success_response({"detail": "API check target deleted."})
        except ObjectDoesNotExist:
            return error_response(
                "API check target not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )


class APICheckTargetScanView(APIView):
    """Endpoint to trigger manual API check.

    POST /api/v1/api-checks/{id}/scan/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request, target_id):
        org_id = request.user.organization_id
        try:
            target = APICheckService.get_target(target_id, org_id)
            from .tasks import run_api_check

            task = enqueue_scan(target, run_api_check)
            return queued_scan_response(task, target.id)
        except ScanLimited as exc:
            return limited_response(exc)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class APICheckResultListView(APIView):
    """Endpoint for listing check results for a target.

    GET /api/v1/api-checks/{id}/results/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, target_id):
        from common.query_params import parse_bounded_int

        org_id = request.user.organization_id
        range_key = request.query_params.get("range")
        default_limit = 250 if range_key else 50
        limit = parse_bounded_int(
            request.query_params.get("limit"),
            default=default_limit,
            min_value=1,
            max_value=500,
            param_name="limit",
        )
        try:
            results = APICheckService.list_results(
                target_id, org_id, limit=limit, range_key=range_key
            )
            serializer = APICheckResultSerializer(results, many=True)
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response(
                "API check target not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )


class APICheckMetricsView(APIView):
    """Endpoint for aggregated plan-aware API check metrics (24h/7d/30d/90d).

    GET /api/v1/api-checks/{id}/metrics/?range=24h
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, target_id):
        from common.retention_policy import PlanRetentionExceeded

        org_id = request.user.organization_id
        range_key = request.query_params.get("range", "24h")
        try:
            payload = APICheckService.get_metrics(target_id, org_id, range_key=range_key)
            return success_response(payload)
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
            return error_response(
                "API check target not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        except ValueError as exc:
            return error_response(str(exc), status_code=status.HTTP_400_BAD_REQUEST)


class APICheckStatsView(APIView):
    """Endpoint for API check KPI summary statistics.

    GET /api/v1/api-checks/stats/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        org_id = request.user.organization_id
        stats_data = APICheckService.get_api_check_stats(org_id)
        return success_response(stats_data)


class APICheckBulkScanView(APIView):
    """Endpoint to trigger bulk execution for all API checks.

    POST /api/v1/api-checks/scan-all/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        try:
            from .tasks import run_api_check
            from .models import APICheckTarget

            return success_response(
                enqueue_many(
                    APICheckTarget.objects.filter(organization_id=request.user.organization_id, enabled=True),
                    run_api_check,
                    report=True,
                )
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class APICheckTestRequestView(ConfigurationDiagnosticAPIView):
    """Endpoint to test an API endpoint in real time before creating or updating.

    POST /api/v1/api-checks/test-request/
    """

    permission_classes = (IsAuthenticated,)

    def perform_diagnostic(self, request):
        url = request.data.get("url", "").strip()
        if not url:
            return error_response(
                "La URL del endpoint es obligatoria.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        from common.security import validate_safe_public_url, SSRFSecurityException

        try:
            validate_safe_public_url(url)
        except SSRFSecurityException as s_exc:
            return error_response(str(s_exc), status_code=status.HTTP_400_BAD_REQUEST)

        method = request.data.get("method", "GET").strip().upper()
        headers = request.data.get("headers", {})
        body = request.data.get("body", {})
        target_id = request.data.get("target_id")

        if target_id and isinstance(headers, dict):
            from .models import APICheckTarget
            from .services import merge_redacted_headers

            existing_target = APICheckTarget.objects.filter(
                id=target_id, organization_id=request.user.organization_id
            ).first()
            if existing_target:
                headers = merge_redacted_headers(headers, existing_target.request_headers or {})

        result = APICheckService.test_request(
            url=url,
            method=method,
            headers=headers,
            body=body,
        )
        return success_response(result)


class APICheckBulkActionView(APIView):
    """Endpoint to perform bulk operations (scan, pause, resume, delete) on targets.

    POST /api/v1/api-checks/bulk-action/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        org_id = request.user.organization_id
        action = request.data.get("action")
        target_ids = request.data.get("target_ids", [])

        if not action or not target_ids:
            return error_response(
                "Parámetros 'action' y 'target_ids' son obligatorios.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            res = APICheckService.bulk_action(org_id, action, target_ids)
            return success_response(res)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)
