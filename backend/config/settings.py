from pathlib import Path

from decouple import Csv, config


BASE_DIR = Path(__file__).resolve().parent.parent


ENVIRONMENT = config("DJANGO_ENV", default="development")
IS_PRODUCTION = ENVIRONMENT == "production"
SECRET_KEY = config("DJANGO_SECRET_KEY", default="django-insecure-change-me")
DEBUG = config("DJANGO_DEBUG", default=(not IS_PRODUCTION), cast=bool)
ALLOWED_HOSTS = config("DJANGO_ALLOWED_HOSTS", default="127.0.0.1,localhost,10.0.2.2", cast=Csv())
CSRF_TRUSTED_ORIGINS = config("DJANGO_CSRF_TRUSTED_ORIGINS", default="", cast=Csv())
CORS_ALLOWED_ORIGINS = config(
    "DJANGO_CORS_ALLOWED_ORIGINS",
    default="http://localhost:8081,http://127.0.0.1:8081,http://localhost:19006,http://127.0.0.1:19006",
    cast=Csv(),
)
CORS_ALLOW_CREDENTIALS = config("DJANGO_CORS_ALLOW_CREDENTIALS", default=True, cast=bool)
CORS_ALLOW_ALL_ORIGINS = config("DJANGO_CORS_ALLOW_ALL_ORIGINS", default=(not IS_PRODUCTION), cast=bool)


DJANGO_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
]

THIRD_PARTY_APPS = [
    "corsheaders",
    "rest_framework",
    "rest_framework.authtoken",
    "django_filters",
    "channels",
    "drf_spectacular",
]

LOCAL_APPS = [
    "apps.common",
    "apps.accounts",
    "apps.profiles",
    "apps.bookings",
    "apps.gigs",
    "apps.payments",
    "apps.messaging",
    "apps.notifications",
    "apps.reviews",
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS


MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"


DEFAULT_DB_ENGINE = "django.db.backends.sqlite3" if ENVIRONMENT == "development" else "django.db.backends.postgresql"
DB_ENGINE = config("DB_ENGINE", default=DEFAULT_DB_ENGINE)
DB_NAME = config("DB_NAME", default="musicians_arena")
DB_USER = config("DB_USER", default="musicians_arena")
DB_PASSWORD = config("DB_PASSWORD", default="musicians_arena")
DB_HOST = config("DB_HOST", default="127.0.0.1")
DB_PORT = config("DB_PORT", default="5432")
DB_CONN_MAX_AGE = config("DB_CONN_MAX_AGE", default=60, cast=int)

if DB_ENGINE == "django.db.backends.sqlite3":
    DATABASES = {
        "default": {
            "ENGINE": DB_ENGINE,
            "NAME": config("DB_NAME", default=str(BASE_DIR / "db.sqlite3")),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": DB_ENGINE,
            "NAME": DB_NAME,
            "USER": DB_USER,
            "PASSWORD": DB_PASSWORD,
            "HOST": DB_HOST,
            "PORT": DB_PORT,
            "CONN_MAX_AGE": DB_CONN_MAX_AGE,
        }
    }


AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]


LANGUAGE_CODE = "en-us"
TIME_ZONE = config("DJANGO_TIME_ZONE", default="Africa/Accra")
USE_I18N = True
USE_TZ = True


STATIC_URL = config("DJANGO_STATIC_URL", default="/static/")
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = config("DJANGO_MEDIA_URL", default="/media/")
MEDIA_ROOT = BASE_DIR / "media"
MEDIA_FILE_STORAGE_BACKEND = config(
    "MEDIA_FILE_STORAGE_BACKEND",
    default="django.core.files.storage.FileSystemStorage",
)
MEDIA_MAX_IMAGE_BYTES = config("MEDIA_MAX_IMAGE_BYTES", default=10 * 1024 * 1024, cast=int)
MEDIA_MAX_AUDIO_BYTES = config("MEDIA_MAX_AUDIO_BYTES", default=30 * 1024 * 1024, cast=int)
MEDIA_MAX_VIDEO_BYTES = config("MEDIA_MAX_VIDEO_BYTES", default=150 * 1024 * 1024, cast=int)
FILE_UPLOAD_MAX_MEMORY_SIZE = config("DJANGO_FILE_UPLOAD_MAX_MEMORY_SIZE", default=10 * 1024 * 1024, cast=int)
DATA_UPLOAD_MAX_MEMORY_SIZE = config("DJANGO_DATA_UPLOAD_MAX_MEMORY_SIZE", default=20 * 1024 * 1024, cast=int)

