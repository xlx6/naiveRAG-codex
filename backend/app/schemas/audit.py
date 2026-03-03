from datetime import datetime

from pydantic import BaseModel, ConfigDict


class AuditLogOut(BaseModel):
    id: str
    user_id: str | None = None
    action: str
    resource_type: str
    resource_id: str
    trace_id: str
    payload_json: dict
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
