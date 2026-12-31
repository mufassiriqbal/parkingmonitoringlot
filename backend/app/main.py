import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.chat_routes import router as chat_router
from app.api.routes import router
from app.api.video_routes import router as video_router
from app.api.voice_routes import router as voice_router
from app.core.epoch import write_new_epoch
from app.core.logging_utils import SecretRedactionFilter
from app.services.parking_service import service
from app.video.video_service import video

for _logger_name in ("", "uvicorn", "uvicorn.error", "uvicorn.access", "fastapi"):
    logging.getLogger(_logger_name).addFilter(SecretRedactionFilter())


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    write_new_epoch()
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


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "detail": [
                {"loc": list(error["loc"]), "msg": error["msg"], "type": error["type"]}
                for error in exc.errors()
            ]
        },
    )


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(
    request: Request, exc: StarletteHTTPException
) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers=exc.headers,
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error."},
    )


app.include_router(router)
app.include_router(video_router)
app.include_router(voice_router)
app.include_router(chat_router)
