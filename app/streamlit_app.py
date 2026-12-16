import html
import io
import json
import shutil
import sys
import tempfile
from pathlib import Path

import pandas as pd
import streamlit as st
from PIL import Image, ImageDraw, ImageFont, ImageOps, UnidentifiedImageError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from src.inference.recognizer import Recognizer
from src.knowledge.cars import BODIES, CAR_INFO, GARAGE, INFO_ROWS, PAINTS

IMAGE_TYPES = ["jpg", "jpeg", "png", "webp"]
VIDEO_TYPES = ["mp4", "avi", "mov", "mkv"]
LONG_NAME = 11
VINFAST = "VinFast"
GALLERY_COUNT = 3
TILE_RATIO = 1.52
WALL_NAMES = json.loads((ROOT / "app/static/scene/kho.json").read_text(encoding="utf-8"))["names"]

esc = html.escape


def show(markup):
    st.markdown(markup, unsafe_allow_html=True)


def capitalize(text):
    return text[:1].upper() + text[1:] if text else ""


def percent(prob):
    return "99%+" if prob >= 0.995 else "<1%" if prob < 0.01 else f"{prob:.0%}"


def full_name(car):
    return " ".join(part for part in (car["brand"], car["model"], car["year"]) if part)


def brand_plate(text, style=""):
    size = "long" if len(text) > LONG_NAME else ""
    return f'<div class="plate {size} {style}"><span class="m">{esc(text)}</span></div>'


def pitch(title, text):
    show(f'<div class="pitch"><div class="t">{title}</div><div class="s">{text}</div></div>')


def car_bay(size="big", label=""):
    show(f'<div class="carbay {size}">{label}</div>')


def scene(view, kind=None, color=None, find=None, sure=True, brands=None):
    state = {
        "view": view,
        "kind": kind,
        "color": color,
        "find": find,
        "sure": sure,
        "brands": brands,
        "moving": st.session_state.get("moving", True),
    }
    show(f'<span class="scene-cfg">{esc(json.dumps(state))}</span>')


def scene_controls():
    with st.container(key="kit", horizontal=True, horizontal_alignment="right", vertical_alignment="center"):
        kind = st.selectbox(
            "Xe 3D", list(GARAGE), format_func=GARAGE.get, label_visibility="collapsed", width=148
        )
        color = st.pills("Màu sơn xe 3D", list(PAINTS), default="Đỏ", label_visibility="collapsed") or "Đỏ"
        st.toggle("Chuyển động", value=True, key="moving")
    scene("photo", kind, PAINTS[color])


@st.cache_resource(show_spinner="Đang load model, lần đầu mất vài giây…")
def get_recognizer():
    return Recognizer()


@st.cache_data(show_spinner=False, max_entries=20)
def recognize(data):
    return get_recognizer().image(Image.open(io.BytesIO(data)))


