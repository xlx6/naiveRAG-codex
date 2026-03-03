from datetime import datetime, timezone
from pathlib import Path

from celery import Celery
from sqlalchemy import delete, select

from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models.chunk import Chunk
from app.models.document import Document
from app.models.ingestion_job import IngestionJob
from app.schemas.common import UploadJobStatus
from app.services.chroma_client import ChromaService
from app.services.qwen_client import QwenClient
from app.utils.chunking import split_text_to_chunks
from app.utils.file_parsers import parse_file

settings = get_settings()
celery_app = Celery("rag_worker", broker=settings.redis_url, backend=settings.redis_url)


def _set_job_state(job: IngestionJob, document: Document, status: UploadJobStatus, progress: int) -> None:
    job.status = status.value
    job.progress = progress
    document.status = status.value


@celery_app.task(name="process_ingestion_job")
def process_ingestion_job(job_id: str) -> None:
    db = SessionLocal()
    qwen = QwenClient()
    chroma = ChromaService()
    try:
        job = db.get(IngestionJob, job_id)
        if not job:
            return
        document = db.get(Document, job.doc_id)
        if not document:
            return

        job.attempt += 1
        job.started_at = datetime.now(timezone.utc)
        _set_job_state(job, document, UploadJobStatus.parsing, 10)
        db.commit()

        pages = parse_file(Path(document.storage_path))

        _set_job_state(job, document, UploadJobStatus.chunking, 30)
        db.commit()
        chunks = split_text_to_chunks(pages)
        if not chunks:
            raise ValueError("empty content")

        # retry-friendly: clear old chunks
        old_chunk_ids = db.scalars(select(Chunk.id).where(Chunk.doc_id == document.id)).all()
        if old_chunk_ids:
            chroma.delete_by_chunk_ids(document.kb_id, old_chunk_ids)
        db.execute(delete(Chunk).where(Chunk.doc_id == document.id))
        db.commit()

        _set_job_state(job, document, UploadJobStatus.embedding, 60)
        db.commit()

        chunk_rows: list[Chunk] = []
        for chunk in chunks:
            row = Chunk(
                kb_id=document.kb_id,
                doc_id=document.id,
                chunk_index=chunk.chunk_index,
                content=chunk.content,
                token_count=chunk.token_count,
                page=chunk.page,
                metadata_json={},
            )
            db.add(row)
            chunk_rows.append(row)
        db.commit()

        texts = [chunk.content for chunk in chunk_rows]
        all_embeddings: list[list[float]] = []
        for start in range(0, len(texts), 10):
            batch = texts[start : start + 10]
            all_embeddings.extend(qwen.embed(batch, text_type="document", dimensions=settings.qwen_embed_dimensions))

        _set_job_state(job, document, UploadJobStatus.indexing, 85)
        db.commit()

        chunk_ids = [chunk.id for chunk in chunk_rows]
        metadatas = [
            {
                "kb_id": document.kb_id,
                "doc_id": document.id,
                "doc_name": document.filename,
                "page": chunk.page,
                "chunk_index": chunk.chunk_index,
            }
            for chunk in chunk_rows
        ]
        chroma.upsert_chunks(
            kb_id=document.kb_id,
            chunk_ids=chunk_ids,
            embeddings=all_embeddings,
            documents=texts,
            metadatas=metadatas,
        )

        _set_job_state(job, document, UploadJobStatus.completed, 100)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
    except Exception as exc:
        db.rollback()
        job = db.get(IngestionJob, job_id)
        if job:
            job.status = UploadJobStatus.failed.value
            job.error_code = "INGESTION_FAILED"
            job.error_message = str(exc)
            job.completed_at = datetime.now(timezone.utc)
            document = db.get(Document, job.doc_id)
            if document:
                document.status = UploadJobStatus.failed.value
            db.commit()
        raise
    finally:
        db.close()
