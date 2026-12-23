import logging
import queue
import threading

from app.database.mongo import MongoStore


logger = logging.getLogger(__name__)
EventRecord = dict[str, object]


class EventWriter:
    def __init__(self, store: MongoStore) -> None:
        self._store = store
        self._queue: queue.Queue[list[EventRecord]] = queue.Queue(maxsize=1000)
        self._stop_event = threading.Event()
        self._submit_lock = threading.Lock()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(
            target=self._run,
            name="mongo-event-writer",
            daemon=True,
        )
        self._thread.start()

    def stop(self) -> None:
        with self._submit_lock:
            self._stop_event.set()
        thread = self._thread
        if thread is not None:
            thread.join(timeout=3.0)
            if thread.is_alive():
                logger.warning("Mongo event writer did not stop within 3 seconds")
            else:
                self._thread = None

    def submit(self, events: list[EventRecord]) -> None:
        if not events:
            return
        batch = [dict(event) for event in events]
        with self._submit_lock:
            if self._stop_event.is_set():
                return
            try:
                self._queue.put_nowait(batch)
                return
            except queue.Full:
                pass

            try:
                oldest = self._queue.get_nowait()
                self._queue.task_done()
                logger.warning(
                    "Mongo event queue full; dropping oldest batch of %d event(s)",
                    len(oldest),
                )
            except queue.Empty:
                pass

            try:
                self._queue.put_nowait(batch)
            except queue.Full:
                logger.warning(
                    "Mongo event queue full; dropping incoming batch of %d event(s)",
                    len(batch),
                )

    def _run(self) -> None:
        pending: list[EventRecord] = []
        while (
            not self._stop_event.is_set()
            or pending
            or not self._queue.empty()
        ):
            if not pending:
                try:
                    pending.extend(self._queue.get(timeout=0.1))
                    self._queue.task_done()
                except queue.Empty:
                    continue

            while len(pending) < 100:
                try:
                    pending.extend(self._queue.get_nowait())
                    self._queue.task_done()
                except queue.Empty:
                    break

            batch = pending[:100]
            del pending[:100]
            try:
                self._store.insert_events(batch)
            except Exception as error:
                logger.error(
                    "Mongo event batch write failed (%s)",
                    type(error).__name__,
                )
