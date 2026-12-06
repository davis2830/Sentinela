from django.apps import apps
from django.db import transaction
from django.utils import timezone
from common.subscriptions import monitoring_allowed

from .models import (
    PLAN_LIMITS,
    Organization,
    OrganizationPlanTier,
    OrganizationSubscriptionStatus,
)


class QuotaExceededException(Exception):
    """Raised when an organization exceeds its plan limits."""

    def __init__(self, message, resource_type, current, limit, plan_tier):
        super().__init__(message)
        self.resource_type = resource_type
        self.current = current
        self.limit = limit
        self.plan_tier = plan_tier


class FeatureNotAllowedException(Exception):
    """Raised when an organization attempts to use a feature not included in its plan."""

    def __init__(self, message, feature_name, plan_tier):
        super().__init__(message)
        self.feature_name = feature_name
        self.plan_tier = plan_tier


class QuotaService:
    """Service for enforcing and tracking SaaS plan limits and premium feature gates."""

    @staticmethod
    def get_usage_summary(organization):
        """Calculate live resource usage against plan limits for an organization."""
        limits = organization.get_plan_limits()

        # 1. Monitoring Targets
        MonitoringTarget = apps.get_model("monitoring", "MonitoringTarget")
        targets_count = MonitoringTarget.objects.filter(organization=organization).count()

        # 2. SSL Certificates
        SSLCertificate = apps.get_model("ssl_monitor", "SSLCertificate")
        ssl_count = SSLCertificate.objects.filter(organization=organization).count()

        # 3. API Checks
        APICheck = apps.get_model("api_checks", "APICheckTarget")
        api_count = APICheck.objects.filter(organization=organization).count()

        # 4. Status Pages
        StatusPage = apps.get_model("status_page", "StatusPageConfig")
        status_pages_count = StatusPage.objects.filter(organization=organization).count()

        # 5. Team Members (active users + pending invitations)
        User = apps.get_model("accounts", "User")
        InvitationToken = apps.get_model("organizations", "InvitationToken")
        active_users = User.objects.filter(organization=organization).count()
        pending_invites = InvitationToken.objects.filter(
            organization=organization, is_used=False, expires_at__gt=timezone.now()
        ).count()
        members_count = active_users + pending_invites

        # 6. Private Agents (Probes)
        AgentProbe = apps.get_model("monitoring", "AgentProbe")
        agents_count = AgentProbe.objects.filter(organization=organization, revoked_at__isnull=True).count()

        # 7. DNS Records
        DNSRecord = apps.get_model("dns_monitor", "DNSRecord")
        dns_count = DNSRecord.objects.filter(organization=organization).count()

        # 8. Monitored Domains (WHOIS)
        DomainInfo = apps.get_model("domain", "DomainInfo")
        domains_count = DomainInfo.objects.filter(organization=organization).count()

        # 9. Security Headers Targets
        SecurityHeaderTarget = apps.get_model("security_headers", "SecurityHeaderTarget")
        sec_headers_count = SecurityHeaderTarget.objects.filter(organization=organization).count()

        # 10. Notification Channels
        NotificationChannel = apps.get_model("notifications", "NotificationChannel")
        channels_count = NotificationChannel.objects.filter(organization=organization).count()

        def build_metric(current, limit):
            limit_val = limit if limit is not None else 9999
            pct = 0
            if limit_val > 0 and limit_val < 9999:
                pct = min(100, round((current / limit_val) * 100))
            elif limit_val >= 9999:
                pct = 0  # unlimited
            return {
                "current": current,
                "limit": limit_val,
                "percentage": pct,
                "is_unlimited": limit_val >= 9999,
                "is_exceeded": current >= limit_val if limit_val < 9999 else False,
            }

        usage = {
            "targets": build_metric(targets_count, limits.get("max_monitoring_targets")),
            "ssl_certificates": build_metric(ssl_count, limits.get("max_ssl_certificates")),
            "api_checks": build_metric(api_count, limits.get("max_api_checks")),
            "dns_records": build_metric(dns_count, limits.get("max_dns_records")),
            "domains": build_metric(domains_count, limits.get("max_domains")),
            "security_headers": build_metric(sec_headers_count, limits.get("max_security_headers")),
            "notification_channels": build_metric(channels_count, limits.get("max_notification_channels")),
            "team_members": build_metric(members_count, limits.get("max_team_members")),
            "status_pages": build_metric(status_pages_count, limits.get("max_status_pages")),
            "private_agents": build_metric(agents_count, limits.get("max_private_agents")),
        }

        all_plans = [
            PLAN_LIMITS[OrganizationPlanTier.FREE],
            PLAN_LIMITS[OrganizationPlanTier.PRO],
            PLAN_LIMITS[OrganizationPlanTier.BUSINESS],
        ]
        if organization.beta_managed:
            all_plans = [dict(plan) for plan in all_plans]
            all_plans[0].update(max_monitoring_targets=3, metrics_retention_days=3)
            for plan in all_plans:
                if plan["tier"] == "business":
                    plan.update(price_monthly_usd=None, name="Business")

        from common.retention_policy import retention_policy

        pending_plan_request = QuotaService.get_pending_plan_request(organization)

        return {
            "retention_policy": retention_policy(organization),
            "plan_tier": organization.plan_tier,
            "beta_managed": organization.beta_managed,
            "monitoring_allowed": monitoring_allowed(organization),
            "plan_name": limits.get("name", "Pro"),
            "subscription_status": organization.subscription_status,
            "billing_email": organization.billing_email,
            "is_in_trial": organization.is_in_trial,
            "trial_days_remaining": organization.trial_days_remaining,
            "trial_ends_at": organization.trial_ends_at,
            "pending_plan_request": pending_plan_request,
            "limits": limits,
            "usage": usage,
            "all_plans": all_plans,
        }

    @staticmethod
    def get_pending_plan_request(organization):
        """Return the active plan request for this organization unless cancelled or already active."""
        try:
            AuditLog = apps.get_model("audit", "AuditLog")
            latest = (
                AuditLog.objects.filter(
                    organization_id=organization.id,
                    action__in=("PLAN_CHANGE_REQUESTED", "PLAN_CHANGE_CANCELLED"),
                )
                .order_by("-timestamp", "-id")
                .first()
            )
            if not latest or latest.action == "PLAN_CHANGE_CANCELLED":
                return None
            meta = latest.metadata or {}
            requested_tier = meta.get("requested_tier")
            if not requested_tier:
                return None
            if requested_tier == organization.plan_tier and not organization.is_in_trial:
                return None
            return {
                "requested_tier": requested_tier,
                "requested_at": latest.timestamp.isoformat(),
                "requested_by": latest.user_email or "",
                "note": meta.get("note", ""),
            }
        except Exception:
            return None

    @staticmethod
    def check_downgrade_blockers(organization, target_tier):
        """Return list of resources currently exceeding target_tier limits."""
        from .plans import plan_limits, RESOURCE_SINGULAR_PLURAL

        summary = QuotaService.get_usage_summary(organization)
        target_limits = plan_limits(target_tier, beta=organization.beta_managed)
        mapping = (
            ("targets", "max_monitoring_targets"),
            ("ssl_certificates", "max_ssl_certificates"),
            ("api_checks", "max_api_checks"),
            ("dns_records", "max_dns_records"),
            ("domains", "max_domains"),
            ("security_headers", "max_security_headers"),
            ("notification_channels", "max_notification_channels"),
            ("team_members", "max_team_members"),
            ("status_pages", "max_status_pages"),
            ("private_agents", "max_private_agents"),
        )
        blockers = []
        for usage_key, limit_key in mapping:
            current = int(summary["usage"][usage_key]["current"])
            limit = int(target_limits.get(limit_key, 0))
            if limit < 9999 and current > limit:
                singular, plural = RESOURCE_SINGULAR_PLURAL[limit_key]
                blockers.append(
                    {
                        "resource": usage_key,
                        "label": singular if current == 1 else plural,
                        "current": current,
                        "limit": limit,
                    }
                )
        return blockers

    @staticmethod
    def check_quota(organization, resource_type):
        """Check if organization can create one more resource of type.

        Raises QuotaExceededException if quota is exceeded.
        """
        organization.get_plan_limits()
        summary = QuotaService.get_usage_summary(organization)
        metric = summary["usage"].get(resource_type)

        if not metric:
            raise ValueError("Tipo de cuota desconocido; alta rechazada.")

        if metric["is_exceeded"]:
            resource_labels = {
                "targets": "monitores de Uptime",
                "ssl_certificates": "certificados SSL",
                "api_checks": "API Checks sintéticos",
                "dns_records": "registros DNS monitoreados",
                "domains": "dominios WHOIS monitoreados",
                "security_headers": "objetivos de cabeceras de seguridad",
                "notification_channels": "canales de notificación",
                "team_members": "miembros de equipo",
                "status_pages": "páginas de estado",
                "private_agents": "agentes satélite privados",
            }
            label = resource_labels.get(resource_type, resource_type)
            raise QuotaExceededException(
                f"Has alcanzado el límite de {metric['limit']} {label} permitido en tu plan {summary['plan_name']}. "
                f"Actualiza a un plan superior para continuar agregando recursos.",
                resource_type=resource_type,
                current=metric["current"],
                limit=metric["limit"],
                plan_tier=organization.plan_tier,
            )
        return True

    @staticmethod
    def check_min_interval(organization, requested_interval):
        """Check if the requested check interval meets the organization's plan minimum.

        Raises QuotaExceededException if interval is lower than allowed.
        """
        if not requested_interval or not organization:
            return True

        limits = organization.get_plan_limits()
        min_allowed = limits.get("min_check_interval_seconds", 60)
        try:
            val = int(requested_interval)
        except (ValueError, TypeError):
            val = 60

        if val < min_allowed:
            summary = QuotaService.get_usage_summary(organization)
            raise QuotaExceededException(
                f"El intervalo de sondeo mínimo permitido para tu plan {summary['plan_name']} es de {min_allowed} segundos ({min_allowed // 60} min). "
                f"Para escaneos de alta frecuencia ({val}s), actualiza a un plan superior.",
                resource_type="min_interval",
                current=val,
                limit=min_allowed,
                plan_tier=organization.plan_tier,
            )
        return True

    @staticmethod
    def check_feature_access(organization, feature_name):
        """Check if a specific premium feature is included in the organization's plan."""
        if not organization:
            return True

        limits = organization.get_plan_limits()
        has_access = limits.get(feature_name, False)

        if not has_access:
            feature_labels = {
                "sla_reports": "Informes Oficiales de Auditoría & SLA",
                "maintenance_windows": "Programación de Ventanas de Mantenimiento",
                "rca_postmortem": "Análisis de Causa Raíz (RCA) y Post-Mortems",
                "custom_domain_status_page": "Dominio Personalizado en Status Page",
            }
            label = feature_labels.get(feature_name, feature_name)
            plan_name = PLAN_LIMITS.get(organization.plan_tier, {}).get("name", organization.plan_tier)
            tier_order = [
                (OrganizationPlanTier.PRO, "Pro"),
                (OrganizationPlanTier.BUSINESS, "Business"),
                (OrganizationPlanTier.ENTERPRISE, "Enterprise"),
            ]
            eligible = [
                display
                for tier, display in tier_order
                if PLAN_LIMITS.get(tier, {}).get(feature_name, False)
                and not (organization.beta_managed and tier == OrganizationPlanTier.ENTERPRISE)
            ]
            if len(eligible) >= 2:
                upgrade_target = f"{eligible[0]} o {eligible[1]}"
            elif len(eligible) == 1:
                upgrade_target = eligible[0]
            else:
                upgrade_target = "un plan superior"

            raise FeatureNotAllowedException(
                f"La funcionalidad '{label}' no está incluida en tu plan actual ({plan_name}). "
                f"Actualiza tu suscripción a {upgrade_target} para desbloquear esta capacidad.",
                feature_name=feature_name,
                plan_tier=organization.plan_tier,
            )
        return True


