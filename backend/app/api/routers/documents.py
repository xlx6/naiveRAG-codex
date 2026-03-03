from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.chunk import Chunk
from app.models.document import Document
from app.models.ingestion_job import IngestionJob
from app.models.knowledge_base import KnowledgeBase
from app.models.user import User
from app.schemas.document import (
    ChunkListItem,
    ChunkSourceItem,
    ChunkSourceResponse,
    DocumentChunkStatusResponse,
    DocumentOut,
    JobStatusSummary,
)
from app.services.ingestion import IngestionService

router = APIRouter(tags=["documents"])
ingestion_service = IngestionService()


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


@router.post("/kbs/{kb_id}/documents:upload")
def upload_documents(
    kb_id: str,
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, list[str]]:
    _assert_kb_owned(db, kb_id, current_user.id)
    try:
        jobs = ingestion_service.enqueue(db=db, files=files, kb_id=kb_id, user_id=current_user.id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"job_ids": [job.id for job in jobs]}


@router.get("/kbs/{kb_id}/documents", response_model=list[DocumentOut])
def list_documents(
    kb_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[DocumentOut]:
    _assert_kb_owned(db, kb_id, current_user.id)
    stmt = (
        select(Document)
        .where(Document.kb_id == kb_id, Document.deleted_at.is_(None))
        .order_by(Document.created_at.desc())
    )
    docs = db.scalars(stmt).all()
    return [DocumentOut.model_validate(doc) for doc in docs]


@router.delete("/documents/{doc_id}")
def delete_document(
    doc_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, str]:
    doc = db.get(Document, doc_id)
    if not doc or doc.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="document not found")
    _assert_kb_owned(db, doc.kb_id, current_user.id)
    try:
        ingestion_service.delete_document(db, doc_id, current_user.id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return {"status": "ok"}


@router.get("/documents/{doc_id}/chunks", response_model=DocumentChunkStatusResponse)
def get_document_chunks(
    doc_id: str,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DocumentChunkStatusResponse:
    doc = db.get(Document, doc_id)
    if not doc or doc.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="document not found")
    _assert_kb_owned(db, doc.kb_id, current_user.id)

    total_chunks = int(db.scalar(select(func.count(Chunk.id)).where(Chunk.doc_id == doc.id)) or 0)
    chunk_stmt = (
        select(Chunk)
        .where(Chunk.doc_id == doc.id)
        .order_by(Chunk.chunk_index.asc())
        .offset(offset)
        .limit(limit)
    )
    chunks = db.scalars(chunk_stmt).all()
    latest_job = db.scalar(
        select(IngestionJob).where(IngestionJob.doc_id == doc.id).order_by(IngestionJob.updated_at.desc()).limit(1)
    )
    return DocumentChunkStatusResponse(
        doc_id=doc.id,
        doc_name=doc.filename,
        status=doc.status,
        total_chunks=total_chunks,
        offset=offset,
        limit=limit,
        latest_job=JobStatusSummary(
            id=latest_job.id,
            status=latest_job.status,
            progress=latest_job.progress,
            attempt=latest_job.attempt,
            error_code=latest_job.error_code,
            error_message=latest_job.error_message,
            updated_at=latest_job.updated_at,
        )
        if latest_job
        else None,
        items=[
            ChunkListItem(
                chunk_id=chunk.id,
                chunk_index=chunk.chunk_index,
                token_count=chunk.token_count,
                page=chunk.page,
                snippet=chunk.content[:220],
            )
            for chunk in chunks
        ],
    )


@router.get("/chunks/{chunk_id}", response_model=ChunkSourceResponse)
def get_chunk_source(
    chunk_id: str,
    window: int = Query(default=1, ge=0, le=3),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ChunkSourceResponse:
    chunk = db.get(Chunk, chunk_id)
    if not chunk:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="chunk not found")
    doc = db.get(Document, chunk.doc_id)
    if not doc or doc.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="document not found")
    _assert_kb_owned(db, doc.kb_id, current_user.id)

    bound_stmt = select(Chunk).where(
        Chunk.doc_id == doc.id,
        Chunk.chunk_index >= chunk.chunk_index - window,
        Chunk.chunk_index <= chunk.chunk_index + window,
    )
    rows = db.scalars(bound_stmt.order_by(Chunk.chunk_index.asc())).all()
    prev_chunks = [
        ChunkSourceItem(
            chunk_id=item.id,
            chunk_index=item.chunk_index,
            token_count=item.token_count,
            page=item.page,
            content=item.content,
        )
        for item in rows
        if item.chunk_index < chunk.chunk_index
    ]
    next_chunks = [
        ChunkSourceItem(
            chunk_id=item.id,
            chunk_index=item.chunk_index,
            token_count=item.token_count,
            page=item.page,
            content=item.content,
        )
        for item in rows
        if item.chunk_index > chunk.chunk_index
    ]

    return ChunkSourceResponse(
        kb_id=doc.kb_id,
        doc_id=doc.id,
        doc_name=doc.filename,
        chunk=ChunkSourceItem(
            chunk_id=chunk.id,
            chunk_index=chunk.chunk_index,
            token_count=chunk.token_count,
            page=chunk.page,
            content=chunk.content,
        ),
        prev_chunks=prev_chunks,
        next_chunks=next_chunks,
    )
