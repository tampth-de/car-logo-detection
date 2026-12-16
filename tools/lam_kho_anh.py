import argparse
import json
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps, ImageStat
from tqdm import tqdm

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.inference.models import STANFORD_LABELS, VEHICLE_CLASSES, load_yolo
from src.knowledge.cars import GARAGE, split_name

TILE_SIZE = 256, 168
GALLERY_SIZE = 480, 315
GALLERY_COUNT = 3
GALLERY_CHOICES = 12
DARK_BRIGHTNESS = 55
COLUMNS = 16
PHOTOS_PER_CAR = 22
TRAIN_PHOTOS = ROOT / "data" / "raw" / "train"
OUT = ROOT / "app" / "static" / "scene"
GALLERY = OUT / "photos"
VINFAST_LABELS = [f"VinFast {kind.upper()}" for kind in GARAGE if kind.startswith("vf")]


def crop_car(img, box, size):
    ratio = size[0] / size[1]
    x1, y1, x2, y2 = box
    width, height = (x2 - x1) * 1.10, (y2 - y1) * 1.16
    width, height = max(width, height * ratio), max(height, width / ratio)
    shrink = min(1, img.width / width, img.height / height)
    center_x, center_y = (x1 + x2) / 2, (y1 + y2) / 2 - height * 0.01
    width, height = width * shrink, height * shrink
    left = min(max(0, center_x - width / 2), img.width - width)
    top = min(max(0, center_y - height / 2), img.height - height)
    return img.crop((left, top, left + width, top + height)).resize(size, Image.LANCZOS)


def score_photo(img, boxes, main):
    x1, y1, x2, y2 = boxes.xyxy[main].tolist()
    width, height = x2 - x1, y2 - y1
    areas = [(b[2] - b[0]) * (b[3] - b[1]) for b in boxes.xyxy.tolist()]
    share = areas[main] / (img.width * img.height)
    cut_edges = (x1 < 3) + (y1 < 3) + (x2 > img.width - 3) + (y2 > img.height - 3)
    other_cars = sum(area > areas[main] * 0.12 for i, area in enumerate(areas) if i != main)
    angled_view = 1 - min(1, abs(width / height - 1.75) / 0.9)
    brightness = ImageStat.Stat(img.crop((x1, y1, x2, y2)).convert("L")).mean[0]
    return (
        2 * angled_view
        + 1.6 * min(1, width / 420)
        + (0.34 < share < 0.82)
        + float(boxes.conf[main])
        - 0.8 * cut_edges
        - 0.7 * other_cars
        - 2 * (brightness < DARK_BRIGHTNESS)
    )


def rank_photos(files, detector):
    ranked = []
    for file in files:
        try:
            img = ImageOps.exif_transpose(Image.open(file)).convert("RGB")
        except OSError:
            continue
        boxes = detector(img, classes=VEHICLE_CLASSES, conf=0.3, verbose=False)[0].boxes
        if not len(boxes):
            continue
        main = int((boxes.xywh[:, 2] * boxes.xywh[:, 3]).argmax())
        ranked.append((score_photo(img, boxes, main), img, boxes.xyxy[main].tolist()))
    ranked.sort(key=lambda photo: photo[0], reverse=True)
    return [(img, box) for _, img, box in ranked]


def gallery_strip(photos):
    tiles = [crop_car(img, box, GALLERY_SIZE) for img, box in photos[:GALLERY_CHOICES]]
    looks = [np.asarray(tile.convert("LAB").resize((24, 16)), np.float32) for tile in tiles]
    chosen = [0]
    while len(chosen) <= GALLERY_COUNT and len(chosen) < len(tiles):
        others = [i for i in range(len(tiles)) if i not in chosen]
        chosen.append(max(others, key=lambda i: min(np.abs(looks[i] - looks[j]).mean() for j in chosen)))
    width, height = GALLERY_SIZE
    strip = Image.new("RGB", (width * GALLERY_COUNT, height), "#101215")
    for i, index in enumerate(chosen[1:]):
        strip.paste(tiles[index], (i * width, 0))
    return strip


def vinfast_tile(folder, name):
    file = folder / f"{name.split()[-1].lower()}.png" if folder else None
    if not file or not file.exists():
        return None
    return Image.open(file).convert("RGB").resize(TILE_SIZE, Image.LANCZOS)


def save_wall(tiles, names, rows):
    width, height = TILE_SIZE
    only_some = len(tiles) < len(names) and (OUT / "kho.webp").exists()
    if only_some:
        sheet = Image.open(OUT / "kho.webp").convert("RGB")
    else:
        sheet = Image.new("RGB", (width * COLUMNS, height * rows), "#101215")
    for slot, tile in tiles.items():
        sheet.paste(tile, (slot % COLUMNS * width, slot // COLUMNS * height))
    sheet.save(OUT / "kho.webp", quality=86, method=6)
    layout = {
        "cols": COLUMNS,
        "rows": rows,
        "names": names,
        "brands": [split_name(name)[0] for name in names],
    }
    (OUT / "kho.json").write_text(json.dumps(layout, ensure_ascii=False), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="Chọn ảnh cho bức tường 202 loại xe và ảnh phụ của từng xe")
    parser.add_argument("anh_vinfast", nargs="?", type=Path, help="thư mục có vf3.png ... vf9.png")
    parser.add_argument("--chi-vf", action="store_true", help="chỉ thay 6 ô VinFast trên tường")
    parser.add_argument("--chi-anh-phu", action="store_true", help="chỉ làm lại ảnh phụ, giữ nguyên tường")
    args = parser.parse_args()

    by_brand = sorted(STANFORD_LABELS, key=lambda name: (split_name(name)[0].lower(), name.lower()))
    names = VINFAST_LABELS + by_brand
    tiles = {}
    for slot, name in enumerate(VINFAST_LABELS):
        if tile := vinfast_tile(args.anh_vinfast, name):
            tiles[slot] = tile

    if not args.chi_vf:
        GALLERY.mkdir(exist_ok=True)
        detector, pick = load_yolo(), random.Random(5)
        for slot, name in enumerate(tqdm(by_brand), start=len(VINFAST_LABELS)):
            files = sorted((TRAIN_PHOTOS / name).rglob("*.jpg"))
            photos = rank_photos(pick.sample(files, min(PHOTOS_PER_CAR, len(files))), detector)
            if photos:
                tiles[slot] = crop_car(*photos[0], TILE_SIZE)
                gallery_strip(photos).save(GALLERY / f"{slot}.webp", quality=80, method=6)
    if not args.chi_anh_phu:
        save_wall(tiles, names, rows=-(-len(names) // COLUMNS))
    print("Chưa có ảnh:", [name for slot, name in enumerate(names) if slot not in tiles])


if __name__ == "__main__":
    main()
