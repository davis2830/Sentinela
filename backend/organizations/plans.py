"""Commercial catalog and effective limits; one policy for portal and platform."""

PLAN_LIMITS = {
    "free": {
        "tier": "free",
        "name": "Starter",
        "audience": "Para probar Sentinel",
        "price_monthly_usd": 0,
        "max_monitoring_targets": 5,
        "max_ssl_certificates": 2,
        "max_api_checks": 1,
        "max_dns_records": 5,
        "max_domains": 2,
        "max_security_headers": 2,
        "max_notification_channels": 2,
        "max_private_agents": 0,
        "min_check_interval_seconds": 300,
        "metrics_retention_days": 7,
        "max_team_members": 1,
        "max_status_pages": 1,
        "custom_domain_status_page": False,
        "sla_reports": False,
        "maintenance_windows": False,
        "rca_postmortem": False,
    },
    "pro": {
        "tier": "pro",
        "name": "Pro",
        "audience": "Para equipos en producción",
        "price_monthly_usd": 29,
        "max_monitoring_targets": 25,
        "max_ssl_certificates": 10,
        "max_api_checks": 5,
        "max_dns_records": 25,
        "max_domains": 10,
        "max_security_headers": 10,
        "max_notification_channels": 5,
        "max_private_agents": 1,
        "min_check_interval_seconds": 60,
        "metrics_retention_days": 30,
        "max_team_members": 5,
        "max_status_pages": 2,
        "custom_domain_status_page": True,
        "sla_reports": True,
        "maintenance_windows": False,
        "rca_postmortem": True,
    },
    "business": {
        "tier": "business",
        "name": "Business",
        "audience": "Para equipos con compromisos de SLA",
        "price_monthly_usd": 99,
        "max_monitoring_targets": 75,
        "max_ssl_certificates": 50,
        "max_api_checks": 25,
        "max_dns_records": 100,
        "max_domains": 50,
        "max_security_headers": 50,
        "max_notification_channels": 20,
        "max_private_agents": 3,
        "min_check_interval_seconds": 30,
        "metrics_retention_days": 90,
        "max_team_members": 15,
        "max_status_pages": 10,
        "custom_domain_status_page": True,
        "sla_reports": True,
        "maintenance_windows": True,
        "rca_postmortem": True,
    },
    "enterprise": {
        "tier": "enterprise",
        "name": "Enterprise",
        "audience": "A medida",
        "price_monthly_usd": 399,
        "max_monitoring_targets": 9999,
        "max_ssl_certificates": 9999,
        "max_api_checks": 9999,
        "max_dns_records": 9999,
        "max_domains": 9999,
        "max_security_headers": 9999,
        "max_notification_channels": 9999,
        "max_private_agents": 9999,
        "min_check_interval_seconds": 30,
        "metrics_retention_days": 365,
        "max_team_members": 9999,
        "max_status_pages": 9999,
        "custom_domain_status_page": True,
        "sla_reports": True,
        "maintenance_windows": True,
        "rca_postmortem": True,
    },
}

PUBLIC_PLAN_TIERS = ("free", "pro", "business")


def plan_limits(tier, *, beta=False):
    limits = dict(PLAN_LIMITS.get(tier, PLAN_LIMITS["free"]))
    if beta and tier == "free":
        limits.update(max_monitoring_targets=3, metrics_retention_days=3)
    return limits


RESOURCE_SINGULAR_PLURAL = {
    "max_monitoring_targets": ("monitor de Uptime", "monitores de Uptime"),
    "max_ssl_certificates": ("certificado SSL", "certificados SSL"),
    "max_api_checks": ("API Check", "API Checks"),
    "max_dns_records": ("registro DNS", "registros DNS"),
    "max_domains": ("dominio", "dominios"),
    "max_security_headers": ("cabecera de seguridad", "cabeceras de seguridad"),
    "max_notification_channels": ("canal de notificación", "canales de notificación"),
    "max_private_agents": ("Guardián", "Guardianes"),
    "max_team_members": ("integrante", "integrantes"),
    "max_status_pages": ("página de estado", "páginas de estado"),
}

RESOURCE_LABELS = {
    "max_monitoring_targets": "Monitores de Uptime",
    "max_ssl_certificates": "Certificados SSL",
    "max_api_checks": "API Checks",
    "max_dns_records": "Registros DNS",
    "max_domains": "Dominios",
    "max_security_headers": "Cabeceras de seguridad",
    "max_notification_channels": "Canales de notificación",
    "max_private_agents": "Guardianes",
    "max_team_members": "Integrantes",
    "max_status_pages": "Páginas de estado",
}

FEATURE_LABELS = {
    "custom_domain_status_page": "Dominio personalizado",
    "sla_reports": "Reportes SLA",
    "rca_postmortem": "Postmortem / RCA",
    "maintenance_windows": "Mantenimientos programados",
}


