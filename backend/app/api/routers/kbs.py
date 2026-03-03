from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.document import Document
from app.models.knowledge_base import KnowledgeBase
from app.models.user import User
from app.schemas.kb import KnowledgeBaseCreate, KnowledgeBaseOut, KnowledgeBaseUpdate
from app.services.audit import write_audit

router = APIRouter(prefix="/kbs", tags=["knowledge_bases"])


def _get_owned_kb(db: Session, kb_id: str, user_id: str) -> KnowledgeBase:
    kb = db.scalar(
        select(KnowledgeBase).where(
            KnowledgeBase.id == kb_id,
            KnowledgeBase.owner_id == user_id,
            KnowledgeBase.deleted_at.is_(None),
        )
    )
    if not kb:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="knowledge base not found")
    return kb


@router.post("", response_model=KnowledgeBaseOut)
def create_kb(
    payload: KnowledgeBaseCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> KnowledgeBaseOut:
    kb = KnowledgeBase(name=payload.name, description=payload.description, owner_id=current_user.id)
    db.add(kb)
    db.commit()
    db.refresh(kb)
    write_audit(
        db,
        action="kb.created",
        resource_type="kb",
        resource_id=kb.id,
        user_id=current_user.id,
        payload={"name": kb.name},
    )
    return KnowledgeBaseOut.model_validate(kb)


@router.get("", response_model=list[KnowledgeBaseOut])
def list_kbs(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> list[KnowledgeBaseOut]:
    docs_count = (
        select(Document.kb_id, func.count(Document.id).label("count"))
        .where(Document.deleted_at.is_(None))
        .group_by(Document.kb_id)
        .subquery()
    )
    stmt = (
        select(KnowledgeBase, func.coalesce(docs_count.c.count, 0))
        .outerjoin(docs_count, docs_count.c.kb_id == KnowledgeBase.id)
        .where(KnowledgeBase.owner_id == current_user.id, KnowledgeBase.deleted_at.is_(None))
        .order_by(KnowledgeBase.created_at.desc())
    )
    rows = db.execute(stmt).all()
    return [
        KnowledgeBaseOut(
            id=kb.id,
            name=kb.name,
            description=kb.description,
            owner_id=kb.owner_id,
            created_at=kb.created_at,
            updated_at=kb.updated_at,
            document_count=int(count or 0),
        )
        for kb, count in rows
    ]


@router.get("/{kb_id}", response_model=KnowledgeBaseOut)
def get_kb(
    kb_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> KnowledgeBaseOut:
    kb = _get_owned_kb(db, kb_id, current_user.id)
    count_stmt = select(func.count(Document.id)).where(Document.kb_id == kb_id, Document.deleted_at.is_(None))
    count = db.scalar(count_stmt) or 0
    return KnowledgeBaseOut(
        id=kb.id,
        name=kb.name,
        description=kb.description,
        owner_id=kb.owner_id,
        created_at=kb.created_at,
        updated_at=kb.updated_at,
        document_count=int(count),
    )


@router.patch("/{kb_id}", response_model=KnowledgeBaseOut)
def update_kb(
    kb_id: str,
    payload: KnowledgeBaseUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> KnowledgeBaseOut:
    kb = _get_owned_kb(db, kb_id, current_user.id)
    if payload.name is not None:
        kb.name = payload.name
    if payload.description is not None:
        kb.description = payload.description
    db.commit()
    db.refresh(kb)
    write_audit(
        db,
        action="kb.updated",
        resource_type="kb",
        resource_id=kb.id,
        user_id=current_user.id,
        payload={"name": kb.name},
    )
    count = db.scalar(select(func.count(Document.id)).where(Document.kb_id == kb_id, Document.deleted_at.is_(None))) or 0
    return KnowledgeBaseOut(
        id=kb.id,
        name=kb.name,
        description=kb.description,
        owner_id=kb.owner_id,
        created_at=kb.created_at,
        updated_at=kb.updated_at,
        document_count=int(count),
    )


@router.delete("/{kb_id}")
def delete_kb(
    kb_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, str]:
    kb = _get_owned_kb(db, kb_id, current_user.id)
    kb.deleted_at = datetime.now(timezone.utc)
    db.commit()
    write_audit(
        db,
        action="kb.deleted",
        resource_type="kb",
        resource_id=kb.id,
        user_id=current_user.id,
        payload={"name": kb.name},
    )
    return {"status": "ok"}