class OrganizationService:
    """Service for organization management.

    Handles CRUD operations and configuration for tenants.
    All business logic lives here, not in views.
    """

    @staticmethod
    def list_organizations():
        """Return all organizations ordered by creation date."""
        return Organization.objects.all().order_by("-created_at")

    @staticmethod
    def get_organization(organization_id):
        """Return a single organization by ID.

        Raises:
            Organization.DoesNotExist if not found.
        """
        return Organization.objects.get(id=organization_id)

    @staticmethod
    @transaction.atomic
    def create_organization(name, slug, timezone="UTC", locale="en-US", plan_tier="free"):
        """Create a new organization."""
        return Organization.objects.create(
            name=name,
            slug=slug,
            timezone=timezone,
            locale=locale,
            plan_tier=plan_tier,
            subscription_status=OrganizationSubscriptionStatus.ACTIVE
            if plan_tier == "free"
            else OrganizationSubscriptionStatus.TRIALING,
            default_scan_interval_seconds=PLAN_LIMITS[plan_tier]["min_check_interval_seconds"],
            metrics_retention_days=PLAN_LIMITS[plan_tier]["metrics_retention_days"],
        )

    @staticmethod
    @transaction.atomic
    def update_organization(organization_id, **fields):
        """Update an existing organization."""
        organization = Organization.objects.select_for_update().get(id=organization_id)
        if "metrics_retention_days" in fields and fields["metrics_retention_days"] is not None:
            value = fields["metrics_retention_days"]
            maximum = organization.get_plan_limits()["metrics_retention_days"]
            if not isinstance(value, int) or isinstance(value, bool) or not 1 <= value <= maximum:
                raise ValueError(f"Tu plan permite entre 1 y {maximum} días de telemetría.")
        for field, value in fields.items():
            if value is not None:
                setattr(organization, field, value)
        organization.save()
        return organization

    @staticmethod
    @transaction.atomic
    def change_plan(organization_id, new_tier, is_superuser=False, verified_payment=False):
        """Change the subscription plan of an organization."""
        organization = Organization.objects.get(id=organization_id)
        if new_tier not in OrganizationPlanTier.values:
            raise ValueError(f"Nivel de plan no válido: {new_tier}")

        # Paid tiers (pro, business, enterprise) require verified payment or superuser privilege
        if new_tier != OrganizationPlanTier.FREE:
            if not (is_superuser or verified_payment):
                raise ValueError(
                    f"Para actualizar al plan {new_tier.upper()} se requiere confirmación de método de pago o autorización administrativa."
                )
        elif not is_superuser:
            blockers = QuotaService.check_downgrade_blockers(organization, new_tier)
            if blockers:
                parts = [
                    f"{b['current']} {b['label']} (permite {b['limit']})"
                    for b in blockers
                ]
                raise ValueError(
                    "No puedes bajar a Starter mientras superes sus límites: "
                    + ", ".join(parts)
                    + ". Reduce estos recursos antes de cambiar de plan."
                )

        organization.plan_tier = new_tier
        if verified_payment or is_superuser:
            if organization.subscription_status in [
                OrganizationSubscriptionStatus.TRIALING,
                OrganizationSubscriptionStatus.PAST_DUE,
            ]:
                organization.subscription_status = OrganizationSubscriptionStatus.ACTIVE
        organization.save()
        return organization

    @staticmethod
    @transaction.atomic
    def delete_organization(organization_id):
        """Delete an organization."""
        organization = Organization.objects.get(id=organization_id)
        organization.delete()
