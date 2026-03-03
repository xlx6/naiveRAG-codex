from pydantic import BaseModel, Field


class Citation(BaseModel):
    doc_id: str
    doc_name: str
    chunk_id: str
    snippet: str
    page: int | None = None
    score: float


class QaRequest(BaseModel):
    conversation_id: str | None = None
    question: str = Field(min_length=1)
    top_k: int = Field(default=8, ge=1, le=20)
    stream: bool = False


class QaResponse(BaseModel):
    answer: str
    citations: list[Citation]
    conversation_id: str
    trace_id: str
