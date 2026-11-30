from django.urls import path

from .views_endpoint import EndpointChecksCursorView, EndpointOverviewView

urlpatterns = [
    path("<uuid:target_id>/overview/", EndpointOverviewView.as_view(), name="endpoint_overview"),
    path("<uuid:target_id>/checks/", EndpointChecksCursorView.as_view(), name="endpoint_checks_cursor"),
]
