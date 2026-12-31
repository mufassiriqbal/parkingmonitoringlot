import os
import secrets
from pathlib import Path
from tempfile import NamedTemporaryFile

from app.core.config import get_settings

EPOCH_FILE = Path(get_settings().AUTH_EPOCH_FILE)
if not EPOCH_FILE.is_absolute():
    raise ValueError("AUTH_EPOCH_FILE must be an absolute path")


def write_new_epoch() -> str:
    epoch = secrets.token_urlsafe(32)
    with NamedTemporaryFile(
        mode="w", dir=EPOCH_FILE.parent, prefix=EPOCH_FILE.name + ".", delete=False
    ) as temp:
        try:
            temp.write(epoch)
            temp.close()
            os.replace(temp.name, EPOCH_FILE)
        finally:
            Path(temp.name).unlink(missing_ok=True)
    return epoch


def read_epoch() -> str | None:
    try:
        return EPOCH_FILE.read_text(encoding="utf-8").strip() or None
    except FileNotFoundError:
        return None
