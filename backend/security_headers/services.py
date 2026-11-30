import logging
import re
import requests
from django.db import models, transaction
from common.beta_quota import beta_creation
from django.utils import timezone
from common import safe_http

from .models import SecurityHeaderResult, SecurityHeaderTarget

logger = logging.getLogger(__name__)

# Security headers to check with their weights, official names and descriptions.
# Core headers sum to 100 points; COOP/CORP are evaluated as optional recommendations
# so healthy standard sites are not unfairly dropped to F.
SECURITY_HEADERS = {
    "content-security-policy": {
        "weight": 30,
        "optional": False,
        "name": "Content-Security-Policy",
        "description": "Previene ataques XSS, inyección de datos y clickjacking restringiendo los orígenes de contenido permitido.",
    },
    "strict-transport-security": {
        "weight": 25,
        "optional": False,
        "name": "Strict-Transport-Security (HSTS)",
        "description": "Fuerza conexiones HTTPS seguras y protege contra ataques de degradación SSL/TLS y secuestro de cookies.",
    },
    "x-frame-options": {
        "weight": 15,
        "optional": False,
        "name": "X-Frame-Options",
        "description": "Protege contra Clickjacking evitando que el sitio sea embebido en iframes no autorizados (o usa CSP frame-ancestors).",
    },
    "x-content-type-options": {
        "weight": 10,
        "optional": False,
        "name": "X-Content-Type-Options",
        "description": "Previene el MIME-sniffing obligando a los navegadores a adherirse estrictamente al Content-Type declarado.",
    },
    "referrer-policy": {
        "weight": 10,
        "optional": False,
        "name": "Referrer-Policy",
        "description": "Controla cuánta información de referencia (URL previa) se transmite en las peticiones salientes.",
    },
    "permissions-policy": {
        "weight": 10,
        "optional": False,
        "name": "Permissions-Policy",
        "description": "Restringe el acceso del navegador a características sensibles de hardware (cámara, micrófono, geolocalización).",
    },
    "cross-origin-opener-policy": {
        "weight": 0,
        "optional": True,
        "name": "Cross-Origin-Opener-Policy (COOP)",
        "description": "Opcional: aísla el contexto de navegación superior frente a ventanas de distinto origen.",
    },
    "cross-origin-resource-policy": {
        "weight": 0,
        "optional": True,
        "name": "Cross-Origin-Resource-Policy (CORP)",
        "description": "Opcional: bloquea lecturas no autorizadas de recursos estáticos desde orígenes externos.",
    },
}

MAX_SCORE = sum(h["weight"] for h in SECURITY_HEADERS.values() if not h.get("optional"))
SCORE_HEALTHY_THRESHOLD = 70
SCORE_WARNING_THRESHOLD = 50


