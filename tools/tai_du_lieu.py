from pathlib import Path

from datasets import load_dataset
from tqdm import tqdm

OUT = Path(__file__).resolve().parents[1] / "data" / "raw"


def main():
    dataset = load_dataset("tanganke/stanford_cars")
    labels = dataset["train"].features["label"].names
    for split in ("train", "test"):
        for i, sample in enumerate(tqdm(dataset[split], desc=f"Đang lưu ảnh {split}")):
            folder = OUT / split / labels[sample["label"]]
            folder.mkdir(parents=True, exist_ok=True)
            sample["image"].save(folder / f"{i}.jpg")
    print(f"Xong! Ảnh nằm trong {OUT}")


if __name__ == "__main__":
    main()
