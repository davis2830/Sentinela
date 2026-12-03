from django.urls import path

from .views import (
    IncidentAcknowledgeView,
    IncidentAlertsView,
    IncidentAnalyticsView,
    IncidentAssignView,
    IncidentBulkActionView,
    IncidentCorrelateView,
    IncidentDetailView,
    IncidentListView,
    IncidentPostmortemDraftView,
    IncidentRCAView,
    IncidentResponderDetailView,
    IncidentRespondersView,
    IncidentSLAPolicyView,
    IncidentStatsView,
    IncidentTimelineView,
)

urlpatterns = [
    path("", IncidentListView.as_view(), name="incident_list"),
    path("stats/", IncidentStatsView.as_view(), name="incident_stats"),
    path("analytics/", IncidentAnalyticsView.as_view(), name="incident_analytics"),
    path("sla-policy/", IncidentSLAPolicyView.as_view(), name="incident_sla_policy"),
    path("bulk-action/", IncidentBulkActionView.as_view(), name="incident_bulk_action"),
    path("<uuid:incident_id>/", IncidentDetailView.as_view(), name="incident_detail"),
    path("<uuid:incident_id>/acknowledge/", IncidentAcknowledgeView.as_view(), name="incident_acknowledge"),
    path("<uuid:incident_id>/responders/", IncidentRespondersView.as_view(), name="incident_responders"),
    path(
        "<uuid:incident_id>/responders/<uuid:user_id>/",
        IncidentResponderDetailView.as_view(),
        name="incident_responder_detail",
    ),
    path("<uuid:incident_id>/timeline/", IncidentTimelineView.as_view(), name="incident_timeline"),
    path("<uuid:incident_id>/alerts/", IncidentAlertsView.as_view(), name="incident_alerts"),
    path("<uuid:incident_id>/rca/", IncidentRCAView.as_view(), name="incident_rca"),
    path("<uuid:incident_id>/correlate/", IncidentCorrelateView.as_view(), name="incident_correlate"),
    path("<uuid:incident_id>/postmortem-draft/", IncidentPostmortemDraftView.as_view(), name="incident_postmortem_draft"),
    path("<uuid:incident_id>/assign/", IncidentAssignView.as_view(), name="incident_assign"),
]