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
    allowed_origins: list[str] = ["http://localhost:3000", "http://localhost:3001", "http://localhost:3002"]
    jwt_secret: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    jwt_audience: str | None = "qautoai"
    jwt_expire_minutes: int = 60 * 24

    model_config = SettingsConfigDict(env_file=".env", env_prefix="QAUTOAI_", extra="ignore")

    @model_validator(mode="after")
    def validate_production_settings(self) -> "Settings":
        if self.environment == "production" and self.jwt_secret == "change-me-in-production":
            raise ValueError("QAUTOAI_JWT_SECRET must be set in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
