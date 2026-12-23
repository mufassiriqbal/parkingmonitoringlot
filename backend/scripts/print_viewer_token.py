import secrets
import sys
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
from app.video.livekit_tokens import viewer_token


def main() -> None:
    settings = get_settings()
    identity = "viewer-{}".format(secrets.token_hex(2))
    print(viewer_token(identity, settings.LIVEKIT_ROOM))


if __name__ == "__main__":
    main()
