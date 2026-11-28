from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import transaction
from django.db.models import Avg, Count
from rest_framework import serializers

from apps.bookings.models import Booking
from apps.profiles.models import ClientProfile, TalentProfile
from apps.reviews.models import Review


class ReviewSerializer(serializers.ModelSerializer):
    reviewer_id = serializers.UUIDField(source="reviewer.id", read_only=True)
    reviewer_username = serializers.CharField(source="reviewer.username", read_only=True)
    reviewee_id = serializers.UUIDField(source="reviewee.id", read_only=True)

    class Meta:
        model = Review
        fields = [
            "id",
            "booking",
            "reviewer_id",
            "reviewer_username",
            "reviewee_id",
            "rating",
            "comment",
            "created_at",
        ]
        read_only_fields = fields


class ReviewCreateSerializer(serializers.ModelSerializer):
    rating = serializers.IntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])

    class Meta:
        model = Review
        fields = ["rating", "comment"]

    def validate(self, attrs):
        booking = self.context["booking"]
        user = self.context["request"].user

        if booking.status != Booking.Status.COMPLETED:
            raise serializers.ValidationError("You can only leave a review after this booking is marked completed.")

        if user.id not in {booking.client_id, booking.talent_id}:
            raise serializers.ValidationError("You are not a participant on this booking.")

        if Review.objects.filter(booking=booking, reviewer=user).exists():
            raise serializers.ValidationError("You already left a review for this booking.")

        return attrs

    @transaction.atomic
    def create(self, validated_data):
        booking = self.context["booking"]
        user = self.context["request"].user
        reviewee = booking.talent if user.id == booking.client_id else booking.client

        review = Review.objects.create(
            booking=booking,
            reviewer=user,
            reviewee=reviewee,
            **validated_data,
        )

        aggregate = Review.objects.filter(reviewee_id=reviewee.id).aggregate(
            average=Avg("rating"), count=Count("id")
        )
        talent_profile = TalentProfile.objects.filter(user_id=reviewee.id).first()
        if talent_profile:
            talent_profile.average_rating = round(aggregate["average"] or 0, 2)
            talent_profile.review_count = aggregate["count"] or 0
            talent_profile.save(update_fields=["average_rating", "review_count", "updated_at"])
        client_profile = ClientProfile.objects.filter(user_id=reviewee.id).first()
        if client_profile:
            client_profile.average_rating = round(aggregate["average"] or 0, 2)
            client_profile.review_count = aggregate["count"] or 0
            client_profile.save(update_fields=["average_rating", "review_count", "updated_at"])

        return review
