# Báo Cáo Phân Tích Chuyên Sâu: Luồng Xử Lý Hybrid OCR & Tối Ưu Hóa LLM Cấp Độ Phần Cứng Trên Nền Tảng Veritas

**Đơn vị thực hiện:** Dự án Veritas
**Loại tài liệu:** Phân tích kỹ thuật Khóa luận (Thesis Technical Report)
**Đối tượng nghiên cứu:** Tích hợp Mô hình Ngôn ngữ Thị giác (Vintern VLM) và Khung giải quyết nút thắt cổ chai (Bottlenecks) trong quá trình Trích xuất Dữ liệu Đa phương thức.

---

## 1. Cơ Sở Lý Thuyết & Phân Tích Hai Động Cơ (Engines) Cốt Lõi

Trước khi tiến hành tối ưu hóa, hệ thống đã chạy qua hàng trăm mẫu đánh giá (Benchmarks) để so sánh 2 động cơ lõi của nền tảng:

### 1.1 Động Cơ Truyền Thống: EasyOCR
*   **Kiến trúc:** Được xây dựng dựa trên mạng nơ-ron nhận dạng và phân đoạn ký tự (CRNN + ResNet/CRAFT). Nó không "hiểu" ý nghĩa văn bản, nó chỉ làm nhiệm vụ đối chiếu ảnh nét chữ với kho từ điển chữ cái.
*   **Ưu điểm (Pros):** 
    *   Tốc độ xử lý siêu việt. Trung bình `4 - 6 giây` cho một trang A4 dày đặc.
    *   Tiêu hao dung lượng VRAM siêu thấp (chỉ vài trăm MB VRAM).
    *   Nhận diện cực tốt các văn bản in ấn sắc nét, phông chữ chuẩn hóa.
*   **Nhược điểm (Cons):** 
    *   Ngữ cảnh bị băm nát: Không hiểu được cấu trúc dữ liệu nếu tài liệu dạng Bảng biểu (Tables) hoặc Hóa đơn đa lớp (Invoice Layouts).
    *   Mù tịt trước nhiễu: Thất bại hoàn toàn nếu văn bản bị mờ, có chữ ký đè lên tên, hoặc dấu mộc đỏ che lấp nét chữ.

### 1.2 Động Cơ Trí Tuệ Trực Quan: Vintern VLM (Dòng 1B / 3B)
*   **Kiến trúc:** Một Mô hình Ngôn ngữ Thị giác Rộng (Vision-Language Model) tinh chỉnh cho ngữ cảnh Tiếng Việt. Nó chuyển đổi toàn bộ bức ảnh thành các đơn vị "Ngôn ngữ" (Vision Tokens) và ráp nối chung với câu Lệnh (Prompt).
*   **Ưu điểm (Pros):**
    *   Hiểu ngữ nghĩa tuyệt đối toàn văn. Giải mã xuất sắc các biểu mẫu khó (Khế ước, Hợp đồng, Giấy chứng nhận quyền sử dụng đất).
    *   Tái tạo lại cấu trúc Bảng Biểu (Tables) dưới dạng văn bản Markdown rất sinh động.
    *   Sắp xếp lại chữ theo logic cấu trúc câu kể cả khi chúng nằm rải rác.
*   **Nhược điểm (Cons):** 
    *   Đòi hỏi hệ thống RAM và VRAM cực lớn để chứa khối lượng trọng số (Weights) khổng lồ.
    *   Thời gian thực thi thảm họa: Một trang hợp đồng lên đến **~80-90 giây**.

***Kết luận Thiết kế Cốt lõi:*** Do sự đối nghịch hoàn toàn về Nhanh/Guilty của hai mô hình, đội ngũ đã phát triển Luồng **Hybrid Smart Fallback**. EasyOCR đứng trực cửa sổ: Nếu điểm tin cậy trung bình của EasyOCR tính được `> 0.70`, hệ thống sử dụng kết quả trong `5s`. Nếu ảnh quá mờ/nhiễu (`< 0.70`), hệ thống tự động bẻ lái yêu cầu sự hỗ trợ của Vintern VLM. Khung lý thuyết này đã giải phóng `60-70%` thời gian cho toàn hệ thống. Nhưng VLM vẫn là cái gai nhức nhối khi nó phải hoạt động.

---

## 2. Giải Đoán Gốc Rễ Vấn Đề "Vì sao VLM lại quá chậm?"

Khi phân tích log thời gian trên console, 99.9% thời gian của VLM nằm ở đúng 1 dòng mã của HuggingFace: `LLM Generation (Prefill + Decode)`. Quá trình sinh chữ tại đây diễn ra như sau:

### 2.1 Pha Sinh Token Hồi Quy (Autoregressive Generation)
Một mô hình Ngôn ngữ như VLM không in ra cả bức thư một lúc như máy in. Nó sinh chữ theo cơ chế Rặn từng từ một, từ trước làm tiền đề cho từ sau (Ví dụ: `CỘNG` $\rightarrow$ `HÒA` $\rightarrow$ `XÃ` $\rightarrow$ `HỘI`).

