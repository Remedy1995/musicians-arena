from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema_field
from django.utils import timezone
from rest_framework import serializers

from apps.accounts.models import User
from apps.gigs.models import Gig, GigInterest, GigTalentCategory
from apps.profiles.models import TalentCategory
from apps.bookings.models import Booking


class GigTalentCategorySerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="category.id", read_only=True)
    name = serializers.CharField(source="category.name", read_only=True)
    slug = serializers.CharField(source="category.slug", read_only=True)

    class Meta:
        model = GigTalentCategory
        fields = ["id", "name", "slug"]


class GigInterestSerializer(serializers.ModelSerializer):
    talent_id = serializers.UUIDField(source="talent.id", read_only=True)
    talent_username = serializers.CharField(source="talent.username", read_only=True)
    display_name = serializers.CharField(source="talent.profile.display_name", read_only=True)
    profile_image_url = serializers.SerializerMethodField()
    has_active_booking = serializers.SerializerMethodField()

    class Meta:
        model = GigInterest
        fields = [
            "id",
            "talent_id",
            "talent_username",
            "display_name",
            "profile_image_url",
            "note",
            "proposed_amount",
            "initiated_by",
            "status",
            "has_active_booking",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "talent_id",
            "talent_username",
            "display_name",
            "profile_image_url",
            "initiated_by",
            "status",
            "created_at",
            "updated_at",
        ]

    @extend_schema_field(OpenApiTypes.URI)
    def get_profile_image_url(self, obj):
        profile = getattr(obj.talent, "profile", None)
        if not profile:
            return None
        request = self.context.get("request")
        if profile.profile_image:
            url = profile.profile_image.url
            return request.build_absolute_uri(url) if request else url
        return profile.profile_image_url

    @extend_schema_field(OpenApiTypes.BOOL)
    def get_has_active_booking(self, obj):
        return obj.gig.bookings.filter(talent=obj.talent).exclude(
            status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]
        ).exists()


class GigListSerializer(serializers.ModelSerializer):
    organizer_id = serializers.UUIDField(source="organizer.id", read_only=True)
    organizer_name = serializers.CharField(source="organizer.profile.display_name", read_only=True)
    event_type_name = serializers.CharField(source="event_type.name", read_only=True)
    required_categories = GigTalentCategorySerializer(many=True, read_only=True)
    interests_count = serializers.IntegerField(read_only=True)
    my_interest_status = serializers.SerializerMethodField()
    my_interest_id = serializers.SerializerMethodField()
    is_available = serializers.SerializerMethodField()
    availability_label = serializers.SerializerMethodField()

    class Meta:
        model = Gig
        fields = [
            "id",
            "organizer_id",
            "organizer_name",
            "event_type",
            "event_type_name",
            "title",
            "description",
            "status",
            "visibility",
            "event_date",
            "start_time",
            "end_time",
            "city",
            "region",
            "budget_min",
            "budget_max",
            "currency_code",
            "is_urgent",
            "required_categories",
            "interests_count",
            "my_interest_status",
            "my_interest_id",
            "is_available",
            "availability_label",
            "created_at",
        ]
        read_only_fields = fields

    @extend_schema_field(OpenApiTypes.STR)
    def get_my_interest_status(self, obj):
        request = self.context.get("request")
        if not request or not request.user.is_authenticated or not request.user.has_capability("talent"):
            return None
        interest = obj.interests.filter(talent=request.user).only("status").first()
        return interest.status if interest else None

    @extend_schema_field(OpenApiTypes.UUID)
    def get_my_interest_id(self, obj):
        request = self.context.get("request")
        if not request or not request.user.is_authenticated or not request.user.has_capability("talent"):
            return None
        interest = obj.interests.filter(talent=request.user).only("id").first()
        return str(interest.id) if interest else None

    @extend_schema_field(OpenApiTypes.BOOL)
    def get_is_available(self, obj):
        if obj.status != Gig.Status.OPEN:
            return False
        return not self._has_active_booking(obj) and not self._has_accepted_invitation(obj)

    @extend_schema_field(OpenApiTypes.STR)
    def get_availability_label(self, obj):
        if self.get_is_available(obj):
            return "Open"
        if self._has_active_booking(obj):
            return "Booking in progress"
        if self._has_accepted_invitation(obj):
            return "Talent ready for booking"
        return obj.get_status_display()

    @staticmethod
    def _has_active_booking(obj):
        annotated = getattr(obj, "has_active_booking", None)
        if annotated is not None:
            return annotated
        return obj.bookings.exclude(status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]).exists()

    @staticmethod
    def _has_accepted_invitation(obj):
        annotated = getattr(obj, "has_accepted_invitation", None)
        if annotated is not None:
            return annotated
        return obj.interests.filter(status=GigInterest.Status.INVITE_ACCEPTED).exists()


