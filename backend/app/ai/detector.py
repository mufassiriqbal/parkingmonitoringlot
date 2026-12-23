from dataclasses import dataclass
from pathlib import Path
import time

import cv2
import numpy as np
import torch
from ultralytics import YOLO


@dataclass(frozen=True)
class Detection:
    class_name: str
    confidence: float
    x1: int
    y1: int
    x2: int
    y2: int


class VehicleDetector:
    def __init__(
        self, model_path: Path, device: str, conf: float, imgsz: int
    ) -> None:
        self._device = device
        self._conf = conf
        self._imgsz = imgsz
        self._model = YOLO(str(model_path))

        warmup_frame = np.zeros((640, 640, 3), dtype=np.uint8)
        with torch.inference_mode():
            self._model.predict(
                warmup_frame,
                conf=self._conf,
                imgsz=self._imgsz,
                device=self._device,
                verbose=False,
            )

    def detect(self, frame: np.ndarray) -> tuple[list[Detection], float]:
        start_time = time.perf_counter()
        detections: list[Detection] = []

        with torch.inference_mode():
            results = self._model.predict(
                frame,
                conf=self._conf,
                imgsz=self._imgsz,
                device=self._device,
                verbose=False,
            )

        for result in results:
            boxes = result.boxes
            if boxes is None:
                continue

            coordinates = boxes.xyxy.cpu().tolist()
            class_ids = boxes.cls.cpu().tolist()
            confidences = boxes.conf.cpu().tolist()
            for box, class_id, confidence in zip(
                coordinates, class_ids, confidences
            ):
                detections.append(
                    Detection(
                        class_name=self._model.names[int(class_id)],
                        confidence=float(confidence),
                        x1=int(box[0]),
                        y1=int(box[1]),
                        x2=int(box[2]),
                        y2=int(box[3]),
                    )
                )

        inference_ms = (time.perf_counter() - start_time) * 1000
        return detections, inference_ms


def draw_detections(
    frame: np.ndarray, detections: list[Detection]
) -> np.ndarray:
    output = frame.copy()
    colors = {
        "car": (0, 255, 0),
        "bike": (0, 165, 255),
        "free": (128, 128, 128),
    }

    for detection in detections:
        color = colors.get(detection.class_name.lower(), (128, 128, 128))
        cv2.rectangle(
            output,
            (detection.x1, detection.y1),
            (detection.x2, detection.y2),
            color,
            2,
        )
        label = "{} {:.0f}%".format(
            detection.class_name, detection.confidence * 100
        )
        cv2.putText(
            output,
            label,
            (detection.x1, max(detection.y1 - 5, 15)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            color,
            2,
        )

    return output
