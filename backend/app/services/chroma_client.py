from typing import Any

import chromadb
from pathlib import Path

from app.core.config import get_settings


class ChromaService:
    def __init__(self) -> None:
        settings = get_settings()
        self.mode = settings.chroma_mode
        self.host = settings.chroma_host
        self.port = settings.chroma_port
        self.local_path = settings.chroma_local_path
        self.client = None

    def _client(self):
        if self.client is None:
            if self.mode == "local":
                Path(self.local_path).mkdir(parents=True, exist_ok=True)
                self.client = chromadb.PersistentClient(path=self.local_path)
            else:
                self.client = chromadb.HttpClient(host=self.host, port=self.port)
        return self.client

    def _collection_name(self, kb_id: str) -> str:
        return f"kb_{kb_id}"

    def get_or_create_collection(self, kb_id: str):
        return self._client().get_or_create_collection(name=self._collection_name(kb_id))

    def upsert_chunks(
        self,
        kb_id: str,
        chunk_ids: list[str],
        embeddings: list[list[float]],
        documents: list[str],
        metadatas: list[dict[str, Any]],
    ) -> None:
        collection = self.get_or_create_collection(kb_id)
        collection.upsert(ids=chunk_ids, embeddings=embeddings, documents=documents, metadatas=metadatas)

    def query(self, kb_id: str, embedding: list[float], top_n: int = 40) -> list[dict[str, Any]]:
        collection = self.get_or_create_collection(kb_id)
        result = collection.query(query_embeddings=[embedding], n_results=top_n)
        if not result["ids"]:
            return []
        rows: list[dict[str, Any]] = []
        for idx, chunk_id in enumerate(result["ids"][0]):
            metadata = result["metadatas"][0][idx] or {}
            rows.append(
                {
                    "chunk_id": chunk_id,
                    "content": result["documents"][0][idx],
                    "score": 1.0 - (result["distances"][0][idx] if result.get("distances") else 0.0),
                    "doc_id": str(metadata.get("doc_id", "")),
                    "doc_name": str(metadata.get("doc_name", "")),
                    "page": metadata.get("page"),
                    "source": "vector",
                }
            )
        return rows

    def delete_by_chunk_ids(self, kb_id: str, chunk_ids: list[str]) -> None:
        if not chunk_ids:
            return
        collection = self.get_or_create_collection(kb_id)
        collection.delete(ids=chunk_ids)
