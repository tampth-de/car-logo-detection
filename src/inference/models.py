import json
from pathlib import Path

import timm
import torch
from torchvision import transforms
from ultralytics import YOLO

ROOT = Path(__file__).resolve().parents[2]
MODELS_DIR = ROOT / "models"
STANFORD_LABELS = json.loads((ROOT / "src" / "knowledge" / "stanford_cars.json").read_text(encoding="utf-8"))

VEHICLE_CLASSES = [2, 5, 7]
MIN_CONFIDENCE = 0.40


def load_weights(name):
    path = MODELS_DIR / name
    if not path.exists():
        raise FileNotFoundError(f"Thiếu file models/{name}. Xem cách tải trong README.md, mục Cài đặt.")
    return torch.load(path, map_location="cpu")


def load_efficientnet():
    checkpoint = load_weights("efficientnet_b4_vinfast_tuned.pth")
    state = dict(checkpoint["state_dict"])
    for part in ("weight", "bias"):
        heads = [state.pop(f"classifier.{head}.{part}") for head in ("head_old", "head_new")]
        state[f"classifier.{part}"] = torch.cat(heads)
    labels = STANFORD_LABELS + [f"VinFast {name}" for name in checkpoint["new_classes"]]
    model = timm.create_model("efficientnet_b4", num_classes=len(labels))
    model.load_state_dict(state)
    return model.eval(), labels


def load_resnet():
    model = timm.create_model("resnet50", num_classes=len(STANFORD_LABELS))
    model.load_state_dict(load_weights("resnet50_robust_best.pth"))
    return model.eval()


def load_yolo(name="yolo11n.pt"):
    return YOLO(str(MODELS_DIR / name))


def square_view(size):
    return transforms.Compose(
        [
            transforms.Resize((size, size)),
            transforms.ToTensor(),
            transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
        ]
    )
