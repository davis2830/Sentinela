from django.core.exceptions import ObjectDoesNotExist, ValidationError as DjangoValidationError
from rest_framework.exceptions import APIException
import smtplib
import json
from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView
from audit.services import AuditService
from common.permissions import IsOrganizationMember, IsAdminOrReadOnly
from accounts.platform_auth import PlatformAPIView
from common.membership import check_member_capacity, guard_admin_removal, guard_platform_accounts
from accounts.beta import public_link, control_lock
from common.responses import error_response, success_response
from .models import Organization
from .serializers import (
    OrganizationChangePlanSerializer,
    OrganizationCreateSerializer,
    OrganizationSerializer,
    OrganizationUpdateSerializer,
)
from .services import OrganizationService, QuotaService, QuotaExceededException
from rest_framework.permissions import AllowAny

class OrganizationListView(PlatformAPIView):
    """Endpoint for listing and creating organizations.

    GET /api/v1/organizations/
    POST /api/v1/organizations/
    """

    def get(self, request):
        organizations = OrganizationService.list_organizations()
        serializer = OrganizationSerializer(organizations, many=True)
        return success_response(serializer.data)

    def post(self, request):
        serializer = OrganizationCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            organization = OrganizationService.create_organization(
                name=serializer.validated_data["name"],
                slug=serializer.validated_data["slug"],
                timezone=serializer.validated_data.get("timezone", "UTC"),
                locale=serializer.validated_data.get("locale", "en-US"),
            )
            response_serializer = OrganizationSerializer(organization)
            return success_response(
                response_serializer.data,
                status_code=status.HTTP_201_CREATED,
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(
                exc, status_code=status.HTTP_400_BAD_REQUEST
            )


class OrganizationDetailView(PlatformAPIView):
    """Endpoint for retrieving, updating, and deleting an organization.

    GET /api/v1/organizations/{id}/
    PATCH /api/v1/organizations/{id}/
    DELETE /api/v1/organizations/{id}/
    """

    def get(self, request, organization_id):
        try:
            organization = OrganizationService.get_organization(organization_id)
            serializer = OrganizationSerializer(organization)
            return success_response(serializer.data)
        except Organization.DoesNotExist:
            return error_response(
                "Organization not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

    def patch(self, request, organization_id):
        try:
            current_org = OrganizationService.get_organization(organization_id)
        except Organization.DoesNotExist:
            return error_response('Organization not found.', status_code=404)
        serializer = OrganizationUpdateSerializer(data=request.data, context={'organization': current_org})
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            organization = OrganizationService.update_organization(
                organization_id, **serializer.validated_data
            )
            response_serializer = OrganizationSerializer(organization)
            return success_response(response_serializer.data)
        except Organization.DoesNotExist:
            return error_response(
                "Organization not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

    def delete(self, request, organization_id):
        try:
            OrganizationService.delete_organization(organization_id)
            return success_response({"detail": "Organization deleted."})
        except Organization.DoesNotExist:
            return error_response(
                "Organization not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )



class OrganizationMembersView(APIView):
    """Endpoint for listing and inviting team members within the organization.

    GET /api/v1/organizations/members/
    POST /api/v1/organizations/members/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        from .member_directory import members
        return members(request)

    @transaction.atomic
    def post(self, request):
        if not (request.user.is_staff or request.user.is_superuser):
            return error_response(
                "Solo los administradores de la organización pueden invitar miembros al equipo.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        org_id = request.user.organization_id
        from rest_framework import serializers
        from accounts.beta import check_email, normalize_email
        try:
            email = normalize_email(serializers.EmailField().run_validation(request.data.get("email")))
            check_email(email)
            role = serializers.ChoiceField(choices=("admin", "member", "viewer")).run_validation(request.data.get("role", "member"))
        except (ValueError, serializers.ValidationError) as exc:
            return error_response("Correo o rol inválido.", errors=getattr(exc, "detail", None), status_code=400)
        first_name = request.data.get("first_name", "")
        last_name = request.data.get("last_name", "")

        if not email:
            return error_response("El correo electrónico es requerido.", status_code=status.HTTP_400_BAD_REQUEST)

        from accounts.models import User
        if User.objects.filter(email=email).exists():
            return error_response("Un usuario con este correo ya está registrado.", status_code=status.HTTP_400_BAD_REQUEST)

        from .models import InvitationToken, Organization
        from .services import QuotaExceededException
        control_lock()
        org = Organization.objects.select_for_update().get(id=org_id)
        from common.subscriptions import require_monitoring
        require_monitoring(org)

        # Check team members quota
        try:
            check_member_capacity(org, replace_email=email)
        except QuotaExceededException as qe:
            return error_response(
                str(qe),
                errors={"code": "QUOTA_EXCEEDED", "resource": qe.resource_type, "limit": qe.limit, "plan": qe.plan_tier},
                status_code=status.HTTP_403_FORBIDDEN,
            )

        # 1. Check if organization has an active email/SMTP channel
        from notifications.models import NotificationChannel
        email_channel = NotificationChannel.objects.filter(
            organization_id=org_id,
            channel_type="email",
            enabled=True,
        ).first()

        if not email_channel:
            return error_response(
                "No se puede enviar la invitación porque tu organización no tiene configurado un canal de correo (SMTP). Por favor ve al módulo de Notificaciones y agrega primero un canal de tipo Email.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        # 2. Create InvitationToken for secure magic link invitation

        # Remove previous unused pending invitations for this email
        InvitationToken.objects.filter(organization=org, email=email, is_used=False).delete()

        inv_token = InvitationToken.create_invitation(
            organization=org,
            email=email,
            role=role,
            first_name=first_name,
            last_name=last_name,
        )

        try:
            invite_link = public_link("accept-invitation", inv_token.token)
        except ValueError:
            transaction.set_rollback(True)
            return error_response("No se pudo crear el enlace. El administrador debe configurar PUBLIC_APP_URL correctamente.", status_code=503)

        # 3. Send email with magic link
        try:
            from notifications.models import Notification
            from notifications.services import EmailDeliveryHandler

            org_name = org.name or "Sentinel"

            notif = Notification(
                title=f"Invitación de acceso a {org_name}",
                message=(
                    f"Hola {first_name or email},\n\n"
                    f"Has sido invitado a unirte a la organización '{org_name}' en la plataforma Sentinel con el rol de {role.upper()}.\n\n"
                    f"Para activar tu cuenta y definir tu contraseña personal de forma segura, ingresa al siguiente enlace:\n\n"
                    f"{invite_link}\n\n"
                    f"Nota: Este enlace seguro es de un solo uso y expira en 48 horas.\n\n"
                    f"Saludos,\nEl equipo de Sentinel"
                ),
            )

            channel_copy = NotificationChannel(
                name=email_channel.name,
                channel_type=email_channel.channel_type,
                config={
                    **email_channel.config,
                    "recipients": [email],
                },
            )
            EmailDeliveryHandler.send(channel_copy, notif)
        except (smtplib.SMTPException, OSError) as exc:
            inv_token.delete()
            return error_response(
                exc,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        from audit.services import AuditService
        AuditService.log(
            action="create",
            module="users",
            organization_id=org_id,
            user_id=request.user.id,
            user_email=request.user.email,
            description=f"El usuario {request.user.email} envió una invitación por correo a {email} con rol {role.upper()}.",
        )

        return success_response({
            "id": str(inv_token.id),
            "email": inv_token.email,
            "first_name": inv_token.first_name,
            "last_name": inv_token.last_name,
            "role": inv_token.role,
            "is_active": False,
            "status_code": "pending",
            "status_label": "Invitación Pendiente",
            "date_joined": inv_token.created_at.isoformat(),
            "message": "Enlace seguro de invitación enviado por correo electrónico con éxito.",
        }, status_code=status.HTTP_201_CREATED)


class OrganizationMemberDetailView(APIView):
    """Endpoint for revoking or deleting an invited team member.

    DELETE /api/v1/organizations/members/{id}/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    @transaction.atomic
    def delete(self, request, user_id):
        if not (request.user.is_staff or request.user.is_superuser):
            return error_response(
                "Solo los administradores de la organización pueden revocar o eliminar miembros.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        if str(request.user.id) == str(user_id):
            return error_response("No puedes revocar tu propio usuario.", status_code=status.HTTP_400_BAD_REQUEST)

        org_id = request.user.organization_id
        from accounts.models import User
        from .models import InvitationToken
        from audit.services import AuditService

        # Try revoking registered user
        try:
            target_user = User.objects.get(id=user_id, organization_id=org_id)
            target_email = target_user.email
            try:
                guard_admin_removal(org_id, [user_id])
            except ValueError as exc:
                return error_response(exc, status_code=400)
            target_user.delete()
            AuditService.log(
                action="delete",
                module="users",
                organization_id=org_id,
                user_id=request.user.id,
                user_email=request.user.email,
                description=f"El usuario {request.user.email} eliminó al miembro {target_email}.",
            )
            return success_response({"detail": "Usuario eliminado exitosamente."})
        except User.DoesNotExist:
            pass

        # Try revoking pending invitation token
        try:
            inv = InvitationToken.objects.get(id=user_id, organization_id=org_id)
            inv_email = inv.email
            inv.delete()
            AuditService.log(
                action="delete",
                module="users",
                organization_id=org_id,
                user_id=request.user.id,
                user_email=request.user.email,
                description=f"El usuario {request.user.email} revocó la invitación pendiente de {inv_email}.",
            )
            return success_response({"detail": "Invitación revocada exitosamente."})
        except InvitationToken.DoesNotExist:
            return error_response("Miembro o invitación no encontrada.", status_code=status.HTTP_404_NOT_FOUND)


class OrganizationMemberResendInviteView(APIView):
    """Endpoint to resend a magic link invitation email.

    POST /api/v1/organizations/members/{id}/resend/
    """

    permission_classes = (IsAuthenticated,)

    @transaction.atomic
    def post(self, request, user_id):
        if not (request.user.is_staff or request.user.is_superuser):
            return error_response(
                "Solo los administradores de la organización pueden reenviar invitaciones.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        org_id = request.user.organization_id
        from .models import InvitationToken, Organization

        try:
            control_lock()
            org = Organization.objects.select_for_update().get(pk=org_id)
            inv = InvitationToken.objects.select_for_update().get(id=user_id, organization_id=org_id)
            if inv.is_used:
                return error_response("La invitación ya fue utilizada.", status_code=400)
            from common.subscriptions import require_monitoring
            require_monitoring(org)
            try:
                check_member_capacity(org, invitation=inv)
            except QuotaExceededException as exc:
                return error_response(exc)
        except InvitationToken.DoesNotExist:
            return error_response(
                "Invitación no encontrada o el usuario ya está registrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        from notifications.models import NotificationChannel
        email_channel = NotificationChannel.objects.filter(
            organization_id=org_id,
            channel_type="email",
            enabled=True,
        ).first()

        if not email_channel:
            return error_response(
                "No hay un canal de correo (SMTP) activo para enviar la invitación.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        from datetime import timedelta
        from django.utils import timezone
        inv.expires_at = timezone.now() + timedelta(hours=48)
        inv.is_used = False
        inv.save()

        try:
            invite_link = public_link("accept-invitation", inv.token)
        except ValueError:
            transaction.set_rollback(True)
            return error_response("No se pudo crear el enlace. El administrador debe configurar PUBLIC_APP_URL correctamente.", status_code=503)
        org_name = inv.organization.name or "Sentinel"

        try:
            from notifications.models import Notification
            from notifications.services import EmailDeliveryHandler

            notif = Notification(
                organization=inv.organization,
                channel=email_channel,
                event_type="invitation",
                severity="info",
                title=f"Recordatorio de Invitación a {org_name} - Sentinel",
                message=f"""Hola {inv.first_name or 'Colega'},

Te reenviamos la invitación oficial para unirte al equipo de operaciones de {org_name} en la plataforma Sentinel.

Para activar tu cuenta y configurar tu contraseña de acceso, haz clic en el siguiente enlace:
{invite_link}

Este enlace de acceso seguro es válido por 48 horas.

Atentamente,
Equipo de Operaciones Sentinel""",
            )
            EmailDeliveryHandler.send(email_channel, notif, recipient_override=inv.email)

            from audit.services import AuditService
            AuditService.log(
                action="update",
                module="users",
                organization_id=org_id,
                user_id=request.user.id,
                user_email=request.user.email,
                description=f"El usuario {request.user.email} reenvió la invitación por correo a {inv.email}.",
            )

            return success_response({"detail": "Invitación reenviada exitosamente."})
        except (smtplib.SMTPException, OSError) as exc:
            return error_response(
                exc,
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class OrganizationMemberBulkActionView(APIView):
    """Endpoint for bulk operations on team members.

    POST /api/v1/organizations/members/bulk-action/
    """

    permission_classes = (IsAuthenticated, IsOrganizationMember, IsAdminOrReadOnly)

    @transaction.atomic
    def post(self, request):
        org_id = request.user.organization_id
        action = request.data.get("action")
        member_ids = request.data.get("member_ids", [])

        if not action or not member_ids:
            return error_response(
                "Los campos 'action' y 'member_ids' son requeridos.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        from accounts.models import User
        from .models import InvitationToken
        from audit.services import AuditService

        current_user_id = str(request.user.id)
        safe_ids = [mid for mid in member_ids if str(mid) != current_user_id]

        from rest_framework import serializers
        safe_ids = [serializers.UUIDField().run_validation(mid) for mid in safe_ids]
        try:
            Organization.objects.select_for_update().get(pk=org_id)
            if action in ("deactivate", "delete"):
                guard_admin_removal(org_id, safe_ids)
            elif action == "activate":
                guard_platform_accounts(org_id, safe_ids)
        except ValueError as exc:
            return error_response(exc, status_code=400)
        affected_count = 0

        if action == "activate":
            affected_count = User.objects.filter(
                id__in=safe_ids, organization_id=org_id
            ).update(is_active=True)
            AuditService.log(
                action="update",
                module="users",
                organization_id=org_id,
                user_id=request.user.id,
                user_email=request.user.email,
                description=f"El usuario {request.user.email} activó {affected_count} cuenta(s) en lote.",
            )

        elif action == "deactivate":
            affected_count = User.objects.filter(
                id__in=safe_ids, organization_id=org_id
            ).update(is_active=False)
            AuditService.log(
                action="update",
                module="users",
                organization_id=org_id,
                user_id=request.user.id,
                user_email=request.user.email,
                description=f"El usuario {request.user.email} desactivó {affected_count} cuenta(s) en lote.",
            )

        elif action == "delete":
            deleted_users, _ = User.objects.filter(
                id__in=safe_ids, organization_id=org_id
            ).delete()
            deleted_invites, _ = InvitationToken.objects.filter(
                id__in=safe_ids, organization_id=org_id
            ).delete()
            affected_count = deleted_users + deleted_invites
            AuditService.log(
                action="delete",
                module="users",
                organization_id=org_id,
                user_id=request.user.id,
                user_email=request.user.email,
                description=f"El usuario {request.user.email} eliminó/revocó {affected_count} miembro(s) o invitación(es) en lote.",
            )
        else:
            return error_response(
                f"Acción no soportada: {action}",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        return success_response({
            "action": action,
            "affected": affected_count,
        })


class OrganizationMemberExportCSVView(APIView):
    """Endpoint for exporting team members to CSV format."""

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        import csv
        import io
        from django.http import HttpResponse
        from django.utils import timezone
        from accounts.models import User
        from .models import InvitationToken

        org_id = request.user.organization_id

        output = io.StringIO()
        # UTF-8 BOM for Excel on Windows
        output.write('\ufeff')
        writer = csv.writer(output)

        writer.writerow(["INVENTARIO DE USUARIOS Y EQUIPOS"])
        writer.writerow(["ORGANIZACION", request.user.organization.name if request.user.organization else "N/A"])
        writer.writerow(["FECHA DE EXPORTACION", timezone.now().strftime("%Y-%m-%d %H:%M:%S")])
        writer.writerow([])
        writer.writerow([
            "NOMBRE",
            "CORREO ELECTRONICO",
            "TIPO",
            "ROL",
            "EQUIPOS ASIGNADOS",
            "ESTADO",
            "FECHA REGISTRO / INVITACION",
            "ULTIMO INGRESO",
        ])

        users = User.objects.filter(organization_id=org_id).prefetch_related("teams").order_by("-created_at")
        for u in users:
            teams_str = ", ".join([t.name for t in u.teams.all()]) or "Sin equipo"
            role_label = "Administrador" if u.is_staff else "Ingeniero Operaciones"
            writer.writerow([
                u.full_name or "Usuario",
                u.email,
                "Usuario Registrado",
                role_label,
                teams_str,
                "Activo" if u.is_active else "Desactivado",
                u.created_at.strftime("%Y-%m-%d %H:%M:%S") if u.created_at else "N/A",
                u.last_login.strftime("%Y-%m-%d %H:%M:%S") if u.last_login else "Nunca",
            ])

        pending_invites = InvitationToken.objects.filter(
            organization_id=org_id, is_used=False
        ).order_by("-created_at")
        for inv in pending_invites:
            if inv.is_valid():
                writer.writerow([
                    f"{inv.first_name} {inv.last_name}".strip() or "Invitado",
                    inv.email,
                    "Invitación Pendiente",
                    inv.role.capitalize(),
                    "Pendiente",
                    "Invitación Pendiente",
                    inv.created_at.strftime("%Y-%m-%d %H:%M:%S") if inv.created_at else "N/A",
                    "N/A",
                ])

        filename = f"usuarios_equipos_{timezone.now().strftime('%Y%m%d_%H%M%S')}.csv"
        response = HttpResponse(output.getvalue(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response


class ValidateInvitationView(APIView):
    """Endpoint to validate an invitation magic link token.

    GET /api/v1/organizations/invitations/validate/?token=XYZ
    """

    permission_classes = (AllowAny,)
    authentication_classes = ()

    def get(self, request):
        return self.validate_token(request.query_params.get("token"))

    def post(self, request):
        return self.validate_token(request.data.get("token"))

    def validate_token(self, token_str):
        if not token_str:
            return error_response("El token de invitación es requerido.", status_code=status.HTTP_400_BAD_REQUEST)

        from .models import InvitationToken
        try:
            inv = InvitationToken.objects.get(token=token_str)
            if not inv.is_valid():
                return error_response("El enlace de invitación ha expirado o ya fue utilizado.", status_code=status.HTTP_400_BAD_REQUEST)

            return success_response({
                "valid": True,
                "email": inv.email,
                "first_name": inv.first_name,
                "last_name": inv.last_name,
                "role": inv.role,
                "organization_name": inv.organization.name,
            })
        except InvitationToken.DoesNotExist:
            return error_response("El token de invitación no es válido.", status_code=status.HTTP_404_NOT_FOUND)


class AcceptInvitationView(APIView):
    """Endpoint to accept an invitation and define password.

    POST /api/v1/organizations/invitations/accept/
    """

    permission_classes = (AllowAny,)
    authentication_classes = ()

    @transaction.atomic
    def post(self, request):
        token_str = request.data.get("token")
        password = request.data.get("password")

        if not token_str or not password:
            return error_response("El token y la contraseña son requeridos.", status_code=status.HTTP_400_BAD_REQUEST)

        if len(password) < 8:
            return error_response("La contraseña debe tener al menos 8 caracteres.", status_code=status.HTTP_400_BAD_REQUEST)

        from .models import InvitationToken
        try:
            control_lock()
            ref = InvitationToken.objects.get(token=token_str)
            org = Organization.objects.select_for_update().get(pk=ref.organization_id)
            inv = InvitationToken.objects.select_for_update().get(pk=ref.pk)
            if not inv.is_valid():
                return error_response("El enlace de invitación ha expirado o ya fue utilizado.", status_code=status.HTTP_400_BAD_REQUEST)

            from accounts.models import User
            from django.utils import timezone

            is_staff = (inv.role == "admin")
            from accounts.beta import check_email, normalize_email
            from django.contrib.auth.password_validation import validate_password
            from django.core.exceptions import ValidationError
            try:
                email = normalize_email(inv.email)
                check_email(email)
                validate_password(password, User(email=email, first_name=inv.first_name, last_name=inv.last_name))
            except (ValueError, ValidationError):
                return error_response("Revisa el correo y utiliza una contraseña segura.", status_code=400)
            from common.subscriptions import require_monitoring
            require_monitoring(inv.organization)
            existing_user = User.objects.filter(email__iexact=email).first()

            if existing_user:
                return error_response("Ya existe una cuenta. Inicia sesión y solicita la gestión de acceso al administrador; este enlace no cambiará tu contraseña ni tu organización.", status_code=400)
            else:
                try:
                    check_member_capacity(org, invitation=inv)
                except QuotaExceededException as exc:
                    return error_response(exc)
                user = User.objects.create_user(
                    email=email,
                    password=password,
                    first_name=inv.first_name,
                    last_name=inv.last_name,
                    organization=inv.organization,
                    is_staff=is_staff,
                    is_active=True,
                    verification_required=True,
                    email_verified_at=timezone.now(),
                )
                user.last_login = timezone.now()
                user.save(update_fields=["last_login"])

            # Mark token as used
            inv.is_used = True
            inv.save(update_fields=["is_used"])

            from rest_framework_simplejwt.tokens import RefreshToken
            refresh = RefreshToken.for_user(user)
            refresh["session_version"] = user.session_version

            return success_response({
                "access_token": str(refresh.access_token),
                "refresh_token": str(refresh),
                "user": {
                    "id": str(user.id),
                    "email": user.email,
                    "first_name": user.first_name,
                    "last_name": user.last_name,
                    "is_staff": user.is_staff,
                },
                "message": "Cuenta activada exitosamente."
            })
        except InvitationToken.DoesNotExist:
            return error_response("El token de invitación no es válido.", status_code=status.HTTP_404_NOT_FOUND)


class OrganizationCurrentView(APIView):
    """Endpoint for inspecting and updating the authenticated user's organization.

    GET /api/v1/organizations/current/
    PATCH /api/v1/organizations/current/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        org = getattr(request.user, "organization", None)
        if not org:
            return error_response(
                "El usuario no tiene una organización asignada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        serializer = OrganizationSerializer(org)
        return success_response(serializer.data)

    @transaction.atomic
    def patch(self, request):
        if not (request.user.is_staff or request.user.is_superuser):
            return error_response(
                "Solo los administradores de la organización tienen autorización para modificar su configuración.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        org = getattr(request.user, "organization", None)
        if not org:
            return error_response(
                "El usuario no tiene una organización asignada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        serializer = OrganizationUpdateSerializer(data=request.data, partial=True, context={"organization": org})
        if not serializer.is_valid():
            return error_response(
                "Datos de configuración inválidos.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        updated_fields = list(serializer.validated_data.keys())
        for field, value in serializer.validated_data.items():
            setattr(org, field, value)
        org.save()

        # Audit log for security & compliance
        from common.client_ip import get_client_ip
        ip = get_client_ip(request)
        if ip and "," in ip:
            ip = ip.split(",")[0].strip()
        AuditService.log(
            action="ORGANIZATION_UPDATED",
            module="ORGANIZATION",
            organization_id=org.id,
            user_id=request.user.id,
            user_email=request.user.email,
            ip_address=ip,
            description=f"Configuración de organización actualizada por {request.user.email}: {', '.join(updated_fields)}",
            metadata={"updated_fields": updated_fields},
        )


        response_serializer = OrganizationSerializer(org)
        return success_response(
            response_serializer.data,
            message="Configuración de la organización guardada exitosamente.",
        )


class OrganizationSubscriptionView(APIView):
    """Endpoint for retrieving live quota usage and SaaS plan details.

    GET /api/v1/organizations/current/subscription/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        org = getattr(request.user, "organization", None)
        if not org:
            return error_response(
                "El usuario no tiene una organización asignada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        summary = QuotaService.get_usage_summary(org)
        return success_response(summary)


class OrganizationNavSummaryView(APIView):
    """Lightweight aggregated attention counts for sidebar navigation indicators.

    GET /api/v1/organizations/current/nav-summary/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        org_id = getattr(request.user, "organization_id", None)
        if not org_id:
            return error_response(
                "El usuario no tiene una organización asignada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        from common.authorization import effective_permissions
        from common.dashboard.classifier import classify_organization_resources

        perms = set(effective_permissions(request.user))

        def can_read(module_code: str) -> bool:
            return f"{module_code}.read" in perms

        items = {}

        # Single source of truth: derive all 7 connectivity nav badges from the unified classifier
        module_route_perm = {
            "uptime": ("/monitoring", "monitoring"),
            "api": ("/api-checks", "api_checks"),
            "ssl": ("/ssl", "ssl_monitor"),
            "dns": ("/dns", "dns_monitor"),
            "domain": ("/domains", "domain"),
            "security": ("/security-headers", "security_headers"),
            "guardian": ("/senti9", "monitoring"),
        }
        any_conn_perm = any(can_read(perm_mod) for _, perm_mod in module_route_perm.values())
        if any_conn_perm:
            classified = classify_organization_resources(org_id)
            counts_by_route: dict[str, dict[str, int]] = {}
            for r in classified["resources"]:
                entry = module_route_perm.get(r.module)
                if not entry:
                    continue
                route, perm_mod = entry
                if not can_read(perm_mod):
                    continue
                if r.state == "down":
                    counts_by_route.setdefault(route, {"critical": 0, "warning": 0})["critical"] += 1
                elif r.state == "degraded":
                    counts_by_route.setdefault(route, {"critical": 0, "warning": 0})["warning"] += 1
            for route, cnt in counts_by_route.items():
                if cnt["critical"] or cnt["warning"]:
                    items[route] = cnt

        if can_read("alerts"):
            from alerts.models import Alert

            alerts_crit = Alert.objects.filter(
                organization_id=org_id, status="active", severity="critical"
            ).count()
            alerts_warn = (
                Alert.objects.filter(organization_id=org_id, status="active")
                .exclude(severity="critical")
                .count()
            )
            if alerts_crit or alerts_warn:
                items["/alerts"] = {"critical": alerts_crit, "warning": alerts_warn}

        if can_read("incidents"):
            from incidents.models import Incident

            inc_crit = Incident.objects.filter(
                organization_id=org_id,
                status__in=["open", "investigating"],
                priority__in=["critical", "high"],
            ).count()
            inc_warn = (
                Incident.objects.filter(
                    organization_id=org_id,
                    status__in=["open", "investigating", "identified", "mitigated"],
                )
                .exclude(
                    status__in=["open", "investigating"],
                    priority__in=["critical", "high"],
                )
                .count()
            )
            if inc_crit or inc_warn:
                items["/incidents"] = {"critical": inc_crit, "warning": inc_warn}

        def aggregate(routes):
            crit = sum(items.get(r, {}).get("critical", 0) for r in routes)
            warn = sum(items.get(r, {}).get("warning", 0) for r in routes)
            return {"critical": crit, "warning": warn}

        groups = {
            "conectividad": aggregate(
                [
                    "/monitoring",
                    "/senti9",
                    "/ssl",
                    "/dns",
                    "/domains",
                    "/api-checks",
                    "/security-headers",
                ]
            ),
            "gestion": aggregate(["/alerts", "/incidents"]),
        }

        return success_response({"items": items, "groups": groups})


class OrganizationChangePlanView(APIView):
    """Endpoint for self-service plan upgrade or tier change.

    POST /api/v1/organizations/current/change-plan/
    """

    permission_classes = (IsAuthenticated,)

    @transaction.atomic
    def post(self, request):
        if not (request.user.is_staff or request.user.is_superuser):
            return error_response(
                "Solo los administradores de la organización tienen autorización para cambiar el plan de suscripción.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        org = getattr(request.user, "organization", None)
        if not org:
            return error_response(
                "El usuario no tiene una organización asignada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        serializer = OrganizationChangePlanSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Nivel de plan no válido.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        old_tier = org.plan_tier
        new_tier = serializer.validated_data["plan_tier"]

        if new_tier in ["pro", "business", "enterprise"]:
            return error_response(
                "Se requiere contratar el plan y confirmar el pago. La integración de pagos está pendiente; contacta al administrador. Cambiar de plan no reactiva una prueba vencida.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            updated_org = OrganizationService.change_plan(
                org.id, new_tier, is_superuser=False
            )
        except (ValueError, ObjectDoesNotExist, APIException, DjangoValidationError) as exc:
            return error_response(exc, status_code=status.HTTP_400_BAD_REQUEST)

        # Audit log for billing & plan change
        from common.client_ip import get_client_ip
        ip = get_client_ip(request)
        if ip and "," in ip:
            ip = ip.split(",")[0].strip()
        AuditService.log(
            action="PLAN_CHANGED",
            module="BILLING",
            organization_id=org.id,
            user_id=request.user.id,
            user_email=request.user.email,
            ip_address=ip,
            description=f"Plan actualizado de {old_tier.upper()} a {new_tier.upper()} por {request.user.email}",
            metadata={"old_tier": old_tier, "new_tier": new_tier},
        )


        summary = QuotaService.get_usage_summary(updated_org)
        return success_response(
            summary,
            message=f"Plan actualizado exitosamente a {summary['plan_name']}.",
        )


class OrganizationPlanRequestView(APIView):
    """Register or cancel a plan change/activation request for admin review.

    POST /api/v1/organizations/current/plan-request/
    DELETE /api/v1/organizations/current/plan-request/
    """

    permission_classes = (IsAuthenticated,)

    @transaction.atomic
    def post(self, request):
        if not (request.user.is_staff or request.user.is_superuser):
            return error_response(
                "Solo los administradores de la organización pueden solicitar cambios de plan.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        org = getattr(request.user, "organization", None)
        if not org:
            return error_response(
                "El usuario no tiene una organización asignada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        requested_tier = str(request.data.get("plan_tier") or "").strip().lower()
        if requested_tier not in ("pro", "business", "custom"):
            return error_response(
                "Plan solicitado no válido.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        if requested_tier == org.plan_tier and not org.is_in_trial:
            return error_response(
                "Tu organización ya se encuentra en este plan.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        existing = QuotaService.get_pending_plan_request(org)
        if existing and existing.get("requested_tier") == requested_tier:
            return error_response(
                "Ya existe una solicitud pendiente para este plan.",
                status_code=status.HTTP_409_CONFLICT,
            )

        note = str(request.data.get("note") or "").strip()[:500]
        tier_labels = {
            "pro": "Pro",
            "business": "Business",
            "custom": "Capacidad a medida",
        }
        tier_label = tier_labels[requested_tier]
        is_trial_activation = requested_tier == org.plan_tier and org.is_in_trial

        from common.client_ip import get_client_ip

        ip = get_client_ip(request)
        if ip and "," in ip:
            ip = ip.split(",")[0].strip()

        now = timezone.now()
        AuditService.log(
            action="PLAN_CHANGE_REQUESTED",
            module="BILLING",
            organization_id=org.id,
            user_id=request.user.id,
            user_email=request.user.email,
            ip_address=ip,
            description=(
                (
                    f"Solicitud de activación del plan {tier_label} (en prueba)"
                    if is_trial_activation
                    else f"Solicitud de cambio de plan a {tier_label}"
                )
                + f" registrada por {request.user.email}"
                + (f": {note}" if note else ".")
            ),
            metadata={
                "current_tier": org.plan_tier,
                "requested_tier": requested_tier,
                "is_trial_activation": is_trial_activation,
                "note": note,
            },
        )

        contact_email = org.billing_email or request.user.email
        return success_response(
            {
                "requested_tier": requested_tier,
                "requested_at": now.isoformat(),
                "requested_by": request.user.email,
                "note": note,
                "message": (
                    f"Solicitud para {'activar' if is_trial_activation else 'cambiar a'} {tier_label} enviada. "
                    f"Te avisaremos a {contact_email} cuando un administrador la active."
                ),
            },
            status_code=status.HTTP_200_OK,
        )

    @transaction.atomic
    def delete(self, request):
        if not (request.user.is_staff or request.user.is_superuser):
            return error_response(
                "Solo los administradores de la organización pueden cancelar solicitudes de plan.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        org = getattr(request.user, "organization", None)
        if not org:
            return error_response(
                "El usuario no tiene una organización asignada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        existing = QuotaService.get_pending_plan_request(org)
        if not existing:
            return success_response(
                {"cancelled": False, "message": "No hay ninguna solicitud pendiente."},
                status_code=status.HTTP_200_OK,
            )

        from common.client_ip import get_client_ip

        ip = get_client_ip(request)
        if ip and "," in ip:
            ip = ip.split(",")[0].strip()

        AuditService.log(
            action="PLAN_CHANGE_CANCELLED",
            module="BILLING",
            organization_id=org.id,
            user_id=request.user.id,
            user_email=request.user.email,
            ip_address=ip,
            description=(
                f"Solicitud de plan ({existing['requested_tier']}) cancelada por {request.user.email}."
            ),
            metadata={
                "cancelled_tier": existing["requested_tier"],
            },
        )

        return success_response(
            {"cancelled": True, "message": "Solicitud de plan cancelada."},
            status_code=status.HTTP_200_OK,
        )


class OrganizationExportBackupView(APIView):
    """Endpoint for downloading full organization backup and settings (JSON).

    GET /api/v1/organizations/current/export/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if not (request.user.is_staff or request.user.is_superuser):
            return error_response(
                "Solo los administradores de la organización tienen autorización para exportar respaldos.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        org = getattr(request.user, "organization", None)
        if not org:
            return error_response(
                "El usuario no tiene una organización asignada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        summary = QuotaService.get_usage_summary(org)
        org_data = OrganizationSerializer(org).data

        backup_payload = {
            "version": "1.0",
            "exported_at": timezone.now().isoformat(),
            "exported_by": request.user.email,
            "organization": org_data,
            "subscription_and_quotas": summary,
        }

        response = HttpResponse(
            json.dumps(backup_payload, indent=2, default=str),
            content_type="application/json; charset=utf-8",
        )
        filename = f"sentinel-backup-{org.slug}-{timezone.now().strftime('%Y%m%d%H%M')}.json"
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response


class OrganizationInvoicesView(APIView):
    """Endpoint for retrieving generated B2B invoices and billing receipts.

    GET /api/v1/organizations/current/invoices/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        if not (request.user.is_staff or request.user.is_superuser):
            return error_response(
                "Solo los administradores de la organización tienen autorización para consultar facturas.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        org = getattr(request.user, "organization", None)
        if not org:
            return error_response(
                "El usuario no tiene una organización asignada.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        response = success_response([])
        response.data["meta"] = {"billing_available": False}
        return response
