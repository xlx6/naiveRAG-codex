from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.document import Document
from app.models.ingestion_job import IngestionJob
from app.models.knowledge_base import KnowledgeBase
from app.models.user import User
from app.schemas.job import JobOut, RetryJobResponse
from app.services.ingestion import IngestionService

router = APIRouter(prefix="/jobs", tags=["jobs"])
ingestion_service = IngestionService()


@router.get("/{job_id}", response_model=JobOut)
def get_job(
    job_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> JobOut:
    job = db.get(IngestionJob, job_id)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="job not found")
    allowed = db.scalar(
        select(KnowledgeBase.id)
        .join(Document, Document.kb_id == KnowledgeBase.id)
        .where(
            KnowledgeBase.owner_id == current_user.id,
            KnowledgeBase.deleted_at.is_(None),
            Document.id == job.doc_id,
        )
    )
    if not allowed:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="forbidden")
    return JobOut.model_validate(job)


@router.post("/{job_id}/retry", response_model=RetryJobResponse)
def retry_job(
    job_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> RetryJobResponse:
    job_lookup = db.get(IngestionJob, job_id)
    if not job_lookup:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="job not found")
    allowed = db.scalar(
        select(KnowledgeBase.id)
        .join(Document, Document.kb_id == KnowledgeBase.id)
        .where(
            KnowledgeBase.owner_id == current_user.id,
            KnowledgeBase.deleted_at.is_(None),
            Document.id == job_lookup.doc_id,
        )
    )
    if not allowed:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="forbidden")
    try:
        job = ingestion_service.retry(db, job_id, current_user.id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return RetryJobResponse(job_id=job.id, status=job.status)