def format_resource_count(key: str, count: int) -> str:
    singular, plural = RESOURCE_SINGULAR_PLURAL[key]
    if count >= 9999:
        return f"Sin límite de {plural}"
    if count == 0:
        return f"Sin {plural}"
    return f"{count} {singular if count == 1 else plural}"


COMMERCIAL_CHECK_INTERVALS = (
    (30, "Cada 30 s", "30 s", "Business"),
    (60, "Cada 1 min", "1 min", "Pro"),
    (300, "Cada 5 min", "5 min", "Starter"),
)

HEARTBEAT_INTERVALS = (
    (60, "Cada 1 min", "1 min", "Pro"),
    (300, "Cada 5 min", "5 min", "Starter"),
    (900, "Cada 15 min", "15 min", "Starter"),
    (1800, "Cada 30 min", "30 min", "Starter"),
    (3600, "Cada 1 h", "1 h", "Starter"),
    (21600, "Cada 6 h", "6 h", "Starter"),
    (43200, "Cada 12 h", "12 h", "Starter"),
    (86400, "Cada 24 h", "24 h", "Starter"),
    (604800, "Cada 7 d", "7 d", "Starter"),
)


def _format_interval_label(seconds: int) -> tuple[str, str]:
    if seconds >= 86400 and seconds % 86400 == 0:
        d = seconds // 86400
        return f"Cada {d} d", f"{d} d"
    if seconds >= 3600 and seconds % 3600 == 0:
        h = seconds // 3600
        return f"Cada {h} h", f"{h} h"
    if seconds >= 60 and seconds % 60 == 0:
        m = seconds // 60
        return f"Cada {m} min", f"{m} min"
    return f"Cada {seconds} s", f"{seconds} s"


def _build_interval_list(
    catalog: list[tuple[int, str, str, str]],
    min_check_interval_seconds: int,
    current_interval: int | None = None,
) -> list[dict]:
    floor = max(10, int(min_check_interval_seconds or 300))
    options = [
        {
            "seconds": sec,
            "label": label,
            "short_label": short_label,
            "plan_label": plan_label,
            "allowed": sec >= floor,
        }
        for sec, label, short_label, plan_label in catalog
    ]
    if current_interval and all(opt["seconds"] != int(current_interval) for opt in options):
        sec = int(current_interval)
        lbl, short_lbl = _format_interval_label(sec)
        options.append(
            {
                "seconds": sec,
                "label": lbl,
                "short_label": short_lbl,
                "plan_label": "",
                "allowed": True,
            }
        )
    return options


def check_interval_options(
    min_check_interval_seconds: int, current_interval: int | None = None
) -> list[dict]:
    """Canonical check intervals grounded in commercial plan limits (plus active legacy value if any)."""
    floor = max(10, int(min_check_interval_seconds or 300))
    catalog = list(COMMERCIAL_CHECK_INTERVALS)
    return _build_interval_list(catalog, floor, current_interval)


def heartbeat_interval_options(
    min_check_interval_seconds: int, current_interval: int | None = None
) -> list[dict]:
    """Expected pulse periods for passive Heartbeat/Cron monitors."""
    return _build_interval_list(
        list(HEARTBEAT_INTERVALS), min_check_interval_seconds, current_interval
    )


def plan_catalog(*, beta=False):
    result = []
    for tier in PUBLIC_PLAN_TIERS:
        limits = plan_limits(tier, beta=beta)
        interval_label, _ = _format_interval_label(limits["min_check_interval_seconds"])
        days = limits["metrics_retention_days"]
        features = [
            format_resource_count(key, limits[key])
            for key in RESOURCE_LABELS
            if limits[key] > 0
        ]
        features += [
            f"Chequeo {interval_label.lower()}",
            f"Historial de {days} {'día' if days == 1 else 'días'}",
        ]
        features += [label for key, label in FEATURE_LABELS.items() if limits[key]]

        not_included = [
            format_resource_count(key, 0)
            for key in RESOURCE_LABELS
            if limits[key] == 0
        ]
        not_included += [
            label for key, label in FEATURE_LABELS.items() if not limits[key]
        ]

        quote = beta and tier == "business"
        result.append(
            {
                "id": tier,
                "tier": tier,
                "name": limits["name"],
                "audience": limits.get("audience", ""),
                "price_monthly_usd": None if quote else limits["price_monthly_usd"],
                "price": "Cotización" if quote else f"${limits['price_monthly_usd']}",
                "period": "Contacta al administrador" if quote else "/mes",
                "interval_label": interval_label,
                "features": features,
                "notIncluded": not_included,
                "limits": limits,
                "beta": beta,
            }
        )
    return result
