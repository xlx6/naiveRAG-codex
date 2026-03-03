from datetime import datetime

from pydantic import BaseModel, ConfigDict


class ConversationOut(BaseModel):
    id: str
    kb_id: str
    user_id: str
    title: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class MessageOut(BaseModel):
    id: str
    conversation_id: str
    role: str
    content: str
    citations_json: list[dict]
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
