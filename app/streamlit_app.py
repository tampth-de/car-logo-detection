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
        color = st.pills("3D car paint", list(PAINTS), default="Red", label_visibility="collapsed") or "Red"
        st.toggle("Motion", value=True, key="moving")
    scene("photo", kind, PAINTS[color])


@st.cache_resource(show_spinner="Loading models, the first time takes a few seconds…")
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
        f'<div class="score"><b>{percent(best["prob"])}</b>confidence</div></div>'
        f'<div class="meter" style="--p:{best["prob"]:.1%}"><div class="track"><div class="lane"></div></div></div>'
    )


def show_vehicle(vehicle):
    best, sure = vehicle["top"][0], vehicle["confident"]
    with st.container(key="result"):
        if sure:
            show_headline(best)
        else:
            show(
                '<div class="note"><b>Not sure what this car is</b>It may not be one of the cars CarVision knows, '
                "or the photo may be unclear. Try a sharper photo taken from the front at an angle.</div>"
            )
        color = vehicle["color"]
        rows = [
            ("Colour", f'<i class="chip" style="--c:{color["hex"]}"></i>{color["name"]}'),
            ("Body", BODIES[vehicle["kind"]]),
        ]
        if sure and best["year"]:
            rows.append(("Year", best["year"]))
        cells = "".join(f'<div><span class="k">{k}</span><span class="v">{v}</span></div>' for k, v in rows)
        show(f'<div class="spec">{cells}</div>')

        with st.expander("Other matches" if sure else "Closest matches", expanded=not sure):
            bars = "".join(
                f'<div style="--p:{car["prob"]:.1%}"><span>{esc(full_name(car))}</span>'
                f'<span class="n">{percent(car["prob"])}</span><i></i></div>'
                for car in vehicle["top"][1 if sure else 0 :]
            )
            show(f'<div class="alts">{bars}</div>')

        info = CAR_INFO.get(best["brand"])
        if sure and info:
            with st.expander(f"About {best['brand']}"):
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
    image = f'<img src="{src}" alt="Another photo of the {esc(full_name(car))}">'
    show(f'<div class="more">{image * GALLERY_COUNT}</div>')


def photo_tab():
    left, right = st.columns([1.2, 1], gap="large")
    with left:
        intro = st.container()
        source = st.segmented_control(
            "Photo source",
            ["Upload", "Camera"],
            default="Upload",
            label_visibility="collapsed",
        )
        if source == "Camera":
            file = st.camera_input("Take a photo", label_visibility="collapsed")
        else:
            file = st.file_uploader(
                "Car photo", type=IMAGE_TYPES, label_visibility="collapsed", key="up_photo"
            )
        bay, stage = st.container(), st.container()

    if not file:
        with intro:
            pitch(
                "What car is this?",
                "Drop in a photo and CarVision searches its 202 known cars to tell you the make, model, year and paint colour.",
            )
        with right:
            car_bay()
            scene_controls()
        return

    data = file.getvalue()
    try:
        with left, st.spinner("Recognising…"):
            result = recognize(data)
    except (UnidentifiedImageError, OSError):
        stage.error("Could not read this photo. Use a JPG, PNG or WebP file.")
        return

    chosen, count = 0, len(result["vehicles"])
    with right:
        if count > 1:
            picked = st.segmented_control(
                "Choose a car",
                range(count),
                format_func=lambda i: f"Car {i + 1}",
                default=0,
                key=f"car_{file.file_id}",
            )
            chosen = picked or 0
        show_vehicle(result["vehicles"][chosen])
    show_photo_result(data, result, chosen, bay, stage)
    if not result["found"]:
        stage.caption("No car could be separated from the background, so the whole photo was used.")


def analyze_video(clip, frame_skip):
    st.session_state.pop("video", None)
    folder = Path(tempfile.mkdtemp(prefix="carvision_"))
    path, output = folder / f"video{Path(clip.name).suffix.lower()}", folder / "result.mp4"
    path.write_bytes(clip.getvalue())
    message = "Finding and recognising cars"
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
        st.error("Could not process this video. Try another MP4 file.")
    finally:
        bar.empty()
        shutil.rmtree(folder, ignore_errors=True)


def show_cars(cars):
    with st.container(key="cars"):
        if not cars:
            show(
                '<div class="h2">No cars recognised</div><div class="muted">The cars may be too small, too fast, '
                "or not among the cars CarVision knows. Close, clear footage gives better results.</div>"
            )
            return
        show(f'<div class="h2">Found {len(cars)} car{"" if len(cars) == 1 else "s"}</div>')
        for car in cars:
            photo, text = st.columns([1, 2], vertical_alignment="center")
            photo.image(car["crop"], width="stretch")
            text.markdown(
                f"**{full_name(car)}**  \n"
                f"At {car['time']}, {car['color']['name'].lower()}, {percent(car['confidence'])} confidence"
            )
        table = pd.DataFrame(
            [
                {
                    "Time": car["time"],
                    "Make": car["brand"],
                    "Model": car["model"],
                    "Year": car["year"],
                    "Colour": car["color"]["name"],
                    "Confidence": round(car["confidence"], 3),
                }
                for car in cars
            ]
        )
        st.download_button(
            "Download list (CSV)",
            table.to_csv(index=False).encode("utf-8-sig"),
            "cars_in_video.csv",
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
                "Check every Nth frame",
                1,
                6,
                2,
                help="Larger numbers run faster but may miss fast cars.",
            )
            if st.button("Find cars in the video", type="primary", width="stretch"):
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
                    "Find cars in a video",
                    "Each car is followed across many frames before CarVision decides. "
                    "A 1-minute video takes a few minutes on a computer without a dedicated graphics card.",
                )
    with right:
        if not done:
            car_bay()
            scene("video", "sieu_xe", PAINTS["Red"])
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
    first = left.selectbox("First brand", names, index=names.index(VINFAST))
    second = right.selectbox("Second brand", names, index=names.index("Toyota"))
    with stage:
        show(f'<div class="vs">{brand_plate(first)}<div class="carbay big"></div>{brand_plate(second)}</div>')
        if VINFAST in (first, second):
            scene("compare", "vf7", PAINTS["Red"], brands=[first, second])
        else:
            scene("room", brands=[first, second])

    a, b = CAR_INFO[first], CAR_INFO[second]
    rows = "".join(
        f"<tr><th>{title}</th>"
        f"<td>{esc(capitalize(a.get(key))) or 'No data'}</td><td>{esc(capitalize(b.get(key))) or 'No data'}</td></tr>"
        for key, title in INFO_ROWS.items()
        if a.get(key) or b.get(key)
    )
    with st.container(key="table"):
        show(f'<table class="cmp"><tbody>{rows}</tbody></table>')
    st.caption("Prices and notes are general information about each brand, not quotes.")


def main():
    st.set_page_config(
        page_title="CarVision – car recognition", page_icon=":material/directions_car:", layout="wide"
    )
    show(f"<style>{(ROOT / 'app' / 'style.css').read_text(encoding='utf-8')}</style>")
    with st.container(key="bg"):
        st.iframe("/app/static/scene/background.html", height=10)

    show(brand_plate("CARVISION", "logo"))

    get_recognizer()
    photo, video, compare = st.tabs(["Photo", "Video", "Compare"])
    with photo:
        photo_tab()
    with video:
        video_tab()
    with compare:
        compare_tab()
    st.caption("3D cars are for illustration only. [3D model credits](/app/static/scene/CREDITS.txt)")


main()
