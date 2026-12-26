import re

from django.contrib.auth import authenticate
from rest_framework import serializers

from apps.accounts.models import User, UserCapability
from apps.accounts.authentication import get_token_expires_at, get_valid_token_for_user
from apps.profiles.models import ClientProfile, TalentCategory, TalentProfile, TalentSkill, UserProfile


class UserSummarySerializer(serializers.ModelSerializer):
    capabilities = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "email", "phone", "role", "status", "capabilities"]

    def get_capabilities(self, obj):
        return obj.capability_values()


class RegisterSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(required=True)
    password = serializers.CharField(write_only=True, min_length=8)
    display_name = serializers.CharField(write_only=True)
    capabilities = serializers.ListField(
        child=serializers.ChoiceField(choices=UserCapability.Capability.values),
        required=False,
        allow_empty=True,
    )

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "email",
            "phone",
            "role",
            "capabilities",
            "password",
            "display_name",
        ]
        read_only_fields = ["id"]
        extra_kwargs = {
            "role": {"required": False},
            "phone": {"required": True, "allow_blank": False, "allow_null": False},
        }

    def validate_phone(self, value):
        if not re.fullmatch(r"\+?[0-9]+", value):
            raise serializers.ValidationError("Enter a valid phone number.")
        return value

    def validate(self, attrs):
        requested = attrs.get("capabilities")
        legacy_role = attrs.get("role")
        if not requested:
            requested = []
            if legacy_role == User.Role.TALENT:
                requested = [UserCapability.Capability.TALENT]
            elif legacy_role == User.Role.CLIENT:
                requested = [UserCapability.Capability.ORGANIZER]
        attrs["capabilities"] = list(dict.fromkeys(requested))
        return attrs

    def create(self, validated_data):
        display_name = validated_data.pop("display_name")
        password = validated_data.pop("password")
        capabilities = validated_data.pop("capabilities", [])
        validated_data["role"] = (
            User.Role.TALENT
            if capabilities and capabilities[0] == UserCapability.Capability.TALENT
            else User.Role.CLIENT
            if capabilities
            else User.Role.ACCOUNT
        )

        user = User(**validated_data)
        user.status = User.Status.PENDING_VERIFICATION
        user.set_password(password)
        user.save()

        UserCapability.objects.bulk_create(
            [UserCapability(user=user, capability=capability) for capability in capabilities]
        )

        UserProfile.objects.create(
            user=user,
            display_name=display_name,
        )

        if UserCapability.Capability.TALENT in capabilities:
            TalentProfile.objects.create(user=user)
        if UserCapability.Capability.ORGANIZER in capabilities:
            ClientProfile.objects.create(user=user)

        get_valid_token_for_user(user)
        return user


class LoginSerializer(serializers.Serializer):
    identifier = serializers.CharField(required=False, allow_blank=False)
    username = serializers.CharField(required=False, allow_blank=False, write_only=True)
    password = serializers.CharField(write_only=True)

    def validate(self, attrs):
        identifier = attrs.get("identifier") or attrs.get("username")
        if not identifier:
            raise serializers.ValidationError("Username or email is required.")
        user = authenticate(username=identifier, password=attrs["password"])
        if not user and "@" in identifier:
            account = User.objects.filter(email__iexact=identifier).first()
            if account:
                user = authenticate(username=account.username, password=attrs["password"])
        if not user:
            raise serializers.ValidationError("Invalid username or password.")
        if user.status == User.Status.PENDING_VERIFICATION and not user.email_verified_at:
            raise serializers.ValidationError({"verification_required": "Verify your email before signing in."})
        attrs["user"] = user
        return attrs


class EmailVerificationRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PendingRegistrationRetrySerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=20, allow_blank=False, allow_null=False)
    password = serializers.CharField(write_only=True)
    display_name = serializers.CharField(max_length=150)

    def validate_phone(self, value):
        if not re.fullmatch(r"\+?[0-9]+", value):
            raise serializers.ValidationError("Enter a valid phone number.")
        return value


class EmailVerificationConfirmSerializer(serializers.Serializer):
    email = serializers.EmailField()
    code = serializers.RegexField(r"^\d{6}$", error_messages={"invalid": "Enter the six-digit code from your email."})


class PasswordResetConfirmSerializer(EmailVerificationConfirmSerializer):
    new_password = serializers.CharField(write_only=True, min_length=8)

    def validate_new_password(self, value):
        from django.contrib.auth.password_validation import validate_password

        validate_password(value)
        return value


class AddCapabilitySerializer(serializers.Serializer):
    capability = serializers.ChoiceField(choices=UserCapability.Capability.values)
    display_name = serializers.CharField(required=False, allow_blank=False, max_length=150)
    organization_name = serializers.CharField(required=False, allow_blank=False, max_length=255)
    organization_location = serializers.CharField(required=False, allow_blank=False, max_length=255)
    organization_description = serializers.CharField(required=False, allow_blank=False)
    skill_category_ids = serializers.PrimaryKeyRelatedField(
        queryset=TalentCategory.objects.all(),
        many=True,
        required=False,
    )
    years_of_experience = serializers.IntegerField(required=False, min_value=0, default=0)

    def validate_capability(self, value):
        if UserCapability.objects.filter(user=self.context["request"].user, capability=value).exists():
            raise serializers.ValidationError("This capability is already enabled on your account.")
        return value

    def validate(self, attrs):
        capability = attrs["capability"]
        if capability == UserCapability.Capability.ORGANIZER:
            required_fields = {
                "organization_name": "Organization name is required.",
                "organization_location": "Organization location is required.",
                "organization_description": "Organization description is required.",
            }
        else:
            required_fields = {
                "display_name": "Display name is required.",
                "skill_category_ids": "Select at least one talent category.",
            }

        errors = {}
        for field, message in required_fields.items():
            value = attrs.get(field)
            if not value:
                errors[field] = message
        if errors:
            raise serializers.ValidationError(errors)
        return attrs


class DeleteAccountSerializer(serializers.Serializer):
    password = serializers.CharField(write_only=True)

    def validate_password(self, value):
        user = self.context["request"].user
        if not user.check_password(value):
            raise serializers.ValidationError("Your password is incorrect.")
        return value


class AuthResponseSerializer(serializers.Serializer):
    token = serializers.CharField()
    token_expires_at = serializers.DateTimeField()
    user = UserSummarySerializer()

    @staticmethod
    def from_user(user):
        token = get_valid_token_for_user(user)
        return {
            "token": token.key,
            "token_expires_at": get_token_expires_at(token),
            "user": UserSummarySerializer(user).data,
        }
