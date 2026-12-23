import sys
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
from app.video.ingress_setup import ensure_ingress


def write_stream_key(path: Path, stream_key: str) -> None:
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    updated: list[str] = []
    replaced = False
    for line in lines:
        if line.startswith("INGRESS_STREAM_KEY="):
            if not replaced:
                updated.append("INGRESS_STREAM_KEY={}".format(stream_key))
                replaced = True
        else:
            updated.append(line)
    if not replaced:
        updated.append("INGRESS_STREAM_KEY={}".format(stream_key))
    path.write_text("\n".join(updated) + "\n", encoding="utf-8")


def main() -> None:
    settings = get_settings()
    rtmp_url, stream_key = ensure_ingress(
        settings.LIVEKIT_ROOM,
        settings.CAMERA_ID,
    )
    write_stream_key(BACKEND_DIR / ".env", stream_key)
    print(rtmp_url)
    print("Ingress ready")


if __name__ == "__main__":
    main()
