from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.user import User
from app.schemas.audit import AuditLogOut

router = APIRouter(prefix="/audits", tags=["audits"])


@router.get("", response_model=list[AuditLogOut])
def list_audits(
    limit: int = Query(default=100, ge=1, le=500),
    action: str | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[AuditLogOut]:
    settings = get_settings()
    threshold = datetime.now(timezone.utc) - timedelta(days=settings.retention_days)
    stmt = select(AuditLog).where(AuditLog.created_at >= threshold)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    stmt = stmt.order_by(AuditLog.created_at.desc()).limit(limit)
    rows = db.scalars(stmt).all()
    return [AuditLogOut.model_validate(row) for row in rows]
