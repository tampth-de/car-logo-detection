# CarVision

Đưa một tấm ảnh hoặc một đoạn video có ô tô, CarVision cho biết đó là xe gì: hãng, dòng xe, đời xe, màu sơn và kiểu dáng. Mọi thứ chạy ngay trên máy của bạn, không cần card đồ họa rời và không gửi ảnh đi đâu.

![Trang chủ](docs/trang-chu.jpg)

Máy nhận ra **202 loại xe**: 196 loại trong bộ ảnh Stanford Cars và 6 dòng VinFast (VF 3, VF 5, VF 6, VF 7, VF 8, VF 9).

| Kết quả nhận diện | So sánh hai hãng |
| --- | --- |
| ![Kết quả](docs/ket-qua.jpg) | ![So sánh](docs/so-sanh.jpg) |

## Làm được gì

- **Ảnh**: tìm mọi xe trong ảnh, đoán từng xe kèm độ tin cậy và 5 khả năng gần nhất. Khi không chắc, máy nói rõ là chưa chắc thay vì đoán bừa.
- **Video**: theo dõi từng xe qua nhiều khung hình rồi mới kết luận, xuất ra video đã đánh dấu.
- **So sánh**: đặt hai hãng cạnh nhau về giá, ưu điểm, nhược điểm.
- **Showroom 3D**: bức tường ghép ảnh của cả 202 loại xe quay tới đúng ô tìm được. Xe VinFast có mẫu 3D riêng, sơn theo màu xe trong ảnh.

Có hai giao diện dùng chung một bộ nhận diện: trang web HTML (đầy đủ nhất) và bản Streamlit (chụp được bằng camera).

## Cài đặt

Cần Python 3.12. Các bước dưới đây dành cho Windows.

1. Tải mã nguồn về rồi mở cửa sổ lệnh trong thư mục vừa tải.

2. Cài thư viện:

   ```bat
   python -m venv .venv
   .venv\Scripts\pip install -r requirements.txt
   ```

3. Vào mục **Releases** của repo, tải hai file model rồi bỏ vào thư mục `models`:

   | File | Dung lượng | Dùng để |
   | --- | --- | --- |
   | `efficientnet_b4_vinfast_tuned.pth` | 69 MB | Model chính, 202 loại xe |
   | `resnet50_robust_best.pth` | 92 MB | Model phụ để đối chiếu, 196 loại, không có VinFast |

   Hai file YOLO nhỏ sẽ tự tải trong lần chạy đầu tiên.

## Chạy

Bấm đúp `run_web.bat` rồi mở <http://localhost:8600>, hoặc bấm đúp `run_app.bat` để dùng bản Streamlit. Muốn tắt thì đóng cửa sổ lệnh.

Một tấm ảnh mất khoảng 1 giây trên máy tính xách tay không có card đồ họa rời.

## Cách hoạt động

1. **YOLO11** tìm xe trong ảnh và cắt từng xe ra. Với video, **ByteTrack** giữ cho mỗi xe một mã riêng.
2. **EfficientNet-B4** xem mỗi xe ở ba phiên bản: ảnh gốc, ảnh lật ngang và ảnh thu nhỏ, rồi lấy trung bình.
3. Nếu khả năng cao nhất dưới 40%, kết quả được ghi là "chưa chắc".
4. Màu sơn lấy từ phần thân xe, sau khi YOLO11-seg tách xe khỏi nền.

## Độ chính xác và giới hạn

Phần VinFast được kiểm tra chéo trên 131 ảnh chụp thực tế: gọi đúng tên 122 ảnh, trong đó 106 ảnh đạt mức đủ tin cậy. Với 38 ảnh xe ngoài danh sách, máy không gọi sai tên xe nào. Đây là bộ ảnh nhỏ nên con số chỉ để tham khảo.

- Stanford Cars chỉ có xe tới năm 2012 và chủ yếu là xe bán ở Mỹ, nên xe đời mới ngoài VinFast thường ra "chưa chắc".
- Xe quá nhỏ, bị che khuất hoặc chụp thiếu sáng dễ bị đoán sai.
- Giá và nhận xét về từng hãng là thông tin tham khảo, không phải báo giá.

## Cấu trúc thư mục

```text
src/inference/     tìm xe, đoán xe, đọc màu, xử lý video
src/knowledge/     danh sách loại xe, kiểu dáng, thông tin các hãng
web/               trang web: server.py, index.html, static/
app/               bản Streamlit và cảnh 3D (app/static/scene)
tools/             tải bộ ảnh Stanford Cars, ghép bức tường ảnh
models/            file model, tải riêng ở mục Releases
```

Muốn tải bộ ảnh Stanford Cars (khoảng 1 GB) để có ảnh mẫu trên trang chủ hoặc để train lại:

```bat
.venv\Scripts\pip install -r tools\requirements.txt
.venv\Scripts\python tools\tai_du_lieu.py
```

## Nguồn sử dụng

- Ảnh huấn luyện và ảnh trên tường: [Stanford Cars](https://huggingface.co/datasets/tanganke/stanford_cars), dành cho nghiên cứu và học tập.
- [YOLO11](https://github.com/ultralytics/ultralytics) của Ultralytics, giấy phép AGPL-3.0.
- [three.js](https://threejs.org), giấy phép MIT.
- Các mẫu xe 3D dùng giấy phép CC BY 4.0, tên từng tác giả ghi trong [NGUON.txt](app/static/scene/NGUON.txt).

Xe VinFast 3D do dự án tự dựng để minh họa, không phải mẫu chính thức. Tên và logo các hãng xe thuộc về chủ sở hữu của chúng.
