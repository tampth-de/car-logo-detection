# CarVision

Give CarVision a photo or a video of a car and it tells you what it is: make, model, year, paint colour and body style. Everything runs on your own computer, needs no dedicated graphics card and never uploads your photos anywhere.

![Home screen](docs/trang-chu.jpg)

It recognises **202 kinds of car**: the 196 classes of the Stanford Cars dataset plus 6 VinFast models (VF 3, VF 5, VF 6, VF 7, VF 8, VF 9).

| Recognition result | Comparing two brands |
| --- | --- |
| ![Result](docs/ket-qua.jpg) | ![Compare](docs/so-sanh.jpg) |

The app itself is in Vietnamese.

## Features

- **Photo**: finds every car in the picture and names each one, with a confidence score, the 5 closest matches and other photos of the same model to compare against. When it is not sure, it says so instead of guessing.
- **Video**: follows each car across many frames before deciding, and exports an annotated video.
- **Compare**: puts two brands side by side on price, strengths and weaknesses.
- **3D showroom**: a curved wall made of all 202 car photos turns to the one that was found. VinFast cars have their own 3D models, painted in the colour detected in the photo.

There are two interfaces sharing the same recognition code: an HTML web page (the most complete) and a Streamlit app (which can also take a picture with the camera).

## Installation

Requires Python 3.12. The steps below are for Windows.

1. Download the source code and open a command prompt in that folder.

2. Install the libraries:

   ```bat
   python -m venv .venv
   .venv\Scripts\pip install -r requirements.txt
   ```

3. From the **Releases** page of this repo, download `efficientnet_b4_vinfast_tuned.pth` (69 MB) and put it in the `models` folder. The two small YOLO files download themselves on first run.

## Running

Double-click `run_web.bat` and open <http://localhost:8600>, or double-click `run_app.bat` for the Streamlit version. Close the command window to stop it.

On an idle laptop without a dedicated graphics card, one photo takes about 1 second.

## How it works

1. **YOLO11** finds the cars in the image and crops each one. For videos, **ByteTrack** gives every car its own ID.
2. **EfficientNet-B4** looks at each car three ways (original, mirrored and downscaled) and averages the scores.
3. If the best guess is below 40%, the result is marked "not sure".
4. The paint colour is read from the car body after YOLO11-seg separates the car from the background.

## Accuracy and limits

The VinFast part was cross-validated on 131 real-world photos: 122 were named correctly, 106 of them with enough confidence. On 38 photos of cars outside the list, it never gave a wrong car name. This is a small set, so treat the numbers as indicative only.

- Stanford Cars only covers cars up to 2012, mostly sold in the US, so newer cars other than VinFast usually come out as "not sure".
- Cars that are very small, partly hidden or poorly lit are easily misread.
- Prices and notes about each brand are general reference information, not quotes.

## Project layout

```text
src/inference/     car detection, classification, colour, video
src/knowledge/     car classes, body styles, brand information
web/               web page: server.py, index.html, static/
app/               Streamlit app and the 3D scene (app/static/scene)
tools/             download Stanford Cars, pick photos for the wall and the extra photos
models/            model file, downloaded separately from Releases
```

To download the Stanford Cars images (about 1 GB), for sample photos on the home screen or to retrain:

```bat
.venv\Scripts\pip install -r tools\requirements.txt
.venv\Scripts\python tools\tai_du_lieu.py
```

## Credits

- Training images and the car photos shown in the app: [Stanford Cars](https://huggingface.co/datasets/tanganke/stanford_cars), for research and educational use.
- [YOLO11](https://github.com/ultralytics/ultralytics) by Ultralytics, AGPL-3.0 licence.
- [three.js](https://threejs.org), MIT licence.
- The 3D car models are licensed CC BY 4.0; each author is listed in [NGUON.txt](app/static/scene/NGUON.txt).

The VinFast 3D cars were built by this project for illustration and are not official models. Car names and logos belong to their respective owners.
