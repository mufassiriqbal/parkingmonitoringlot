from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.chat_routes import router as chat_router
from app.api.routes import router
from app.api.video_routes import router as video_router
from app.services.parking_service import service
from app.video.video_service import video


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    try:
        service.start()
        video.start()
        yield
    finally:
        try:
            video.stop()
        finally:
            service.stop()


app = FastAPI(lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "https://omnisight.pihof.com",
        "http://omnisight.pihof.com",
        "http://localhost",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(router)
app.include_router(video_router)
app.include_router(chat_router)
