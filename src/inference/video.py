import sys
from collections import defaultdict, deque

import cv2
import torch
from PIL import Image

from src.inference.models import MIN_CONFIDENCE, square_view
from src.knowledge.cars import split_name

TRACKED_CLASSES = [2, 7]
DETECT_CONFIDENCE = 0.30
DETECT_WIDTH = 480
MIN_BOX_PX = 100
MIN_BOX_RATIO = 0.07
CROP_PADDING = 0.08

CLASSIFY_EVERY = 5
MAX_CLASSIFY = 20
VOTE_WINDOW = 12
MIN_VOTES = 4
BEST_PROB_FLOOR = 0.85
MERGE_SECONDS = 5.0

SURE_PROB = 0.65
GREEN, ORANGE, YELLOW, CYAN = (69, 167, 40), (20, 126, 253), (0, 200, 255), (255, 200, 0)
BLACK, WHITE = (0, 0, 0), (255, 255, 255)
FONT = cv2.FONT_HERSHEY_SIMPLEX

VIEW = square_view(380)


class Track:
    def __init__(self, first_seen):
        self.first_seen = first_seen
        self.box = None
        self.classified = 0
        self.votes = deque(maxlen=VOTE_WINDOW)
        self.best_label, self.best_prob, self.best_crop = None, 0.0, None
        self.caption = None

    def move_to(self, box):
        self.box = tuple((old + new) // 2 for old, new in zip(self.box, box)) if self.box else box

    def wants_label(self, frame_index):
        return self.classified == 0 or (self.classified < MAX_CLASSIFY and frame_index % CLASSIFY_EVERY == 0)

    def add(self, top, crop):
        label, prob = top[0]
        if prob > self.best_prob:
            self.best_label, self.best_prob, self.best_crop = label, prob, crop
        self.votes.append((label, prob))
        self.classified += 1
        self.caption = make_caption(top)

    def verdict(self):
        if len(self.votes) < MIN_VOTES:
            return self.best_label, self.best_prob
        by_label = defaultdict(list)
        for label, prob in self.votes:
            by_label[label].append(prob)
        label, probs = max(by_label.items(), key=lambda item: sum(item[1]))
        return label, max(sum(probs) / len(probs), self.best_prob * BEST_PROB_FLOOR)


def make_caption(top):
    label, prob = top[0]
    if prob < SURE_PROB:
        by_brand = defaultdict(list)
        for name, p in top:
            by_brand[split_name(name)[0]].append(p)
        brand, probs = max(by_brand.items(), key=lambda item: sum(item[1]))
        if len(probs) > 1:
            return f"{brand} ?", max(probs), True
    return f"{split_name(label)[0]} {label.split()[-1]}", prob, False


def classify(crops, model, labels, count=3):
    with torch.inference_mode():
        best = model(torch.stack([VIEW(crop) for crop in crops])).softmax(1).topk(count)
    return [
        [(labels[i], p) for i, p in zip(indices, probs)]
        for indices, probs in zip(best.indices.tolist(), best.values.tolist())
    ]


def draw(frame, track):
    x1, y1, x2, y2 = track.box
    text, prob, brand_only = track.caption
    if prob < MIN_CONFIDENCE:
        cv2.rectangle(frame, (x1, y1), (x2, y2), YELLOW, 1)
        cv2.putText(frame, f"? {prob:.0%}", (x1 + 4, y1 - 5), FONT, 0.4, YELLOW, 1)
        return
    color = CYAN if brand_only else GREEN if prob >= 0.7 else ORANGE if prob >= 0.5 else YELLOW
    text = f"{text}  {prob:.0%}"
    (width, height), _ = cv2.getTextSize(text, FONT, 0.55, 2)
    cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
    cv2.rectangle(frame, (x1, y1 - height - 12), (x1 + width + 12, y1), color, -1)
    cv2.putText(frame, text, (x1 + 6, y1 - 5), FONT, 0.55, WHITE if color in (GREEN, ORANGE) else BLACK, 2)


def open_writer(path, fps, size):
    if sys.platform == "win32":
        writer = cv2.VideoWriter(str(path), cv2.CAP_MSMF, cv2.VideoWriter_fourcc(*"avc1"), fps, size)
        if writer.isOpened():
            return writer
    return cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), fps, size)


