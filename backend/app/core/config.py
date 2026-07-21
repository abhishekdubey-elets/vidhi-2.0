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
    # Full public URL GitHub posts webhook events to (e.g.
    # https://api.example.com/api/v1/webhooks/github). When set, repository
    # webhooks are created and managed automatically on connect; when unset, the
    # webhook status page reports that the callback URL is not configured.
    github_webhook_url: str | None = None
    # Signing secret for repository (OAuth) webhooks. Standalone on purpose — it
    # is NOT part of the all-or-nothing GitHub App group below, so `qautoai dev`
    # and OAuth-only setups can sign webhooks without a full App. The receiver
    # and the webhook manager prefer this over `github_app_webhook_secret`.
    github_webhook_secret: str | None = None
    gitlab_base_url: str = "https://gitlab.com"
    gitlab_oauth_client_id: str | None = None
    gitlab_oauth_client_secret: str | None = None
    gitlab_oauth_callback_url: str | None = None
    gitlab_webhook_url: str | None = None
    integration_encryption_key: str | None = None

    # Sandbox isolation for untrusted repository code.
    #
    # `required` is the default deliberately: repository test files are arbitrary
    # code, and without a container they run with the worker's environment, which
    # holds the database URL, the JWT secret and provider tokens. A deployment
    # that genuinely trusts its repositories can opt out by setting this to
    # `disabled`, but that has to be a decision rather than an accident.
    sandbox_policy: str = "required"  # required | preferred | disabled
    sandbox_image: str = "mcr.microsoft.com/playwright:v1.49.0-jammy"
    sandbox_memory: str = "2g"
    sandbox_cpus: str = "2"
    sandbox_pids_limit: int = 512
    sandbox_timeout_seconds: int = 900
    #: Docker network mode. "none" leaves tests unable to reach the database or
    #: any cloud metadata endpoint. Widen only for suites that need egress.
    sandbox_network: str = "none"

    model_config = SettingsConfigDict(env_file=".env", env_prefix="QAUTOAI_", extra="ignore")

    @model_validator(mode="after")
    def validate_production_settings(self) -> "Settings":
        if self.environment == "production" and self.jwt_secret == "change-me-in-production":
            raise ValueError("QAUTOAI_JWT_SECRET must be set in production")
        if self.sandbox_policy not in {"required", "preferred", "disabled"}:
            raise ValueError("QAUTOAI_SANDBOX_POLICY must be 'required', 'preferred', or 'disabled'")
        # Running untrusted repository code on a production host is not something
        # to arrive at by leaving a variable unset.
        if self.environment == "production" and self.sandbox_policy != "required":
            raise ValueError(
                "QAUTOAI_SANDBOX_POLICY must be 'required' in production; repository test code "
                "would otherwise execute on the host with access to the worker's credentials"
            )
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
