import json
import uuid
from collections.abc import Generator
from datetime import datetime, timezone
from time import perf_counter

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.conversation import Conversation
from app.models.knowledge_base import KnowledgeBase
from app.models.message import Message
from app.models.user import User
from app.schemas.qa import Citation, QaDebugTrace, QaRequest, QaResponse
from app.services.audit import write_audit
from app.services.qwen_client import QwenClient
from app.services.retrieval import RetrievalService

router = APIRouter(tags=["qa"])
retrieval_service = RetrievalService()
qwen_client = QwenClient()


def _assert_kb_owned(db: Session, kb_id: str, user_id: str) -> None:
    kb = db.scalar(
        select(KnowledgeBase).where(
            KnowledgeBase.id == kb_id,
            KnowledgeBase.owner_id == user_id,
            KnowledgeBase.deleted_at.is_(None),
        )
    )
    if not kb:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="knowledge base not found")


def _get_or_create_conversation(db: Session, kb_id: str, user_id: str, conversation_id: str | None) -> Conversation:
    if conversation_id:
        conv = db.scalar(
            select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == user_id)
        )
        if conv:
            return conv
    conv = Conversation(kb_id=kb_id, user_id=user_id, title="新会话")
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv


def _build_citations(contexts: list[dict]) -> list[Citation]:
    citations: list[Citation] = []
    for ctx in contexts:
        citations.append(
            Citation(
                doc_id=str(ctx.get("doc_id", "")),
                doc_name=str(ctx.get("doc_name", "")),
                chunk_id=ctx["chunk_id"],
                snippet=ctx["content"][:240],
                page=ctx.get("page"),
                score=float(ctx.get("score", 0.0)),
            )
        )
    return citations


def _trace_stage_counts(debug_trace: QaDebugTrace | None) -> dict[str, int]:
    if not debug_trace:
        return {}
    return {
        "vector": len(debug_trace.vector_candidates),
        "keyword": len(debug_trace.keyword_candidates),
        "rrf": len(debug_trace.rrf_candidates),
        "rerank": len(debug_trace.rerank_candidates),
    }


@router.post("/kbs/{kb_id}/qa", response_model=QaResponse)
def ask_question(
    kb_id: str,
    payload: QaRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _assert_kb_owned(db, kb_id, current_user.id)
    conversation = _get_or_create_conversation(db, kb_id, current_user.id, payload.conversation_id)
    trace_id = str(uuid.uuid4())

    user_message = Message(conversation_id=conversation.id, role="user", content=payload.question, citations_json=[])
    db.add(user_message)
    conversation.updated_at = datetime.now(timezone.utc)
    db.commit()

    retrieval_started = perf_counter()
    contexts, trace_payload = retrieval_service.retrieve_with_trace(
        db,
        kb_id=kb_id,
        query=payload.question,
        top_k=payload.top_k,
    )
    retrieval_ms = int((perf_counter() - retrieval_started) * 1000)
    citations = _build_citations(contexts)
    debug_trace = QaDebugTrace.model_validate(trace_payload) if payload.debug else None
    stage_counts = _trace_stage_counts(debug_trace)

    history_stmt = (
        select(Message)
        .where(Message.conversation_id == conversation.id)
        .order_by(Message.created_at.desc())
        .limit(12)
    )
    recent_messages = list(reversed(db.scalars(history_stmt).all()))
    message_payload = [{"role": msg.role, "content": msg.content} for msg in recent_messages]

    if payload.stream:
        stream_started = perf_counter()
        stream = qwen_client.answer(message_payload, contexts, stream=True)

        def event_stream() -> Generator[str, None, None]:
            answer_text = ""
            if debug_trace:
                trace_event = {"type": "trace", "trace": debug_trace.model_dump()}
                yield f"data: {json.dumps(trace_event, ensure_ascii=False)}\n\n"
            for event in stream:
                event_type = getattr(event, "type", "")
                if event_type == "response.output_text.delta":
                    delta = getattr(event, "delta", "")
                    answer_text += delta
                    yield f"data: {json.dumps({'type': 'delta', 'delta': delta}, ensure_ascii=False)}\n\n"
                elif event_type == "response.completed":
                    assistant_message = Message(
                        conversation_id=conversation.id,
                        role="assistant",
                        content=answer_text,
                        citations_json=[citation.model_dump() for citation in citations],
                    )
                    db.add(assistant_message)
                    conversation.updated_at = datetime.now(timezone.utc)
                    db.commit()
                    generation_ms = int((perf_counter() - stream_started) * 1000)
                    write_audit(
                        db,
                        action="qa.answered",
                        resource_type="conversation",
                        resource_id=conversation.id,
                        user_id=current_user.id,
                        trace_id=trace_id,
                        payload={
                            "kb_id": kb_id,
                            "citations": len(citations),
                            "stream": True,
                            "debug_enabled": bool(debug_trace),
                            "trace_stage_counts": stage_counts,
                            "retrieval_ms": retrieval_ms,
                            "generation_ms": generation_ms,
                        },
                    )
                    final_payload = {
                        "type": "done",
                        "conversation_id": conversation.id,
                        "trace_id": trace_id,
                        "citations": [citation.model_dump() for citation in citations],
                    }
                    if debug_trace:
                        final_payload["debug_trace"] = debug_trace.model_dump()
                    yield f"data: {json.dumps(final_payload, ensure_ascii=False)}\n\n"

        return StreamingResponse(event_stream(), media_type="text/event-stream")

    generation_started = perf_counter()
    response = qwen_client.answer(message_payload, contexts, stream=False)
    answer = response.output_text
    generation_ms = int((perf_counter() - generation_started) * 1000)
    assistant_message = Message(
        conversation_id=conversation.id,
        role="assistant",
        content=answer,
        citations_json=[citation.model_dump() for citation in citations],
    )
    db.add(assistant_message)
    conversation.updated_at = datetime.now(timezone.utc)
    db.commit()

    write_audit(
        db,
        action="qa.answered",
        resource_type="conversation",
        resource_id=conversation.id,
        user_id=current_user.id,
        trace_id=trace_id,
        payload={
            "kb_id": kb_id,
            "citations": len(citations),
            "stream": False,
            "debug_enabled": bool(debug_trace),
            "trace_stage_counts": stage_counts,
            "retrieval_ms": retrieval_ms,
            "generation_ms": generation_ms,
        },
    )

    return QaResponse(
        answer=answer,
        citations=citations,
        conversation_id=conversation.id,
        trace_id=trace_id,
        debug_trace=debug_trace,
    )
