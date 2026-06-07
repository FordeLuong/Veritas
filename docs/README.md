# Project Veritas: API Documentation & Architecture Analysis

Tài liệu này tổng hợp toàn bộ các API của dự án, mối liên kết giữa các dịch vụ, các luồng nghiệp vụ chính (Use Case) và phân tích các rủi ro tiềm ẩn.

## 1. Tổng quan kiến trúc
Dự án được xây dựng theo mô hình **Modular Monolith** (Backend Node.js) kết hợp với **Microservices** (AI Service Python).
- **Backend (Node.js/Express)**: Quản lý người dùng, nghiệp vụ, dữ liệu và đóng vai trò BFF (Backend For Frontend).
- **AI Service (FastAPI)**: Xử lý OCR, VLM (Vision Language Model), so sánh tài liệu và trích xuất dữ liệu thông minh.
- **Cơ sở dữ liệu**: MongoDB (Dữ liệu chính), Redis (Cache/Auth), Qdrant (Vector DB cho AI).

---

## 2. Danh mục API chi tiết

### A. Hệ thống AI (FastAPI - Port 8000)
Tập trung vào các tác vụ xử lý hình ảnh và ngôn ngữ tự nhiên.

| Endpoint | Phương thức | Mô tả | Key Components |
| :--- | :---: | :--- | :--- |
| `/extract` | POST | Trích xuất toàn diện (OCR + JSON) | EasyOCR, Vintern-VLM |
| `/extract/ocr` | POST | Chỉ thực hiện OCR nhanh | EasyOCR |
| `/extract/json` | POST | Trích xuất dạng JSON từ văn bản | Regex/Keyword Extraction |
| `/validate` | POST | Kiểm tra tính hợp lệ của dữ liệu đã trích xuất | Validation Service |
| `/compare` | POST | So sánh 2 tài liệu (Ảnh/DOCX) | Comparator Service |
| `/chat` | POST | Chat trực tiếp với mô hình VLM qua ảnh | Vintern-VLM |
| `/predict-stream` | WS | Dự đoán qua luồng video/ảnh thời gian thực | WebSocket Manager |

### B. Backend (Node.js - Port 5000)
Đóng vai trò điều phối nghiệp vụ và quản lý người dùng.

#### 1. Authentication (`/api/auth`)
Quản lý vòng đời tài khoản người dùng.
- `POST /register`: Đăng ký tài khoản.
- `POST /login`: Đăng nhập (JWT: Access + Refresh token).
- `POST /verify-email`: Xác minh OTP qua email.
- `POST /forgot-password` & `POST /reset-password`: Quy trình khôi phục mật khẩu.

#### 2. Prediction & AI Integration (`/api/predictions`)
Cung cấp cổng giao tiếp với AI Service cho người dùng.
- `POST /api/predictions`: Nhận file từ người dùng -> Gọi AI Service -> Lưu lịch sử.
- `GET /api/predict/stream`: Proxy WebSocket trực tiếp đến AI Service (Xác thực qua Token query).

#### 3. Media & Directory Management (`/api/medias`)
Quản lý tệp tin và cấu trúc thư mục logic.
- `POST /upload/single`: Tải lên tệp tin đơn lẻ.
- `GET /directories`: Quản lý cây thư mục logic (Không phụ thuộc cấu trúc vật lý).
- `PATCH /directories/:id/move`: Di chuyển thư mục/tệp tin.

#### 4. Admin BFF (`/bff/admin`)
Dành riêng cho quản trị viên hiệu chỉnh hệ thống.
- `GET /dashboard`: Thống kê tổng quan.
- `POST /ai-models/:id/activate`: Chuyển đổi mô hình AI đang hoạt động.
- `POST /database/backup`: Sao lưu toàn bộ dữ liệu hệ thống.

---

## 3. Luồng Use Case chính

### Use Case 1: Xử lý và trích xuất tài liệu (OCR Flow)