class GigDetailSerializer(GigListSerializer):
    organizer_contact = serializers.SerializerMethodField()
    venue_name = serializers.CharField()
    venue_address = serializers.CharField()
    interests = serializers.SerializerMethodField()

    class Meta(GigListSerializer.Meta):
        fields = GigListSerializer.Meta.fields + [
            "venue_name",
            "venue_address",
            "organizer_contact",
            "interests",
        ]

    @extend_schema_field(OpenApiTypes.OBJECT)
    def get_organizer_contact(self, obj):
        request = self.context.get("request")
        viewer = getattr(request, "user", None)
        if not viewer or not viewer.is_authenticated or viewer.id == obj.organizer_id or not viewer.has_capability("talent"):
            return None
        return {
            "email": obj.organizer.email or "",
            "phone": obj.organizer.phone or "",
        }

    @extend_schema_field(OpenApiTypes.OBJECT)
    def get_interests(self, obj):
        request = self.context.get("request")
        if request and request.user.id == obj.organizer_id:
            return GigInterestSerializer(
                obj.interests.select_related("talent", "talent__profile").all(),
                many=True,
                context=self.context,
            ).data
        return []


class GigCreateUpdateSerializer(serializers.ModelSerializer):
    required_category_ids = serializers.PrimaryKeyRelatedField(
        queryset=TalentCategory.objects.all(),
        many=True,
        write_only=True,
    )

    class Meta:
        model = Gig
        fields = [
            "event_type",
            "title",
            "description",
            "visibility",
            "event_date",
            "start_time",
            "end_time",
            "venue_name",
            "venue_address",
            "city",
            "region",
            "budget_min",
            "budget_max",
            "currency_code",
            "is_urgent",
            "required_category_ids",
        ]

    def validate(self, attrs):
        start_time = attrs.get("start_time", getattr(self.instance, "start_time", None))
        end_time = attrs.get("end_time", getattr(self.instance, "end_time", None))
        budget_min = attrs.get("budget_min", getattr(self.instance, "budget_min", None))
        budget_max = attrs.get("budget_max", getattr(self.instance, "budget_max", None))
        event_date = attrs.get("event_date", getattr(self.instance, "event_date", None))

        if end_time and start_time and end_time <= start_time:
            raise serializers.ValidationError({"end_time": "End time must be after start time."})
        if budget_min is not None and budget_max is not None and budget_min > budget_max:
            raise serializers.ValidationError("Minimum budget cannot be greater than maximum budget.")
        if event_date and event_date < timezone.localdate():
            raise serializers.ValidationError({"event_date": "Event date cannot be in the past."})
        return attrs

    def create(self, validated_data):
        categories = validated_data.pop("required_category_ids", [])
        gig = Gig.objects.create(organizer=self.context["request"].user, **validated_data)
        GigTalentCategory.objects.bulk_create(
            [GigTalentCategory(gig=gig, category=category) for category in categories]
        )
        return gig

    def update(self, instance, validated_data):
        categories = validated_data.pop("required_category_ids", None)
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()

        if categories is not None:
            instance.required_categories.exclude(category__in=categories).delete()
            existing_ids = set(instance.required_categories.values_list("category_id", flat=True))
            for category in categories:
                if category.id not in existing_ids:
                    GigTalentCategory.objects.create(gig=instance, category=category)
        return instance


class GigInterestCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = GigInterest
        fields = ["note", "proposed_amount"]

    def create(self, validated_data):
        request = self.context["request"]
        gig = self.context["gig"]
        return GigInterest.objects.create(
            gig=gig,
            talent=request.user,
            talent_profile=request.user.talent_profile,
            initiated_by=GigInterest.InitiatedBy.TALENT,
            **validated_data,
        )


class GigInvitationCreateSerializer(serializers.Serializer):
    talent_id = serializers.UUIDField()
    note = serializers.CharField(required=False, allow_blank=True)

    def validate_talent_id(self, value):
        try:
            talent = User.objects.select_related("talent_profile").get(id=value)
        except User.DoesNotExist:
            raise serializers.ValidationError("This talent account could not be found.")
        if not talent.has_capability("talent") or not hasattr(talent, "talent_profile"):
            raise serializers.ValidationError("The selected account does not have an active talent profile.")
        if talent.id == self.context["request"].user.id:
            raise serializers.ValidationError("You cannot invite your own account.")
        return talent

    def validate(self, attrs):
        gig = self.context["gig"]
        if gig.interests.filter(status=GigInterest.Status.INVITE_ACCEPTED).exists():
            raise serializers.ValidationError(
                "This opportunity already has an accepted invitation and cannot accept another invitation."
            )
        existing = GigInterest.objects.filter(gig=gig, talent=attrs["talent_id"]).first()
        if existing and existing.status in {
            GigInterest.Status.INVITED,
            GigInterest.Status.INVITE_ACCEPTED,
        }:
            raise serializers.ValidationError("This talent already has an active invitation for this gig.")
        attrs["existing_interest"] = existing
        return attrs

    def create(self, validated_data):
        talent = validated_data.pop("talent_id")
        existing = validated_data.pop("existing_interest", None)
        gig = self.context["gig"]
        interest = existing or GigInterest(
            gig=gig,
            talent=talent,
            talent_profile=talent.talent_profile,
            initiated_by=GigInterest.InitiatedBy.ORGANIZER,
        )
        interest.initiated_by = GigInterest.InitiatedBy.ORGANIZER
        interest.status = GigInterest.Status.INVITED
        interest.note = validated_data.get("note", "")
        interest.save()
        return interest


class GigInvitationResponseSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=[GigInterest.Status.INVITE_ACCEPTED, GigInterest.Status.DECLINED])


class GigInterestStatusSerializer(serializers.ModelSerializer):
    class Meta:
        model = GigInterest
        fields = ["status"]

    def validate_status(self, value):
        if value not in {
            GigInterest.Status.SHORTLISTED,
            GigInterest.Status.INVITED,
            GigInterest.Status.DECLINED,
        }:
            raise serializers.ValidationError("Invalid organizer action for gig interest.")
        return value

    def validate(self, attrs):
        current = self.instance.status if self.instance else None
        target = attrs.get("status")
        allowed = {
            GigInterest.Status.INTERESTED: {GigInterest.Status.SHORTLISTED, GigInterest.Status.INVITED, GigInterest.Status.DECLINED},
            GigInterest.Status.SHORTLISTED: {GigInterest.Status.INVITED, GigInterest.Status.DECLINED},
        }
        if current is not None and target not in allowed.get(current, set()):
            raise serializers.ValidationError(
                f"This applicant is already {current.replace('_', ' ')}. Refresh the list before trying another action."
            )
        return attrs


class GigInterestConversionSerializer(serializers.Serializer):
    quoted_amount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False)
    deposit_amount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False)
    balance_amount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False)
    notes = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        interest = self.context["interest"]
        if interest.status == GigInterest.Status.DECLINED:
            raise serializers.ValidationError("Declined interests cannot be converted into bookings.")
        if interest.status != GigInterest.Status.INVITE_ACCEPTED:
            raise serializers.ValidationError(
                "The talent must accept the invitation before you can create a booking offer."
            )
        if GigInterest.objects.filter(
            gig=interest.gig,
            status=GigInterest.Status.INVITE_ACCEPTED,
        ).exclude(pk=interest.pk).exists():
            raise serializers.ValidationError("This opportunity already has an accepted invitation.")
        existing_booking = interest.gig.bookings.filter(talent=interest.talent).exclude(
            status__in=[Booking.Status.CANCELLED, Booking.Status.REFUNDED]
        ).first()
        if existing_booking:
            raise serializers.ValidationError("This talent already has a booking for this gig.")

        quoted_amount = attrs.get("quoted_amount") or interest.proposed_amount
        deposit_amount = attrs.get("deposit_amount")
        balance_amount = attrs.get("balance_amount")

        missing = {}
        if quoted_amount is None:
            missing["quoted_amount"] = "Enter the total amount for this booking offer."
        if deposit_amount is None:
            missing["deposit_amount"] = "Enter the deposit amount for this booking offer."
        if balance_amount is None:
            missing["balance_amount"] = "Enter the balance amount for this booking offer."
        if missing:
            raise serializers.ValidationError(missing)

        if quoted_amount is not None and quoted_amount <= 0:
            raise serializers.ValidationError({"quoted_amount": "Quoted amount must be greater than zero."})
        if deposit_amount is not None and deposit_amount < 0:
            raise serializers.ValidationError({"deposit_amount": "Deposit amount cannot be negative."})
        if balance_amount is not None and balance_amount < 0:
            raise serializers.ValidationError({"balance_amount": "Balance amount cannot be negative."})
        if quoted_amount is not None and deposit_amount is not None and balance_amount is not None:
            if deposit_amount + balance_amount != quoted_amount:
                raise serializers.ValidationError("Deposit and balance amounts must add up to the quoted amount.")
        attrs["quoted_amount"] = quoted_amount
        return attrs

    def create(self, validated_data):
        interest = self.context["interest"]
        request_user = self.context["request"].user
        gig = interest.gig
        return Booking.objects.create(
            client=request_user,
            talent=interest.talent,
            gig=gig,
            event_type=gig.event_type,
            title=gig.title,
            description=validated_data.get("notes") or gig.description,
            event_date=gig.event_date,
            start_time=gig.start_time,
            end_time=gig.end_time,
            venue_name=gig.venue_name,
            venue_address=gig.venue_address,
            city=gig.city,
            region=gig.region,
            budget_min=gig.budget_min,
            budget_max=gig.budget_max,
            quoted_amount=validated_data.get("quoted_amount") or interest.proposed_amount,
            deposit_amount=validated_data.get("deposit_amount"),
            balance_amount=validated_data.get("balance_amount"),
            currency_code=gig.currency_code,
            status=Booking.Status.PENDING,
        )
