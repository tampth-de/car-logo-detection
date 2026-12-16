import threading

import torch
from PIL import ImageOps

from src.inference.car_color import CarColor
from src.inference.models import (
    MIN_CONFIDENCE,
    VEHICLE_CLASSES,
    load_efficientnet,
    load_resnet,
    load_yolo,
    square_view,
)
from src.inference.video import process_video
from src.knowledge.cars import KINDS, VINFAST_BODY, kind_of, split_name

MODELS = {
    "b4": "EfficientNet-B4 (202 loại, có VinFast)",
    "resnet": "ResNet50 (196 loại, không có VinFast)",
}
MAX_VEHICLES = 6
MIN_VEHICLE_PX = 60
MIN_AREA_VS_LARGEST = 0.12
MIN_VINFAST_KIND_CONFIDENCE = 0.25
CROP_PADDING = 0.08

VIEW_380, VIEW_320 = square_view(380), square_view(320)


class Recognizer:
    def __init__(self):
        efficientnet, self.labels = load_efficientnet()
        self._models = {"b4": efficientnet, "resnet": load_resnet()}
        self._image_detector = load_yolo()
        self._video_detector = load_yolo()
        self._color = CarColor()
        self._kinds = [kind_of(label) for label in self.labels]
        self._image_lock = threading.Lock()
        self._video_lock = threading.Lock()

    def image(self, img, model="b4"):
        img = ImageOps.exif_transpose(img).convert("RGB")
        with self._image_lock:
            boxes = self._find_vehicles(img)
            if boxes:
                vehicles = [self._describe(img, box, model, CROP_PADDING) for box in boxes]
            else:
                vehicles = [self._describe(img, (0, 0, img.width, img.height), model)]
        return {"width": img.width, "height": img.height, "found": bool(boxes), "vehicles": vehicles}

    def video(self, path, output_path, model="b4", frame_skip=2, on_progress=None):
        with self._video_lock:
            cars = process_video(
                path,
                output_path,
                self._video_detector,
                self._models[model],
                self.labels,
                frame_skip,
                on_progress,
            )
        for car in cars:
            car["brand"], car["model"], car["year"] = split_name(car["full_name"])
            car["kind"] = kind_of(car["full_name"])
            car["color"] = self._color.read(car["crop"])
        return cars

    def _find_vehicles(self, img):
        result = self._image_detector(
            img, classes=VEHICLE_CLASSES, conf=0.3, agnostic_nms=True, verbose=False
        )[0]
        boxes = sorted(result.boxes.xyxy.tolist(), key=box_area, reverse=True)
        return [
            (x1, y1, x2, y2)
            for x1, y1, x2, y2 in boxes
            if min(x2 - x1, y2 - y1) >= MIN_VEHICLE_PX
            and box_area((x1, y1, x2, y2)) >= MIN_AREA_VS_LARGEST * box_area(boxes[0])
        ][:MAX_VEHICLES]

    def _describe(self, img, box, model, padding=0.0):
        x1, y1, x2, y2 = box
        pad_x, pad_y = padding * (x2 - x1), padding * (y2 - y1)
        crop = img.crop(
            (
                int(max(0, x1 - pad_x)),
                int(max(0, y1 - pad_y)),
                int(min(img.width, x2 + pad_x)),
                int(min(img.height, y2 + pad_y)),
            )
        )
        probs = self._classify(crop, model)
        top = self._top(probs)
        return {
            "box": list(box),
            "crop": crop,
            "top": top,
            "confident": top[0]["prob"] >= MIN_CONFIDENCE,
            "kind": self._body_kind(probs, top[0]),
            "color": self._color.read(crop),
        }

    def _classify(self, crop, model):
        net = self._models[model]
        with torch.inference_mode():
            probs = [net(torch.stack([VIEW_380(crop), VIEW_380(ImageOps.mirror(crop))])).softmax(1)]
            if model == "b4":
                probs.append(net(VIEW_320(crop).unsqueeze(0)).softmax(1))
            return torch.cat(probs).mean(0)

    def _top(self, probs, count=5):
        best = probs.topk(count)
        top = []
        for prob, index in zip(best.values.tolist(), best.indices.tolist()):
            brand, model, year = split_name(self.labels[index])
            top.append(
                {"name": self.labels[index], "brand": brand, "model": model, "year": year, "prob": prob}
            )
        return top

    def _body_kind(self, probs, best):
        kind = kind_of(best["name"])
        if best["prob"] >= (MIN_VINFAST_KIND_CONFIDENCE if kind in VINFAST_BODY else MIN_CONFIDENCE):
            return kind
        scores = dict.fromkeys(KINDS, 0.0)
        for prob, label_kind in zip(probs.tolist(), self._kinds):
            scores[VINFAST_BODY.get(label_kind, label_kind)] += prob
        return max(scores, key=scores.get)


def box_area(box):
    x1, y1, x2, y2 = box
    return (x2 - x1) * (y2 - y1)
