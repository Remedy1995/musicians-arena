from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework.authtoken.models import Token

from apps.accounts.models import User, UserCapability
from apps.accounts.authentication import get_valid_token_for_user
from apps.accounts.serializers import RegisterSerializer
from apps.profiles.models import ClientProfile, TalentCategory, TalentProfile, TalentSkill


class RegistrationCapabilityTests(TestCase):
    def test_registration_can_create_both_capabilities_and_profiles(self):
        serializer = RegisterSerializer(
            data={
                "username": "multi_role_user",
                "email": "multi@example.com",
                "phone": "233200000099",
                "capabilities": ["talent", "organizer"],
                "password": "Password123",
                "display_name": "Multi Role User",
            }
        )

        self.assertTrue(serializer.is_valid(), serializer.errors)
        user = serializer.save()

        self.assertEqual(set(user.capability_values()), {"talent", "organizer"})
        self.assertTrue(TalentProfile.objects.filter(user=user).exists())
        self.assertTrue(ClientProfile.objects.filter(user=user).exists())
        self.assertEqual(UserCapability.objects.filter(user=user).count(), 2)

    def test_legacy_role_registration_still_maps_to_one_capability(self):
        serializer = RegisterSerializer(
            data={
                "username": "legacy_talent_user",
                "email": "legacy@example.com",
                "phone": "233200000098",
                "role": User.Role.TALENT,
                "password": "Password123",
                "display_name": "Legacy Talent User",
            }
        )

        self.assertTrue(serializer.is_valid(), serializer.errors)
        user = serializer.save()

        self.assertEqual(user.capability_values(), ["talent"])
        self.assertTrue(TalentProfile.objects.filter(user=user).exists())
        self.assertFalse(ClientProfile.objects.filter(user=user).exists())

    def test_registration_creates_a_neutral_account_without_a_profile(self):
        serializer = RegisterSerializer(
            data={
                "username": "neutral_user",
                "email": "neutral@example.com",
                "phone": "233200000097",
                "password": "Password123",
                "display_name": "Neutral User",
            }
        )

        self.assertTrue(serializer.is_valid(), serializer.errors)
        user = serializer.save()

        self.assertEqual(user.role, User.Role.ACCOUNT)
        self.assertEqual(user.capability_values(), [])
        self.assertFalse(TalentProfile.objects.filter(user=user).exists())
        self.assertFalse(ClientProfile.objects.filter(user=user).exists())


class ExpiringTokenTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="expiring_token_user",
            email="expiring-token@example.com",
            phone="233200000101",
            password="Password123",
        )
        self.token = get_valid_token_for_user(self.user)

    @override_settings(AUTH_TOKEN_TTL_SECONDS=60)
    def test_expired_token_is_rejected(self):
        self.token.created = timezone.now() - timedelta(seconds=61)
        self.token.save(update_fields=["created"])
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {self.token.key}")

        response = self.client.get("/api/v1/auth/me/")

        self.assertEqual(response.status_code, 401)
        self.assertIn("expired", response.data["detail"].lower())

    @override_settings(AUTH_TOKEN_TTL_SECONDS=60)
    def test_login_rotates_an_expired_token(self):
        self.token.created = timezone.now() - timedelta(seconds=61)
        self.token.save(update_fields=["created"])

        response = self.client.post(
            "/api/v1/auth/login/",
            {"username": self.user.username, "password": "Password123"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertNotEqual(response.data["token"], self.token.key)
        self.assertEqual(Token.objects.filter(user=self.user).count(), 1)

    @override_settings(AUTH_TOKEN_TTL_SECONDS=60)
    def test_login_returns_token_expiry(self):
        response = self.client.post(
            "/api/v1/auth/login/",
            {"username": self.user.username, "password": "Password123"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["token_expires_at"])


class CapabilityDueDiligenceTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="multi_workspace_user",
            email="workspace@example.com",
            phone="233200000100",
            password="Password123",
        )
        self.keyboardist = TalentCategory.objects.create(name="Keyboardist", slug="keyboardist")
        self.bassist = TalentCategory.objects.create(name="Bassist", slug="bassist")

    def test_organizer_setup_persists_organization_due_diligence(self):
        self.client.force_authenticate(self.user)

        response = self.client.post(
            "/api/v1/auth/capabilities/",
            {
                "capability": "organizer",
                "organization_name": "Grace Chapel",
                "organization_location": "East Legon, Accra",
                "organization_description": "A church that hosts worship services and community events.",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        profile = ClientProfile.objects.get(user=self.user)
        self.assertEqual(profile.organization_name, "Grace Chapel")
        self.assertEqual(profile.location, "East Legon, Accra")
        self.assertIn("community events", profile.description)

    def test_talent_setup_persists_display_name_and_all_categories(self):
        self.client.force_authenticate(self.user)

        response = self.client.post(
            "/api/v1/auth/capabilities/",
            {
                "capability": "talent",
                "display_name": "Ama Keys",
                "skill_category_ids": [str(self.keyboardist.id), str(self.bassist.id)],
                "years_of_experience": 6,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.user.refresh_from_db()
        self.assertEqual(self.user.profile.display_name, "Ama Keys")
        self.assertEqual(
            set(TalentSkill.objects.filter(talent_profile=self.user.talent_profile).values_list("category_id", flat=True)),
            {self.keyboardist.id, self.bassist.id},
        )
        self.assertEqual(self.user.talent_profile.years_of_experience, 6)


class DeleteAccountTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="deletable_user",
            email="deletable@example.com",
            phone="233200000102",
            password="Password123",
        )
        self.token = get_valid_token_for_user(self.user)

    def test_wrong_password_is_rejected_and_account_stays_active(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {self.token.key}")

        response = self.client.post("/api/v1/auth/me/delete/", {"password": "WrongPassword"}, format="json")

        self.assertEqual(response.status_code, 400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_active)

    def test_correct_password_deactivates_and_anonymizes_account(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {self.token.key}")

        response = self.client.post("/api/v1/auth/me/delete/", {"password": "Password123"}, format="json")

        self.assertEqual(response.status_code, 204)
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_active)
        self.assertEqual(self.user.email, None)
        self.assertEqual(self.user.phone, None)
        self.assertNotEqual(self.user.username, "deletable_user")
        self.assertFalse(Token.objects.filter(user=self.user).exists())

    def test_deleted_account_token_can_no_longer_authenticate(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {self.token.key}")
        self.client.post("/api/v1/auth/me/delete/", {"password": "Password123"}, format="json")

        response = self.client.get("/api/v1/auth/me/", HTTP_AUTHORIZATION=f"Token {self.token.key}")

        self.assertEqual(response.status_code, 401)
