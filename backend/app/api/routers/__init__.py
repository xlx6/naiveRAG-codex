from fastapi import APIRouter

from app.api.routers.audits import router as audits_router
from app.api.routers.auth import router as auth_router
from app.api.routers.conversations import router as conversations_router
from app.api.routers.documents import router as documents_router
from app.api.routers.health import router as health_router
from app.api.routers.jobs import router as jobs_router
from app.api.routers.kbs import router as kbs_router
from app.api.routers.qa import router as qa_router

api_router = APIRouter()
api_router.include_router(auth_router)
api_router.include_router(kbs_router)
api_router.include_router(documents_router)
api_router.include_router(jobs_router)
api_router.include_router(qa_router)
api_router.include_router(conversations_router)
api_router.include_router(audits_router)
api_router.include_router(health_router)
