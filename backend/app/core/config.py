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
    LIVEKIT_ICE_SERVERS: str = ""
    LIVEKIT_API_KEY: str = "devkey"
    LIVEKIT_API_SECRET: str
    LIVEKIT_ROOM: str = "cam01"
    MCP_TOKEN: str = ""
    MCP_PORT: int = 8100
    FFMPEG_PATH: str = "ffmpeg"
    ADMIN_TOKEN: str = ""
    CHAT_MODEL: str = "qwen2.5:3b"
    DEEPGRAM_API_KEY: str = ""
    DEEPGRAM_LANGUAGE: str = "en"
    TTS_VOICE: str = "aura-2-thalia-en"
    API_AUTH_TOKEN: str = ""
    ADMIN_EMAIL: str = ""
    ADMIN_EMAILS: str = ""
    AUTH_SECRET: str = ""
    AUTH_EPOCH_FILE: str = ""

    _SECRET_FIELDS = frozenset(
        {
            "RTSP_URL",
            "LIVEKIT_API_SECRET",
            "LIVEKIT_ICE_SERVERS",
            "ADMIN_TOKEN",
            "ADMIN_EMAIL",
            "MCP_TOKEN",
            "API_AUTH_TOKEN",
            "DEEPGRAM_API_KEY",
            "AUTH_SECRET",
        }
    )

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
    )

    def __repr__(self) -> str:
        fields = ", ".join(
            f"{name}=<redacted>" if name in self._SECRET_FIELDS else f"{name}={getattr(self, name)!r}"
            for name in type(self).model_fields
        )
        return f"{type(self).__name__}({fields})"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
