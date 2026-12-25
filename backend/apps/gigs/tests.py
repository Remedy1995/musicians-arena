from datetime import date, time
from unittest.mock import patch

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User, UserCapability
from apps.bookings.models import Booking
from apps.gigs.models import Gig, GigInterest, GigTalentCategory
from apps.messaging.models import Conversation, Message
from apps.profiles.models import ClientProfile, EventType, TalentCategory, TalentProfile, UserProfile


class GigInvitationFlowTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.organizer = User.objects.create_user(
            username="organizer_one",
            email="organizer@example.com",
            phone="233200000001",
            password="Password123",
        )
        self.talent = User.objects.create_user(
            username="talent_one",
            email="talent@example.com",
            phone="233200000002",
            password="Password123",
        )
        UserCapability.objects.create(user=self.organizer, capability=UserCapability.Capability.ORGANIZER)
        UserCapability.objects.create(user=self.talent, capability=UserCapability.Capability.TALENT)
        UserProfile.objects.create(user=self.organizer, display_name="Grace Chapel")
        UserProfile.objects.create(user=self.talent, display_name="Ama Keys")
        ClientProfile.objects.create(user=self.organizer, organization_name="Grace Chapel", location="Accra", description="A church community")
        category = TalentCategory.objects.create(name="Keyboardist", slug="keyboardist")
        self.event_type = EventType.objects.create(name="Worship Service", slug="worship-service")
        TalentProfile.objects.create(user=self.talent, primary_category=category)
        self.gig = Gig.objects.create(
            organizer=self.organizer,
            event_type=self.event_type,
            title="Sunday worship service",
            description="Lead keys for the morning service.",
            event_date=date(2026, 9, 6),
            start_time=time(8, 0),
            venue_address="Grace Chapel, Accra",
            city="Accra",
            region="Greater Accra",
            budget_min="500.00",
            budget_max="800.00",
        )
        GigTalentCategory.objects.create(gig=self.gig, category=category)

    def test_talent_gig_search_matches_title_event_type_category_and_location(self):
        self.client.force_authenticate(self.talent)

        for term in ["worship", "Worship Service", "Keyboardist", "Greater Accra"]:
            response = self.client.get("/api/v1/gigs/", {"search": term, "page": 1})

            self.assertEqual(response.status_code, 200)
            results = response.data["results"]
            self.assertEqual([str(item["id"]) for item in results], [str(self.gig.id)])

    def test_talent_can_filter_gigs_by_partial_city_and_demographic_ids(self):
        self.client.force_authenticate(self.talent)

        for params in [
            {"city": "acc"},
            {"region": "greater"},
            {"event_type": str(self.event_type.id)},
            {"required_category": str(self.gig.required_categories.get().category_id)},
        ]:
            response = self.client.get("/api/v1/gigs/", {**params, "page": 1})

            self.assertEqual(response.status_code, 200)
            self.assertEqual([str(item["id"]) for item in response.data["results"]], [str(self.gig.id)])

    def test_talent_can_see_organizer_contact_on_gig_detail(self):
        self.client.force_authenticate(self.talent)

        response = self.client.get(f"/api/v1/gigs/{self.gig.id}/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["organizer_contact"], {
            "email": "organizer@example.com",
            "phone": "233200000001",
        })

    @patch("apps.gigs.views.notify_gig_invitation_sent")
    def test_organizer_can_invite_talent_to_open_gig(self, notify_invitation):
        self.client.force_authenticate(self.organizer)

        response = self.client.post(
            f"/api/v1/gigs/{self.gig.id}/invitations/",
            {"talent_id": str(self.talent.id), "note": "Your keyboard experience looks like a strong fit."},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        interest = GigInterest.objects.get(gig=self.gig, talent=self.talent)
        self.assertEqual(interest.status, GigInterest.Status.INVITED)
        self.assertEqual(interest.initiated_by, GigInterest.InitiatedBy.ORGANIZER)
        self.assertEqual(response.data["interest"]["status"], GigInterest.Status.INVITED)
        self.assertIsNotNone(response.data["conversation"])
        self.assertEqual(
            Message.objects.get(conversation_id=response.data["conversation"]["id"], message_type=Message.MessageType.SYSTEM).body,
            f"Invitation sent for the opportunity gig: {self.gig.title}.",
        )
        notify_invitation.assert_called_once_with(interest=interest)

    @patch("apps.gigs.views.notify_gig_invitation_response")
    def test_invited_talent_can_accept_invitation(self, notify_response):
        interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.ORGANIZER,
            status=GigInterest.Status.INVITED,
            note="Please confirm your availability.",
        )
        self.client.force_authenticate(self.talent)

        response = self.client.patch(
            f"/api/v1/gigs/interests/{interest.id}/response/",
            {"status": GigInterest.Status.INVITE_ACCEPTED},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        interest.refresh_from_db()
        self.assertEqual(interest.status, GigInterest.Status.INVITE_ACCEPTED)
        self.assertEqual(response.data["interest"]["status"], GigInterest.Status.INVITE_ACCEPTED)
        notify_response.assert_called_once_with(interest=interest)

    def test_invitation_response_is_only_available_to_invited_talent(self):
        interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.TALENT,
            status=GigInterest.Status.INTERESTED,
        )
        self.client.force_authenticate(self.talent)

        response = self.client.patch(
            f"/api/v1/gigs/interests/{interest.id}/response/",
            {"status": GigInterest.Status.INVITE_ACCEPTED},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        interest.refresh_from_db()
        self.assertEqual(interest.status, GigInterest.Status.INTERESTED)

    @patch("apps.gigs.views.notify_gig_interest_status_changed")
    @patch("apps.gigs.views.notify_gig_invitation_response")
    def test_organizer_inviting_existing_interest_allows_talent_response(self, notify_response, notify_status):
        interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.TALENT,
            status=GigInterest.Status.INTERESTED,
        )
        self.client.force_authenticate(self.organizer)

        invite_response = self.client.patch(
            f"/api/v1/gigs/interests/{interest.id}/",
            {"status": GigInterest.Status.INVITED},
            format="json",
        )

        self.assertEqual(invite_response.status_code, 200)
        interest.refresh_from_db()
        self.assertEqual(interest.initiated_by, GigInterest.InitiatedBy.ORGANIZER)

        self.client.force_authenticate(self.talent)
        response = self.client.patch(
            f"/api/v1/gigs/interests/{interest.id}/response/",
            {"status": GigInterest.Status.INVITE_ACCEPTED},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        interest.refresh_from_db()
        self.assertEqual(interest.status, GigInterest.Status.INVITE_ACCEPTED)
        notify_status.assert_called_once_with(interest=interest)
        notify_response.assert_called_once_with(interest=interest)
        self.assertEqual(
            Message.objects.get(conversation__gig=self.gig, message_type=Message.MessageType.SYSTEM).body,
            f"Invitation sent for the opportunity gig: {self.gig.title}.",
        )

    @patch("apps.gigs.views.notify_gig_interest_converted_to_booking")
    def test_conversion_reuses_the_existing_gig_conversation(self, notify_conversion):
        self.client.force_authenticate(self.organizer)
        invite_response = self.client.post(
            f"/api/v1/gigs/{self.gig.id}/invitations/",
            {"talent_id": str(self.talent.id)},
            format="json",
        )
        conversation_id = invite_response.data["conversation"]["id"]
        interest = GigInterest.objects.get(gig=self.gig, talent=self.talent)

        self.client.force_authenticate(self.talent)
        accept_response = self.client.patch(
            f"/api/v1/gigs/interests/{interest.id}/response/",
            {"status": GigInterest.Status.INVITE_ACCEPTED},
            format="json",
        )
        self.assertEqual(accept_response.status_code, 200)
        self.client.force_authenticate(self.organizer)

        response = self.client.post(
            f"/api/v1/gigs/interests/{interest.id}/convert-to-booking/",
            {"quoted_amount": "500.00", "deposit_amount": "200.00", "balance_amount": "300.00"},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["conversation"]["id"], conversation_id)
        self.assertEqual(Conversation.objects.filter(gig=self.gig).count(), 1)
        self.assertIsNotNone(Conversation.objects.get(id=conversation_id).booking_id)
        notify_conversion.assert_called_once()

    def test_organizer_cannot_book_talent_until_invitation_is_accepted(self):
        interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.ORGANIZER,
            status=GigInterest.Status.INVITED,
        )
        self.client.force_authenticate(self.organizer)
        response = self.client.post(
            f"/api/v1/gigs/interests/{interest.id}/convert-to-booking/",
            {"quoted_amount": "500.00", "deposit_amount": "200.00", "balance_amount": "300.00"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("accept the invitation", str(response.data))

    def test_conversion_requires_a_complete_payment_split(self):
        interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.ORGANIZER,
            status=GigInterest.Status.INVITE_ACCEPTED,
        )
        self.client.force_authenticate(self.organizer)

        response = self.client.post(
            f"/api/v1/gigs/interests/{interest.id}/convert-to-booking/",
            {"quoted_amount": "500.00", "deposit_amount": "200.00"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("balance_amount", response.data)

    def test_conversion_rejects_a_mismatched_payment_split(self):
        interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.ORGANIZER,
            status=GigInterest.Status.INVITE_ACCEPTED,
        )
        self.client.force_authenticate(self.organizer)

        response = self.client.post(
            f"/api/v1/gigs/interests/{interest.id}/convert-to-booking/",
            {"quoted_amount": "500.00", "deposit_amount": "200.00", "balance_amount": "200.00"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("add up to the quoted amount", str(response.data))

    def test_organizer_cannot_book_interested_talent_without_invitation_acceptance(self):
        interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.TALENT,
            status=GigInterest.Status.INTERESTED,
        )
        self.client.force_authenticate(self.organizer)
        response = self.client.post(
            f"/api/v1/gigs/interests/{interest.id}/convert-to-booking/",
            {"quoted_amount": "500.00", "deposit_amount": "200.00", "balance_amount": "300.00"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("accept the invitation", str(response.data))

    def test_organizer_cannot_invite_or_promote_talent_after_booking_starts(self):
        Booking.objects.create(
            client=self.organizer,
            talent=self.talent,
            gig=self.gig,
            title=self.gig.title,
            event_date=self.gig.event_date,
            start_time=self.gig.start_time,
            venue_address=self.gig.venue_address,
            city=self.gig.city,
            region=self.gig.region,
            status=Booking.Status.IN_PROGRESS,
        )
        self.client.force_authenticate(self.organizer)

        invite_response = self.client.post(
            f"/api/v1/gigs/{self.gig.id}/invitations/",
            {"talent_id": str(self.talent.id)},
            format="json",
        )

        self.assertEqual(invite_response.status_code, 400)
        self.assertIn("already in a booking", str(invite_response.data))

        interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.TALENT,
            status=GigInterest.Status.INTERESTED,
        )
        promote_response = self.client.patch(
            f"/api/v1/gigs/interests/{interest.id}/",
            {"status": GigInterest.Status.INVITED},
            format="json",
        )

        self.assertEqual(promote_response.status_code, 400)
        self.assertIn("already in a booking", str(promote_response.data))
        interest.refresh_from_db()
        self.assertEqual(interest.status, GigInterest.Status.INTERESTED)

    def test_accepted_invitation_locks_gig_for_other_talent_and_invites(self):
        accepted_interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.ORGANIZER,
            status=GigInterest.Status.INVITE_ACCEPTED,
        )
        other_talent = User.objects.create_user(
            username="talent_two",
            email="talent-two@example.com",
            phone="233200000003",
            password="Password123",
        )
        UserCapability.objects.create(user=other_talent, capability=UserCapability.Capability.TALENT)
        UserProfile.objects.create(user=other_talent, display_name="Kojo Keys")
        TalentProfile.objects.create(user=other_talent, primary_category=self.talent.talent_profile.primary_category)

        self.client.force_authenticate(other_talent)
        list_response = self.client.get("/api/v1/gigs/")
        listed_gigs = list_response.data.get("results", list_response.data) if isinstance(list_response.data, dict) else list_response.data
        self.assertNotIn(str(self.gig.id), {str(item["id"]) for item in listed_gigs})
        hidden_detail_response = self.client.get(f"/api/v1/gigs/{self.gig.id}/")
        self.assertEqual(hidden_detail_response.status_code, 404)

        self.client.force_authenticate(self.talent)
        accepted_list_response = self.client.get("/api/v1/gigs/")
        accepted_list = accepted_list_response.data.get("results", accepted_list_response.data) if isinstance(accepted_list_response.data, dict) else accepted_list_response.data
        accepted_item = next(item for item in accepted_list if str(item["id"]) == str(self.gig.id))
        self.assertFalse(accepted_item["is_available"])
        self.assertEqual(accepted_item["my_interest_status"], GigInterest.Status.INVITE_ACCEPTED)
        self.assertEqual(self.client.get(f"/api/v1/gigs/{self.gig.id}/").status_code, 200)

        self.client.force_authenticate(other_talent)
        interest_response = self.client.post(
            f"/api/v1/gigs/{self.gig.id}/interests/",
            {"note": "I am interested."},
            format="json",
        )
        self.assertEqual(interest_response.status_code, 400)
        self.assertIn("accepted invitation", str(interest_response.data))

        self.client.force_authenticate(self.organizer)
        invite_response = self.client.post(
            f"/api/v1/gigs/{self.gig.id}/invitations/",
            {"talent_id": str(other_talent.id)},
            format="json",
        )
        self.assertEqual(invite_response.status_code, 400)
        self.assertIn("accepted invitation", str(invite_response.data))
        accepted_interest.refresh_from_db()
        self.assertEqual(accepted_interest.status, GigInterest.Status.INVITE_ACCEPTED)

    def test_organizer_can_cancel_an_unbooked_gig_without_deleting_history(self):
        self.client.force_authenticate(self.organizer)

        response = self.client.delete(f"/api/v1/gigs/{self.gig.id}/")

        self.assertEqual(response.status_code, 204)
        self.gig.refresh_from_db()
        self.assertEqual(self.gig.status, Gig.Status.CANCELLED)

    def test_organizer_cannot_cancel_a_gig_with_an_active_booking(self):
        self.client.force_authenticate(self.organizer)
        interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.ORGANIZER,
            status=GigInterest.Status.INVITED,
        )
        self.client.force_authenticate(self.talent)
        accept_response = self.client.patch(
            f"/api/v1/gigs/interests/{interest.id}/response/",
            {"status": GigInterest.Status.INVITE_ACCEPTED},
            format="json",
        )
        self.assertEqual(accept_response.status_code, 200)
        self.client.force_authenticate(self.organizer)
        self.client.post(
            f"/api/v1/gigs/interests/{interest.id}/convert-to-booking/",
            {"quoted_amount": "500.00", "deposit_amount": "200.00", "balance_amount": "300.00"},
            format="json",
        )

        response = self.client.delete(f"/api/v1/gigs/{self.gig.id}/")

        self.assertEqual(response.status_code, 400)
        self.gig.refresh_from_db()
        self.assertEqual(self.gig.status, Gig.Status.OPEN)

    @patch("apps.gigs.views.notify_gig_interest_converted_to_booking")
    def test_talent_cannot_respond_to_an_invitation_after_booking_started(self, notify_conversion):
        interest = GigInterest.objects.create(
            gig=self.gig,
            talent=self.talent,
            talent_profile=self.talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.ORGANIZER,
            status=GigInterest.Status.INVITED,
        )
        self.client.force_authenticate(self.talent)
        accept_response = self.client.patch(
            f"/api/v1/gigs/interests/{interest.id}/response/",
            {"status": GigInterest.Status.INVITE_ACCEPTED},
            format="json",
        )
        self.assertEqual(accept_response.status_code, 200)
        self.client.force_authenticate(self.organizer)
        conversion = self.client.post(
            f"/api/v1/gigs/interests/{interest.id}/convert-to-booking/",
            {"quoted_amount": "500.00", "deposit_amount": "200.00", "balance_amount": "300.00"},
            format="json",
        )
        self.assertEqual(conversion.status_code, 201)
        notify_conversion.assert_called_once()

        self.client.force_authenticate(self.talent)
        response = self.client.patch(
            f"/api/v1/gigs/interests/{interest.id}/response/",
            {"status": GigInterest.Status.INVITE_ACCEPTED},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("already been accepted", str(response.data))
