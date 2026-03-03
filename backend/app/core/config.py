from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Qwen RAG KB"
    api_prefix: str = "/api/v1"
    debug: bool = False

    postgres_server: str = "postgres"
    postgres_user: str = "rag"
    postgres_password: str = "rag"
    postgres_db: str = "rag"
    database_url: str | None = None

    redis_url: str = "redis://localhost:6379/0"
    chroma_mode: str = "http"
    chroma_host: str = "chromadb"
    chroma_port: int = 8000
    chroma_local_path: str = "chroma_data"

    jwt_secret_key: str = "change-me"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 120
    refresh_token_expire_minutes: int = 60 * 24 * 7

    dascope_api_key: str = Field(default="", alias="DASHSCOPE_API_KEY")
    qwen_chat_model: str = "qwen3.5-plus"
    qwen_embed_model: str = "text-embedding-v4"
    qwen_embed_dimensions: int = 1024
    qwen_chat_base_url: str = "https://dashscope.aliyuncs.com/api/v2/apps/protocols/compatible-mode/v1"
    qwen_embed_base_url: str = "https://dashscope.aliyuncs.com/compatible-mode/v1"
    qwen_timeout_seconds: float = 60.0

    uploads_dir: str = "uploads"
    max_upload_size_mb: int = 50
    ingestion_run_mode: str = "celery"
    default_admin_username: str = "admin"
    default_admin_password: str = "admin123456"
    default_admin_email: str = "admin@example.com"

    retention_days: int = 90

    @field_validator("debug", mode="before")
    @classmethod
    def normalize_debug(cls, value: object) -> bool:
        if isinstance(value, bool):
            return value
        if isinstance(value, str):
            normalized = value.strip().lower()
            if normalized in {"1", "true", "yes", "on", "debug"}:
                return True
            if normalized in {"0", "false", "no", "off", "release", ""}:
                return False
        return False

    def sql_alchemy_database_uri(self) -> str:
        if self.database_url:
            return self.database_url
        # Local default: no external DB dependency.
        return "sqlite:///./local.db"

    def uploads_path(self) -> Path:
        return Path(self.uploads_dir)


@lru_cache
def get_settings() -> Settings:
    return Settings()
