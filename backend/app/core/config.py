from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    RTSP_URL: str
    CAMERA_ID: str
    MODEL_PATH: str
    DEVICE: int
    CONF_THRESHOLD: float
    IMG_SIZE: int
    INFERENCE_EVERY_N_FRAMES: int
    MONGO_URI: str = "mongodb://localhost:27017"
    MONGO_DB: str = "parking"
    LIVEKIT_RTMP_URL: str = "rtmp://localhost:1935/x"
    LIVEKIT_URL: str = "ws://localhost:7880"
    LIVEKIT_API_KEY: str = "devkey"
    LIVEKIT_API_SECRET: str = "secret"
    LIVEKIT_ROOM: str = "cam01"
    INGRESS_STREAM_KEY: str = ""
    FFMPEG_PATH: str = "ffmpeg"

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
