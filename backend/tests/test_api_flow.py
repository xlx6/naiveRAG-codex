from fastapi.testclient import TestClient
from sqlalchemy import select

from app.models.chunk import Chunk
from app.models.document import Document
from app.models.ingestion_job import IngestionJob


def _auth_headers(client: TestClient) -> dict[str, str]:
    resp = client.post("/api/v1/auth/login", json={"username": "admin", "password": "admin123456"})
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_auth_refresh_and_me(client: TestClient) -> None:
    login_resp = client.post("/api/v1/auth/login", json={"username": "admin", "password": "admin123456"})
    assert login_resp.status_code == 200
    payload = login_resp.json()
    assert payload["access_token"]
    assert payload["refresh_token"]

    me_resp = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {payload['access_token']}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["username"] == "admin"

    refresh_resp = client.post("/api/v1/auth/refresh", json={"refresh_token": payload["refresh_token"]})
    assert refresh_resp.status_code == 200
    assert refresh_resp.json()["access_token"]


def test_kb_crud(client: TestClient) -> None:
    headers = _auth_headers(client)

    create_resp = client.post("/api/v1/kbs", headers=headers, json={"name": "测试知识库", "description": "desc"})
    assert create_resp.status_code == 200
    kb_id = create_resp.json()["id"]

    list_resp = client.get("/api/v1/kbs", headers=headers)
    assert list_resp.status_code == 200
    assert any(item["id"] == kb_id for item in list_resp.json())

    patch_resp = client.patch(f"/api/v1/kbs/{kb_id}", headers=headers, json={"name": "更新后的知识库"})
    assert patch_resp.status_code == 200
    assert patch_resp.json()["name"] == "更新后的知识库"

    delete_resp = client.delete(f"/api/v1/kbs/{kb_id}", headers=headers)
    assert delete_resp.status_code == 200
    assert delete_resp.json()["status"] == "ok"


def test_document_upload_job_retry_and_delete(client: TestClient) -> None:
    headers = _auth_headers(client)
    kb_resp = client.post("/api/v1/kbs", headers=headers, json={"name": "文档测试库"})
    kb_id = kb_resp.json()["id"]

    files = [("files", ("notes.txt", b"hello rag", "text/plain"))]
    upload_resp = client.post(f"/api/v1/kbs/{kb_id}/documents:upload", headers=headers, files=files)
    assert upload_resp.status_code == 200
    job_id = upload_resp.json()["job_ids"][0]

    job_resp = client.get(f"/api/v1/jobs/{job_id}", headers=headers)
    assert job_resp.status_code == 200
    assert job_resp.json()["status"] in {"pending", "failed", "completed"}

    retry_resp = client.post(f"/api/v1/jobs/{job_id}/retry", headers=headers)
    assert retry_resp.status_code == 200
    assert retry_resp.json()["job_id"] == job_id

    docs_resp = client.get(f"/api/v1/kbs/{kb_id}/documents", headers=headers)
    assert docs_resp.status_code == 200
    assert len(docs_resp.json()) == 1
    doc_id = docs_resp.json()[0]["id"]

    delete_resp = client.delete(f"/api/v1/documents/{doc_id}", headers=headers)
    assert delete_resp.status_code == 200
    assert delete_resp.json()["status"] == "ok"


def test_qa_conversation_and_messages(client: TestClient) -> None:
    headers = _auth_headers(client)
    kb_resp = client.post("/api/v1/kbs", headers=headers, json={"name": "问答测试库"})
    kb_id = kb_resp.json()["id"]

    qa_resp = client.post(
        f"/api/v1/kbs/{kb_id}/qa",
        headers=headers,
        json={"question": "这个系统支持什么文件？", "top_k": 5, "stream": False},
    )
    assert qa_resp.status_code == 200
    qa_payload = qa_resp.json()
    assert qa_payload["answer"] == "这是测试答案。"
    assert len(qa_payload["citations"]) == 1
    assert qa_payload["debug_trace"] is None
    conversation_id = qa_payload["conversation_id"]

    conv_resp = client.get("/api/v1/conversations", headers=headers)
    assert conv_resp.status_code == 200
    assert any(item["id"] == conversation_id for item in conv_resp.json())

    messages_resp = client.get(f"/api/v1/conversations/{conversation_id}/messages", headers=headers)
    assert messages_resp.status_code == 200
    roles = [item["role"] for item in messages_resp.json()]
    assert roles == ["user", "assistant"]


def test_qa_debug_response_and_stream_trace(client: TestClient) -> None:
    headers = _auth_headers(client)
    kb_resp = client.post("/api/v1/kbs", headers=headers, json={"name": "问答调试库"})
    kb_id = kb_resp.json()["id"]

    qa_debug_resp = client.post(
        f"/api/v1/kbs/{kb_id}/qa",
        headers=headers,
        json={"question": "调试信息测试", "top_k": 5, "stream": False, "debug": True},
    )
    assert qa_debug_resp.status_code == 200
    payload = qa_debug_resp.json()
    assert payload["debug_trace"]["normalized_query"] == "调试信息测试"
    assert len(payload["debug_trace"]["vector_candidates"]) >= 1

    stream_resp = client.post(
        f"/api/v1/kbs/{kb_id}/qa",
        headers=headers,
        json={"question": "流式调试测试", "top_k": 5, "stream": True, "debug": True},
    )
    assert stream_resp.status_code == 200
    body = stream_resp.text
    assert '"type": "trace"' in body
    assert '"type": "delta"' in body
    assert '"type": "done"' in body


def test_document_chunks_and_chunk_source(client: TestClient) -> None:
    headers = _auth_headers(client)
    kb_resp = client.post("/api/v1/kbs", headers=headers, json={"name": "分块查看库"})
    kb_id = kb_resp.json()["id"]

    files = [("files", ("notes.txt", b"hello rag", "text/plain"))]
    upload_resp = client.post(f"/api/v1/kbs/{kb_id}/documents:upload", headers=headers, files=files)
    assert upload_resp.status_code == 200

    docs_resp = client.get(f"/api/v1/kbs/{kb_id}/documents", headers=headers)
    assert docs_resp.status_code == 200
    doc_id = docs_resp.json()[0]["id"]

    chunks_resp = client.get(f"/api/v1/documents/{doc_id}/chunks", headers=headers)
    assert chunks_resp.status_code == 200
    assert chunks_resp.json()["doc_id"] == doc_id
    assert "total_chunks" in chunks_resp.json()

    session_factory = client.app.state.testing_sessionmaker
    with session_factory() as db:
        doc = db.get(Document, doc_id)
        assert doc is not None
        job = db.scalar(select(IngestionJob).where(IngestionJob.doc_id == doc_id))
        if not job:
            job = IngestionJob(doc_id=doc_id, status="completed", progress=100, attempt=1)
            db.add(job)
            db.flush()
        chunk = Chunk(
            kb_id=kb_id,
            doc_id=doc_id,
            chunk_index=0,
            content="这是被引用的原文内容。",
            token_count=8,
            page=None,
            metadata_json={},
        )
        db.add(chunk)
        db.commit()
        chunk_id = chunk.id

    source_resp = client.get(f"/api/v1/chunks/{chunk_id}?window=1", headers=headers)
    assert source_resp.status_code == 200
    source_payload = source_resp.json()
    assert source_payload["doc_id"] == doc_id
    assert source_payload["chunk"]["chunk_id"] == chunk_id


def test_health_endpoints(client: TestClient) -> None:
    live_resp = client.get("/api/v1/health/live")
    ready_resp = client.get("/api/v1/health/ready")
    assert live_resp.status_code == 200
    assert ready_resp.status_code == 200
