from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.api.deps import get_db as deps_get_db
from app.api.routers import api_router
from app.core.config import get_settings
from app.db.base import Base
from app.db.init_db import init_db
from app.db.session import get_db as session_get_db
from app.models import (  # noqa: F401
    AuditLog,
    Chunk,
    Conversation,
    Document,
    IngestionJob,
    KnowledgeBase,
    Message,
    User,
)


class _DummyResponse:
    output_text = "这是测试答案。"


class _DummyEvent:
    def __init__(self, event_type: str, delta: str = "") -> None:
        self.type = event_type
        self.delta = delta


class _DummyQwenClient:
    def answer(self, messages, context_chunks, stream=False):  # noqa: ANN001
        if stream:
            def _stream():  # noqa: ANN202
                yield _DummyEvent("response.output_text.delta", "这是")
                yield _DummyEvent("response.output_text.delta", "流式测试答案。")
                yield _DummyEvent("response.completed")

            return _stream()
        return _DummyResponse()


class _DummyRetrievalService:
    def retrieve_with_trace(self, db, kb_id, query, top_k=8, trace_limit=20):  # noqa: ANN001
        contexts = [
            {
                "chunk_id": "chunk-1",
                "content": "用于测试的知识片段",
                "score": 0.88,
                "doc_id": "doc-1",
                "doc_name": "test.txt",
                "page": None,
            }
        ]
        trace = {
            "normalized_query": query.strip(),
            "vector_candidates": [
                {
                    "chunk_id": "chunk-1",
                    "doc_id": "doc-1",
                    "doc_name": "test.txt",
                    "snippet": "用于测试的知识片段",
                    "page": None,
                    "score": 0.88,
                    "rank": 1,
                    "source": "vector",
                }
            ],
            "keyword_candidates": [],
            "rrf_candidates": [],
            "rerank_candidates": [],
        }
        return contexts[:top_k], trace

    def retrieve(self, db, kb_id, query, top_k=8):  # noqa: ANN001
        rows, _ = self.retrieve_with_trace(db, kb_id, query, top_k=top_k)
        return rows


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Generator[TestClient, None, None]:
    monkeypatch.setenv("DASHSCOPE_API_KEY", "test-key")
    monkeypatch.setenv("JWT_SECRET_KEY", "test-secret")
    monkeypatch.setenv("DEFAULT_ADMIN_USERNAME", "admin")
    monkeypatch.setenv("DEFAULT_ADMIN_PASSWORD", "admin123456")
    monkeypatch.setenv("DEFAULT_ADMIN_EMAIL", "admin@example.com")
    get_settings.cache_clear()

    db_path = tmp_path / "test.db"
    engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

    Base.metadata.create_all(bind=engine)
    db = TestingSessionLocal()
    try:
        init_db(db)
    finally:
        db.close()

    def override_get_db() -> Generator[Session, None, None]:
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app = FastAPI()
    app.include_router(api_router, prefix="/api/v1")
    app.dependency_overrides[session_get_db] = override_get_db
    app.dependency_overrides[deps_get_db] = override_get_db
    app.state.testing_sessionmaker = TestingSessionLocal

    uploads_dir = tmp_path / "uploads"
    uploads_dir.mkdir(parents=True, exist_ok=True)

    from app.api.routers import qa as qa_router
    from app.api.routers.documents import ingestion_service
    from app.tasks import worker

    ingestion_service.settings.uploads_dir = str(uploads_dir)
    qa_router.qwen_client = _DummyQwenClient()
    qa_router.retrieval_service = _DummyRetrievalService()
    monkeypatch.setattr(worker.process_ingestion_job, "delay", lambda job_id: None)

    with TestClient(app) as test_client:
        yield test_client