def draw_boxes(data, result, chosen):
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    if not result["found"]:
        return img
    pen, line = ImageDraw.Draw(img), max(3, img.width // 260)
    font = ImageFont.load_default(size=max(16, img.width // 34))
    order = [i for i in range(len(result["vehicles"])) if i != chosen] + [chosen]
    for i in order:
        x1, y1, x2, y2 = result["vehicles"][i]["box"]
        color = "#FFC61A" if i == chosen else "#FFFFFF"
        pen.rectangle((x1, y1, x2, y2), outline=color, width=line)
        if len(order) > 1:
            corner, number = (x1 + line * 3, y1 + line * 2), str(i + 1)
            _, _, right, bottom = pen.textbbox(corner, number, font=font)
            pen.rectangle((x1, y1, right + line * 3, bottom + line * 3), fill=color)
            pen.text(corner, number, font=font, fill="#15181C")
    return img


def show_headline(best):
    size = " long" if len(best["model"]) > LONG_NAME else ""
    show(
        f'<div class="name"><div><div class="b">{esc(best["brand"])}</div>'
        f'<div class="m{size}">{esc(best["model"])}</div></div>'
        f'<div class="score"><b>{percent(best["prob"])}</b>độ tin cậy</div></div>'
        f'<div class="meter" style="--p:{best["prob"]:.1%}"><div class="track"><div class="lane"></div></div></div>'
    )


def show_vehicle(vehicle):
    best, sure = vehicle["top"][0], vehicle["confident"]
    with st.container(key="result"):
        if sure:
            show_headline(best)
        else:
            show(
                '<div class="note"><b>Chưa chắc đây là xe gì</b>Có thể xe này không nằm trong các loại xe máy đã học, '
                "hoặc ảnh bị khuất. Thử ảnh rõ hơn, chụp chếch phía trước.</div>"
            )
        color = vehicle["color"]
        rows = [
            ("Màu sơn", f'<i class="chip" style="--c:{color["hex"]}"></i>{color["name"]}'),
            ("Kiểu dáng", BODIES[vehicle["kind"]]),
        ]
        if sure and best["year"]:
            rows.append(("Đời xe", best["year"]))
        cells = "".join(f'<div><span class="k">{k}</span><span class="v">{v}</span></div>' for k, v in rows)
        show(f'<div class="spec">{cells}</div>')

        with st.expander("Các khả năng khác" if sure else "Giống nhất", expanded=not sure):
            bars = "".join(
                f'<div style="--p:{car["prob"]:.1%}"><span>{esc(full_name(car))}</span>'
                f'<span class="n">{percent(car["prob"])}</span><i></i></div>'
                for car in vehicle["top"][1 if sure else 0 :]
            )
            show(f'<div class="alts">{bars}</div>')

        info = CAR_INFO.get(best["brand"])
        if sure and info:
            with st.expander(f"Về {best['brand']}"):
                facts = "".join(
                    f'<div><span class="k">{title}</span><span class="v">{esc(capitalize(info[key]))}</span></div>'
                    for key, title in INFO_ROWS.items()
                    if info.get(key)
                )
                show(f'<div class="facts">{facts}</div>')


def show_photo_result(data, result, chosen, bay, stage):
    vehicle = result["vehicles"][chosen]
    best, sure = vehicle["top"][0], vehicle["confident"]
    photo = draw_boxes(data, result, chosen)
    with bay:
        if sure and best["brand"] == VINFAST:
            car_bay("mid")
            scene("result", vehicle["kind"], vehicle["color"]["hex"], find=best["name"])
            stage.image(photo, width=520)
            return
        yours, wall = st.columns(2, gap="medium")
        framed = ImageOps.pad(photo, (photo.width, round(photo.width / TILE_RATIO)), color="#050608")
        yours.image(framed, width="stretch")
        with wall:
            label = f'<div class="cap">{esc(full_name(best))} <b>{percent(best["prob"])}</b></div>'
            car_bay("tile", "" if sure else label)
            scene("tile", find=best["name"], sure=sure)
        show_gallery(best)


def show_gallery(car):
    if car["brand"] == VINFAST:
        return
    src = f"/app/static/scene/photos/{WALL_NAMES.index(car['name'])}.webp"
    image = f'<img src="{src}" alt="Ảnh khác của {esc(full_name(car))}">'
    show(f'<div class="more">{image * GALLERY_COUNT}</div>')


def photo_tab():
    left, right = st.columns([1.2, 1], gap="large")
    with left:
        intro = st.container()
        source = st.segmented_control(
            "Nguồn ảnh",
            ["Tải ảnh lên", "Chụp bằng camera"],
            default="Tải ảnh lên",
            label_visibility="collapsed",
        )
        if source == "Chụp bằng camera":
            file = st.camera_input("Chụp xe", label_visibility="collapsed")
        else:
            file = st.file_uploader("Ảnh xe", type=IMAGE_TYPES, label_visibility="collapsed", key="up_photo")
        bay, stage = st.container(), st.container()

    if not file:
        with intro:
            pitch(
                "Xe này là xe gì?",
                "Đưa một tấm ảnh, máy dò trong kho 202 loại xe rồi cho biết hãng, dòng xe, đời xe và màu sơn.",
            )
        with right:
            car_bay()
            scene_controls()
        return

    data = file.getvalue()
    try:
        with left, st.spinner("Đang nhận diện…"):
            result = recognize(data)
    except (UnidentifiedImageError, OSError):
        stage.error("Không đọc được ảnh này. Dùng file JPG, PNG hoặc WebP.")
        return

    chosen, count = 0, len(result["vehicles"])
    with right:
        if count > 1:
            picked = st.segmented_control(
                "Chọn xe",
                range(count),
                format_func=lambda i: f"Xe {i + 1}",
                default=0,
                key=f"car_{file.file_id}",
            )
            chosen = picked or 0
        show_vehicle(result["vehicles"][chosen])
    show_photo_result(data, result, chosen, bay, stage)
    if not result["found"]:
        stage.caption("Không tách được xe khỏi nền nên đã xét cả ảnh.")


def analyze_video(clip, frame_skip):
    st.session_state.pop("video", None)
    folder = Path(tempfile.mkdtemp(prefix="carvision_"))
    path, output = folder / f"video{Path(clip.name).suffix.lower()}", folder / "result.mp4"
    path.write_bytes(clip.getvalue())
    message = "Đang tìm và nhận diện xe"
    bar = st.progress(0.0, message)
    try:
        cars = get_recognizer().video(
            path,
            output,
            frame_skip,
            on_progress=lambda done: bar.progress(done, f"{message}, {done:.0%}"),
        )
        st.session_state["video"] = {"id": clip.file_id, "cars": cars, "mp4": output.read_bytes()}
    except Exception as e:
        print(f"[video] {type(e).__name__}: {e}", file=sys.stderr)
        st.error("Không xử lý được video này. Thử file MP4 khác.")
    finally:
        bar.empty()
        shutil.rmtree(folder, ignore_errors=True)


def show_cars(cars):
    with st.container(key="cars"):
        if not cars:
            show(
                '<div class="h2">Chưa nhận ra xe nào</div><div class="muted">Xe có thể quá nhỏ, quá nhanh, '
                "hoặc không nằm trong các loại đã học. Video quay gần và rõ xe sẽ cho kết quả tốt hơn.</div>"
            )
            return
        show(f'<div class="h2">Nhận ra {len(cars)} xe</div>')
        for car in cars:
            photo, text = st.columns([1, 2], vertical_alignment="center")
            photo.image(car["crop"], width="stretch")
            text.markdown(
                f"**{full_name(car)}**  \n"
                f"Lúc {car['time']}, {car['color']['name'].lower()}, độ tin cậy {percent(car['confidence'])}"
            )
        table = pd.DataFrame(
            [
                {
                    "Thời điểm": car["time"],
                    "Hãng": car["brand"],
                    "Dòng xe": car["model"],
                    "Đời": car["year"],
                    "Màu": car["color"]["name"],
                    "Độ tin cậy": round(car["confidence"], 3),
                }
                for car in cars
            ]
        )
        st.download_button(
            "Tải danh sách (CSV)",
            table.to_csv(index=False).encode("utf-8-sig"),
            "xe_trong_video.csv",
            "text/csv",
            width="stretch",
        )


def video_tab():
    left, right = st.columns([1.2, 1], gap="large")
    with left:
        intro = st.container()
        clip = st.file_uploader("Video xe", type=VIDEO_TYPES, label_visibility="collapsed", key="up_video")
        if clip:
            frame_skip = st.slider(
                "Cứ mấy khung hình thì xét một lần",
                1,
                6,
                2,
                help="Số lớn chạy nhanh hơn nhưng dễ sót xe chạy nhanh.",
            )
            if st.button("Tìm xe trong video", type="primary", width="stretch"):
                analyze_video(clip, frame_skip)

    done = st.session_state.get("video")
    if not clip or (done and done["id"] != clip.file_id):
        done = None
    with left:
        if clip:
            st.video(done["mp4"] if done else clip)
        else:
            with intro:
                pitch(
                    "Tìm xe trong video",
                    "Mỗi xe được theo dõi qua nhiều khung hình rồi mới kết luận. "
                    "Video 1 phút mất khoảng vài phút xử lý trên máy không có card đồ họa rời.",
                )
    with right:
        if not done:
            car_bay()
            scene("video", "sieu_xe", PAINTS["Đỏ"])
            return
        cars = done["cars"]
        show_cars(cars)
        if cars:
            car = next((c for c in cars if c["brand"] == VINFAST), cars[0])
            if car["brand"] == VINFAST:
                car_bay("mid")
                scene("result", car["kind"], car["color"]["hex"], find=car["full_name"])
            else:
                car_bay("tile")
                scene("tile", find=car["full_name"])


def compare_tab():
    names = list(CAR_INFO)
    stage = st.container()
    left, _, right = st.columns([1, 1.8, 1], gap="medium")
    first = left.selectbox("Hãng thứ nhất", names, index=names.index(VINFAST))
    second = right.selectbox("Hãng thứ hai", names, index=names.index("Toyota"))
    with stage:
        show(f'<div class="vs">{brand_plate(first)}<div class="carbay big"></div>{brand_plate(second)}</div>')
        if VINFAST in (first, second):
            scene("compare", "vf7", PAINTS["Đỏ"], brands=[first, second])
        else:
            scene("room", brands=[first, second])

    a, b = CAR_INFO[first], CAR_INFO[second]
    rows = "".join(
        f"<tr><th>{title}</th>"
        f"<td>{esc(capitalize(a.get(key))) or 'Chưa có'}</td><td>{esc(capitalize(b.get(key))) or 'Chưa có'}</td></tr>"
        for key, title in INFO_ROWS.items()
        if a.get(key) or b.get(key)
    )
    with st.container(key="table"):
        show(f'<table class="cmp"><tbody>{rows}</tbody></table>')
    st.caption("Giá và nhận xét là thông tin tham khảo chung cho cả hãng, không phải báo giá.")


def main():
    st.set_page_config(
        page_title="CarVision – nhận diện xe", page_icon=":material/directions_car:", layout="wide"
    )
    show(f"<style>{(ROOT / 'app' / 'style.css').read_text(encoding='utf-8')}</style>")
    with st.container(key="bg"):
        st.iframe("/app/static/scene/background.html", height=10)

    show(brand_plate("CARVISION", "logo"))

    get_recognizer()
    photo, video, compare = st.tabs(["Ảnh", "Video", "So sánh"])
    with photo:
        photo_tab()
    with video:
        video_tab()
    with compare:
        compare_tab()
    st.caption("Xe 3D chỉ để minh họa. [Tác giả các mẫu xe](/app/static/scene/NGUON.txt)")


main()
