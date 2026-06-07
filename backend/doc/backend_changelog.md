# Tài liệu Thay đổi Backend (Backend Refactoring Changelog)

Tài liệu này tổng hợp toàn bộ các thay đổi (Thêm, Xóa, Sửa) đã được thực hiện trên mã nguồn `dogdexbackend` nhằm mục đích biến backend thành một API Gateway/Proxy cho `ai_service` (Document Intelligence) thay vì phân tích ảnh chó như trước đây.

---

## 🗑️ 1. Các thành phần đã XÓA (Deleted)
Để làm sạch mã nguồn và loại bỏ hoàn toàn các logic không còn phù hợp với dự án Document Intelligence:

- **Models (Cơ sở dữ liệu)**: Xóa các mô hình riêng biệt cho mạng xã hội và chó: `dogs_wiki.model.ts`, `dog_profile.model.ts`, `community_post.model.ts`, `achievement.model.ts`, `user_collection.model.ts`.
- **Services (Logic nghiệp vụ)**: Xóa các service xử lý chó: `dogs_wiki.service.ts`, `dog.service.ts`, `post.service.ts`, `achievement.service.ts`, `user_collections.service.ts`.
- **Controllers (Bộ điều khiển API)**: Xóa các controller không liên quan: `dogs_wiki.controller.ts`, `dog.controller.ts`, `post.controller.ts`, `achievement.controller.ts`, `user_collection.controller.ts`, `bff_content.controller.ts`.
- **Routes (Đường dẫn API)**: Xóa các routes tương ứng: `dogs_wiki.route.ts`, `dog.route.ts`, `post.route.ts`, `achievement.route.ts`, `user_collection.route.ts`, `bff_content.route.ts`.
- **Chức năng AI cũ**: 
  - Xóa `getHealthRecommendations`: AI tư vấn sức khỏe chó.
  - Xóa `getRecommendedProducts`: Tự động tìm kiếm phụ kiện Shopee affiliate.
- **Interfaces**: Xóa `IYoloPrediction` (cấu trúc kết quả phân tích loài chó cũ không còn khả dụng).

---

## 🛠️ 2. Các thành phần đã SỬA (Modified)
Thay đổi logic cốt lõi để tương thích nguyên bản với luồng hệ thống AI Service:

- **`prediction_history.model.ts`**:
  - Đổi field `predictions` thành `document_type` (String) và `extracted_data` (Schema.Types.Mixed). Lịch sử dự đoán từ giờ lưu format JSON bất kỳ do AI Service phân tích trả về (Ví dụ: dữ liệu Hóa đơn, Căn cước công dân).

- **`geminiAI.service.ts` (Gemini VLM Chatbot)**:
  - Chuyển system prompt mồi mục đích từ "Chuyên gia giống chó" thành "Trợ lý Chat Phân tích File/Tài liệu nội bộ".
  - Nhận vào tham số `historyId` thay vì `breedSlug`. API sẽ truy xuất field `extracted_data` của tài liệu trong database, ném thẳng vào Prompt để con Gemini trả lời chat về đúng cái Request phân tích ấy thay vì chat lan man ngoài lề.

- **BFF Controllers (`bff_prediction.controller.ts`, `bff_admin.controller.ts`)**:
  - Format API `/predict/image` và `/predict/video` thành các ống truyền dẫn chuẩn API Gateway. Backend không đụng vô xử lý base64 lâu lắc mà sẽ stream multipart file thẳng đi qua đầu kia là cổng `ai_service/api/v1/documents/extract`. Giảm được hàng rào cấu hình.
  - Các endpoint get lịch sử hay params chat đều đổi để tương ứng với hệ `historyId`.

- **Queues (Hàng đợi `PredictionQueue`, `UploadQueue`, `BatchProcessor`)**:
  - Gỡ bỏ chia lô (batch) và cắt ảnh tracking chó rườm rà.
  - Worker BullMQ giờ chỉ nhận payload hình/video và làm thao tác Post proxy an toàn sang AI Service.

- **`app.ts`**:
  - Gỡ sạch hệ thống routes cho thư viện Chó (`bffContentRoutes`, `wikiRoute`).

---

## ➕ 3. Các thành phần đã THÊM (Added)
Bổ sung các cài cắm mới để hệ thống hoạt động linh hoạt:

- **Tính năng năng cấu hình Billing/Token (Toggles)**:
  - Thêm biến môi trường `ENABLE_TOKEN_BILLING` (Có thể set `true` hoặc `false` trong `.env`).
  - Modify file `tokenLimiter.middleware.ts` và `deductTokens.middleware.ts`. Nếu biến `ENABLE_TOKEN_BILLING` là `false`, hệ thống sẽ Auto-bypass và không trừ bất cứ đồng credit nào đối với việc xử lý AI document. (Hỗ trợ project triển khai linh hoạt ko lo dính lỗi token).

- **Biến môi trường AI Service Gateway**:
  - Thiết lập chuẩn `AI_SERVICE_URL`. Dùng Axios pipe toàn bộ internal APIs qua địa chỉ Python này mà không công khai cấu trúc cho Client.

- **Proxy Stream Passing Nâng cao**:
  - Forward thẳng buffer/stream formData để tăng tốc xử lý (Dễ dàng nhận dạng qua các middleware và truyền xuyên qua Nodejs Gateway).

- **Websocket Realtime Cập nhật File**:
  - Logic cũ `PredictionNotifier.util.ts` không bị xoá, được giữ trọn vẹn đấu nối thẳng vào Queue để bắn trả Message về UI dưới dạng `processing` hoặc `completed` khi AI Document xử lý xong tiến trình (Tránh Time-out TCP trên REST khi chờ model AI tải lâu 10-20 giây).

---

**Kết luận**: Toàn bộ dự án đã hoạt động tinh gọn không còn vết tích của Code hệ thống chó cũ, TypeScript Compile Pass 100%, bảo mật kết nối nội dòng và sẵn sàng bật lên chạy làm API Layer hoàn hảo cho Document AI của bạn.