AWS_STORAGE_BUCKET_NAME = config("AWS_STORAGE_BUCKET_NAME", default="")
AWS_ACCESS_KEY_ID = config("AWS_ACCESS_KEY_ID", default="")
AWS_SECRET_ACCESS_KEY = config("AWS_SECRET_ACCESS_KEY", default="")
AWS_SESSION_TOKEN = config("AWS_SESSION_TOKEN", default="")
AWS_S3_REGION_NAME = config("AWS_S3_REGION_NAME", default="")
AWS_S3_ENDPOINT_URL = config("AWS_S3_ENDPOINT_URL", default="")
AWS_S3_SIGNATURE_VERSION = config("AWS_S3_SIGNATURE_VERSION", default="")
AWS_S3_ADDRESSING_STYLE = config("AWS_S3_ADDRESSING_STYLE", default="")
AWS_S3_CUSTOM_DOMAIN = config("AWS_S3_CUSTOM_DOMAIN", default="")
AWS_QUERYSTRING_AUTH = config("AWS_QUERYSTRING_AUTH", default=False, cast=bool)
AWS_DEFAULT_ACL = config("AWS_DEFAULT_ACL", default="")
AWS_S3_FILE_OVERWRITE = config("AWS_S3_FILE_OVERWRITE", default=False, cast=bool)
AWS_LOCATION = config("AWS_LOCATION", default="")

default_storage_config = {
    "BACKEND": MEDIA_FILE_STORAGE_BACKEND,
}
if MEDIA_FILE_STORAGE_BACKEND == "storages.backends.s3.S3Storage":
    default_storage_options = {
        "bucket_name": AWS_STORAGE_BUCKET_NAME,
        "access_key": AWS_ACCESS_KEY_ID,
        "secret_key": AWS_SECRET_ACCESS_KEY,
        "security_token": AWS_SESSION_TOKEN,
        "region_name": AWS_S3_REGION_NAME,
        "endpoint_url": AWS_S3_ENDPOINT_URL,
        "signature_version": AWS_S3_SIGNATURE_VERSION,
        "addressing_style": AWS_S3_ADDRESSING_STYLE,
        "custom_domain": AWS_S3_CUSTOM_DOMAIN,
        "querystring_auth": AWS_QUERYSTRING_AUTH,
        "file_overwrite": AWS_S3_FILE_OVERWRITE,
        "location": AWS_LOCATION,
    }
    if AWS_DEFAULT_ACL:
        default_storage_options["default_acl"] = AWS_DEFAULT_ACL
    default_storage_config["OPTIONS"] = {
        key: value
        for key, value in default_storage_options.items()
        if value not in {"", None}
    }

STORAGES = {
    "default": default_storage_config,
    "staticfiles": {
        "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage",
    },
}


DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"


REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "apps.accounts.authentication.ExpiringTokenAuthentication",
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticatedOrReadOnly",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "auth_register": config("DJANGO_AUTH_REGISTER_THROTTLE_RATE", default="10/hour"),
        "auth_login": config("DJANGO_AUTH_LOGIN_THROTTLE_RATE", default="20/hour"),
        "auth_verification": config("DJANGO_AUTH_VERIFICATION_THROTTLE_RATE", default="10/hour"),
        "auth_password_reset": config("DJANGO_AUTH_PASSWORD_RESET_THROTTLE_RATE", default="10/hour"),
        "profile_write": config("DJANGO_PROFILE_WRITE_THROTTLE_RATE", default="30/hour"),
        "media_upload": config("DJANGO_MEDIA_UPLOAD_THROTTLE_RATE", default="30/hour"),
        "gig_write": config("DJANGO_GIG_WRITE_THROTTLE_RATE", default="40/hour"),
        "gig_interest_write": config("DJANGO_GIG_INTEREST_THROTTLE_RATE", default="50/hour"),
        "gig_management_write": config("DJANGO_GIG_MANAGEMENT_THROTTLE_RATE", default="80/hour"),
        "booking_create": config("DJANGO_BOOKING_CREATE_THROTTLE_RATE", default="40/hour"),
        "booking_action_write": config("DJANGO_BOOKING_ACTION_THROTTLE_RATE", default="80/hour"),
        "message_start": config("DJANGO_MESSAGE_START_THROTTLE_RATE", default="40/hour"),
        "message_write": config("DJANGO_MESSAGE_WRITE_THROTTLE_RATE", default="240/hour"),
        "account_delete": config("DJANGO_ACCOUNT_DELETE_THROTTLE_RATE", default="5/hour"),
    },
}

