# AI Document Intelligence Microservice

Hệ thống OCR & Trích xuất thông tin doanh nghiệp (Enterprise-grade OCR Pipeline), kết hợp sức mạnh của **Rule-based OCR (EasyOCR)** và **Vision Language Models (Vintern-1B)**.

Tối ưu hóa đặc biệt cho Chứng từ Kế toán (Hóa đơn) và Pháp lý (Hợp đồng) tại Việt Nam.

## Tính năng Nổi bật (Core Features)

1. **Hybrid Extraction Pipeline (Luồng trích xuất kép):**
   - **Fast Lane (1.5s):** Sử dụng EasyOCR + RegEx để đọc lướt và bắt các trường thông tin chuẩn (Confidence > 85%).
   - **Smart Fallback (VLM):** Nếu Fast Lane thất bại, hệ thống tự động dùng **Smart Cropping** (cắt đúng khu vực ảnh bị thiếu thông tin) gởi cho Vintern-1B đọc lại vùng đó. Giúp VLM xử lý cực nhanh, không bị ngợp VRAM và loại bỏ hoàn toàn Hallucination (ảo giác).

2. **Enterprise Validation Engine (Bộ kiểm định logic nghiệp vụ):**
   - **8 Rules chặt chẽ** cho Hóa Đơn và Hợp Đồng.
   - Cross-check nâng cao: So sánh "Số tiền bằng số" vs "Số tiền bằng chữ" (`AMOUNT_WORDS_MISMATCH`).
   - Kiểm tra tính toán: Tổng các dòng hàng (Line items) = Subtotal (`LINE_ITEMS_SUM_MISMATCH`).
   - Thuế & Phí: Subtotal + VAT = Total (`SUBTOTAL_TOTAL_MISMATCH`).
   - Format MST, Giới hạn giá trị lớn nhất (5 tỷ, 10 tỷ...).

3. **Giao diện Portal (Streamlit):**
   - Trực quan, dễ sử dụng, chia làm 4 luồng nghiệp vụ rõ ràng: Trích xuất, Chatbot hỏi đáp tài liệu chuẩn, Đối chiếu hồ sơ (A vs B), và Dashboard Thống kê (Metrics).

---

## Hướng dẫn Cài đặt & Khởi chạy

### 1. Yêu cầu hệ thống
- Python 3.10+
- (Khuyến nghị) GPU NVIDIA có VRAM >= 6GB để chạy Vintern-1B mượt mà với `flash_attention_2`. Nếu không có GPU, hệ thống tự fallback về CPU (chạy chậm hơn).

### 2. Cài đặt môi trường
```bash
# Tạo và kích hoạt virtual environment
python -m venv .venv
.venv\Scripts\activate  # Windows

# Cài đặt thư viện
cd ai_service
pip install -r requirements.txt
```

### 3. Cấu trúc thư mục mới
Sau khi tái cấu trúc, toàn bộ logic của AI Service nằm trong thư mục `ai_service/`:
- `ai_service/run.py`: Entry point cho API.
- `ai_service/app.py`: Entry point cho Streamlit Portal.
- `ai_service/scripts/`: Các script tiện ích.
- `ai_service/test/`: Các bài kiểm tra hệ thống.

### 4. Khởi chạy Hệ thống

**Terminal 1: Chạy AI Service (API Server)**
```bash
cd ai_service
python run.py
```
*AI Service sẽ khởi động tại: http://localhost:8000*
*Swagger UI (API Docs): http://localhost:8000/docs*

**Terminal 2: Chạy Frontend (Portal)**
```bash
cd ai_service
streamlit run app.py
```
*Frontend sẽ khởi động tại: http://localhost:8501*

---

## Hướng dẫn Sử dụng Portal

Giao diện Web được chia thành 4 Tab chính ở thanh điều hướng bên trên:

### Tab 1: Trích xuất & Số hóa (Extraction Phase)
Nơi bạn upload hóa đơn, biên lai, hợp đồng để hệ thống tự động đọc ra Text và JSON.
1. Kéo thả file ảnh (JPG/PNG) vào ô **Upload Document**.
2. Bên cột trái (Sidebar), bạn có thể chỉnh độ nhạy `Min Confidence` (mặc định 0.5 - 50%).
3. Bấm **Process Document**.
4. Chờ hệ thống chạy 2 Stages ngầm:
   - **Stage 1 (Extract):** OCR đọc chữ, Regex tìm pattern, Vintern cứu trợ nếu thiếu.
   - **Stage 2 (Validate):** Chạy 8 rules (Thuế, Cộng tiền, Regex chữ) để chấm điểm `Trust Score`.
5. Kết quả trả về: Cột trái hiện ảnh và Raw Text. Cột phải hiện Bảng JSON trích xuất và các cảnh báo (Error/Warning) nếu logic hóa đơn có sai sót (VD: Tiền chữ lệch tiền số).

### Tab 2: Trợ lý AI (VLM Chatbot - Q&A Phase)
Nơi bạn "chat" trực tiếp với tài liệu.
1. Bắt buộc phải upload tài liệu ở Tab 1 trước.
2. Sang Tab 2, gõ câu hỏi vào thanh chat. Ví dụ: *"Tài liệu này nói về vụ gì?", "Có nhắc đến công ty XYZ không?"*
3. Có thể tinh chỉnh các thông số sáng tạo của AI bên cột trái (Temperature, Max Tokens, Top-P, Top-K).

### Tab 3: Đối chiếu Hồ sơ (Comparison Phase)
Dành cho nghiệp vụ so khớp. Nhập liệu máy VS Chữ ký tay, Phiếu xuất kho VS Hóa đơn.
1. Upload Nguồn A (Ảnh / Docx).
2. Upload Nguồn B (Ảnh / Docx).
3. Bấm **So sánh**. Hệ thống sẽ làm highlight các đoạn giống/khác nhau theo dạng Diff HTML trực quan (Màu xanh: Thêm vào, Màu đỏ: Bị xóa đi).

### Tab 4: Thống kê & Quản trị (Audit Phase)
Dashboard dành cho Manager.
- Theo dõi Tổng số lượng API đã gọi.
- Xem Tỉ lệ trích xuất thành công (`Success Rate`).
- Xem Độ tin cậy trung bình của AI (`Avg Confidence`).
- Xem Tốc độ trễ của API (`Latency / Inference Time`).

---

## Nâng cao (Dành cho Developer)

### Cách thức hoạt động của Smart Fallback (File `document.py`)
Khi chế độ trích xuất bằng Regex tự tin dưới 85%, API `/extract` sẽ bóc tách các trường bị thiếu, truyền vào hàm `_smart_crop()`.
- Hàm `_smart_crop` gọi thuật toán dò tìm Bounding Box của EasyOCR kết hợp từ khóa `FIELD_KEYWORDS`.
- Cắt đúng 1 mẩu ảnh nhỏ (vd 200x50 pixels) chứa vùng khả nghi, ghép vào câu lệnh Prompt để gửi cho model Vintern.
- Cắt giảm GPU Load và RAM tiêu thụ lên đến 70% so với gửi Full-image.

### Thêm Rule Validate mới (File `validation_service.py`)
Để thêm luật kiểm tra nghiệp vụ mới (Ví dụ: Chặn hóa đơn cuối tuần):
1. Mở `validation_service.py`.
2. Định nghĩa hàm `CheckX()`.
3. Nếu vi phạm, `append` một object `ValidationFlag` với mức độ `severity="error"` hoặc `"warning"`.
4. Gọi hàm Check đó bên trong `validate_invoice_fields`.