class SecurityHeadersService:
    """Service for security headers monitoring.

    Handles CRUD operations for targets, scanning, deep directive analysis,
    leak detection, and live testing.
    All business logic lives here, not in views.
    """

    @staticmethod
    def list_targets(organization_id):
        """Return all security header targets for an organization with bounded prefetched results."""
        from django.db.models import Prefetch
        from monitoring.models import TargetCoverage

        return (
            SecurityHeaderTarget.objects.filter(organization_id=organization_id)
            .prefetch_related(
                Prefetch(
                    "results",
                    queryset=SecurityHeaderResult.objects.only(
                        "id",
                        "target_id",
                        "score",
                        "grade",
                        "response_time_ms",
                        "headers_found",
                        "headers_missing",
                        "directives_analysis",
                        "info_leaks",
                        "error_message",
                        "checked_at",
                    ).order_by("-checked_at"),
                    to_attr="prefetched_recent_results",
                ),
                Prefetch(
                    "targetcoverage_set",
                    queryset=TargetCoverage.objects.select_related("target").only(
                        "id",
                        "security_id",
                        "target__id",
                        "target__name",
                        "target__organization_id",
                    ),
                    to_attr="prefetched_coverages",
                ),
            )
            .order_by("-created_at")
        )

    @staticmethod
    def get_target(target_id, organization_id):
        """Return a single target by ID within an organization."""
        return SecurityHeaderTarget.objects.get(id=target_id, organization_id=organization_id)

    @staticmethod
    def _normalize_site_url(raw_url: str) -> str:
        from urllib.parse import urlparse

        cleaned = (raw_url or "").strip()
        if not cleaned:
            return ""
        parsed = urlparse(cleaned if "://" in cleaned else f"https://{cleaned}")
        scheme = (parsed.scheme or "https").lower()
        host = (parsed.hostname or "").lower()
        port = f":{parsed.port}" if parsed.port and not ((scheme == "https" and parsed.port == 443) or (scheme == "http" and parsed.port == 80)) else ""
        path = (parsed.path or "").rstrip("/")
        return f"{scheme}://{host}{port}{path}"

    @staticmethod
    @transaction.atomic
    @beta_creation("security_headers")
    def create_target(organization_id, name, url, enabled=True):
        """Create a new security header target (rejecting duplicate normalized URLs)."""
        norm_new = SecurityHeadersService._normalize_site_url(url)
        if norm_new:
            for existing_url in SecurityHeaderTarget.objects.filter(
                organization_id=organization_id
            ).values_list("url", flat=True):
                if SecurityHeadersService._normalize_site_url(existing_url) == norm_new:
                    raise ValueError("Ya existe este sitio en Cabeceras de seguridad.")

        target = SecurityHeaderTarget.objects.create(
            organization_id=organization_id,
            name=name,
            url=url,
            enabled=enabled,
        )
        from .tasks import scan_security_headers
        from common.executions import initial_scan

        initial_scan(target, scan_security_headers)
        return target

    @staticmethod
    @transaction.atomic
    def update_target(target_id, organization_id, **fields):
        """Update an existing security header target."""
        target = SecurityHeaderTarget.objects.get(id=target_id, organization_id=organization_id)
        for field, value in fields.items():
            if value is not None:
                setattr(target, field, value)
        target.save()
        if not target.enabled:
            from incidents.services import IncidentService

            IncidentService.close_incidents_for_resource(
                organization_id=organization_id,
                target_type="security_headers",
                target_id=target.id,
                reason="Recurso pausado",
            )
            return target
        from .tasks import scan_security_headers
        from common.executions import initial_scan

        initial_scan(target, scan_security_headers)
        return target

    @staticmethod
    @transaction.atomic
    @beta_creation("security_headers")
    def get_or_create_target(organization_id, name, url):
        """Get or auto-create security header target for monitoring targets."""
        if not url or url in ("http://localhost", "http://127.0.0.1"):
            return None
        full_url = url if url.startswith("http") else f"https://{url}"
        target, created = SecurityHeaderTarget.objects.get_or_create(
            organization_id=organization_id,
            url=full_url,
            defaults={"name": name},
        )
        if created:
            from .tasks import scan_security_headers
            from common.executions import initial_scan

            initial_scan(target, scan_security_headers)
        return target

    @staticmethod
    def get_security_header_stats(organization_id):
        """Returns KPI summary statistics for security header targets."""
        targets = SecurityHeaderTarget.objects.filter(organization_id=organization_id)
        total = targets.count()

        # Grade A / A+: score >= 80
        grade_a = targets.filter(last_score__gte=80).count()
        # Grade B / C: 60 <= score < 80
        grade_bc = targets.filter(last_score__gte=60, last_score__lt=80).count()
        # Grade D / F / Error: score < 60 or null
        grade_df = targets.filter(models.Q(last_score__lt=60) | models.Q(last_score__isnull=True)).count()

        # Info leaks detected count
        info_leaks_count = targets.filter(info_leak_detected=True).count()

        scores = [t.last_score for t in targets if t.last_score is not None]
        avg_score = round(sum(scores) / len(scores), 1) if scores else None

        # Operational score bands exclude paused targets so chips partition total cleanly.
        active = targets.filter(enabled=True)
        paused = targets.filter(enabled=False).count()
        measured = active.filter(last_checked_at__isnull=False, last_score__gte=0, last_score__lte=100)
        healthy = measured.filter(last_score__gte=70, info_leak_detected=False).count()
        warning = measured.filter(
            models.Q(last_score__gte=50, last_score__lt=70) | models.Q(last_score__gte=70, info_leak_detected=True)
        ).count()
        critical = measured.filter(last_score__lt=50).count()

        return {
            "total": total,
            "grade_a": grade_a,
            "grade_bc": grade_bc,
            "grade_df": grade_df,
            "info_leaks_count": info_leaks_count,
            "avg_score": avg_score,
            "healthy": healthy,
            "warning": warning,
            "critical": critical,
            "unmeasured": active.count() - measured.count(),
            "paused": paused,
        }

    @staticmethod
    @transaction.atomic
    def delete_target(target_id, organization_id):
        """Delete a security header target and close any open incidents tied to it."""
        target = SecurityHeaderTarget.objects.get(id=target_id, organization_id=organization_id)
        from incidents.services import IncidentService

        IncidentService.close_incidents_for_resource(
            organization_id=organization_id,
            target_type="security_headers",
            target_id=target.id,
            reason="Recurso eliminado",
        )
        target.delete()

    @staticmethod
    def list_results(target_id, organization_id, limit=50):
        """Return recent scan results for a target."""
        target = SecurityHeaderTarget.objects.get(id=target_id, organization_id=organization_id)
        return target.results.all()[:limit]

    @staticmethod
    @transaction.atomic
    def record_result(
        target_id,
        score,
        grade,
        headers_found,
        headers_missing,
        raw_headers,
        response_time_ms=None,
        directives_analysis=None,
        info_leaks=None,
        error_message="",
    ):
        """Record a security headers scan result and update target state."""
        target = SecurityHeaderTarget.objects.get(id=target_id)
        from common.execution_context import matches

        changed = not matches(target)
        now = timezone.now()

        directives_analysis = directives_analysis or {}
        info_leaks = info_leaks or {}

        result = SecurityHeaderResult.objects.create(
            target=target,
            score=score,
            grade=grade,
            response_time_ms=response_time_ms,
            headers_found=headers_found,
            headers_missing=headers_missing,
            directives_analysis=directives_analysis,
            info_leaks=info_leaks,
            raw_headers=raw_headers,
            error_message=error_message,
            checked_at=now,
        )

        has_hsts = "strict-transport-security" in headers_found
        has_csp = "content-security-policy" in headers_found
        has_xfo = "x-frame-options" in headers_found
        info_leak_detected = bool(info_leaks)

        server_header = str(raw_headers.get("server") or raw_headers.get("Server") or "")[:255]
        powered_by = str(raw_headers.get("x-powered-by") or raw_headers.get("X-Powered-By") or "")[:255]

        if changed:
            return result

        prev_grade = target.last_grade
        prev_leak = target.info_leak_detected
        target.last_checked_at = now
        if error_message:
            # Connection/timeout failure is distinct from a real HTTP grade F
            target.last_score = None
            target.last_grade = ""
        else:
            target.last_score = score
            target.last_grade = grade
        target.last_response_time_ms = response_time_ms
        target.has_hsts = has_hsts
        target.has_csp = has_csp
        target.has_xfo = has_xfo
        target.info_leak_detected = info_leak_detected
        target.server_header = server_header
        target.powered_by_header = powered_by
        target.save(
            update_fields=[
                "last_checked_at",
                "last_score",
                "last_grade",
                "last_response_time_ms",
                "has_hsts",
                "has_csp",
                "has_xfo",
                "info_leak_detected",
                "server_header",
                "powered_by_header",
            ]
        )

        from common.state_transitions import normalize_security_state, record_state_transition

        reason = error_message[:120] if error_message else f"grado {grade} ({score}/100)"
        record_state_transition(
            organization_id=target.organization_id,
            module="security",
            resource_id=target.id,
            resource_name=target.name,
            from_state=normalize_security_state(prev_grade, prev_leak),
            to_state=normalize_security_state(grade, info_leak_detected, error_message),
            reason=reason,
            at=now,
        )

        return result

    @staticmethod
    def analyze_headers(response_headers, url=None, final_url=None):
        """Analyze HTTP response headers for security best practices and directives quality.

        - Evaluates 6 core headers summing 100 pts (CSP, HSTS, XFO, XCTO, Referrer, Permissions).
        - Credits X-Frame-Options automatically when CSP defines a valid frame-ancestors directive.
        - Evaluates COOP and CORP as optional (0 penalty when absent).
        - Flags legacy X-XSS-Protection if enabled with non-zero value.
        - Verifies HTTPS context for HSTS.
        """
        lower_headers = {k.lower(): str(v).strip() for k, v in response_headers.items()}
        effective_url = (final_url or url or "").strip().lower()
        is_http_only = effective_url.startswith("http://")

        headers_found = {}
        headers_missing = []
        score = 0
        directives_analysis = {}

        # 1. Evaluate CSP first so we know if valid frame-ancestors already covers X-Frame-Options
        csp_has_valid_frame_ancestors = False
        if "content-security-policy" in lower_headers:
            csp_val = lower_headers["content-security-policy"]
            csp_info = SECURITY_HEADERS["content-security-policy"]
            csp_score, csp_analysis = SecurityHeadersService._analyze_directive(
                "content-security-policy", csp_val, csp_info["weight"]
            )
            if csp_analysis.get("status") != "invalid" and "frame-ancestors" in csp_val.lower():
                csp_has_valid_frame_ancestors = True
            csp_analysis.update(
                {
                    "weight": csp_info["weight"],
                    "points_earned": csp_score,
                    "points_potential": max(0, csp_info["weight"] - csp_score),
                    "optional": False,
                }
            )
            headers_found["content-security-policy"] = csp_val
            score += csp_score
            directives_analysis["content-security-policy"] = csp_analysis
        else:
            csp_info = SECURITY_HEADERS["content-security-policy"]
            headers_missing.append("content-security-policy")
            directives_analysis["content-security-policy"] = {
                "present": False,
                "status": "missing",
                "value": None,
                "weight": csp_info["weight"],
                "points_earned": 0,
                "points_potential": csp_info["weight"],
                "optional": False,
                "notes": f"Cabecera ausente. {csp_info['description']}",
            }

        # 2. Evaluate remaining standard + optional security headers
        for header_name, info in SECURITY_HEADERS.items():
            if header_name == "content-security-policy":
                continue

            weight = info["weight"]
            is_optional = bool(info.get("optional"))

            if header_name in lower_headers:
                raw_val = lower_headers[header_name]
                headers_found[header_name] = raw_val
                header_score, analysis = SecurityHeadersService._analyze_directive(header_name, raw_val, weight)
                if header_name == "strict-transport-security" and is_http_only:
                    analysis["status"] = "warning"
                    header_score = 0
                    analysis["notes"] = (
                        "HSTS se envía sobre HTTP plano; los navegadores ignoran HSTS sin HTTPS. "
                        "Configura redirección permanente de HTTP a HTTPS primero."
                    )
                analysis.update(
                    {
                        "weight": weight,
                        "points_earned": header_score,
                        "points_potential": max(0, weight - header_score),
                        "optional": is_optional,
                    }
                )
                score += header_score
                directives_analysis[header_name] = analysis
            elif header_name == "x-frame-options" and csp_has_valid_frame_ancestors:
                # Modern equivalent present in CSP frame-ancestors: credit full points
                headers_found[header_name] = "(cubierta por CSP frame-ancestors)"
                score += weight
                directives_analysis[header_name] = {
                    "present": True,
                    "status": "optimal",
                    "value": "Cubierta por CSP frame-ancestors",
                    "weight": weight,
                    "points_earned": weight,
                    "points_potential": 0,
                    "optional": False,
                    "covered_by_csp": True,
                    "notes": "No es necesaria: Content-Security-Policy ya protege contra Clickjacking mediante frame-ancestors.",
                }
            else:
                if not is_optional:
                    headers_missing.append(header_name)
                note = f"Cabecera ausente. {info['description']}"
                if header_name == "strict-transport-security" and is_http_only:
                    note = (
                        "El sitio respondió por HTTP sin redirigir a HTTPS. "
                        "Habilita redirección 301 HTTP → HTTPS antes de activar HSTS."
                    )
                directives_analysis[header_name] = {
                    "present": False,
                    "status": "optional" if is_optional else "missing",
                    "value": None,
                    "weight": weight,
                    "points_earned": 0,
                    "points_potential": weight,
                    "optional": is_optional,
                    "notes": note,
                }

        # 3. Check deprecated X-XSS-Protection (should be absent or '0')
        xss_val = lower_headers.get("x-xss-protection")
        if xss_val is not None and xss_val.strip() != "0":
            directives_analysis["x-xss-protection"] = {
                "present": True,
                "status": "warning",
                "value": xss_val,
                "weight": 0,
                "points_earned": 0,
                "points_potential": 0,
                "optional": True,
                "deprecated": True,
                "notes": (
                    "Cabecera obsoleta. Los navegadores modernos la retiraron y su modo legado puede introducir "
                    "vulnerabilidades. Elimínala o configúrala en '0' y usa CSP."
                ),
            }

        # 4. Server Information Disclosure / Leaks detection
        info_leaks = SecurityHeadersService._detect_info_leaks(lower_headers)

        # Minor penalty if version leaks are present (2 pts per leak, capped at 6 pts)
        if info_leaks:
            score = max(0, score - min(6, len(info_leaks) * 2))

        percentage = round((score / MAX_SCORE * 100), 1) if MAX_SCORE > 0 else 0.0
        grade = SecurityHeadersService._score_to_grade(percentage)

        return {
            "score": percentage,
            "grade": grade,
            "headers_found": headers_found,
            "headers_missing": headers_missing,
            "directives_analysis": directives_analysis,
            "info_leaks": info_leaks,
        }

    @staticmethod
    def _analyze_directive(header_name, value, weight):
        """Analyze quality of a specific security header value."""
        val_lower = value.lower()
        score = weight
        status = "optimal"
        notes = []

        if header_name == "strict-transport-security":
            max_age_match = re.search(r"max-age=(\d+)", val_lower)
            if max_age_match:
                max_age = int(max_age_match.group(1))
                if max_age == 0:
                    status = "danger"
                    score = 0
                    notes.append("HSTS está deshabilitado explícitamente (max-age=0).")
                elif max_age < 31536000:
                    status = "warning"
                    score = int(weight * 0.6)
                    notes.append(f"max-age={max_age}s es inferior al mínimo recomendado de 1 año (31536000s).")
                else:
                    notes.append(f"max-age={max_age}s (óptimo >= 1 año).")
            else:
                status = "warning"
                score = int(weight * 0.5)
                notes.append("No se encontró la directiva max-age.")

            has_subdomains = "includesubdomains" in val_lower
            has_preload = "preload" in val_lower
            if has_subdomains:
                notes.append("includeSubDomains activo (protege subdominios).")
            else:
                notes.append("includeSubDomains ausente.")
            if has_preload:
                notes.append("preload activo (elegible para lista oficial en navegadores).")

            return score, {
                "present": True,
                "status": status,
                "value": value,
                "max_age": int(max_age_match.group(1)) if max_age_match else None,
                "include_subdomains": has_subdomains,
                "preload": has_preload,
                "notes": " ".join(notes),
            }

        elif header_name == "content-security-policy":
            directives = {
                part.strip().split()[0]: part.strip().split()[1:] for part in val_lower.split(";") if part.strip()
            }
            known = {
                "default-src",
                "script-src",
                "style-src",
                "img-src",
                "connect-src",
                "font-src",
                "object-src",
                "base-uri",
                "frame-ancestors",
                "form-action",
                "upgrade-insecure-requests",
                "block-all-mixed-content",
                "report-uri",
                "report-to",
                "media-src",
                "worker-src",
                "manifest-src",
                "frame-src",
                "child-src",
                "script-src-elem",
                "script-src-attr",
                "style-src-elem",
                "style-src-attr",
                "sandbox",
                "navigate-to",
                "require-trusted-types-for",
                "trusted-types",
            }
            protective = {"default-src", "script-src", "frame-ancestors", "object-src"}
            source_pattern = re.compile(
                r"^(?:'(?:self|none|unsafe-inline|unsafe-eval|strict-dynamic|unsafe-hashes|report-sample|wasm-unsafe-eval)'|'(?:nonce-|sha256-|sha384-|sha512-)[a-z0-9+/_=-]+'|[a-z][a-z0-9+.-]*:|(?:[a-z][a-z0-9+.-]*://)?[a-z0-9*.\[\]:_-]+(?:/[a-z0-9._~%/:@!$&()*+=-]*)?)$"
            )
            source_directives = {
                k: v
                for k, v in directives.items()
                if k.endswith("-src")
                or k
                in {
                    "base-uri",
                    "frame-ancestors",
                    "form-action",
                    "script-src-elem",
                    "script-src-attr",
                    "style-src-elem",
                    "style-src-attr",
                }
            }
            invalid_sources = any(
                not values
                or any(not source_pattern.fullmatch(token) for token in values)
                or ("'none'" in values and len(values) > 1)
                for values in source_directives.values()
            )
            if (
                not directives
                or invalid_sources
                or not protective.intersection(directives)
                or any(k not in known for k in directives)
                or any(not directives[k] for k in protective.intersection(directives))
            ):
                return 0, {
                    "present": True,
                    "status": "invalid",
                    "value": value,
                    "notes": "CSP no interpretable o sin directivas de protección evaluables. Revisa su sintaxis; no se acredita protección.",
                }
            has_unsafe_inline = "'unsafe-inline'" in val_lower
            has_unsafe_eval = "'unsafe-eval'" in val_lower
            has_wildcard = " * " in f" {val_lower} " or val_lower.startswith("* ") or val_lower.endswith(" *")

            if has_unsafe_inline or has_unsafe_eval:
                status = "warning"
                score = int(weight * 0.7)
                if has_unsafe_inline:
                    notes.append("Contiene 'unsafe-inline' (aumenta riesgo XSS).")
                if has_unsafe_eval:
                    notes.append("Contiene 'unsafe-eval' (permite ejecución dinámica).")
            elif has_wildcard:
                status = "warning"
                score = int(weight * 0.8)
                notes.append("Contiene comodín '*' que permite orígenes universales.")
            else:
                notes.append(
                    "Directivas reconocidas sin los patrones de riesgo evaluados. No acredita seguridad completa de la aplicación."
                )
            if "default-src" not in directives:
                score = min(score, int(weight * 0.7))
                status = "warning"
                notes.append("Cobertura parcial: sin default-src para directivas no declaradas.")

            return score, {
                "present": True,
                "status": status,
                "value": value,
                "has_unsafe_inline": has_unsafe_inline,
                "has_unsafe_eval": has_unsafe_eval,
                "has_wildcard": has_wildcard,
                "notes": " ".join(notes),
            }

        elif header_name == "x-frame-options":
            if val_lower in ("deny", "sameorigin"):
                status = "optimal"
                notes.append(f"Anti-Clickjacking robusto ({value.upper()}).")
            else:
                status = "warning"
                score = int(weight * 0.5)
                notes.append(f"Valor '{value}' no es el estándar DENY o SAMEORIGIN.")

            return score, {
                "present": True,
                "status": status,
                "value": value,
                "notes": " ".join(notes),
            }

        elif header_name == "x-content-type-options":
            if val_lower == "nosniff":
                status = "optimal"
                notes.append("Protección anti-sniffing de tipos MIME activa (nosniff).")
            else:
                status = "warning"
                score = int(weight * 0.5)
                notes.append(f"Valor '{value}' esperado: 'nosniff'.")

            return score, {
                "present": True,
                "status": status,
                "value": value,
                "notes": " ".join(notes),
            }

        elif header_name == "referrer-policy":
            recommended = (
                "strict-origin-when-cross-origin",
                "no-referrer",
                "no-referrer-when-downgrade",
                "same-origin",
                "strict-origin",
            )
            if any(r in val_lower for r in recommended):
                status = "optimal"
                notes.append(f"Política de privacidad segura ({value}).")
            else:
                status = "warning"
                score = int(weight * 0.7)
                notes.append(f"Política permisiva '{value}'. Se sugiere 'strict-origin-when-cross-origin'.")

            return score, {
                "present": True,
                "status": status,
                "value": value,
                "notes": " ".join(notes),
            }

        elif header_name == "permissions-policy":
            status = "optimal"
            notes.append(f"Control granular de permisos del navegador activo ({len(value.split(','))} directivas).")
            return score, {
                "present": True,
                "status": status,
                "value": value,
                "notes": " ".join(notes),
            }

        # Default for other headers
        return score, {
            "present": True,
            "status": "optimal",
            "value": value,
            "notes": f"Cabecera activa: {value}",
        }

    @staticmethod
    def _detect_info_leaks(lower_headers):
        """Detect server leaks that expose software and versions."""
        leaks = {}

        # 1. Server header with version
        server_val = lower_headers.get("server")
        if server_val:
            # Check if version numbers or detailed vendor strings are included
            has_version = bool(re.search(r"\d+\.\d+", server_val))
            if has_version or any(
                v in server_val.lower() for v in ("apache", "nginx", "iis", "ubuntu", "debian", "centos", "gunicorn")
            ):
                leaks["server"] = {
                    "header": "Server",
                    "value": server_val,
                    "severity": "medium" if has_version else "low",
                    "recommendation": "Ocultar la versión del servidor web (ej. 'server_tokens off;' en Nginx, 'ServerTokens Prod' en Apache).",
                }

        # 2. X-Powered-By
        powered_val = lower_headers.get("x-powered-by")
        if powered_val:
            leaks["x-powered-by"] = {
                "header": "X-Powered-By",
                "value": powered_val,
                "severity": "medium",
                "recommendation": "Remover la cabecera X-Powered-By para evitar exponer el runtime (PHP, Express, ASP.NET, etc.).",
            }

        # 3. ASP.NET version headers
        for asp_hdr in ("x-aspnet-version", "x-aspnetmvc-version"):
            val = lower_headers.get(asp_hdr)
            if val:
                leaks[asp_hdr] = {
                    "header": asp_hdr,
                    "value": val,
                    "severity": "medium",
                    "recommendation": f"Deshabilitar la cabecera '{asp_hdr}' en el archivo web.config (enableVersionHeader=false).",
                }

        # 4. Generator / Framework disclosure
        for gen_hdr in ("x-generator", "x-drupal-cache", "x-varnish"):
            val = lower_headers.get(gen_hdr)
            if val:
                leaks[gen_hdr] = {
                    "header": gen_hdr,
                    "value": val,
                    "severity": "low",
                    "recommendation": f"Suprimir la cabecera de divulgación de tecnología '{gen_hdr}'.",
                }

        return leaks

    @staticmethod
    def _score_to_grade(percentage):
        """Convert a percentage score to a letter grade."""
        if percentage >= 95:
            return "A+"
        elif percentage >= 80:
            return "A"
        elif percentage >= 70:
            return "B"
        elif percentage >= 60:
            return "C"
        elif percentage >= 50:
            return "D"
        else:
            return "F"

    @staticmethod
    def test_headers(url):
        """Perform a real-time on-demand security headers audit without saving to database.

        Args:
            url: URL string to scan.

        Returns:
            dict containing HTTP status, latency, score, grade, and headers audit.
        """
        raw_url = url.strip()
        if not raw_url.startswith("http://") and not raw_url.startswith("https://"):
            raw_url = f"https://{raw_url}"

        target_url = raw_url
        headers = {
            "User-Agent": "Sentinel-HeaderAudit/1.0",
        }

        try:
            response = safe_http.get(
                target_url,
                headers=headers,
                timeout=12,
            )
            elapsed_ms = int(response.elapsed.total_seconds() * 1000)
            raw_headers = dict(response.headers)
            analysis = SecurityHeadersService.analyze_headers(
                raw_headers, url=target_url, final_url=getattr(response, "url", None)
            )

            return {
                "url": raw_url,
                "http_status": response.status_code,
                "response_time_ms": elapsed_ms,
                "score": analysis["score"],
                "grade": analysis["grade"],
                "headers_found": analysis["headers_found"],
                "headers_missing": analysis["headers_missing"],
                "directives_analysis": analysis["directives_analysis"],
                "info_leaks": analysis["info_leaks"],
                "raw_headers": raw_headers,
                "redirect_location": response.headers.get("Location") if response.is_redirect else None,
                "success": True,
                "error": None,
            }
        except requests.exceptions.Timeout:
            return {
                "url": raw_url,
                "http_status": 0,
                "response_time_ms": 0,
                "score": 0,
                "grade": "F",
                "headers_found": {},
                "headers_missing": list(SECURITY_HEADERS.keys()),
                "directives_analysis": {},
                "info_leaks": {},
                "raw_headers": {},
                "success": False,
                "error": "Tiempo de espera agotado (Timeout) al consultar el servidor.",
            }
        except requests.exceptions.SSLError as exc:
            return {
                "url": raw_url,
                "http_status": 0,
                "response_time_ms": 0,
                "score": 0,
                "grade": "F",
                "headers_found": {},
                "headers_missing": list(SECURITY_HEADERS.keys()),
                "directives_analysis": {},
                "info_leaks": {},
                "raw_headers": {},
                "success": False,
                "error": f"Fallo en la negociación SSL/TLS: {str(exc)}",
            }
        except Exception as exc:
            return {
                "url": raw_url,
                "http_status": 0,
                "response_time_ms": 0,
                "score": 0,
                "grade": "F",
                "headers_found": {},
                "headers_missing": list(SECURITY_HEADERS.keys()),
                "directives_analysis": {},
                "info_leaks": {},
                "raw_headers": {},
                "success": False,
                "error": f"Error de conexión: {str(exc)}",
            }

    @staticmethod
    def bulk_action(organization_id, action, target_ids):
        from common.bulk import operate
        from .tasks import scan_security_headers

        return operate(SecurityHeaderTarget, organization_id, action, target_ids, scan_security_headers)
