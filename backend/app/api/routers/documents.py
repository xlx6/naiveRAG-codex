from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.document import Document
from app.models.knowledge_base import KnowledgeBase
from app.models.user import User
from app.schemas.document import DocumentOut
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