AUTH_TOKEN_TTL_SECONDS = config("DJANGO_AUTH_TOKEN_TTL_SECONDS", default=2592000, cast=int)
AUTH_CODE_TTL_MINUTES = config("DJANGO_AUTH_CODE_TTL_MINUTES", default=10, cast=int)
AUTH_CODE_MAX_ATTEMPTS = config("DJANGO_AUTH_CODE_MAX_ATTEMPTS", default=5, cast=int)

EMAIL_BACKEND = config(
    "DJANGO_EMAIL_BACKEND",
    default="django.core.mail.backends.console.EmailBackend" if not IS_PRODUCTION else "django.core.mail.backends.smtp.EmailBackend",
)
EMAIL_HOST = config("DJANGO_EMAIL_HOST", default="")
EMAIL_PORT = config("DJANGO_EMAIL_PORT", default=587, cast=int)
EMAIL_HOST_USER = config("DJANGO_EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = config("DJANGO_EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = config("DJANGO_EMAIL_USE_TLS", default=True, cast=bool)
DEFAULT_FROM_EMAIL = config("DJANGO_DEFAULT_FROM_EMAIL", default="Musician's Arena <no-reply@musicianz.site>")


REDIS_URL = config("REDIS_URL", default="redis://127.0.0.1:6379/0")
CHANNELS_USE_REDIS = config("CHANNELS_USE_REDIS", default=IS_PRODUCTION, cast=bool)
REDIS_CHANNEL_SOCKET_TIMEOUT_SECONDS = config(
    "REDIS_CHANNEL_SOCKET_TIMEOUT_SECONDS",
    default=15,
    cast=int,
)
REDIS_CHANNEL_SOCKET_CONNECT_TIMEOUT_SECONDS = config(
    "REDIS_CHANNEL_SOCKET_CONNECT_TIMEOUT_SECONDS",
    default=5,
    cast=int,
)

if CHANNELS_USE_REDIS:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            "CONFIG": {
                # The channel layer waits up to five seconds for a message. The
                # Redis socket must wait longer than that normal poll interval,
                # otherwise an empty poll is reported as a connection failure.
                "hosts": [
                    {
                        "address": REDIS_URL,
                        "socket_timeout": REDIS_CHANNEL_SOCKET_TIMEOUT_SECONDS,
                        "socket_connect_timeout": REDIS_CHANNEL_SOCKET_CONNECT_TIMEOUT_SECONDS,
                    }
                ],
            },
        }
    }
else:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels.layers.InMemoryChannelLayer",
        }
    }


CELERY_BROKER_URL = config("CELERY_BROKER_URL", default=REDIS_URL)
CELERY_RESULT_BACKEND = config("CELERY_RESULT_BACKEND", default=REDIS_URL)
CELERY_TASK_TIME_LIMIT = config("CELERY_TASK_TIME_LIMIT", default=300, cast=int)
CELERY_TASK_SOFT_TIME_LIMIT = config("CELERY_TASK_SOFT_TIME_LIMIT", default=240, cast=int)
CELERY_TASK_ALWAYS_EAGER = config("CELERY_TASK_ALWAYS_EAGER", default=(ENVIRONMENT == "development"), cast=bool)
CELERY_TASK_EAGER_PROPAGATES = config("CELERY_TASK_EAGER_PROPAGATES", default=True, cast=bool)
CELERY_BEAT_SCHEDULE = {
    "reconcile-pending-payouts": {
        "task": "apps.payments.tasks.reconcile_pending_payouts_task",
        "schedule": 300.0,
    },
}

EXPO_PUSH_ENABLED = config("EXPO_PUSH_ENABLED", default=False, cast=bool)
EXPO_PUSH_URL = config("EXPO_PUSH_URL", default="https://exp.host/--/api/v2/push/send")
EXPO_PUSH_ACCESS_TOKEN = config("EXPO_PUSH_ACCESS_TOKEN", default="")
EXPO_PUSH_TIMEOUT_SECONDS = config("EXPO_PUSH_TIMEOUT_SECONDS", default=10, cast=int)