def reset_trackers(detector):
    for tracker in getattr(detector.predictor, "trackers", None) or []:
        tracker.reset()


def find_boxes(frame, detector):
    height, width = frame.shape[:2]
    detect_height = int(height * DETECT_WIDTH / width)
    scale_x, scale_y = width / DETECT_WIDTH, height / detect_height
    boxes = detector.track(
        cv2.resize(frame, (DETECT_WIDTH, detect_height)),
        classes=TRACKED_CLASSES,
        conf=DETECT_CONFIDENCE,
        iou=0.5,
        agnostic_nms=True,
        persist=True,
        tracker="bytetrack.yaml",
        verbose=False,
    )[0].boxes
    ids = boxes.id.int().tolist() if boxes.id is not None else [-i for i in range(1, len(boxes) + 1)]
    for track_id, (x1, y1, x2, y2) in zip(ids, boxes.xyxy.int().tolist()):
        box = int(x1 * scale_x), int(y1 * scale_y), int(x2 * scale_x), int(y2 * scale_y)
        box_width, box_height = box[2] - box[0], box[3] - box[1]
        big_enough = box_width >= width * MIN_BOX_RATIO and box_height >= height * MIN_BOX_RATIO
        if big_enough and min(box_width, box_height) >= MIN_BOX_PX:
            yield track_id, box


def crop_car(frame, box):
    height, width = frame.shape[:2]
    x1, y1, x2, y2 = box
    pad_x, pad_y = int((x2 - x1) * CROP_PADDING), int((y2 - y1) * CROP_PADDING)
    crop = frame[max(0, y1 - pad_y) : min(height, y2 + pad_y), max(0, x1 - pad_x) : min(width, x2 + pad_x)]
    return Image.fromarray(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB))


def update_tracks(frame, frame_index, timestamp, tracks, detector, classifier, labels):
    visible, waiting = [], []
    for track_id, box in find_boxes(frame, detector):
        track = tracks.setdefault(track_id, Track(timestamp))
        track.move_to(box)
        visible.append(track)
        if track.wants_label(frame_index):
            waiting.append((track, crop_car(frame, track.box)))
    if waiting:
        results = classify([crop for _, crop in waiting], classifier, labels)
        for (track, crop), top in zip(waiting, results):
            track.add(top, crop)
    return visible


def summarize(tracks):
    cars = []
    for track in sorted(tracks.values(), key=lambda t: t.first_seen):
        if track.best_prob < MIN_CONFIDENCE:
            continue
        label, confidence = track.verdict()
        minutes, seconds = divmod(int(track.first_seen), 60)
        car = {
            "full_name": label,
            "confidence": confidence,
            "first_seen": track.first_seen,
            "time": f"{minutes:02d}:{seconds:02d}",
            "crop": track.best_crop,
        }
        same = next(
            (
                c
                for c in cars
                if c["full_name"] == label and car["first_seen"] - c["first_seen"] < MERGE_SECONDS
            ),
            None,
        )
        if same is None:
            cars.append(car)
        elif confidence > same["confidence"]:
            same.update(confidence=confidence, crop=track.best_crop)
    return sorted(cars, key=lambda c: (c["first_seen"], -c["confidence"]))


def process_video(video_path, output_path, detector, classifier, labels, frame_skip=2, on_progress=None):
    capture = cv2.VideoCapture(str(video_path))
    if not capture.isOpened():
        raise OSError(f"Could not open video: {video_path}")
    fps = capture.get(cv2.CAP_PROP_FPS) or 25
    size = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH)), int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
    writer = open_writer(output_path, fps, size)
    reset_trackers(detector)

    tracks, visible, frame_index = {}, [], 0
    try:
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            frame_index += 1
            if frame_index % frame_skip == 0:
                visible = update_tracks(
                    frame, frame_index, frame_index / fps, tracks, detector, classifier, labels
                )
            for track in visible:
                draw(frame, track)
            writer.write(frame)
            if on_progress and total > 0 and frame_index % 5 == 0:
                on_progress(min(frame_index / total, 1.0))
    finally:
        capture.release()
        writer.release()
    return summarize(tracks)
