from rest_framework import serializers

from .models import User, APIToken


class UserSerializer(serializers.ModelSerializer):
    """Serializer for User model."""

    effective_permissions = serializers.SerializerMethodField()

    def get_effective_permissions(self, obj):
        from common.authorization import effective_permissions
        return effective_permissions(obj)

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "first_name",
            "last_name",
            "phone_number",
            "timezone",
            "theme_preference",
            "notification_preferences",
            "is_active",
            "is_staff",
            "is_superuser",
            "authorization_mode",
            "effective_permissions",
            "last_login",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "is_superuser", "authorization_mode", "last_login", "created_at", "updated_at")


class LoginSerializer(serializers.Serializer):
    """Serializer for login request."""

    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)


class RefreshTokenSerializer(serializers.Serializer):
    """Serializer for token refresh request."""

    refresh_token = serializers.CharField(write_only=True)


class LogoutSerializer(serializers.Serializer):
    """Serializer for logout request."""

    refresh_token = serializers.CharField(write_only=True)


class ChangePasswordSerializer(serializers.Serializer):
    """Serializer for password change request."""

    old_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)


class RegisterSerializer(serializers.Serializer):
    """Serializer for user registration request."""

    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    first_name = serializers.CharField(max_length=150, required=False, default="")
    last_name = serializers.CharField(max_length=150, required=False, default="")
    organization_name = serializers.CharField(max_length=255, required=False, default="")
    invitation_token = serializers.CharField(write_only=True, max_length=128, required=False, default="")
    turnstile_token = serializers.CharField(write_only=True, max_length=2048, required=False, default="")


class UserUpdateSerializer(serializers.Serializer):
    """Serializer for updating user profile."""

    first_name = serializers.CharField(max_length=150, required=False)
    last_name = serializers.CharField(max_length=150, required=False)
    email = serializers.EmailField(required=False)
    phone_number = serializers.CharField(max_length=50, required=False, allow_blank=True)
    timezone = serializers.CharField(max_length=50, required=False, allow_blank=True)
    theme_preference = serializers.ChoiceField(
        choices=User.ThemePreference.choices,
        required=False,
    )
    notification_preferences = serializers.DictField(required=False)

    def validate_email(self, value):
        raise serializers.ValidationError("Cambia tu correo desde el flujo de confirmación de correo.")




class APITokenSerializer(serializers.ModelSerializer):
    """Serializer for APIToken model."""

    is_expired = serializers.BooleanField(read_only=True)

    class Meta:
        model = APIToken
        fields = ("id", "name", "token_prefix", "scope", "expires_at", "is_expired", "created_at", "last_used_at")
        read_only_fields = fields


class APITokenCreateSerializer(serializers.Serializer):
    """Serializer for APIToken creation."""

    name = serializers.CharField(max_length=255)
    scope = serializers.ChoiceField(choices=["read", "full"], default="full", required=False)
    expires_in_days = serializers.IntegerField(required=False, allow_null=True)
