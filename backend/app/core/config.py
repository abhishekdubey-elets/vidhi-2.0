from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "QAutoAI API"
    environment: str = "development"
    database_url: str = "postgresql+asyncpg://qautoai:qautoai@postgres:5432/qautoai"
    redis_url: str = "redis://redis:6379/0"
    s3_bucket: str = "qautoai-artifacts"
    openai_api_key: str | None = None
    allowed_origins: list[str] = ["http://localhost:3000"]

    model_config = SettingsConfigDict(env_file=".env", env_prefix="QAUTOAI_")


@lru_cache
def get_settings() -> Settings:
    return Settings()
