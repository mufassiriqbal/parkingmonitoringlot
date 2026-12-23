import logging
import threading

from app.core.config import get_settings
from app.core.logging_utils import mask_rtsp
from app.video.bridge import CameraBridge
from app.video.ingress_setup import ensure_ingress, recreate_ingress


logger = logging.getLogger(__name__)
_MAX_PUBLISH_FAILURES = 3


class VideoService:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._publish_event = threading.Event()
        self._publish_failures = 0
        self._bridge: CameraBridge | None = None
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return
            self._stop_event.clear()
            self._thread = threading.Thread(
                target=self._run,
                name="video-service",
                daemon=True,
            )
            self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        self._publish_event.set()
        with self._lock:
            bridge = self._bridge
            thread = self._thread
        if bridge is not None:
            bridge.stop()
        if thread is not None and thread is not threading.current_thread():
            thread.join(timeout=6)
        with self._lock:
            if thread is self._thread and (thread is None or not thread.is_alive()):
                self._thread = None

    def _on_publish_failed(self) -> None:
        with self._lock:
            self._publish_failures += 1
        self._publish_event.set()

    def _on_publish_success(self) -> None:
        with self._lock:
            self._publish_failures = 0
        self._publish_event.set()

    def _start_bridge(
        self,
        rtsp_url: str,
        rtmp_url: str,
        stream_key: str,
        ffmpeg_path: str,
    ) -> CameraBridge:
        bridge = CameraBridge(
            rtsp_url,
            rtmp_url,
            stream_key,
            ffmpeg_path,
            on_publish_failed=self._on_publish_failed,
            on_publish_success=self._on_publish_success,
        )
        with self._lock:
            self._publish_failures = 0
            self._publish_event.clear()
            self._bridge = bridge
        bridge.start()
        return bridge

    def _run(self) -> None:
        backoff = 2.0
        while not self._stop_event.is_set():
            bridge: CameraBridge | None = None
            try:
                settings = get_settings()
                rtmp_url, stream_key = ensure_ingress(
                    settings.LIVEKIT_ROOM,
                    settings.CAMERA_ID,
                )
                if self._stop_event.is_set():
                    break

                bridge = self._start_bridge(
                    settings.RTSP_URL,
                    rtmp_url,
                    stream_key,
                    settings.FFMPEG_PATH,
                )
                logger.info(
                    "Video bridge started for room %s (source %s)",
                    settings.LIVEKIT_ROOM,
                    mask_rtsp(settings.RTSP_URL),
                )
                backoff = 2.0

                while not self._stop_event.is_set():
                    self._publish_event.wait(timeout=0.5)
                    self._publish_event.clear()
                    with self._lock:
                        failures = self._publish_failures
                    if failures < _MAX_PUBLISH_FAILURES:
                        continue

                    bridge.stop()
                    with self._lock:
                        if self._bridge is bridge:
                            self._bridge = None
                    bridge = None

                    rtmp_url, stream_key = recreate_ingress(
                        settings.LIVEKIT_ROOM,
                        settings.CAMERA_ID,
                    )
                    if self._stop_event.is_set():
                        break
                    bridge = self._start_bridge(
                        settings.RTSP_URL,
                        rtmp_url,
                        stream_key,
                        settings.FFMPEG_PATH,
                    )
                    logger.info(
                        "Video bridge started for room %s (source %s)",
                        settings.LIVEKIT_ROOM,
                        mask_rtsp(settings.RTSP_URL),
                    )
                    backoff = 2.0
            except (Exception, SystemExit) as error:
                if not self._stop_event.is_set():
                    logger.warning(
                        "Video bridge setup failed (%s); retrying in %.0f seconds",
                        type(error).__name__,
                        backoff,
                    )
            finally:
                with self._lock:
                    active_bridge = self._bridge
                    self._bridge = None
                    self._publish_failures = 0
                if active_bridge is not None:
                    active_bridge.stop()

            if self._stop_event.is_set():
                break
            if self._stop_event.wait(backoff):
                break
            backoff = min(backoff * 2, 30.0)


video = VideoService()