Để sinh ra một hợp đồng dài `~1000 từ`:
1.  **Pha Đọc Đề (Prefill Phase):** Nó đọc một lượt ~1800 Tokens hình ảnh + Tokens câu hỏi. Tạo ra ma trận chú ý (KV Cache) lần đầu. (Mất ~10 giây vì thuật toán `eager attention` $O(N^2)$ xử lý quá cồng kềnh với dữ liệu dài).
2.  **Pha Nhả Chữ (Decode Phase):** Lặp lại quy trình **1000 lần**. 
    *   Mỗi một lần lặp (sinh 1 chữ), GPU bắt buộc phải tải toàn bộ ma trận dữ liệu khổng lồ đó từ bộ nhớ VRAM vào Lõi tính toán (Compute Cores), tính toán, rồi cất trở lại VRAM.
    *   Quá trình này bị giới hạn duy nhất bởi cái gọi là **Memory Bandwidth** (Băng thông VRAM) của Card đồ họa chứ không phụ thuộc độ khỏe của Lõi tính toán.
    *   Một con GPU thông thường sẽ "rặn" được khoảng `20-30 chữ/giây`. Nếu bài văn cần 1000 chữ, nó sẽ mất thuần túy 33 giây chỉ để hiện chữ - sinh ra lượng thì giờ khổng lồ làm chết tiệt hệ thống.

---

## 3. Quá Trình Thay Đổi Khốc Liệt: Tối Ưu Xử Lý VLM (Ablation Changes)

Để đập tan giới hạn hiệu suất VLM trên Windows, nhóm đã thực hiện và vấp phải hàng loạt cuộc thay đổi lớn:

### 3.1 Nỗ lực Bắn Code Tăng Tốc Attention (FlashAttention-2 & SDPA)
*   **Lý thuyết:** Khi input dài, vòng lặp Attention $O(N^2)$ của PyTorch khiến máy bị đơ cứng lúc sinh KV Cache. FlashAttention-2 sinh ra để giảm O($N^2$) thành tính toán song song tuyến tính.
*   **Hành động & Thất bại:** Do hệ điều hành Windows gặp lỗi MAX_PATH (Giới hạn dòng path 260 ký tự) kết hợp với thiếu môi trường dịch C++ (nvcc) cứng từ NVIDIA, FlashAttention-2 không thể biên dịch.
*   **Điều hướng:** Cố gắng chèn bộ máy `sdpa` (Scaled Dot Product Attention) chuẩn của PyTorch vào hàm khởi tạo.
*   **Kết cục:** `InternVLChatModel` bị ném lỗi Tương thích Kiến trúc (Architecture Unsupported Fallacy) do HuggingFace chưa viết Driver kết nối mô hình này với `sdpa`. Hệ thống bắt buộc phải lùi về sử dụng Attention cũ và chậm là `eager`. Đội ngũ đành tối ưu bằng con đường khác.

### 3.2 Khám Phá Nghịch Lý Phân Tích Lượng Tử (The Quantization Paradox)
*   **Vấn đề:** Để VLM chạy mượt trên máy tính bình thường, người ta thường dùng thư viện `BitsAndBytes` nén trọng số từ `16-bit` xuống `4-bit` (giảm 75% VRAM). Tuy nhiên, trên dự án Veritas với model 1B, tốc độ bị khóa cứng cực chậm ở mức `18 tokens/sec`.
*   **Bản chất được phát hiện:** Áp dụng công nghệ 4-bit giúp tiết kiệm cực nhiều VRAM, nhưng mỗi khi Decode sinh chữ, con Card Màn Hình lại tốn thêm công sức làm bài toán "Giải Nén" ngược 4-bit thành 16-bit rồi mới dám tính toán. Với 1 Model tí hon (~ 1.1 Tỷ Tham số), nó vốn dĩ đủ nhỏ để chui lọt card đồ họa mà không cần nén. Việc bắt GPU phải "nén đi nén lại" chính thức tạo ra một rào cản quá tải vô hình (Dequantize Overhead).
*   **Hành động:** Chỉnh sửa module khởi tạo tải trực tiếp về `Native FP16` (Gỡ bỏ 4-bit) cho Vintern 1B.
*   **Kết quả:** Nhịp độ sinh chữ lập tức bức tốc, tăng được 2-3 lần hiệu suất do loại bỏ được khâu Dequantize Overload.

