import logging
import re

_RTSP_CREDENTIALS = re.compile(r"(rtsps?://[^:/@\s]+:)[^@\s]*@", re.IGNORECASE)


def mask_rtsp(url: str) -> str:
    return _RTSP_CREDENTIALS.sub(r"\1***@", url)


def _secret_values() -> list[str]:
    try:
        from app.core.config import get_settings

        settings = get_settings()
    except Exception:
        return []
    values = [
        settings.LIVEKIT_API_SECRET,
        settings.LIVEKIT_ICE_SERVERS,
        settings.ADMIN_TOKEN,
        settings.MCP_TOKEN,
        settings.API_AUTH_TOKEN,
        settings.AUTH_SECRET,
    ]
    return [value for value in values if isinstance(value, str) and len(value) >= 4]


def redact_secrets(message: str) -> str:
    result = mask_rtsp(message)
    for value in _secret_values():
        result = result.replace(value, "***")
    return result


class SecretRedactionFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_secrets(record.msg)
        args = record.args
        if isinstance(args, dict):
            record.args = {
                key: redact_secrets(value) if isinstance(value, str) else value
                for key, value in args.items()
            }
        elif isinstance(args, tuple):
            record.args = tuple(
                redact_secrets(value) if isinstance(value, str) else value
                for value in args
            )
        return True
