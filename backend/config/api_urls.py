from django.urls import include, path
from common.views_health import HealthCheckView

from common.executions import ScanExecutionView
from common.dashboard.views import DashboardAcknowledgeView, DashboardView
from monitoring.views_heartbeat import HeartbeatPingView
from monitoring.views_deployments import DeploymentMarkerDetailView, DeploymentMarkerListView

urlpatterns = [
    path("dashboard/", DashboardView.as_view(), name="dashboard"),
    path("dashboard/acknowledge/", DashboardAcknowledgeView.as_view(), name="dashboard-acknowledge"),
    path("heartbeat/<str:token>/", HeartbeatPingView.as_view(), name="heartbeat_ping"),
    path("deployments/", DeploymentMarkerListView.as_view(), name="deployment_marker_list"),
    path("deployments/<uuid:deployment_id>/", DeploymentMarkerDetailView.as_view(), name="deployment_marker_detail"),
    path("scan-executions/<uuid:execution_id>/", ScanExecutionView.as_view()),
    # Accounts (Auth)
    path("auth/", include("accounts.urls")),
    # Organizations & Platform Admin
    path("organizations/", include("organizations.urls")),
    path("platform-admin/", include("organizations.urls_admin")),
    # Users (includes roles and permissions)
    path("users/", include("users.urls")),
    # Monitoring
    path("monitoring-targets/", include("monitoring.urls")),
    path("monitoring/", include("monitoring.urls")),
    path("endpoints/", include("monitoring.urls_endpoints")),
    path("agent-probes/", include("monitoring.urls_probes")),
    # SSL
    path("ssl-certificates/", include("ssl_monitor.urls")),
    # DNS
    path("dns-records/", include("dns_monitor.urls")),
    # Domain (WHOIS)
    path("domains/", include("domain.urls")),
    # API Checks
    path("api-checks/", include("api_checks.urls")),
    # Security Headers
    path("security-headers/", include("security_headers.urls")),
    # Alerts
    path("alert-rules/", include("alerts.urls")),
    path("alerts/", include("alerts.urls_alerts")),
    # Notifications
    path("notifications/", include("notifications.urls")),
    # Incidents
    path("incidents/", include("incidents.urls")),
    # Reports
    path("reports/", include("reports.urls")),
    # Audit
    path("audit-logs/", include("audit.urls")),
    # Status Page
    path("status-page/", include("status_page.urls")),
    # Maintenance Windows
    path("maintenance/", include("maintenance.urls")),
    # Meta-Monitoring & Health Check
    path("health/", HealthCheckView.as_view(), name="health"),
]