### 3.3 Đánh Đổi Hiệu Ứng Sliced Bounding (Image Resolution Trading)
*   Vì không thay được `eager`, nút thắt cổ chai $O(N^2)$ của Pha Đọc Đầu Vào vẫn cực căng thẳng với `1800` Image Tokens.
*   **Quy luật $O(N^2)$:** Thay đổi tham số `VLM_MAX_NUM` (Số mảnh ảnh mà VLM cắt ra).
    *   Cắt ảnh làm 6 mảnh (`N = 6`): Độ phức tạp: $6^2 = 36$ đơn vị thời gian. (Chậm `~43 giây`).
    *   Cắt ảnh làm 3 mảnh (`N = 3`): Độ phức tạp: $3^2 = 9$ đơn vị thời gian. (Tốc độ lao vọt, mất đúng `~18-20 giây`).
*   **Sự Phản Tác Dụng (Trade-off):** Khi VLM_MAX_NUM = 3, hình ảnh bị ép khung quá mờ mượt. VLM có biểu hiện "Viễn Thị", đoán sai nhầm lẫn bậy bạ ở các góc bảng biểu văn bản nhỏ. Nó sinh ra cơ chế Ảo Giác Mù (Blind Hallucination). Cuối cùng đã phải Rollback về `VLM_MAX_NUM=6` để không đánh đổi chữ với tốc độ pháp lý.

### 3.4 Khắc Phục Lỗ Hổng Ảo Giác Tự Sinh (Looping Hallucination Limits)
*   Để chống lại vòng lặp vô hạn Autoregressive, nhóm đã đặt hàng rào bộ xử lý Regex để cắt đứt OCR nếu Model in lại quá 15 ký tự lặp. 
*   Nhưng bảng biểu hóa đơn lại bao gồm vô số đường ống lặp như `|=========|`. VLM sinh bảng siêu chậm, và còn bị Hàng Tường Lửa của Team cắt cụt nhầm chân vì tưởng là Ảo Giác rác. Đã phải tiến tới can thiệp `Relaxed Safety Bounds` để cấp quyền miễn tội cho nhóm Ký Tự Kẻ Bảng (`[^\s\|\-\=]`).

---

## 4. Bảng Tiến Trình Độ Trễ Sinh Chữ Cấp Batch (Latency Progress Log)

*Dữ liệu đo đạc cho 1 bản Khế Ước Mua Bán (A4) qua Engine VLM*

| Trạng thái Thí nghiệm | Cấu hình Thử nghiệm lõi | Thời gian Load Hướng (Slicing+Prep) | Thời gian Decode & Fallback | **TỔNG LƯỢNG OUTPUT GHI VÀO Ổ (Thực Tế)** |
| :--- | :--- | :--- | :--- | :--- |
| **Bản Khởi Nguyên** | `4-Bit NF4` / `MAX_NUM=6` | ~ 0.04s | **~ 84.69 s** | Chậm, giật cục. Dequantize chèn ngập băng thông. |
| **Cắt Giảm Khối** | `FP16` / `MAX_NUM=3` / `eager` | ~ 0.03s | **~ 18.25 s** | Siêu nhẹ, sinh mất chữ bảng biểu do thiếu nét. |
| **Bản Dung Hoà SP1** | `Native FP16` / `MAX_NUM=6` | ~ 0.04s | **~ 43.10 s** | Chấp nhận. Tốc độ cao, không mất góc văn bản, chống lặp bảng. Nút thắt VLM được đẩy lên đỉnh điểm giới hạn. |

---

## 5. Hướng Phát Triển Lấp Đầy Khe Rãnh Tương Lai

1.  **Dịch Trình Lượng Tử GGUF:** Gã khổng lồ vướng víu mang tên HuggingFace Library chính là hệ sinh thái kéo VLM xuống dốc. Nhóm đề xuất Export file sang định cấu trúc GGUF và chạy thẳng C/C++ (`llama-cpp`). Hệ thống này điều phối luồng VRAM thấp cực mượt và sẽ cắt văng `40s` xuống mức dưới `10-15s`.
2.  **Entity-First Generation (Trọng Tâm Dữ Liệu Rời Rạc):** Thay vì bắt VLM rặn ra 1000 Tokens (Dịch Full OCR Văn Bản), nếu nghiệp vụ chỉ cần đọc `Tên Khách Hàng, Số Hợp Đồng, Tiền`, hệ thống sẽ Prompts chặn dòng: `Respond With ONLY the requested JSON. No extra text`. Bỏ rớt toàn bộ 90% chi phí thời gian sinh chữ, giúp thời gian rơi tự do xuống 5 giây. Đỉnh cao của sức mạnh đa phương thức.
3.  **Hệ Sinh Thái Điện Toán Cấp Môi Trường Linux:** Hạ tầng máy chủ của hệ thống buộc phải di dời sang Ubuntu/WSL. Ở mức độ biên dịch Kernel Linux, việc Build thành công `FlashAttention-2` bằng Ninja Toolkit là chìa khóa hủy diệt cự ly tàn bạo của $O(N^2)$ pha `Prefill` (đã thử thất bại 2 lần tại nền Windows C++). Quyết định này sẽ xóa trắng vấn đề hiệu năng với văn bản dài.
