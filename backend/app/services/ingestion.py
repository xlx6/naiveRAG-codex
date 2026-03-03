import shutil
from datetime import datetime, timezone
from pathlib import Path

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.chunk import Chunk
from app.models.document import Document
from app.models.ingestion_job import IngestionJob
from app.models.knowledge_base import KnowledgeBase
from app.schemas.common import UploadJobStatus
from app.services.audit import write_audit
from app.services.chroma_client import ChromaService
from app.utils.hashing import sha256_for_file

ALLOWED_EXTENSIONS = {".md", ".txt", ".pdf"}


class IngestionService:
    def __init__(self) -> None:
        self.settings = get_settings()

    def _dispatch_job(self, job_id: str) -> None:
        from app.tasks.worker import process_ingestion_job

        if self.settings.ingestion_run_mode == "inline":
            process_ingestion_job(job_id)
            return
        process_ingestion_job.delay(job_id)

    def _validate_file(self, file: UploadFile) -> None:
        ext = Path(file.filename or "").suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise ValueError(f"unsupported file type: {ext}")
        if file.size and file.size > self.settings.max_upload_size_mb * 1024 * 1024:
            raise ValueError("file too large")

    def enqueue(self, db: Session, files: list[UploadFile], kb_id: str, user_id: str) -> list[IngestionJob]:
        kb = db.scalar(
            select(KnowledgeBase).where(KnowledgeBase.id == kb_id, KnowledgeBase.deleted_at.is_(None))
        )
        if not kb:
            raise ValueError("knowledge base not found")

        upload_root = self.settings.uploads_path() / kb_id
        upload_root.mkdir(parents=True, exist_ok=True)

        jobs: list[IngestionJob] = []
        for file in files:
            self._validate_file(file)
            ext = Path(file.filename or "").suffix.lower()
            document = Document(
                kb_id=kb_id,
                filename=file.filename or "unknown",
                mime_type=file.content_type or "application/octet-stream",
                size=file.size or 0,
                status=UploadJobStatus.pending.value,
                storage_path="",
                sha256="",
            )
            db.add(document)
            db.flush()

            target_path = upload_root / f"{document.id}{ext}"
            with target_path.open("wb") as sink:
                shutil.copyfileobj(file.file, sink)
            document.storage_path = str(target_path)
            document.size = target_path.stat().st_size
            if document.size > self.settings.max_upload_size_mb * 1024 * 1024:
                target_path.unlink(missing_ok=True)
                raise ValueError("file too large")
            document.sha256 = sha256_for_file(target_path)

            job = IngestionJob(
                doc_id=document.id,
                status=UploadJobStatus.pending.value,
                progress=0,
                attempt=0,
            )
            db.add(job)
            db.flush()

            write_audit(
                db,
                action="document.uploaded",
                resource_type="document",
                resource_id=document.id,
                user_id=user_id,
                payload={"kb_id": kb_id, "filename": document.filename, "job_id": job.id},
            )
            jobs.append(job)

        db.commit()

        for job in jobs:
            self._dispatch_job(job.id)
        return jobs

    def retry(self, db: Session, job_id: str, user_id: str) -> IngestionJob:
        job = db.get(IngestionJob, job_id)
        if not job:
            raise ValueError("job not found")
        job.status = UploadJobStatus.pending.value
        job.progress = 0
        job.error_code = None
        job.error_message = None
        job.attempt += 1
        job.started_at = None
        job.completed_at = None
        db.commit()

        write_audit(
            db,
            action="job.retried",
            resource_type="job",
            resource_id=job_id,
            user_id=user_id,
            payload={"doc_id": job.doc_id},
        )

        self._dispatch_job(job.id)
        return job

    def delete_document(self, db: Session, doc_id: str, user_id: str) -> Document:
        document = db.get(Document, doc_id)
        if not document or document.deleted_at is not None:
            raise ValueError("document not found")

        chunks = db.scalars(select(Chunk).where(Chunk.doc_id == doc_id)).all()
        chunk_ids = [chunk.id for chunk in chunks]
        if chunk_ids:
            chroma = ChromaService()
            chroma.delete_by_chunk_ids(document.kb_id, chunk_ids)
            for chunk in chunks:
                db.delete(chunk)

        document.deleted_at = datetime.now(timezone.utc)
        document.status = "deleted"
        db.commit()

        write_audit(
            db,
            action="document.deleted",
            resource_type="document",
            resource_id=document.id,
            user_id=user_id,
            payload={"kb_id": document.kb_id},
        )
        return document
