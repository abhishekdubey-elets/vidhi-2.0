from functools import lru_cache

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "QAutoAI API"
    environment: str = "development"
    database_url: str = "postgresql+asyncpg://qautoai:qautoai@postgres:5432/qautoai"
    redis_url: str = "redis://redis:6379/0"
    s3_bucket: str = "qautoai-artifacts"
    openai_api_key: str | None = None
    openai_model: str = "gpt-4o-mini"
    allowed_origins: list[str] = ["http://localhost:3000", "http://localhost:3001", "http://localhost:3002"]
    jwt_secret: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    jwt_audience: str | None = "qautoai"
    jwt_expire_minutes: int = 60 * 24
    frontend_app_url: str = "http://localhost:3000"
    github_oauth_client_id: str | None = None
    github_oauth_client_secret: str | None = None
    github_oauth_callback_url: str | None = None
    github_app_id: str | None = None
    github_app_slug: str | None = None
    github_app_private_key: str | None = None
    github_app_webhook_secret: str | None = None
    github_app_install_redirect_url: str | None = None
    github_app_setup_url: str | None = None
    gitlab_base_url: str = "https://gitlab.com"
    gitlab_oauth_client_id: str | None = None
    gitlab_oauth_client_secret: str | None = None
    gitlab_oauth_callback_url: str | None = None
    gitlab_webhook_url: str | None = None
    integration_encryption_key: str | None = None

    model_config = SettingsConfigDict(env_file=".env", env_prefix="QAUTOAI_", extra="ignore")

    @model_validator(mode="after")
    def validate_production_settings(self) -> "Settings":
        if self.environment == "production" and self.jwt_secret == "change-me-in-production":
            raise ValueError("QAUTOAI_JWT_SECRET must be set in production")
        github_credentials = [self.github_oauth_client_id, self.github_oauth_client_secret]
        github_values = [*github_credentials, self.github_oauth_callback_url]
        if any(github_credentials) and not all(github_values):
            raise ValueError("GitHub OAuth requires client ID, client secret, and callback URL")
        github_app_values = [
            self.github_app_id,
            self.github_app_slug,
            self.github_app_private_key,
            self.github_app_webhook_secret,
            self.github_app_install_redirect_url,
            self.github_app_setup_url,
        ]
        if any(github_app_values) and not all(github_app_values):
            raise ValueError(
                "GitHub App requires an app ID, slug, private key, webhook secret, install redirect URL, and setup URL"
            )
        gitlab_credentials = [self.gitlab_oauth_client_id, self.gitlab_oauth_client_secret]
        gitlab_values = [*gitlab_credentials, self.gitlab_oauth_callback_url, self.gitlab_webhook_url, self.integration_encryption_key]
        if any(gitlab_credentials) and not all(gitlab_values):
            raise ValueError("GitLab OAuth requires client ID, client secret, callback URL, and integration encryption")
        if self.environment == "production" and all(github_credentials) and not self.integration_encryption_key:
            raise ValueError("QAUTOAI_INTEGRATION_ENCRYPTION_KEY must be set when GitHub OAuth is configured in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
