from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.schemas.common import UploadJobStatus


class JobOut(BaseModel):
    id: str
    doc_id: str
    status: UploadJobStatus
    progress: int
    error_code: str | None = None
    error_message: str | None = None
    attempt: int
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class RetryJobResponse(BaseModel):
    job_id: str
    status: UploadJobStatus
