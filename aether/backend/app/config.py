from __future__ import annotations

import os
from functools import lru_cache

from dotenv import load_dotenv
from pydantic import AliasChoices, Field, model_validator
from pydantic_settings import BaseSettings

# Only load .env in non-production environments, without overriding system env vars
if os.environ.get("APP_ENV", "development").lower() != "production":
    env_path = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"
    )
    load_dotenv(env_path, override=False)

_KNOWN_DEV_SECRETS = {
    "supersecretkey",
    "aether-dev-secret-change-in-prod",
    "changeme",
    "your_openai_api_key_here",
    "your_cpcb_api_key_here",
    "your_waqi_token_here",
}


class Settings(BaseSettings):
    app_env: str = "development"
    demo_mode: bool = Field(
        default=False,
        validation_alias=AliasChoices("AETHER_DEMO_MODE", "DEMO_MODE", "demo_mode"),
    )
    app_port: int = 8000
    database_url: str = "sqlite:///./aether.db"
    allowed_origins: str = "http://localhost:3000"
    cpcb_api_key: str = ""
    openai_api_key: str = ""
    openai_api_base: str = "https://api.openai.com/v1"
    llm_model: str = "gpt-4o-mini"
    default_city: str = "Kolkata"
    sql_echo: bool = False

    # Twilio SMS Config
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_from_number: str = ""
    twilio_to_number: str = ""

    # SMTP Email Config (optional — for verification & password reset)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""

    # Admin & JWT secrets — must come from environment variables
    admin_key: str = ""
    jwt_secret: str = Field(
        default="",
        validation_alias=AliasChoices("AETHER_JWT_SECRET", "JWT_SECRET", "jwt_secret"),
    )

    # CPCB API (legacy — superseded by WAQI)
    cpcb_resource_id: str = "3b01bcb8-0b14-4abf-b6f2-c1bfd384ba69"
    cpcb_api_base: str = "https://api.data.gov.in/resource"

    # WAQI (World Air Quality Index) — real CPCB data, free token at https://aqicn.org/api/
    waqi_token: str = ""
    # OpenAQ v3 — optional secondary reference station API key
    openaq_api_key: str = ""

    # Open-Meteo
    open_meteo_base: str = "https://api.open-meteo.com/v1/forecast"
    open_meteo_airquality_base: str = (
        "https://air-quality-api.open-meteo.com/v1/air-quality"
    )

    # Monitoring (Sentry), Logging, Object Storage, Redis & NASA FIRMS
    sentry_dsn: str = ""
    sentry_error_sample_rate: float = 1.0
    sentry_traces_sample_rate: float = 0.1
    sentry_profiles_sample_rate: float = 0.05
    log_format: str = "text"
    require_object_storage: bool = False
    nasa_firms_map_key: str = ""
    redis_url: str = ""

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"

    def __init__(self, **values):
        super().__init__(**values)
        for placeholder_field in [
            "cpcb_api_key",
            "openai_api_key",
            "twilio_account_sid",
            "twilio_auth_token",
            "waqi_token",
            "openaq_api_key",
        ]:
            val = getattr(self, placeholder_field, "")
            if val and ("your_" in val or val in ("YOUR_TOKEN", "changeme")):
                setattr(self, placeholder_field, "")

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        if (self.app_env or "").lower() == "production":
            if self.demo_mode:
                raise ValueError("DEMO_MODE cannot be enabled when APP_ENV=production.")
            cookie_secure_env = os.environ.get("AETHER_COOKIE_SECURE", "true").strip().lower()
            if cookie_secure_env in ("false", "0", "no"):
                raise ValueError("AETHER_COOKIE_SECURE cannot be false in production.")

            origins_list = [o.strip() for o in (self.allowed_origins or "").split(",") if o.strip()]
            if not origins_list or "*" in origins_list:
                raise ValueError("ALLOWED_ORIGINS must list explicit origins (no wildcard '*') in production.")

            jwt_val = self.jwt_secret or os.environ.get("AETHER_JWT_SECRET", "")
            if len(jwt_val.strip()) < 32 or jwt_val.strip() in _KNOWN_DEV_SECRETS:
                raise ValueError(
                    "Production startup blocked: 'AETHER_JWT_SECRET' must be at least 32 characters and not a dev default."
                )

            for name, val in {
                "admin_key": self.admin_key,
                "openai_api_key": self.openai_api_key,
            }.items():
                if val and val.strip() in _KNOWN_DEV_SECRETS:
                    raise ValueError(
                        f"Production startup blocked: '{name}' is set to an insecure dev default."
                    )
        return self


@lru_cache()
def get_settings() -> Settings:
    return Settings()
