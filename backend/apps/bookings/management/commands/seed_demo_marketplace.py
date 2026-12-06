from datetime import timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.bookings.models import Booking, BookingOffer
from apps.gigs.models import Gig, GigInterest, GigTalentCategory
from apps.profiles.models import EventType, TalentCategory


class Command(BaseCommand):
    help = "Seed local demo gigs, applicant statuses, and booking states for UI testing."

    @transaction.atomic
    def handle(self, *args, **options):
        try:
            organizer = User.objects.get(username="demo_organizer_01")
            talent = User.objects.get(username="demo_talent_01")
        except User.DoesNotExist as exc:
            raise CommandError("Run seed_demo_users before seed_demo_marketplace.") from exc

        event_types = list(EventType.objects.order_by("name"))
        categories = list(TalentCategory.objects.order_by("name"))
        if not event_types or not categories:
            raise CommandError("Run seed_marketplace_reference_data before seed_demo_marketplace.")

        gigs = self._seed_gigs(organizer, event_types, categories)
        self._seed_interests(gigs[0], categories)
        bookings = self._seed_bookings(organizer, talent, event_types)

        self.stdout.write(self.style.SUCCESS("Seeded local marketplace test data."))
        self.stdout.write(f"Gigs: {len(gigs)} | Applicant states: 5 | Bookings: {len(bookings)}")
        self.stdout.write("Test users: demo_organizer_01 and demo_talent_01")

    def _seed_gigs(self, organizer, event_types, categories):
        today = timezone.localdate()
        gig_specs = [
            ("Sunday worship keyboardist", "Lead keys for a Sunday morning service.", 5, 8, 450, 750),
            ("Wedding reception band", "Support a lively wedding reception set.", 9, 17, 900, 1500),
            ("Acoustic vocalist for concert", "Perform a polished acoustic opening set.", 14, 19, 600, 1000),
        ]
        gigs = []
        for index, (title, description, day_offset, start_hour, budget_min, budget_max) in enumerate(gig_specs):
            gig, _ = Gig.objects.update_or_create(
                organizer=organizer,
                title=title,
                defaults={
                    "event_type": event_types[index % len(event_types)],
                    "description": description,
                    "status": Gig.Status.OPEN,
                    "visibility": Gig.Visibility.PUBLIC,
                    "event_date": today + timedelta(days=day_offset),
                    "start_time": f"{start_hour:02d}:00",
                    "end_time": f"{start_hour + 3:02d}:00",
                    "venue_name": "Musicians Arena Demo Hall",
                    "venue_address": "12 Independence Avenue",
                    "city": "Accra",
                    "region": "Greater Accra",
                    "budget_min": Decimal(str(budget_min)),
                    "budget_max": Decimal(str(budget_max)),
                    "currency_code": "GHS",
                    "is_urgent": index == 2,
                },
            )
            GigTalentCategory.objects.get_or_create(gig=gig, category=categories[index % len(categories)])
            GigTalentCategory.objects.get_or_create(gig=gig, category=categories[(index + 1) % len(categories)])
            gigs.append(gig)
        return gigs

    def _seed_interests(self, gig, categories):
        status_specs = [
            ("demo_talent_01", GigInterest.Status.INTERESTED, GigInterest.InitiatedBy.TALENT),
            ("demo_talent_02", GigInterest.Status.SHORTLISTED, GigInterest.InitiatedBy.TALENT),
            ("demo_talent_03", GigInterest.Status.INVITED, GigInterest.InitiatedBy.ORGANIZER),
            ("demo_talent_04", GigInterest.Status.INVITE_ACCEPTED, GigInterest.InitiatedBy.ORGANIZER),
            ("demo_talent_05", GigInterest.Status.DECLINED, GigInterest.InitiatedBy.ORGANIZER),
        ]
        for username, status, initiated_by in status_specs:
            user = User.objects.get(username=username)
            GigInterest.objects.update_or_create(
                gig=gig,
                talent=user,
                defaults={
                    "talent_profile": user.talent_profile,
                    "initiated_by": initiated_by,
                    "note": "Demo applicant record for filter testing.",
                    "proposed_amount": Decimal("650.00"),
                    "status": status,
                },
            )

    def _seed_bookings(self, organizer, talent, event_types):
        today = timezone.localdate()
        booking_specs = [
            ("Demo booking request", Booking.Status.PENDING, 4, 10, 200, 50, 150),
            ("Demo contract discussion", Booking.Status.COUNTERED, 6, 14, 350, 100, 250),
            ("Demo awaiting deposit", Booking.Status.AWAITING_DEPOSIT, 8, 18, 500, 200, 300),
            ("Demo confirmed booking", Booking.Status.CONFIRMED, 11, 16, 700, 250, 450),
            ("Demo completed booking", Booking.Status.COMPLETED, -2, 19, 800, 300, 500),
            ("Demo cancelled booking", Booking.Status.CANCELLED, -5, 12, 300, 100, 200),
        ]
        bookings = []
        for index, (title, status, day_offset, start_hour, quoted, deposit, balance) in enumerate(booking_specs):
            now = timezone.now()
            booking, _ = Booking.objects.update_or_create(
                client=organizer,
                talent=talent,
                title=title,
                defaults={
                    "event_type": event_types[index % len(event_types)],
                    "status": status,
                    "description": "Seeded booking record for testing the booking filters.",
                    "event_date": today + timedelta(days=day_offset),
                    "start_time": f"{start_hour:02d}:00",
                    "end_time": f"{start_hour + 2:02d}:00",
                    "venue_name": "Musicians Arena Demo Hall",
                    "venue_address": "12 Independence Avenue",
                    "city": "Accra",
                    "region": "Greater Accra",
                    "budget_min": Decimal(str(quoted - 50)),
                    "budget_max": Decimal(str(quoted + 100)),
                    "quoted_amount": Decimal(str(quoted)),
                    "deposit_amount": Decimal(str(deposit)),
                    "balance_amount": Decimal(str(balance)),
                    "currency_code": "GHS",
                    "accepted_at": now if status not in {Booking.Status.PENDING, Booking.Status.COUNTERED} else None,
                    "confirmed_at": now if status == Booking.Status.CONFIRMED else None,
                    "completed_at": now if status == Booking.Status.COMPLETED else None,
                    "cancelled_at": now if status == Booking.Status.CANCELLED else None,
                },
            )
            if status == Booking.Status.COUNTERED:
                BookingOffer.objects.update_or_create(
                    booking=booking,
                    proposed_by=talent,
                    defaults={
                        "amount": Decimal("375.00"),
                        "notes": "Demo counteroffer for filter and detail-screen testing.",
                        "status": BookingOffer.Status.PENDING,
                        "responded_at": None,
                    },
                )
            else:
                BookingOffer.objects.filter(booking=booking).delete()
            bookings.append(booking)
        return bookings