```mermaid
sequenceDiagram
    participant FE as Frontend
    participant BE as Backend (Node.js)
    participant AI as AI Service (FastAPI)
    participant VDB as Vector DB (Qdrant)
    participant DB as Main DB (MongoDB)

    FE->>BE: POST /api/predictions (Upload Image)
    BE->>BE: Auth & File Saving
    BE->>AI: POST /extract
    AI->>AI: Image Preprocessing
    AI->>AI: OCR (EasyOCR)
    alt Low confidence or missing fields
        AI->>AI: Smart Crop & VLM Fallback
    end
    AI->>VDB: Upsert Document
    AI-->>BE: Return Extracted Data
    BE->>DB: Save Prediction History
    BE-->>FE: Return JSON Result
```

1. **Frontend** gửi ảnh đến `POST /api/predictions`.
2. **Backend** thực hiện:
    - Kiểm tra quyền hạn/giới hạn (Middleware).
    - Lưu file vào hệ thống lưu trữ.
    - Gọi API `/extract` của **AI Service**.
3. **AI Service** thực hiện:
    - Tiền xử lý ảnh (Denoise, CLAHE).
    - Chạy OCR (EasyOCR).
    - Nếu dữ liệu thiếu/độ tin cậy thấp -> Gọi **VLM Fallback** (Smart Crop vùng thiếu).
    - Lưu kết quả vào **Qdrant Vector DB**.
4. **Backend** nhận kết quả -> Lưu vào MongoDB và trả về cho người dùng.

### Use Case 2: So sánh tài liệu (Comparison Flow)

```mermaid
sequenceDiagram
    participant FE as Frontend
    participant BE as Backend (Proxy)
    participant AI as AI Service
    
    FE->>BE: POST /compare
    BE->>AI: POST /compare (Forward Files)
    AI->>AI: Convert A & B to text (OCR if needed)
    AI->>AI: Generate side-by-side diff
    AI-->>BE: Return HTML Diff
    BE-->>FE: Render Comparison View
```

1. **Frontend** gửi 2 file (ảnh hoặc docx) đến `POST /compare` (qua Backend proxy).
2. **AI Service** chuyển đổi cả 2 về dạng văn bản thuần.
3. Sử dụng thuật toán so sánh để tạo bản `diff_html`.
4. Trả về kết quả hiển thị Side-by-Side.

---

## 4. Phân tích lỗi tiềm ẩn và Tính mạch lạc

### ⚠️ Rủi ro kỹ thuật (Inconsistency)
- **Lỗi Duplicate Route**: Trong file [prediction.route.ts](file:///d:/DoAnTotNghiep/Veritas/backend/src/modules/prediction/routes/prediction.route.ts), route `/api/predictions/stream-result` đang được định nghĩa 2 lần (dòng 103 và 152). Điều này có thể gây nhầm lẫn khi bảo trì.
- **Xác thực WebSocket**: Logic xác thực WebSocket được viết thủ công trong `onProxyReqWs`. Nếu secret key hoặc logic JWT thay đổi, cần cập nhật đồng bộ ở nhiều nơi.
- **Dung lượng File**: Chưa thấy giới hạn cứng (hard limit) về kích thước file upload ở tầng route, có thể dẫn đến lỗi tràn bộ nhớ (OOM) nếu người dùng upload file quá lớn.

### 🔍 Điểm mạnh kiến trúc
- **Smart Fallback**: Cơ chế kết hợp OCR truyền thống và VLM hiện đại giúp cân bằng giữa tốc độ và độ chính xác.
- **Audit Logging**: AI Service có hệ thống log chi tiết cho từng tác vụ (`audit_service`), rất tốt cho việc gỡ lỗi và truy vết.
- **BFF Pattern**: Việc tách riêng `/bff/admin` giúp UI Admin tải dữ liệu nhanh hơn bằng cách gộp (aggregate) các yêu cầu phức tạp.

---

## 5. Đề xuất cải thiện
1. **Dọn dẹp code**: Xóa bỏ các route trùng lặp trong [prediction.route.ts](file:///d:/DoAnTotNghiep/Veritas/backend/src/modules/prediction/routes/prediction.route.ts).
2. **Standardize Error Handling**: Đồng nhất định dạng lỗi trả về giữa Python (AI Service) và Node.js (Backend) để Frontend xử lý dễ dàng hơn.
3. **Vatidation**: Thêm middleware giới hạn dung lượng và loại file nghiêm ngặt hơn ở cấp độ Express trước khi xử lý media nặng.
