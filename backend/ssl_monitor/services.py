import logging
import socket
import ssl as ssl_mod
from datetime import datetime, timedelta, timezone as dt_tz
import hashlib

from django.db import transaction
from common.beta_quota import beta_creation
from django.utils import timezone

from .models import SSLCertificate

logger = logging.getLogger(__name__)


class SSLMonitorService:
    """Service for SSL certificate monitoring.

    Handles certificate retrieval, deep TLS scanning, and expiration analysis.
    All business logic lives here, not in views.
    """

    @staticmethod
    def perform_ssl_scan(domain, port=443):
        """Connects to a host via TLS and extracts deep certificate metrics.

        Returns a dictionary with certificate parameters, validity, SANs, and security grade.
        """
        clean_domain = domain.strip().replace("https://", "").replace("http://", "").split("/")[0]
        if ":" in clean_domain:
            parts = clean_domain.split(":", 1)
            clean_domain = parts[0]
            try:
                port = int(parts[1])
            except ValueError:
                port = port or 443

        port = int(port or 443)

        try:
            from common.security import resolve_safe_target_endpoint

            _, tls_hostname, port, resolved_ips = resolve_safe_target_endpoint(
                f"https://{clean_domain}:{port}",
                allow_private=False,
            )
            context = ssl_mod.create_default_context()
            with socket.create_connection((resolved_ips[0], port), timeout=10) as sock:
                with context.wrap_socket(sock, server_hostname=tls_hostname) as ssock:
                    cert_der = ssock.getpeercert(binary_form=True)
                    cert_info = ssock.getpeercert()
                    tls_version = ssock.version() or ""
                    cipher = ssock.cipher()

            issuer_dict = dict(x[0] for x in cert_info.get("issuer", []))
            subject_dict = dict(x[0] for x in cert_info.get("subject", []))

            san_domains = []
            for entry_type, entry_value in cert_info.get("subjectAltName", []):
                if entry_type.lower() in ("dns", "uri", "ip address"):
                    if entry_value not in san_domains:
                        san_domains.append(entry_value)

            issuer_str = ", ".join(f"{k}={v}" for k, v in issuer_dict.items())
            subject_str = ", ".join(f"{k}={v}" for k, v in subject_dict.items())

            not_before = cert_info.get("notBefore", "")
            issued_at = None
            if not_before:
                try:
                    issued_at = datetime.strptime(not_before, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=dt_tz.utc)
                except ValueError:
                    pass

            not_after = cert_info.get("notAfter", "")
            expiration_date = None
            if not_after:
                try:
                    expiration_date = datetime.strptime(not_after, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=dt_tz.utc)
                except ValueError:
                    pass

            now = datetime.now(dt_tz.utc)
            days_remaining = None
            if expiration_date:
                days_remaining = (expiration_date - now).days

            # Calculate lifetime percentage consumed
            percentage_used = None
            if issued_at and expiration_date:
                total_seconds = (expiration_date - issued_at).total_seconds()
                if total_seconds > 0:
                    elapsed_seconds = (now - issued_at).total_seconds()
                    percentage_used = min(100.0, max(0.0, round((elapsed_seconds / total_seconds) * 100, 1)))

            fingerprint = hashlib.sha256(cert_der).hexdigest() if cert_der else ""
            algorithm = "SHA-256"
            key_info = ""
            if cert_der:
                try:
                    from cryptography import x509
                    from cryptography.hazmat.primitives.asymmetric import ec, rsa, ed25519, ed448

                    parsed_cert = x509.load_der_x509_certificate(cert_der)
                    sig_hash = parsed_cert.signature_hash_algorithm
                    if sig_hash and getattr(sig_hash, "name", None):
                        raw_hash = sig_hash.name.upper()
                        algorithm = raw_hash.replace("SHA", "SHA-") if raw_hash.startswith("SHA") and "-" not in raw_hash else raw_hash
                    pub = parsed_cert.public_key()
                    if isinstance(pub, rsa.RSAPublicKey):
                        key_info = f"RSA {pub.key_size}"
                    elif isinstance(pub, ec.EllipticCurvePublicKey):
                        curve_name = getattr(pub.curve, "name", "")
                        curve_map = {
                            "secp256r1": "P-256",
                            "secp384r1": "P-384",
                            "secp521r1": "P-521",
                        }
                        key_info = f"ECDSA {curve_map.get(curve_name, curve_name)}"
                    elif isinstance(pub, ed25519.Ed25519PublicKey):
                        key_info = "Ed25519"
                    elif isinstance(pub, ed448.Ed448PublicKey):
                        key_info = "Ed448"
                except Exception:
                    pass

            # Compute Security Grade (A+, A, B, C, F)
            if not expiration_date or (days_remaining is not None and days_remaining <= 0):
                security_grade = "F"
            elif tls_version == "TLSv1.3" and (days_remaining is not None and days_remaining > 30):
                security_grade = "A+"
            elif tls_version in ("TLSv1.3", "TLSv1.2") and (days_remaining is not None and days_remaining > 15):
                security_grade = "A"
            elif days_remaining is not None and days_remaining <= 15:
                security_grade = "B"
            else:
                security_grade = "C"

            return {
                "domain": clean_domain,
                "port": port,
                "is_valid": True,
                "issuer": issuer_str,
                "subject": subject_str,
                "issued_at": issued_at,
                "expiration_date": expiration_date,
                "days_remaining": days_remaining,
                "percentage_used": percentage_used,
                "algorithm": algorithm,
                "key_info": key_info,
                "fingerprint": fingerprint,
                "san_domains": san_domains,
                "tls_version": tls_version,
                "cipher_suite": cipher[0] if cipher else "",
                "security_grade": security_grade,
                "error_message": "",
            }

        except ssl_mod.SSLCertVerificationError as exc:
            verify_msg = (getattr(exc, "verify_message", "") or str(exc)).lower()
            if "self-signed" in verify_msg or "self signed" in verify_msg:
                reason = "Certificado autofirmado no confiable."
            elif "hostname" in verify_msg or "match" in verify_msg:
                reason = "El nombre de dominio no coincide con el certificado."
            elif "expired" in verify_msg:
                reason = "Certificado vencido."
            elif "local issuer" in verify_msg or "issuer" in verify_msg or "chain" in verify_msg:
                reason = "Cadena de certificados incompleta."
            else:
                reason = "El certificado no superó la validación TLS."

            # Extract X.509 metadata via unverified fallback so expired/self-signed certs
            # still report real issuer, expiration date, days_remaining, and SANs.
            fallback_meta = {}
            try:
                unverified_ctx = ssl_mod.SSLContext(ssl_mod.PROTOCOL_TLS_CLIENT)
                unverified_ctx.check_hostname = False
                unverified_ctx.verify_mode = ssl_mod.CERT_NONE
                with socket.create_connection((resolved_ips[0], port), timeout=10) as raw_sock:
                    with unverified_ctx.wrap_socket(raw_sock, server_hostname=tls_hostname) as raw_ssock:
                        raw_der = raw_ssock.getpeercert(binary_form=True)
                        raw_tls_version = raw_ssock.version() or ""
                if raw_der:
                    from cryptography import x509
                    from cryptography.hazmat.primitives.asymmetric import ec, rsa, ed25519, ed448

                    parsed = x509.load_der_x509_certificate(raw_der)
                    exp_dt = getattr(parsed, "not_valid_after_utc", None) or parsed.not_valid_after.replace(tzinfo=dt_tz.utc)
                    iss_dt = getattr(parsed, "not_valid_before_utc", None) or parsed.not_valid_before.replace(tzinfo=dt_tz.utc)
                    now_utc = datetime.now(dt_tz.utc)
                    san_list = []
                    try:
                        san_ext = parsed.extensions.get_extension_for_class(x509.SubjectAlternativeName)
                        san_list = list(dict.fromkeys(san_ext.value.get_values_for_type(x509.DNSName)))
                    except Exception:
                        pass
                    issuer_str = ", ".join(f"{attr.oid._name}={attr.value}" for attr in parsed.issuer)
                    subject_str = ", ".join(f"{attr.oid._name}={attr.value}" for attr in parsed.subject)
                    algo = "SHA-256"
                    sig_hash = parsed.signature_hash_algorithm
                    if sig_hash and getattr(sig_hash, "name", None):
                        raw_h = sig_hash.name.upper()
                        algo = raw_h.replace("SHA", "SHA-") if raw_h.startswith("SHA") and "-" not in raw_h else raw_h
                    k_info = ""
                    pub = parsed.public_key()
                    if isinstance(pub, rsa.RSAPublicKey):
                        k_info = f"RSA {pub.key_size}"
                    elif isinstance(pub, ec.EllipticCurvePublicKey):
                        k_info = f"ECDSA {getattr(pub.curve, 'name', '')}"
                    elif isinstance(pub, ed25519.Ed25519PublicKey):
                        k_info = "Ed25519"
                    elif isinstance(pub, ed448.Ed448PublicKey):
                        k_info = "Ed448"
                    fallback_meta = {
                        "issuer": issuer_str,
                        "subject": subject_str,
                        "issued_at": iss_dt,
                        "expiration_date": exp_dt,
                        "days_remaining": (exp_dt - now_utc).days,
                        "algorithm": algo,
                        "key_info": k_info,
                        "fingerprint": hashlib.sha256(raw_der).hexdigest(),
                        "san_domains": san_list,
                        "tls_version": raw_tls_version,
                    }
            except Exception:
                pass

            return {
                "domain": clean_domain,
                "port": port,
                "is_valid": False,
                "security_grade": "F",
                "error_code": "INVALID_CERTIFICATE",
                "error_message": reason,
                **fallback_meta,
            }
        except ssl_mod.SSLError as exc:
            logger.warning("SSL Error connecting to %s:%d: %s", clean_domain, port, exc)
            return {
                "domain": clean_domain,
                "port": port,
                "is_valid": False,
                "security_grade": "F",
                "error_code": "TLS_HANDSHAKE_FAILED",
                "error_message": "No se completó la negociación TLS.",
            }
        except socket.gaierror as exc:
            logger.warning("DNS resolution error for %s:%d: %s", clean_domain, port, exc)
            return {
                "domain": clean_domain,
                "port": port,
                "is_valid": False,
                "security_grade": "F",
                "error_code": "DNS_FAILED",
                "error_message": "No se pudo resolver el destino.",
            }
        except Exception as exc:
            logger.warning("Connection error for %s:%d: %s", clean_domain, port, exc)
            return {
                "domain": clean_domain,
                "port": port,
                "is_valid": False,
                "security_grade": "F",
                "error_code": "CONNECTION_FAILED",
                "error_message": "No se pudo establecer la conexión TLS.",
            }

    @staticmethod
    def test_connection(domain, port=443):
        """Test SSL connection on-the-fly for modal live check without storing."""
        return SSLMonitorService.perform_ssl_scan(domain, port=port)

    @staticmethod
    def list_certificates(organization_id):
        """Return all SSL certificates for an organization (soonest expiring first)."""
        from django.db.models import F

        return (
            SSLCertificate.objects.filter(organization_id=organization_id)
            .prefetch_related("targetcoverage_set__target")
            .order_by(F("days_remaining").asc(nulls_last=True), "-created_at")
        )

    @staticmethod
    def get_certificate(certificate_id, organization_id):
        """Return a single certificate by ID within an organization."""
        return SSLCertificate.objects.get(id=certificate_id, organization_id=organization_id)

    @staticmethod
    def get_by_domain(domain, organization_id):
        """Return a certificate by domain within an organization."""
        clean_domain = domain.strip().replace("https://", "").replace("http://", "").split("/")[0].split(":")[0]
        return SSLCertificate.objects.get(domain=clean_domain, organization_id=organization_id)

    @staticmethod
    @transaction.atomic
    @beta_creation("ssl_certificates")
    def create_certificate(organization_id, domain, port=443):
        """Create a new SSL certificate record and trigger immediate scan."""
        clean_domain = domain.strip().replace("https://", "").replace("http://", "").split("/")[0]
        if ":" in clean_domain:
            parts = clean_domain.split(":", 1)
            clean_domain = parts[0]
            try:
                port = int(parts[1])
            except ValueError:
                port = port or 443

        port = int(port or 443)

        cert, created = SSLCertificate.objects.get_or_create(
            organization_id=organization_id,
            domain=clean_domain,
            port=port,
        )

        if not created:
            return cert
        from .tasks import scan_ssl_certificate
        from common.executions import initial_scan

        initial_scan(cert, scan_ssl_certificate)
        return cert

    @staticmethod
    @transaction.atomic
    def get_or_create_certificate(organization_id, domain):
        """Get or auto-create SSL certificate for monitoring targets."""
        clean_domain = domain.strip().replace("https://", "").replace("http://", "").split("/")[0]
        if not clean_domain or clean_domain in ("localhost", "127.0.0.1", "host.docker.internal"):
            return None
        return SSLMonitorService.create_certificate(organization_id, clean_domain)

    @staticmethod
    @transaction.atomic
    def update_certificate_scan(
        certificate_id,
        issuer,
        subject,
        expiration_date,
        algorithm,
        fingerprint,
        days_remaining,
        is_valid,
        error_message="",
        san_domains=None,
        tls_version="",
        issued_at=None,
        security_grade="A",
        port=443,
        error_code="",
        key_info="",
    ):
        """Update a certificate with scan results and track issuance/renewal history."""
        cert = SSLCertificate.objects.get(id=certificate_id)
        from common.execution_context import assert_current

        assert_current(cert)
        now = timezone.now()
        from common.state_transitions import normalize_ssl_state, record_state_transition

        prev_state = (
            normalize_ssl_state(cert.is_valid, cert.days_remaining, cert.error_message)
            if cert.last_scanned_at is not None
            else "no_data"
        )
        cert.last_error_code = error_code
        if error_message:
            cert.is_valid = False
            cert.error_message = error_message[:500]
            cert.last_scanned_at = now
            update_fields = ["is_valid", "last_error_code", "error_message", "last_scanned_at", "updated_at"]
            if issuer:
                cert.issuer = issuer
                update_fields.append("issuer")
            if subject:
                cert.subject = subject
                update_fields.append("subject")
            if expiration_date is not None:
                cert.expiration_date = expiration_date
                update_fields.append("expiration_date")
            if days_remaining is not None:
                cert.days_remaining = days_remaining
                update_fields.append("days_remaining")
            if issued_at is not None:
                cert.issued_at = issued_at
                update_fields.append("issued_at")
            if fingerprint:
                cert.fingerprint = fingerprint
                update_fields.append("fingerprint")
            if san_domains is not None:
                cert.san_domains = san_domains
                update_fields.append("san_domains")
            if tls_version:
                cert.tls_version = tls_version
                update_fields.append("tls_version")
            if security_grade:
                cert.security_grade = security_grade
                update_fields.append("security_grade")
            cert.save(update_fields=update_fields)
            record_state_transition(
                organization_id=cert.organization_id,
                module="ssl",
                resource_id=cert.id,
                resource_name=f"{cert.domain}:{cert.port}" if cert.port and cert.port != 443 else cert.domain,
                from_state=prev_state,
                to_state="down",
                reason=cert.error_message[:120],
                at=now,
            )
            return cert
        cert.last_successful_at = now
        cert.issuer = issuer
        cert.subject = subject
        cert.expiration_date = expiration_date
        cert.algorithm = algorithm
        cert.key_info = key_info or cert.key_info
        cert.fingerprint = fingerprint
        cert.days_remaining = days_remaining
        cert.is_valid = is_valid
        cert.last_scanned_at = now
        cert.error_message = error_message
        cert.san_domains = san_domains or []
        cert.tls_version = tls_version
        cert.issued_at = issued_at
        cert.security_grade = security_grade
        cert.port = port

        # Record issuance history whenever fingerprint changes (or first valid scan)
        if fingerprint:
            history = list(cert.issuance_history or [])
            if not history or history[0].get("fingerprint") != fingerprint:
                history.insert(
                    0,
                    {
                        "fingerprint": fingerprint,
                        "issuer": issuer,
                        "issued_at": issued_at.isoformat() if issued_at else None,
                        "expiration_date": expiration_date.isoformat() if expiration_date else None,
                        "key_info": cert.key_info,
                        "detected_at": now.isoformat(),
                    },
                )
                cert.issuance_history = history[:15]
            elif cert.key_info and not history[0].get("key_info"):
                history[0]["key_info"] = cert.key_info
                cert.issuance_history = history

        cert.save()
        next_state = normalize_ssl_state(cert.is_valid, cert.days_remaining, cert.error_message)
        reason_str = (
            f"vence en {cert.days_remaining} d"
            if cert.days_remaining is not None and cert.days_remaining > 0
            else (f"vencido hace {abs(cert.days_remaining)} d" if cert.days_remaining is not None else "válido")
        )
        record_state_transition(
            organization_id=cert.organization_id,
            module="ssl",
            resource_id=cert.id,
            resource_name=f"{cert.domain}:{cert.port}" if cert.port and cert.port != 443 else cert.domain,
            from_state=prev_state,
            to_state=next_state,
            reason=reason_str,
            at=now,
        )
        return cert

    @staticmethod
    def get_certificate_stats(organization_id):
        """Returns KPI summary statistics for SSL certificates."""
        certs = SSLCertificate.objects.filter(organization_id=organization_id)
        total = certs.count()
        valid = certs.filter(is_valid=True, error_message="", days_remaining__gt=30).count()
        expiring_15d = certs.filter(is_valid=True, days_remaining__gte=0, days_remaining__lte=15).count()
        expiring_30d = certs.filter(is_valid=True, days_remaining__gte=0, days_remaining__lte=30).count()
        expired = certs.filter(is_valid=True, days_remaining__lt=0).count()
        invalid = certs.filter(last_error_code="INVALID_CERTIFICATE").count()

        from django.db.models import Avg

        average = certs.filter(is_valid=True, error_message="").aggregate(value=Avg("days_remaining"))["value"]
        avg_days = round(average, 1) if average is not None else None

        return {
            "total": total,
            "valid": valid,
            "expiring_15d": expiring_15d,
            "expiring_30d": expiring_30d,
            "expired": expired,
            "invalid": invalid,
            "avg_days_remaining": avg_days,
        }

    @staticmethod
    @transaction.atomic
    def delete_certificate(certificate_id, organization_id):
        """Delete an SSL certificate record."""
        cert = SSLCertificate.objects.get(id=certificate_id, organization_id=organization_id)
        cert.delete()

    @staticmethod
    @transaction.atomic
    def update_certificate_domain(certificate_id, organization_id, domain, port=443):
        """Update domain for an existing SSL certificate."""
        clean_domain = domain.strip().replace("https://", "").replace("http://", "").split("/")[0]
        if ":" in clean_domain:
            parts = clean_domain.split(":", 1)
            clean_domain = parts[0]
            try:
                port = int(parts[1])
            except ValueError:
                port = port or 443

        cert = SSLCertificate.objects.get(id=certificate_id, organization_id=organization_id)
        cert.domain = clean_domain
        cert.port = port
        cert.save()
        from .tasks import scan_ssl_certificate
        from common.executions import initial_scan

        initial_scan(cert, scan_ssl_certificate)
        return cert

    @staticmethod
    def get_expiring_soon(organization_id, days=15):
        """Return certificates expiring within the given number of days."""
        threshold = timezone.now() + timedelta(days=days)
        return SSLCertificate.objects.filter(
            organization_id=organization_id,
            expiration_date__lte=threshold,
            is_valid=True,
        ).order_by("expiration_date")

    @staticmethod
    def get_expired(organization_id):
        """Return all expired certificates for an organization."""
        return SSLCertificate.objects.filter(
            organization_id=organization_id,
            expiration_date__lt=timezone.now(),
            is_valid=True,
        ).order_by("expiration_date")

    @staticmethod
    def bulk_action(organization_id, action, certificate_ids):
        from common.bulk import operate
        from .tasks import scan_ssl_certificate

        return operate(SSLCertificate, organization_id, action, certificate_ids, scan_ssl_certificate)
