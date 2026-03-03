from collections import defaultdict
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.models.chunk import Chunk
from app.models.document import Document
from app.services.chroma_client import ChromaService
from app.services.qwen_client import QwenClient


def normalize_query(query: str) -> str:
    return " ".join(query.strip().split())


def rrf_fuse(ranked_lists: list[list[dict[str, Any]]], k: int = 60) -> list[dict[str, Any]]:
    scores = defaultdict(float)
    payloads: dict[str, dict[str, Any]] = {}
    for lst in ranked_lists:
        for rank, item in enumerate(lst, start=1):
            key = item["chunk_id"]
            payloads[key] = item
            scores[key] += 1.0 / (k + rank)
    return sorted(
        [dict(payloads[cid], score=scores[cid]) for cid in scores],
        key=lambda item: item["score"],
        reverse=True,
    )


class RetrievalService:
    def __init__(self) -> None:
        self.qwen = QwenClient()
        self.chroma = ChromaService()

    def _keyword_recall(self, db: Session, kb_id: str, query: str, top_n: int = 40) -> list[dict[str, Any]]:
        terms = [term for term in query.split(" ") if term]
        if not terms:
            return []
        conditions = [Chunk.content.ilike(f"%{term}%") for term in terms]
        stmt = (
            select(Chunk, Document.filename)
            .join(Document, Document.id == Chunk.doc_id)
            .where(and_(Chunk.kb_id == kb_id, Document.deleted_at.is_(None), or_(*conditions)))
            .order_by(Chunk.token_count.desc())
            .limit(top_n)
        )
        rows = db.execute(stmt).all()
        return [
            {
                "chunk_id": chunk.id,
                "content": chunk.content,
                "score": 0.5,
                "doc_id": chunk.doc_id,
                "doc_name": filename,
                "page": chunk.page,
                "source": "keyword",
            }
            for chunk, filename in rows
        ]

    def retrieve(self, db: Session, kb_id: str, query: str, top_k: int = 8) -> list[dict[str, Any]]:
        normalized = normalize_query(query)
        query_embedding = self.qwen.embed([normalized], text_type="query")[0]
        vector_rows = self.chroma.query(kb_id, query_embedding, top_n=40)
        keyword_rows = self._keyword_recall(db, kb_id, normalized, top_n=40)
        merged = rrf_fuse([vector_rows, keyword_rows])
        reranked = self.qwen.rerank(normalized, merged)
        return reranked[:top_k]

    def count_kb_documents(self, db: Session, kb_id: str) -> int:
        stmt = select(func.count(Document.id)).where(Document.kb_id == kb_id, Document.deleted_at.is_(None))
        return int(db.scalar(stmt) or 0)
