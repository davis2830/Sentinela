from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
from rest_framework.exceptions import APIException
from rest_framework import status
from common.scan_limits import enqueue_scan, enqueue_many, ScanLimited, limited_response
from rest_framework.permissions import IsAuthenticated
from common.subscriptions import OperationalAPIView as APIView
from common.diagnostics import ConfigurationDiagnosticAPIView

from common.responses import error_response, queued_scan_response, success_response

from .serializers import (
    DNSChangeHistorySerializer,
    DNSRecordCreateSerializer,
    DNSRecordSerializer,
)
from .services import DNSMonitorService


class DNSRecordListView(APIView):
    """Endpoint for listing and creating DNS records.

    GET /api/v1/dns-records/
    POST /api/v1/dns-records/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        org_id = request.user.organization_id
        domain = request.query_params.get("domain")
        records = DNSMonitorService.list_records(org_id, domain=domain)
        from common.connectivity_directory import directory

        return directory(records, request, DNSRecordSerializer, "dns_monitor")

    def post(self, request):
        org_id = request.user.organization_id
        serializer = DNSRecordCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        # Enforce quota limits
        if getattr(request.user, "organization", None):
            try:
                from organizations.services import QuotaExceededException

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
            record = DNSMonitorService.create_record(
                organization_id=org_id,
                domain=serializer.validated_data["domain"],
                record_type=serializer.validated_data["record_type"],
                expected_values=serializer.validated_data.get("expected_values"),
                reference_mode=serializer.validated_data.get("reference_mode", "exact"),
            )

            response_serializer = DNSRecordSerializer(record, context={"request": request})
            return success_response(
                response_serializer.data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class DNSRecordDetailView(APIView):
    """Endpoint for retrieving and deleting a DNS record.

    GET /api/v1/dns-records/{id}/
    DELETE /api/v1/dns-records/{id}/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, record_id):
        org_id = request.user.organization_id
        try:
            record = DNSMonitorService.get_record(record_id, org_id)
            serializer = DNSRecordSerializer(record, context={"request": request})
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response("DNS record not found.", status_code=status.HTTP_404_NOT_FOUND)

    def patch(self, request, record_id):
        org_id = request.user.organization_id
        current = DNSMonitorService.get_record(record_id, org_id)
        input_serializer = DNSRecordCreateSerializer(
            data={**{"domain": current.domain, "record_type": current.record_type}, **request.data}
        )
        input_serializer.is_valid(raise_exception=True)
        domain = input_serializer.validated_data["domain"]
        record_type = input_serializer.validated_data["record_type"]
        try:
            record = DNSMonitorService.update_record(
                record_id,
                org_id,
                domain=domain,
                record_type=record_type,
                expected_values=input_serializer.validated_data.get("expected_values"),
                reference_mode=request.data.get("reference_mode"),
            )
            serializer = DNSRecordSerializer(record, context={"request": request})
            return success_response(serializer.data)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, record_id):
        org_id = request.user.organization_id
        try:
            DNSMonitorService.delete_record(record_id, org_id)
            return success_response({"detail": "DNS record deleted."})
        except ObjectDoesNotExist:
            return error_response("DNS record not found.", status_code=status.HTTP_404_NOT_FOUND)


class DNSRecordScanView(APIView):
    """Endpoint to trigger manual DNS scan.

    POST /api/v1/dns-records/{id}/scan/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request, record_id):
        org_id = request.user.organization_id
        try:
            record = DNSMonitorService.get_record(record_id, org_id)
            from .tasks import scan_dns_records

            task = enqueue_scan(record, scan_dns_records)
            return queued_scan_response(task, record.id)
        except ScanLimited as exc:
            return limited_response(exc)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class DNSRecordAcceptReferenceView(APIView):
    """Accept current resolved values as the expected reference baseline.

    POST /api/v1/dns-records/{id}/accept-reference/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request, record_id):
        org_id = request.user.organization_id
        reference_mode = request.data.get("reference_mode") if isinstance(request.data, dict) else None
        try:
            record = DNSMonitorService.accept_current_as_reference(
                record_id,
                org_id,
                reference_mode=reference_mode,
            )
            serializer = DNSRecordSerializer(record, context={"request": request})
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response("DNS record not found.", status_code=status.HTTP_404_NOT_FOUND)
        except (ValueError, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class DNSChangeHistoryView(APIView):
    """Endpoint for listing change history of a DNS record.

    GET /api/v1/dns-records/{id}/history/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request, record_id):
        from common.query_params import parse_bounded_int

        org_id = request.user.organization_id
        limit = parse_bounded_int(
            request.query_params.get("limit"),
            default=50,
            min_value=1,
            max_value=500,
            param_name="limit",
        )
        try:
            history = DNSMonitorService.get_change_history(record_id, org_id, limit=limit)
            serializer = DNSChangeHistorySerializer(history, many=True)
            return success_response(serializer.data)
        except ObjectDoesNotExist:
            return error_response("DNS record not found.", status_code=status.HTTP_404_NOT_FOUND)


class DNSDomainsView(APIView):
    """Endpoint for listing unique monitored domains.

    GET /api/v1/dns-records/domains/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        org_id = request.user.organization_id
        domains = DNSMonitorService.get_domains(org_id)
        return success_response({"domains": list(domains)})


class DNSStatsView(APIView):
    """Endpoint for DNS record KPI summary statistics.

    GET /api/v1/dns-records/stats/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        org_id = request.user.organization_id
        stats_data = DNSMonitorService.get_dns_stats(org_id)
        return success_response(stats_data)


class DNSBulkScanView(APIView):
    """Endpoint to trigger bulk resolution for all DNS records.

    POST /api/v1/dns-records/scan-all/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        try:
            from .tasks import scan_dns_records
            from .models import DNSRecord

            return success_response(
                enqueue_many(
                    DNSRecord.objects.filter(organization_id=request.user.organization_id),
                    scan_dns_records,
                    report=True,
                )
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)


class DNSTestResolutionView(ConfigurationDiagnosticAPIView):
    """Endpoint to test DNS query resolution in real-time before saving.

    POST /api/v1/dns-records/test-resolution/
    """

    permission_classes = (IsAuthenticated,)

    def perform_diagnostic(self, request):
        incoming = DNSRecordCreateSerializer(
            data={"domain": request.data.get("domain", ""), "record_type": request.data.get("record_type", "A")}
        )
        incoming.is_valid(raise_exception=True)
        domain = incoming.validated_data["domain"]
        record_type = incoming.validated_data["record_type"]
        result = DNSMonitorService.test_resolution(domain, record_type=record_type)
        return success_response(result)


class DNSBulkActionView(APIView):
    """Endpoint to execute bulk actions on DNS records.

    POST /api/v1/dns-records/bulk-action/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        org_id = request.user.organization_id
        action = request.data.get("action")
        record_ids = request.data.get("record_ids", [])
        if not action or not record_ids:
            return error_response(
                "Parámetros 'action' y 'record_ids' son requeridos.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        try:
            res = DNSMonitorService.bulk_action(org_id, action, record_ids)
            return success_response(res)
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)
