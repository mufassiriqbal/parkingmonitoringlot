from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    RTSP_URL: str
    CAMERA_ID: str
    MODEL_PATH: str
    DEVICE: str
    CONF_THRESHOLD: float
    IMG_SIZE: int
    INFERENCE_EVERY_N_FRAMES: int
    MONGO_URI: str = "mongodb://localhost:27017"
    MONGO_DB: str = "parking"
    LIVEKIT_RTMP_URL: str = "rtmp://localhost:1935/x"
    LIVEKIT_URL: str = "ws://localhost:7880"
    LIVEKIT_PUBLIC_URL: str = ""
    LIVEKIT_API_KEY: str = "devkey"
    LIVEKIT_API_SECRET: str
    LIVEKIT_ROOM: str = "cam01"
    MCP_TOKEN: str = ""
    MCP_PORT: int = 8100
    FFMPEG_PATH: str = "ffmpeg"
    ADMIN_TOKEN: str
    CHAT_MODEL: str = "qwen2.5:3b"

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
