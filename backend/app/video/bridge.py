import logging
import re
import subprocess
import threading
import time
from collections import deque
from pathlib import Path
from typing import Callable

from app.core.logging_utils import mask_rtsp


logger = logging.getLogger(__name__)


class CameraBridge:
    def __init__(
        self,
        rtsp_url: str,
        rtmp_base_url: str,
        stream_key: str,
        ffmpeg_path: str = "ffmpeg",
        on_publish_failed: Callable[[], None] | None = None,
        on_publish_success: Callable[[], None] | None = None,
    ) -> None:
        self._rtsp_url = rtsp_url
        self._rtmp_base_url = rtmp_base_url
        self._stream_key = stream_key
        self._ffmpeg_path = ffmpeg_path
        self._on_publish_failed = on_publish_failed
        self._on_publish_success = on_publish_success
        self._stop_event = threading.Event()
        self._process_lock = threading.Lock()
        self._process: subprocess.Popen[str] | None = None
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        if self._ffmpeg_path != "ffmpeg" and not Path(self._ffmpeg_path).is_file():
            logger.error("FFmpeg not found at %s", self._ffmpeg_path)
            raise SystemExit(1)
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._run,
            name="camera-bridge",
            daemon=True,
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        with self._process_lock:
            process = self._process
        if process is not None and process.poll() is None:
            self._terminate_process(process)
        if self._thread is not None:
            self._thread.join(timeout=6)
            if self._thread.is_alive():
                logger.warning("Camera bridge thread did not stop within 6 seconds")

    def _run(self) -> None:
        backoff = 2.0
        while not self._stop_event.is_set():
            started_at = time.monotonic()
            target = "{}/{}".format(
                self._rtmp_base_url.rstrip("/"),
                self._stream_key,
            )
            command = [
                self._ffmpeg_path,
                "-rtsp_transport",
                "tcp",
                "-i",
                self._rtsp_url,
                "-an",
                "-c:v",
                "copy",
                "-f",
                "flv",
                target,
            ]
            try:
                process = subprocess.Popen(
                    command,
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.PIPE,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    bufsize=1,
                )
            except OSError as error:
                logger.error(
                    "Could not start FFmpeg (input=%s, output=%s): %s",
                    self._redact(self._rtsp_url),
                    self._redact(target),
                    self._redact(str(error)),
                )
                if self._stop_event.wait(backoff):
                    break
                backoff = min(backoff * 2, 15.0)
                continue

            stderr_lines: deque[str] = deque(maxlen=5)
            stderr_thread = threading.Thread(
                target=self._drain_stderr,
                args=(process, stderr_lines),
                name="camera-bridge-stderr",
                daemon=True,
            )
            with self._process_lock:
                self._process = process
            if self._stop_event.is_set():
                self._terminate_process(process)
            logger.info(
                "Starting FFmpeg bridge (input=%s, output=%s)",
                self._redact(self._rtsp_url),
                self._redact(target),
            )
            stderr_thread.start()

            while process.poll() is None and not self._stop_event.is_set():
                try:
                    process.wait(timeout=0.2)
                except subprocess.TimeoutExpired:
                    continue
            if process.poll() is None:
                process.wait()

            exit_code = process.wait()
            stderr_thread.join()
            runtime = time.monotonic() - started_at
            logger.warning(
                "FFmpeg exited with code %d; last stderr lines: %s",
                exit_code,
                " | ".join(stderr_lines),
            )
            with self._process_lock:
                if self._process is process:
                    self._process = None

            if self._stop_event.is_set():
                break
            if runtime >= 30:
                backoff = 2.0
            if self._stop_event.wait(backoff):
                break
            backoff = min(backoff * 2, 15.0)

    def _drain_stderr(
        self,
        process: subprocess.Popen[str],
        lines: deque[str],
    ) -> None:
        if process.stderr is None:
            return
        for line in process.stderr:
            message = line.rstrip()
            lines.append(self._redact(message))
            if "publish failed" in message.casefold():
                if self._on_publish_failed is not None:
                    self._on_publish_failed()
            elif re.match(r"frame=\s*[1-9]\d*\b", message.lstrip()):
                if self._on_publish_success is not None:
                    self._on_publish_success()

    def _redact(self, value: str) -> str:
        redacted = mask_rtsp(value)
        if self._stream_key:
            redacted = redacted.replace(self._stream_key, "***")
        return redacted

    @staticmethod
    def _terminate_process(process: subprocess.Popen[str]) -> None:
        try:
            process.terminate()
        except OSError:
            if process.poll() is None:
                logger.warning("Could not terminate FFmpeg process")
                return
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            try:
                process.kill()
            except OSError:
                logger.warning("Could not kill FFmpeg process")
                return
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                logger.error("FFmpeg process did not exit after being killed")
