import json
import re
from pathlib import Path

CAR_INFO = json.loads(Path(__file__).with_name("car_info.json").read_text(encoding="utf-8"))
INFO_ROWS = {
    "origin": "Xuất xứ",
    "price": "Giá tham khảo",
    "models": "Dòng xe",
    "pros": "Ưu điểm",
    "cons": "Nhược điểm",
    "note": "Ghi chú",
}

KINDS = {
    "suv": "SUV gầm cao",
    "suv_lon": "SUV cỡ lớn",
    "dia_hinh": "Xe địa hình",
    "sedan": "Sedan",
    "hatchback": "Hatchback",
    "wagon": "Wagon",
    "coupe": "Coupe",
    "co_bap": "Xe cơ bắp",
    "mui_tran": "Mui trần",
    "ban_tai": "Bán tải",
    "van": "Xe van",
    "sieu_xe": "Siêu xe",
}
BODIES = {
    **KINDS,
    "vf3": "Xe mini gầm cao",
    "vf5": "SUV cỡ nhỏ",
    "vf6": "SUV cỡ nhỏ",
    "vf7": "SUV cỡ trung",
    "vf8": "SUV cỡ trung",
    "vf9": "SUV cỡ lớn",
}
VINFAST_BODY = {
    "vf3": "dia_hinh",
    "vf5": "suv",
    "vf6": "suv",
    "vf7": "suv",
    "vf8": "suv",
    "vf9": "suv_lon",
}

GARAGE = {"sieu_xe": "Xe mẫu", **{kind: f"VinFast VF {kind[2:]}" for kind in VINFAST_BODY}}
PAINTS = {"Đỏ": "#B8080F", "Trắng": "#DDE0E1", "Xanh": "#123F9E", "Vàng": "#EDB200", "Đen": "#101215"}

KIND_RULES = [
    ("dia_hinh", ["jeep wrangler", "hummer", "am general"]),
    ("ban_tai", ["cab ", "pickup"]),
    (
        "suv_lon",
        [
            "tahoe",
            "traverse",
            "yukon",
            "expedition",
            "escalade",
            "enclave",
            "acadia",
            "sequoia",
            "range rover suv",
            "land rover lr2",
            "aspen",
            "durango",
            "ascender",
            "qx56",
            "veracruz",
            "trailblazer",
        ],
    ),
    ("sieu_xe", ["ferrari", "lamborghini", "bugatti", "mclaren", "spyker", "audi r8", "ford gt"]),
    ("mui_tran", ["convertible", "roadster"]),
    ("sieu_xe", ["corvette", "fisker karma"]),
    ("co_bap", ["challenger", "camaro", "mustang", "charger"]),
    ("van", [" van ", "minivan"]),
    ("wagon", ["wagon", "hhr"]),
    ("hatchback", ["hatchback", "fiat 500"]),
    ("suv", ["suv"]),
    ("coupe", ["coupe", "integra type r", "jaguar xk"]),
]
BRANDS_LONGEST_FIRST = sorted(CAR_INFO, key=len, reverse=True)


def kind_of(label):
    name = label.lower() + " "
    if vinfast := re.match(r"vinfast vf ?(\d)", name):
        return f"vf{vinfast[1]}"
    return next((kind for kind, words in KIND_RULES if any(word in name for word in words)), "sedan")


def split_name(label):
    matches = (brand for brand in BRANDS_LONGEST_FIRST if label.lower().startswith(brand.lower() + " "))
    brand = next(matches, label.split()[0])
    words = label[len(brand) :].split()
    year = words.pop() if words and re.fullmatch(r"\d{4}", words[-1]) else ""
    model = " ".join(words)
    if brand == "VinFast":
        model = re.sub(r"^VF(\d)", r"VF \1", model)
    return brand, model, year
