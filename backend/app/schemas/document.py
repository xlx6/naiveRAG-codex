from datetime import datetime

from pydantic import BaseModel, ConfigDict


class DocumentOut(BaseModel):
    id: str
    kb_id: str
    filename: str
    mime_type: str
    size: int
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ChunkListItem(BaseModel):
    chunk_id: str
    chunk_index: int
    token_count: int
    page: int | None = None
    snippet: str


class JobStatusSummary(BaseModel):
    id: str
    status: str
    progress: int
    attempt: int
    error_code: str | None = None
    error_message: str | None = None
    updated_at: datetime


class DocumentChunkStatusResponse(BaseModel):
    doc_id: str
    doc_name: str
    status: str
    total_chunks: int
    offset: int
    limit: int
    latest_job: JobStatusSummary | None = None
    items: list[ChunkListItem]


class ChunkSourceItem(BaseModel):
    chunk_id: str
    chunk_index: int
    token_count: int
    page: int | None = None
    content: str


class ChunkSourceResponse(BaseModel):
    kb_id: str
    doc_id: str
    doc_name: str
    chunk: ChunkSourceItem
    prev_chunks: list[ChunkSourceItem]
    next_chunks: list[ChunkSourceItem]
