import logging
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.views import APIView
from common.responses import error_response, success_response
from .serializers import (
    ChangePasswordSerializer,
    LoginSerializer,
    LogoutSerializer,
    RefreshTokenSerializer,
    RegisterSerializer,
)
from .services import AuthService
from .models import APIToken, User
from .serializers import (
    APITokenCreateSerializer,
    APITokenSerializer,
    UserUpdateSerializer,
)

logger = logging.getLogger(__name__)



class LoginView(APIView):
    """Endpoint for user login.

    POST /api/v1/auth/login/
    """

    permission_classes = (AllowAny,)

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            from .beta import consume_budget
            from common.client_ip import get_client_ip
            consume_budget("login-ip", get_client_ip(request), 100, 900)
            consume_budget("login-email", serializer.validated_data["email"], 15, 900)
            result = AuthService.login(
                email=serializer.validated_data["email"],
                password=serializer.validated_data["password"],
            )
            return success_response(result)
        except ValueError as exc:
            return error_response(
                str(exc), status_code=status.HTTP_401_UNAUTHORIZED
            )


class RegisterView(APIView):
    """Endpoint for user registration.

    POST /api/v1/auth/register/
    """

    permission_classes = (AllowAny,)
    authentication_classes = ()

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            from .beta import consume_budget, validate_captcha
            from common.client_ip import get_client_ip
            ip = get_client_ip(request)
            consume_budget("registration-ip", ip, 20, 3600)
            validate_captcha(serializer.validated_data.get("turnstile_token", ""), "register", ip)
            result = AuthService.register(
                email=serializer.validated_data["email"],
                password=serializer.validated_data["password"],
                first_name=serializer.validated_data.get("first_name", ""),
                last_name=serializer.validated_data.get("last_name", ""),
                organization_name=serializer.validated_data.get("organization_name", ""),
                invitation_token=serializer.validated_data.get("invitation_token", ""),
            )
            return success_response(
                result,
                status_code=status.HTTP_202_ACCEPTED,
            )
        except ValueError as exc:
            return error_response(
                str(exc), status_code=status.HTTP_400_BAD_REQUEST
            )


class LogoutView(APIView):
    """Endpoint for user logout.

    POST /api/v1/auth/logout/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        serializer = LogoutSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            AuthService.logout(
                refresh_token=serializer.validated_data["refresh_token"],
            )
            return success_response({"detail": "Logout successful."})
        except ValueError as exc:
            return error_response(
                str(exc), status_code=status.HTTP_400_BAD_REQUEST
            )


class RefreshTokenView(APIView):
    """Endpoint for token refresh.

    POST /api/v1/auth/refresh/
    """

    permission_classes = (AllowAny,)

    def post(self, request):
        serializer = RefreshTokenSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            result = AuthService.refresh_token(
                refresh_token=serializer.validated_data["refresh_token"],
            )
            return success_response(result)
        except ValueError as exc:
            return error_response(
                str(exc), status_code=status.HTTP_401_UNAUTHORIZED
            )


class ChangePasswordView(APIView):
    """Endpoint for password change.

    POST /api/v1/auth/password/change/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            AuthService.change_password(
                user=request.user,
                old_password=serializer.validated_data["old_password"],
                new_password=serializer.validated_data["new_password"],
            )
            return success_response({"detail": "Password changed successfully."})
        except ValueError as exc:
            return error_response(
                str(exc), status_code=status.HTTP_400_BAD_REQUEST
            )




