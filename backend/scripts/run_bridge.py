import sys
import time
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
from app.video.bridge import CameraBridge


def main() -> None:
    settings = get_settings()
    if not settings.INGRESS_STREAM_KEY:
        raise SystemExit(
            "INGRESS_STREAM_KEY is missing; run backend/scripts/setup_ingress.py first."
        )
    bridge = CameraBridge(
        settings.RTSP_URL,
        settings.LIVEKIT_RTMP_URL,
        settings.INGRESS_STREAM_KEY,
        ffmpeg_path=settings.FFMPEG_PATH,
    )
    bridge.start()
    print("Bridge running, Ctrl+C to stop")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        pass
    finally:
        bridge.stop()


if __name__ == "__main__":
    main()
