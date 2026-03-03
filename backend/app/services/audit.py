import uuid

from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog


def write_audit(
    db: Session,
    *,
    action: str,
    resource_type: str,
    resource_id: str,
    user_id: str | None = None,
    payload: dict | None = None,
    trace_id: str | None = None,
) -> str:
    trace = trace_id or str(uuid.uuid4())
    event = AuditLog(
        user_id=user_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        trace_id=trace,
        payload_json=payload or {},
    )
    db.add(event)
    db.commit()
    return trace
