import platform
import sys
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))


def main() -> int:
    print("Python version: {}".format(platform.python_version()))

    try:
        import torch
    except ImportError:
        print(
            "ERROR: PyTorch is not installed. Install the CUDA-enabled PyTorch build.",
            file=sys.stderr,
        )
        return 1

    print("torch version: {}".format(torch.__version__))
    cuda_available = torch.cuda.is_available()
    print("CUDA available = {}".format(cuda_available))
    if cuda_available:
        print("GPU name: {}".format(torch.cuda.get_device_name(0)))
    else:
        print("GPU name: unavailable")

    try:
        import cv2
    except ImportError:
        print(
            "ERROR: OpenCV is not installed. Install backend requirements.",
            file=sys.stderr,
        )
        return 1

    print("OpenCV version: {}".format(cv2.__version__))

    try:
        from app.core.config import get_settings
    except ImportError:
        print(
            "ERROR: Backend dependencies are not installed. Install backend requirements.",
            file=sys.stderr,
        )
        return 1

    settings = get_settings()
    model_path = (BACKEND_DIR / settings.MODEL_PATH).resolve()
    if not cuda_available:
        print(
            "ERROR: CUDA is unavailable. Check the CUDA-enabled PyTorch install "
            "and GPU driver.",
            file=sys.stderr,
        )
        return 1
    if not model_path.is_file():
        print("ERROR: YOLO model file not found: {}".format(model_path), file=sys.stderr)
        return 1

    try:
        from ultralytics import YOLO
    except ImportError:
        print(
            "ERROR: Ultralytics is not installed. Install backend requirements.",
            file=sys.stderr,
        )
        return 1

    model = YOLO(str(model_path)).to("cuda:{}".format(settings.DEVICE))
    names = model.names
    print("Model names: {}".format(names))
    class_names = names.values() if isinstance(names, dict) else names
    missing_classes = {"car", "bike", "free"} - {
        str(name).lower() for name in class_names
    }
    if missing_classes:
        print(
            "ERROR: YOLO model is missing required classes: {}".format(
                ", ".join(sorted(missing_classes))
            ),
            file=sys.stderr,
        )
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
