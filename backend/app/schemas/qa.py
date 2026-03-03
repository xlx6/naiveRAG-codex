from pydantic import BaseModel, Field


class Citation(BaseModel):
    doc_id: str
    doc_name: str
    chunk_id: str
    snippet: str
    page: int | None = None
    score: float


class TraceCandidate(BaseModel):
    chunk_id: str
    doc_id: str
    doc_name: str
    snippet: str
    page: int | None = None
    score: float
    rank: int
    source: str


class QaDebugTrace(BaseModel):
    normalized_query: str
    vector_candidates: list[TraceCandidate]
    keyword_candidates: list[TraceCandidate]
    rrf_candidates: list[TraceCandidate]
    rerank_candidates: list[TraceCandidate]


class QaRequest(BaseModel):
    conversation_id: str | None = None
    question: str = Field(min_length=1)
    top_k: int = Field(default=8, ge=1, le=20)
    stream: bool = False
    debug: bool = False


class QaResponse(BaseModel):
    answer: str
    citations: list[Citation]
    conversation_id: str
    trace_id: str
    debug_trace: QaDebugTrace | None = None
