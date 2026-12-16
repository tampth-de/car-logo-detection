import argparse
import json
import random
import sys
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.inference.models import STANFORD_LABELS, VEHICLE_CLASSES, load_yolo
from src.knowledge.cars import GARAGE, split_name

TILE_WIDTH, TILE_HEIGHT = 256, 168
COLUMNS = 16
PHOTOS_PER_CAR = 22
TRAIN_PHOTOS = ROOT / "data" / "raw" / "train"
OUT = ROOT / "app" / "static" / "scene"
VINFAST_LABELS = [f"VinFast {kind.upper()}" for kind in GARAGE if kind.startswith("vf")]


def crop_tile(img, box):
    x1, y1, x2, y2 = box
    width, height = (x2 - x1) * 1.10, (y2 - y1) * 1.16
    width, height = (
        max(width, height * TILE_WIDTH / TILE_HEIGHT),
        max(height, width * TILE_HEIGHT / TILE_WIDTH),
    )
    shrink = min(1, img.width / width, img.height / height)
    center_x, center_y = (x1 + x2) / 2, (y1 + y2) / 2 - height * 0.01
    width, height = width * shrink, height * shrink
    left = min(max(0, center_x - width / 2), img.width - width)
    top = min(max(0, center_y - height / 2), img.height - height)
    return img.crop((left, top, left + width, top + height)).resize((TILE_WIDTH, TILE_HEIGHT), Image.LANCZOS)


def score_photo(img, boxes, main):
    x1, y1, x2, y2 = boxes.xyxy[main].tolist()
    width, height = x2 - x1, y2 - y1
    areas = [(b[2] - b[0]) * (b[3] - b[1]) for b in boxes.xyxy.tolist()]
    share = areas[main] / (img.width * img.height)
    cut_edges = (x1 < 3) + (y1 < 3) + (x2 > img.width - 3) + (y2 > img.height - 3)
    other_cars = sum(area > areas[main] * 0.12 for i, area in enumerate(areas) if i != main)
    angled_view = 1 - min(1, abs(width / height - 1.75) / 0.9)
    return (
        2 * angled_view
        + 1.6 * min(1, width / 420)
        + (0.34 < share < 0.82)
        + float(boxes.conf[main])
        - 0.8 * cut_edges
        - 0.7 * other_cars
    )


def best_tile(files, detector):
    best, best_score = None, -1
    for file in files:
        try:
            img = ImageOps.exif_transpose(Image.open(file)).convert("RGB")
        except OSError:
            continue
        boxes = detector(img, classes=VEHICLE_CLASSES, conf=0.3, verbose=False)[0].boxes
        if not len(boxes):
            continue
        main = int((boxes.xywh[:, 2] * boxes.xywh[:, 3]).argmax())
        score = score_photo(img, boxes, main)
        if score > best_score:
            best, best_score = crop_tile(img, boxes.xyxy[main].tolist()), score
    return best


def vinfast_tile(folder, name):
    file = folder / f"{name.split()[-1].lower()}.png" if folder else None
    if not file or not file.exists():
        return None
    return Image.open(file).convert("RGB").resize((TILE_WIDTH, TILE_HEIGHT), Image.LANCZOS)


def main():
    parser = argparse.ArgumentParser(description="Ghép ảnh 202 loại xe thành bức tường của showroom")
    parser.add_argument("anh_vinfast", nargs="?", type=Path, help="thư mục có vf3.png ... vf9.png")
    parser.add_argument("--chi-vf", action="store_true", help="chỉ thay 6 ô VinFast")
    args = parser.parse_args()

    by_brand = sorted(STANFORD_LABELS, key=lambda name: (split_name(name)[0].lower(), name.lower()))
    names = VINFAST_LABELS + by_brand
    rows = -(-len(names) // COLUMNS)
    if args.chi_vf:
        sheet = Image.open(OUT / "kho.webp").convert("RGB")
    else:
        sheet = Image.new("RGB", (TILE_WIDTH * COLUMNS, TILE_HEIGHT * rows), "#101215")

    detector, pick, missing = load_yolo(), random.Random(5), []
    for slot, name in enumerate(names):
        if name in VINFAST_LABELS:
            tile = vinfast_tile(args.anh_vinfast, name)
        elif args.chi_vf:
            continue
        else:
            files = sorted((TRAIN_PHOTOS / name).rglob("*.jpg"))
            tile = best_tile(pick.sample(files, min(PHOTOS_PER_CAR, len(files))), detector)
        if tile is None:
            missing.append(name)
        else:
            sheet.paste(tile, (slot % COLUMNS * TILE_WIDTH, slot // COLUMNS * TILE_HEIGHT))

    sheet.save(OUT / "kho.webp", quality=86, method=6)
    layout = {
        "cols": COLUMNS,
        "rows": rows,
        "names": names,
        "brands": [split_name(name)[0] for name in names],
    }
    (OUT / "kho.json").write_text(json.dumps(layout, ensure_ascii=False), encoding="utf-8")
    print(f"{len(names)} ô, thiếu: {missing}")


if __name__ == "__main__":
    main()