PAYMENT_PLATFORM_COMMISSION_RATE = config("PAYMENT_PLATFORM_COMMISSION_RATE", default="0.10")
PAYMENT_DEPOSIT_PERCENTAGE = config("PAYMENT_DEPOSIT_PERCENTAGE", default="0.40")
PAYMENT_BALANCE_DUE_HOURS_BEFORE_EVENT = config("PAYMENT_BALANCE_DUE_HOURS_BEFORE_EVENT", default=24, cast=int)
PAYMENT_FREE_CANCELLATION_HOURS_BEFORE_EVENT = config("PAYMENT_FREE_CANCELLATION_HOURS_BEFORE_EVENT", default=72, cast=int)
PAYMENT_COMPLETION_CONFIRMATION_HOURS = config("PAYMENT_COMPLETION_CONFIRMATION_HOURS", default=48, cast=int)
PAYSTACK_SECRET_KEY = config("PAYSTACK_SECRET_KEY", default="")
PAYSTACK_BASE_URL = config("PAYSTACK_BASE_URL", default="https://api.paystack.co")
PAYSTACK_CURRENCY = config("PAYSTACK_CURRENCY", default="GHS")
PAYSTACK_MIN_TRANSFER_AMOUNT = config("PAYSTACK_MIN_TRANSFER_AMOUNT", default="1.00")
PAYSTACK_CALLBACK_URL = config("PAYSTACK_CALLBACK_URL", default="")
PAYSTACK_PAYMENT_CHANNELS = config(
    "PAYSTACK_PAYMENT_CHANNELS",
    default="card,mobile_money,bank,ussd",
    cast=Csv(),
)
PAYSTACK_REQUEST_TIMEOUT_SECONDS = config("PAYSTACK_REQUEST_TIMEOUT_SECONDS", default=20, cast=int)
PAYSTACK_TRANSFERS_ENABLED = config("PAYSTACK_TRANSFERS_ENABLED", default=False, cast=bool)
PAYSTACK_REFUNDS_ENABLED = config("PAYSTACK_REFUNDS_ENABLED", default=False, cast=bool)
PAYMENT_ALLOW_MANUAL_RECORDING = config("PAYMENT_ALLOW_MANUAL_RECORDING", default=False, cast=bool)

SPECTACULAR_SETTINGS = {
    "TITLE": "Musician's Arena API",
    "DESCRIPTION": "API documentation for the Musician's Arena mobile and future web platforms.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}


SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
USE_X_FORWARDED_HOST = config("DJANGO_USE_X_FORWARDED_HOST", default=False, cast=bool)
USE_X_FORWARDED_PORT = config("DJANGO_USE_X_FORWARDED_PORT", default=False, cast=bool)
SESSION_COOKIE_SECURE = config("DJANGO_SESSION_COOKIE_SECURE", default=IS_PRODUCTION, cast=bool)
CSRF_COOKIE_SECURE = config("DJANGO_CSRF_COOKIE_SECURE", default=IS_PRODUCTION, cast=bool)
SESSION_COOKIE_SAMESITE = config("DJANGO_SESSION_COOKIE_SAMESITE", default="Lax")
CSRF_COOKIE_SAMESITE = config("DJANGO_CSRF_COOKIE_SAMESITE", default="Lax")
SECURE_SSL_REDIRECT = config("DJANGO_SECURE_SSL_REDIRECT", default=False, cast=bool)
SECURE_HSTS_SECONDS = config("DJANGO_SECURE_HSTS_SECONDS", default=(31536000 if IS_PRODUCTION else 0), cast=int)
SECURE_HSTS_INCLUDE_SUBDOMAINS = config("DJANGO_SECURE_HSTS_INCLUDE_SUBDOMAINS", default=IS_PRODUCTION, cast=bool)
SECURE_HSTS_PRELOAD = config("DJANGO_SECURE_HSTS_PRELOAD", default=False, cast=bool)
SECURE_CONTENT_TYPE_NOSNIFF = config("DJANGO_SECURE_CONTENT_TYPE_NOSNIFF", default=True, cast=bool)
SECURE_REFERRER_POLICY = config("DJANGO_SECURE_REFERRER_POLICY", default="same-origin")
X_FRAME_OPTIONS = config("DJANGO_X_FRAME_OPTIONS", default="DENY")

DJANGO_LOG_LEVEL = config("DJANGO_LOG_LEVEL", default="INFO")
DJANGO_ENABLE_SQL_LOG = config("DJANGO_ENABLE_SQL_LOG", default=False, cast=bool)

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "standard": {
            "format": "%(asctime)s %(levelname)s %(name)s %(message)s",
        },
        "verbose": {
            "format": "%(asctime)s %(levelname)s %(name)s [%(process)d:%(thread)d] %(message)s",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "verbose" if IS_PRODUCTION else "standard",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": DJANGO_LOG_LEVEL,
    },
    "loggers": {
        "django": {
            "handlers": ["console"],
            "level": DJANGO_LOG_LEVEL,
            "propagate": False,
        },
        "apps": {
            "handlers": ["console"],
            "level": DJANGO_LOG_LEVEL,
            "propagate": False,
        },
    },
}

if DJANGO_ENABLE_SQL_LOG:
    LOGGING["loggers"]["django.db.backends"] = {
        "handlers": ["console"],
        "level": "DEBUG",
        "propagate": False,
    }
