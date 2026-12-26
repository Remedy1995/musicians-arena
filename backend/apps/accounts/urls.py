from django.urls import path

from apps.accounts.views import (
    AddCapabilityView,
    ConfirmEmailVerificationView,
    ConfirmPasswordResetView,
    DeleteAccountView,
    LoginView,
    MeView,
    RegisterView,
    RequestPasswordResetView,
    SendEmailVerificationView,
)


urlpatterns = [
    path("register/", RegisterView.as_view(), name="register"),
    path("login/", LoginView.as_view(), name="login"),
    path("email-verification/send/", SendEmailVerificationView.as_view(), name="send-email-verification"),
    path("email-verification/confirm/", ConfirmEmailVerificationView.as_view(), name="confirm-email-verification"),
    path("password-reset/request/", RequestPasswordResetView.as_view(), name="request-password-reset"),
    path("password-reset/confirm/", ConfirmPasswordResetView.as_view(), name="confirm-password-reset"),
    path("me/", MeView.as_view(), name="me"),
    path("me/delete/", DeleteAccountView.as_view(), name="delete-account"),
    path("capabilities/", AddCapabilityView.as_view(), name="add-capability"),
]
