from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import get_password_hash
from app.models.user import User


def init_db(db: Session) -> None:
    settings = get_settings()
    stmt = select(User).where(User.username == settings.default_admin_username)
    user = db.scalar(stmt)
    if user:
        return
    user = User(
        username=settings.default_admin_username,
        email=settings.default_admin_email,
        hashed_password=get_password_hash(settings.default_admin_password),
        is_active=True,
    )
    db.add(user)
    db.commit()
