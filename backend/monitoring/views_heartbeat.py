"""Public passive ingest endpoint for Heartbeat / Cron monitors."""

import math

from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .services import MonitoringService


class HeartbeatPingView(APIView):
    """Receive GET, POST, or HEAD pings from cronjobs/workers authenticated by unique token.

    URL: /api/v1/heartbeat/<token>/
    """

    authentication_classes = ()
    permission_classes = (AllowAny,)

    def _handle(self, request, token: str):
        body = request.data if isinstance(getattr(request, "data", None), dict) else {}
        raw_status = str(request.query_params.get("status") or body.get("status") or "").strip().lower()
        raw_fail = str(request.query_params.get("fail") or body.get("fail") or "").strip().lower()
        failed = raw_status in ("fail", "failed", "down", "error") or raw_fail in ("1", "true", "yes")

        duration_ms = None
        raw_dur = request.query_params.get("duration_ms") or body.get("duration_ms")
        if raw_dur is not None and str(raw_dur).strip() != "":
            try:
                val = float(raw_dur)
                if math.isfinite(val) and 0 <= val <= 86_400_000:
                    duration_ms = round(val, 2)
            except (TypeError, ValueError):
                duration_ms = None

        msg = str(request.query_params.get("message") or body.get("message") or "")[:200]
        target, outcome = MonitoringService.record_heartbeat_ping(
            token=token,
            method=request.method,
            duration_ms=duration_ms,
            message=msg,
            failed=failed,
        )
        if outcome == "not_found":
            return Response({"ok": False, "detail": "Token de heartbeat inválido."}, status=status.HTTP_404_NOT_FOUND)
        if outcome == "subscription_required":
            return Response({"ok": False, "detail": "Suscripción inactiva."}, status=status.HTTP_403_FORBIDDEN)
        return Response(
            {
                "ok": True,
                "status": outcome,
                "target": str(target.pk),
                "received_at": timezone.now().isoformat(),
            },
            status=status.HTTP_200_OK,
        )

    def get(self, request, token: str):
        return self._handle(request, token)

    def post(self, request, token: str):
        return self._handle(request, token)

    def head(self, request, token: str):
        return self._handle(request, token)
