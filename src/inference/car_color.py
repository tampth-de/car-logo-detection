import threading

import cv2
import numpy as np

from src.inference.models import VEHICLE_CLASSES, load_yolo

COLORS = {
    "White": "#DDE0E1",
    "Silver": "#9DA4AA",
    "Grey": "#565C63",
    "Black": "#101215",
    "Red": "#B30B12",
    "Orange": "#DB5209",
    "Yellow": "#EDB200",
    "Green": "#1F6B3C",
    "Blue": "#123F9E",
    "Teal": "#1B8C8E",
    "Brown": "#5A3A24",
    "Beige": "#A89470",
    "Purple": "#4E2A78",
}
SEGMENT_SIZE = 320
MAX_PIXELS = 6000
CLUSTERS = 6
COLORFUL_CHROMA = 14


class CarColor:
    def __init__(self):
        self._segmenter = load_yolo("yolo11n-seg.pt")
        self._lock = threading.Lock()

    def read(self, crop):
        img = crop.copy()
        img.thumbnail((SEGMENT_SIZE, SEGMENT_SIZE))
        mask = self._car_mask(img)
        pixels = np.asarray(img)[mask & body_band(mask)]
        name = color_name(main_color(pixels))
        if name in ("Black", "Grey") and is_dark_green(pixels):
            name = "Green"
        return {"name": name, "hex": COLORS[name]}

    def _car_mask(self, img):
        width, height = img.size
        mask = np.zeros((height, width), np.uint8)
        with self._lock:
            result = self._segmenter(
                img, classes=VEHICLE_CLASSES, imgsz=SEGMENT_SIZE, conf=0.15, retina_masks=True, verbose=False
            )[0]
        if result.masks is not None:
            masks = result.masks.data.cpu().numpy() > 0.5
            largest = masks[masks.sum((1, 2)).argmax()].astype(np.uint8)
            mask = cv2.erode(largest, np.ones((3, 3), np.uint8), iterations=max(1, width // 80))
        if mask.sum() < 200:
            mask[int(height * 0.3) : int(height * 0.75), int(width * 0.15) : int(width * 0.85)] = 1
        return mask > 0


def body_band(mask):
    rows = np.where(mask.any(1))[0]
    top, height = rows[0], rows[-1] - rows[0]
    band = np.zeros_like(mask)
    band[int(top + height * 0.28) : int(top + height * 0.76)] = True
    return band


def to_lab(pixels):
    return cv2.cvtColor(pixels[None].astype(np.float32) / 255, cv2.COLOR_RGB2LAB)[0]


def main_color(pixels):
    if len(pixels) > MAX_PIXELS:
        pixels = pixels[:: len(pixels) // MAX_PIXELS + 1]
    lab = to_lab(pixels)
    cv2.setRNGSeed(1)
    _, owner, centers = cv2.kmeans(lab, min(CLUSTERS, len(lab)), None, (3, 20, 0.5), 2, cv2.KMEANS_PP_CENTERS)
    share = np.bincount(owner.ravel(), minlength=len(centers)) / len(owner)
    light, chroma = centers[:, 0], np.hypot(centers[:, 1], centers[:, 2])
    hue = np.degrees(np.arctan2(centers[:, 2], centers[:, 1])) % 360

    best, best_score = centers[0], -1
    for i in range(len(centers)):
        if chroma[i] > COLORFUL_CHROMA:
            same = (chroma > 10) & (np.abs((hue - hue[i] + 180) % 360 - 180) < 28)
            weight = 1 + min(chroma[i], 60) / 30
        else:
            same = (chroma <= COLORFUL_CHROMA) & (np.abs(light - light[i]) < 16)
            weight = 0.35 + 0.65 * min(1, light[i] / 45)
        score = share[same].sum() * weight
        if score > best_score:
            best, best_score = np.average(centers[same], axis=0, weights=share[same]), score
    return best


def is_dark_green(pixels):
    lab = to_lab(pixels)
    dark = lab[(lab[:, 0] > 8) & (lab[:, 0] < 48)]
    return len(dark) > 200 and ((dark[:, 1] < -4) & (dark[:, 2] > -7)).mean() > 0.30


def color_name(lab):
    light, a, b = lab
    chroma, hue = np.hypot(a, b), np.degrees(np.arctan2(b, a)) % 360
    if chroma < 9 or (chroma < 14 and (light > 72 or light < 20)):
        return "White" if light > 74 else "Silver" if light > 50 else "Grey" if light > 27 else "Black"
    if light < 11:
        return "Black"
    if 200 <= hue < 300 and chroma < 18 and light > 55:
        return "Silver"
    if 225 <= hue < 300 or (300 <= hue < 315 and chroma > 45):
        return "Blue"
    if 185 <= hue < 225:
        return "Teal"
    if 110 <= hue < 185:
        return "Green"
    if 300 <= hue < 335:
        return "Purple"
    if hue >= 335 or hue < 34:
        return "Red"
    if hue < 66 and chroma > 42:
        return "Orange" if hue > 42 else "Red"
    if hue < 66 or chroma < 32:
        return "Beige" if light > 45 else "Brown"
    return "Yellow"
