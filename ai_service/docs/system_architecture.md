# AI Service - System Flows & Data Specification

## 1. Hệ thống Luồng (Flows)

Dựa trên mã nguồn, hệ thống có 4 luồng chính:

1.  **Luồng Bóc Tách (Extraction Pipeline)**: Luồng phức tạp nhất, kết hợp CV và NLP.
    -   `POST /document/extract`: Trả về cả OCR và dữ liệu trích xuất JSON.
    -   `POST /document/extract/ocr`: Chỉ trả về văn bản thô (Fast path).
    -   `POST /document/extract/json`: Chỉ trả về các trường dữ liệu cấu trúc.
2.  **Luồng So Sánh (Comparison Flow)**:
    -   `POST /document/compare`: So sánh hai tài liệu (Hình ảnh hoặc DOCX) và tạo bản diff HTML.
3.  **Luồng Kiểm Thử (Validation Flow)**:
    -   `POST /document/validate`: Kiểm tra tính hợp lệ của dữ liệu đã bóc tách (Rules-based).
4.  **Luồng Tương Tác VLM (VLM Interaction)**:
    -   `POST /vlm/chat`: Trò chuyện trực tiếp với mô hình Vintern-VLM.

---

## 2. Input & Output

### Input (Dữ liệu đầu vào)
-   **Tệp tin (Files)**: Hình ảnh (`JPEG`, `PNG`), Văn bản (`DOCX` - chỉ cho so sánh).
-   **Tham số điều khiển (Form-data/JSON)**: 
    -   `engine`: Chọn engine (EasyOCR, Hybrid, Vintern_VLM, Chandra).
    -   `refine`: Bật/tắt tối ưu bằng VLM (Boolean).
    -   `preprocess`: Bật/tắt tiền xử lý ảnh.
    -   `custom_prompts`: Ghi đè chỉ dẫn cho AI.

### Output (Dữ liệu đầu ra)
-   **JSON mang tính kỹ thuật**: `status`, `processing_time`, `latency_breakdown_ms`.
-   **Dữ liệu nghiệp vụ**: `document_type`, `type_confidence`, `extracted_data` (các trường thông tin bóc tách).
-   **Dữ liệu hình ảnh**: `original_b64`, `processed_b64` (ảnh sau xử lý).

---

## 3. Master Data & Ref Data

### Master Data (Dữ liệu chủ)
-   **Model Registry (`models_registry.json`)**: Chứa thông tin về các mô hình AI đang sử dụng (Task, Repo, Local path, Status).
-   **AI Model Weights**: Các trọng số mô hình lưu tại thư mục `models/` (5CD-AI_Vintern, Chandra OCR).

### Ref Data (Dữ liệu tham chiếu)
-   **Keyword Anchors (`FIELD_KEYWORDS`)**: Tập hợp từ khóa để định vị các trường thông tin (Số hóa đơn, Ngày tháng, v.v.).
-   **Classification Tokens**: Tập từ khóa để phân loại tài liệu (Invoice, Contract, ID_Document, v.v.).
-   **Validation Rules**: Các quy tắc kiểm tra (VATRate, Tolerance, MaxAmount).

---

## 4. Quy trình xử lý (Process)

Dưới đây là quy trình chi tiết của luồng bóc tách dữ liệu:

```mermaid
graph TD
    A[Bắt đầu] --> B{Nhận File & Params}
    B --> C[Giải mã ảnh - CV2]
    C --> D{Tiền xử lý?}
    D -- Có --> E[Denoise, CLAHE, Sharpen]
    D -- Không/VLM --> F[Ảnh gốc]
    E --> G[OCR Engine]
    F --> G
    G --> H{Chọn Engine?}
    H -- EasyOCR --> I[Regex Extraction]
    H -- Hybrid --> J[EasyOCR -> Check Conf -> VLM Fallback]
    H -- Vintern/Chandra --> K[VLM Single-pass Extraction]
    J --> I
    I --> L{Tối ưu - Refine?}
    L -- Có --> M[VLM Refine OCR & JSON]
    L -- Không --> N[Tiếp tục]
    M --> O[Cập nhật kết quả]
    N --> O
    O --> P[Smart Fallback - Targeted Crop]
    P --> Q[Ghi vào Vector DB - Qdrant]
    Q --> R[Trả kết quả JSON]
```

### Chi tiết các bước tối ưu:
1.  **Lazy Loading**: Chỉ nạp mô hình vào VRAM khi có yêu cầu thực tế.
2.  **VRAM Cleaning**: Giải phóng bộ nhớ đệm CUDA ngay sau khi VLM hoàn tất để tránh tràn RAM.
3.  **Smart Crop**: Nếu thiếu thông tin, AI sẽ chỉ nhìn vào vùng ảnh chứa từ khóa cần tìm thay vì đọc lại toàn bộ ảnh.