class MeView(APIView):
    """Endpoint for current user info and profile updates.

    GET /api/v1/auth/me/
    PATCH /api/v1/auth/me/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        user = request.user
        org_data = None
        if user.organization:
            org_data = {
                "id": str(user.organization.id),
                "name": user.organization.name,
                "timezone": user.organization.timezone,
                "locale": user.organization.locale,
                "require_2fa": getattr(user.organization, "require_2fa", False),
                "beta_managed": user.organization.beta_managed,
            }

        # Teams the user belongs to
        user_teams = [
            {
                "id": str(t.id),
                "name": t.name,
                "color": t.color,
                "is_lead": t.lead_id == user.id,
            }
            for t in user.teams.all()
        ]

        return success_response(
            {
                "id": str(user.id),
                "email": user.email,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "phone_number": user.phone_number or "",
                "timezone": user.timezone or (user.organization.timezone if user.organization else "UTC"),
                "theme_preference": user.theme_preference or User.ThemePreference.SYSTEM,
                "notification_preferences": user.notification_preferences or {},
                "role": "admin" if user.is_staff else "operator",
                "is_staff": user.is_staff,
                "is_superuser": user.is_superuser,
                "is_active": user.is_active,
                "is_2fa_enabled": getattr(user, "is_2fa_enabled", False),
                "requires_2fa_setup": bool(
                    (getattr(user.organization, "require_2fa", False) if user.organization else False)
                    or user.is_staff
                    or user.is_superuser
                ) and not getattr(user, "is_2fa_enabled", False),
                "backup_codes_remaining": len(getattr(user, "backup_codes", []) or []),
                "last_login": user.last_login.isoformat() if user.last_login else None,
                "created_at": user.created_at.isoformat() if user.created_at else None,
                "teams": user_teams,
                "organization": org_data,
            }
        )

    def patch(self, request):
        user = request.user
        serializer = UserUpdateSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        if "first_name" in serializer.validated_data:
            user.first_name = serializer.validated_data["first_name"]
        if "last_name" in serializer.validated_data:
            user.last_name = serializer.validated_data["last_name"]
        if "phone_number" in serializer.validated_data:
            user.phone_number = serializer.validated_data["phone_number"]
        if "timezone" in serializer.validated_data:
            user.timezone = serializer.validated_data["timezone"]
        if "theme_preference" in serializer.validated_data:
            user.theme_preference = serializer.validated_data["theme_preference"]
        if "notification_preferences" in serializer.validated_data:
            user.notification_preferences = serializer.validated_data["notification_preferences"]
        if "email" in serializer.validated_data:
            email = serializer.validated_data["email"]
            if User.objects.filter(email=email).exclude(id=user.id).exists():
                return error_response(
                    "A user with this email already exists.",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            user.email = email

        user.save()

        org_data = None
        if user.organization:
            org_data = {
                "id": str(user.organization.id),
                "name": user.organization.name,
                "timezone": user.organization.timezone,
                "locale": user.organization.locale,
            }

        user_teams = [
            {
                "id": str(t.id),
                "name": t.name,
                "color": t.color,
                "is_lead": t.lead_id == user.id,
            }
            for t in user.teams.all()
        ]

        from audit.services import AuditService
        AuditService.log(
            action="update",
            module="accounts",
            organization_id=user.organization_id,
            user_id=user.id,
            user_email=user.email,
            description=f"El usuario {user.email} actualizó sus datos de perfil.",
        )

        return success_response(
            {
                "id": str(user.id),
                "email": user.email,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "phone_number": user.phone_number or "",
                "timezone": user.timezone or (user.organization.timezone if user.organization else "UTC"),
                "theme_preference": user.theme_preference or User.ThemePreference.SYSTEM,
                "notification_preferences": user.notification_preferences or {},
                "role": "admin" if user.is_staff else "operator",
                "is_staff": user.is_staff,
                "is_superuser": user.is_superuser,
                "is_active": user.is_active,
                "is_2fa_enabled": getattr(user, "is_2fa_enabled", False),
                "requires_2fa_setup": bool(
                    (getattr(user.organization, "require_2fa", False) if user.organization else False)
                    or user.is_staff
                    or user.is_superuser
                ) and not getattr(user, "is_2fa_enabled", False),
                "backup_codes_remaining": len(getattr(user, "backup_codes", []) or []),
                "last_login": user.last_login.isoformat() if user.last_login else None,
                "created_at": user.created_at.isoformat() if user.created_at else None,
                "teams": user_teams,
                "organization": org_data,
            }
        )


class RevokeSessionsView(APIView):
    """Endpoint for revoking remote sessions / refresh tokens of the current user.

    POST /api/v1/auth/revoke-sessions/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        user = request.user
        current_refresh_token = request.data.get("current_refresh_token")
        if not current_refresh_token:
            return error_response(
                "current_refresh_token es obligatorio para conservar la sesión actual.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            from django.db import transaction
            from rest_framework_simplejwt.exceptions import TokenError
            from rest_framework_simplejwt.tokens import RefreshToken
            from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken

            current = RefreshToken(current_refresh_token)
            if str(current.get("user_id")) != str(user.id):
                return error_response(
                    "El refresh token actual no pertenece al usuario autenticado.",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            current_jti = current.get("jti")
            with transaction.atomic():
                tokens = OutstandingToken.objects.select_for_update().filter(user=user).exclude(jti=current_jti)
                revoked_count = 0
                for token in tokens:
                    _, created = BlacklistedToken.objects.get_or_create(token=token)
                    revoked_count += int(created)
        except TokenError:
            return error_response(
                "El refresh token actual es inválido o expiró.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        except Exception:
            logger.exception("No fue posible revocar las sesiones de %s", user.email)
            return error_response(
                "No fue posible revocar las sesiones. No se aplicó ningún cambio.",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        from audit.services import AuditService
        AuditService.log(
            action="logout",
            module="accounts",
            organization_id=user.organization_id,
            user_id=user.id,
            user_email=user.email,
            description=f"El usuario {user.email} revocó todas sus sesiones activas ({revoked_count} tokens invalidados).",
        )

        return success_response({
            "detail": "Todas las demás sesiones remotas han sido revocadas exitosamente.",
            "revoked_count": revoked_count,
        })


class APITokenListView(APIView):
    """Endpoint for listing and creating user API tokens.

    GET /api/v1/auth/api-tokens/
    POST /api/v1/auth/api-tokens/
    """

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        tokens = APIToken.objects.filter(user=request.user)
        serializer = APITokenSerializer(tokens, many=True)
        return success_response(serializer.data)

    def post(self, request):
        serializer = APITokenCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return error_response(
                "Invalid input.",
                errors=serializer.errors,
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        expires_in_days = serializer.validated_data.get("expires_in_days")
        expires_at = None
        if expires_in_days:
            from datetime import timedelta
            from django.utils import timezone
            expires_at = timezone.now() + timedelta(days=expires_in_days)

        api_token, raw_token = APIToken.issue(
            user=request.user,
            name=serializer.validated_data["name"],
            scope=serializer.validated_data.get("scope", "full"),
            expires_at=expires_at,
        )

        from audit.services import AuditService
        AuditService.log(
            action="create",
            module="accounts",
            organization_id=request.user.organization_id,
            user_id=request.user.id,
            user_email=request.user.email,
            description=f"El usuario {request.user.email} generó el API token '{api_token.name}'.",
        )

        response_data = APITokenSerializer(api_token).data
        response_data["raw_token"] = raw_token
        return success_response(
            response_data,
            status_code=status.HTTP_201_CREATED,
        )


class APITokenDetailView(APIView):
    """Endpoint for deleting an API token.

    DELETE /api/v1/auth/api-tokens/{id}/
    """

    permission_classes = (IsAuthenticated,)

    def delete(self, request, token_id):
        try:
            token = APIToken.objects.get(id=token_id, user=request.user)
            token_name = token.name
            token.delete()

            from audit.services import AuditService
            AuditService.log(
                action="delete",
                module="accounts",
                organization_id=request.user.organization_id,
                user_id=request.user.id,
                user_email=request.user.email,
                description=f"El usuario {request.user.email} revocó el API token '{token_name}'.",
            )

            return success_response({"detail": "API token revoked."})
        except APIToken.DoesNotExist:
            return error_response(
                "API token not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )


class Login2FAView(APIView):
    """Endpoint to complete 2FA login with pre_auth_token and TOTP code or backup code.

    POST /api/v1/auth/login/2fa/
    """

    permission_classes = (AllowAny,)

    def post(self, request):
        pre_auth_token = request.data.get("pre_auth_token")
        code = request.data.get("code")
        if not pre_auth_token or not code:
            return error_response(
                "El token de pre-autenticación y el código son requeridos.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            result = AuthService.verify_2fa_login(pre_auth_token, code)
            return success_response(result)
        except ValueError as exc:
            return error_response(str(exc), status_code=status.HTTP_401_UNAUTHORIZED)


class TwoFactorEnrollmentView(APIView):
    permission_classes = (IsAuthenticated,)

    def check_permissions(self, request):
        super().check_permissions(request)
        if request.user.is_superuser:
            from rest_framework.exceptions import PermissionDenied
            from .beta import consume_budget
            if isinstance(request.auth, APIToken):
                raise PermissionDenied("Inicia sesión en el portal para configurar el 2FA administrativo.")
            consume_budget("platform-2fa-enrollment", str(request.user.pk), 15, 900)


class TwoFactorSetupView(TwoFactorEnrollmentView):
    """Endpoint to initiate 2FA setup and get QR code and secret.

    POST /api/v1/auth/2fa/setup/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        if not isinstance(request.data, dict):
            return error_response("Los datos de configuración 2FA no son válidos.")
        try:
            reset = bool(request.data.get("reset", False))
            result = AuthService.setup_2fa(request.user, reset=reset, password=request.data.get("password"))
            response = success_response(result)
            response["Cache-Control"] = "no-store"
            return response
        except ValueError as exc:
            return error_response(str(exc), status_code=status.HTTP_400_BAD_REQUEST)


class TwoFactorVerifyView(TwoFactorEnrollmentView):
    """Endpoint to verify provisional TOTP code and enable 2FA with backup codes.

    POST /api/v1/auth/2fa/verify/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        if not isinstance(request.data, dict):
            return error_response("Los datos de verificación 2FA no son válidos.")
        code = request.data.get("code")
        if not code:
            return error_response(
                "El código de verificación es requerido.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            result = AuthService.verify_and_enable_2fa(request.user, code, password=request.data.get("password"))
            response = success_response(result)
            response["Cache-Control"] = "no-store"
            return response
        except ValueError as exc:
            return error_response(str(exc), status_code=status.HTTP_400_BAD_REQUEST)


class TwoFactorDisableView(APIView):
    """Endpoint to disable 2FA after password confirmation.

    POST /api/v1/auth/2fa/disable/
    """

    permission_classes = (IsAuthenticated,)

    def post(self, request):
        password = request.data.get("password")
        if not password:
            return error_response(
                "La contraseña es requerida para confirmar la desactivación.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            result = AuthService.disable_2fa(request.user, password)
            return success_response(result)
        except ValueError as exc:
            return error_response(str(exc), status_code=status.HTTP_400_BAD_REQUEST)
