import base64
import io
import mimetypes
import random
import shutil
import sys
import threading
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from PIL import Image, UnidentifiedImageError
from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.middleware import Middleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.responses import FileResponse, JSONResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.inference.recognizer import MODELS, Recognizer
from src.knowledge.cars import BODIES, CAR_INFO, GARAGE, INFO_ROWS, PAINTS

PORT = 8600
WEB_DIR = ROOT / "web"
SCENE_DIR = ROOT / "app" / "static" / "scene"
JOBS_DIR = ROOT / "output" / "web"
TEST_PHOTOS = ROOT / "data" / "raw" / "test"
SAMPLE_CARS = [
    "BMW M3 Coupe 2012",
    "Jeep Wrangler SUV 2012",
    "Audi R8 Coupe 2012",
    "MINI Cooper Roadster Convertible 2012",
]
MAX_IMAGE_BYTES = 25 * 1024**2
MAX_VIDEO_BYTES = 300 * 1024**2
VIDEO_TYPES = {".mp4", ".avi", ".mov", ".mkv"}
KEEP_JOBS = 5

mimetypes.add_type("text/javascript", ".js")

recognizer = None
samples = []
jobs = {}


class FreshStaticFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache"
        return response


def error(message, status=400):
    return JSONResponse({"error": message}, status_code=status)


def thumbnail(img, size=360):
    img = img.copy()
    img.thumbnail((size, size))
    buffer = io.BytesIO()
    img.save(buffer, "JPEG", quality=85)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()


def pick_samples():
    pick = random.Random(4).choice
    return [pick(files) for name in SAMPLE_CARS if (files := sorted((TEST_PHOTOS / name).glob("*.jpg")))]


async def index(request):
    return FileResponse(WEB_DIR / "index.html", headers={"Cache-Control": "no-cache"})


async def info(request):
    return JSONResponse(
        {
            "models": MODELS,
            "classes": len(recognizer.labels),
            "brands": CAR_INFO,
            "rows": INFO_ROWS,
            "garage": GARAGE,
            "paints": PAINTS,
            "bodies": BODIES,
            "samples": len(samples),
        }
    )


async def sample(request):
    i = request.path_params["i"]
    return FileResponse(samples[i]) if i < len(samples) else error("Không có ảnh mẫu này.", 404)


async def recognize(request):
    async with request.form(max_files=1) as form:
        file, model = form.get("file"), form.get("model", "b4")
        if not hasattr(file, "read") or model not in MODELS:
            return error("Thiếu ảnh hoặc chọn sai model.")
        if file.size > MAX_IMAGE_BYTES:
            return error("Ảnh lớn hơn 25 MB. Chọn ảnh nhỏ hơn.", 413)
        data = await file.read()
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        return error("Không đọc được ảnh này. Dùng file JPG, PNG hoặc WebP.")

    started = time.perf_counter()
    result = await run_in_threadpool(recognizer.image, img, model)
    width, height = result["width"], result["height"]
    for vehicle in result["vehicles"]:
        vehicle["thumb"] = thumbnail(vehicle.pop("crop"))
        x1, y1, x2, y2 = vehicle["box"]
        vehicle["box"] = [x1 / width, y1 / height, (x2 - x1) / width, (y2 - y1) / height]
    result["seconds"] = round(time.perf_counter() - started, 2)
    return JSONResponse(result)


def run_job(job_id, path, model):
    job = jobs[job_id]
    try:
        cars = recognizer.video(
            path, path.with_name("result.mp4"), model, on_progress=lambda done: job.update(progress=done)
        )
        for car in cars:
            car["thumb"] = thumbnail(car.pop("crop"))
        job.update(state="done", progress=1.0, cars=cars)
    except Exception as e:
        print(f"[video {job_id}] {type(e).__name__}: {e}", file=sys.stderr)
        job.update(state="error", error="Không xử lý được video này. Thử file MP4 khác.")
    finally:
        path.unlink(missing_ok=True)


def drop_old_jobs():
    finished = [job_id for job_id, job in jobs.items() if job["state"] != "running"]
    for job_id in finished[:-KEEP_JOBS]:
        jobs.pop(job_id)
        shutil.rmtree(JOBS_DIR / job_id, ignore_errors=True)


async def start_video(request):
    async with request.form(max_files=1) as form:
        file, model = form.get("file"), form.get("model", "b4")
        if not hasattr(file, "read") or model not in MODELS:
            return error("Thiếu video hoặc chọn sai model.")
        extension = Path(file.filename or "").suffix.lower()
        if extension not in VIDEO_TYPES:
            return error("Chỉ nhận video MP4, AVI, MOV hoặc MKV.")
        if file.size > MAX_VIDEO_BYTES:
            return error("Video lớn hơn 300 MB. Cắt ngắn rồi thử lại.", 413)
        if any(job["state"] == "running" for job in jobs.values()):
            return error("Đang xử lý một video khác. Đợi xong rồi gửi tiếp.", 409)
        job_id = uuid.uuid4().hex
        jobs[job_id] = {"state": "running", "progress": 0.0}
        path = JOBS_DIR / job_id / f"video{extension}"
        path.parent.mkdir(parents=True)
        with open(path, "wb") as out:
            await run_in_threadpool(shutil.copyfileobj, file.file, out)
    drop_old_jobs()
    threading.Thread(target=run_job, args=(job_id, path, model), daemon=True).start()
    return JSONResponse({"job": job_id})


async def video_status(request):
    job = jobs.get(request.path_params["job_id"])
    return JSONResponse(job) if job else error("Không tìm thấy video này.", 404)


async def video_result(request):
    job_id = request.path_params["job_id"]
    path = JOBS_DIR / job_id / "result.mp4"
    if job_id not in jobs or not path.exists():
        return error("Không tìm thấy video này.", 404)
    return FileResponse(path, media_type="video/mp4")


@asynccontextmanager
async def lifespan(app):
    global recognizer, samples
    print("Đang load model...")
    recognizer = Recognizer()
    samples = pick_samples()
    print(f"\n  CarVision đã sẵn sàng: http://localhost:{PORT}\n  Nhấn Ctrl+C để tắt.\n")
    yield


app = Starlette(
    lifespan=lifespan,
    middleware=[Middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])],
    routes=[
        Route("/", index),
        Route("/api/info", info),
        Route("/api/sample/{i:int}", sample),
        Route("/api/recognize", recognize, methods=["POST"]),
        Route("/api/video", start_video, methods=["POST"]),
        Route("/api/video/{job_id}", video_status),
        Route("/api/video/{job_id}/result.mp4", video_result),
        Mount("/scene", FreshStaticFiles(directory=SCENE_DIR)),
        Mount("/static", FreshStaticFiles(directory=WEB_DIR / "static")),
    ],
)

if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
