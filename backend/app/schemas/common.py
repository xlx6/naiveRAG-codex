from enum import Enum

from pydantic import BaseModel


class UploadJobStatus(str, Enum):
    pending = "pending"
    parsing = "parsing"
    chunking = "chunking"
    embedding = "embedding"
    indexing = "indexing"
    completed = "completed"
    failed = "failed"


class IngestError(BaseModel):
    code: str
    message: str
    retryable: bool
    details: dict | None = None
