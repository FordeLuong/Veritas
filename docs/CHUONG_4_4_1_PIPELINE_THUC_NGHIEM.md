# CHƯƠNG 4. XÂY DỰNG PIPELINE, THỰC NGHIỆM VÀ ĐÁNH GIÁ KẾT QUẢ

## 4.1. Quy trình thực nghiệm và chuẩn bị dữ liệu

Trong chương này, hệ thống Veritas được xây dựng và thực nghiệm theo hướng bài toán số hóa Giấy chứng nhận quyền sử dụng đất, quyền sở hữu nhà ở và tài sản khác gắn liền với đất, thường gọi là Sổ đỏ/Sổ hồng. Khác với các bài toán OCR thông thường chỉ cần chuyển ảnh thành văn bản, hệ thống hiện tại hướng tới ba mục tiêu đồng thời: đọc đúng nội dung tiếng Việt trên tài liệu pháp lý, trích xuất dữ liệu có cấu trúc theo JSON, và kiểm tra lại tính hợp lệ của các trường quan trọng như thông tin giấy chứng nhận, chủ sở hữu, thửa đất, diện tích, tọa độ và lịch sử biến động.

Quy trình thực nghiệm được thiết kế theo mô hình khép kín: dữ liệu đầu vào được chuẩn hóa và phân loại; kết quả mong đợi được gán nhãn dưới dạng JSON chuẩn; sau đó hệ thống OCR/VLM xử lý tài liệu và trả về JSON dự đoán; cuối cùng, module đánh giá so sánh JSON dự đoán với JSON chuẩn để tính độ chính xác theo từng trường. Cách tiếp cận này phù hợp với bài toán kỹ sư vì không chỉ đánh giá mô hình theo văn bản thô, mà còn đánh giá khả năng vận hành của toàn bộ pipeline khi áp dụng vào nghiệp vụ địa chính.

### 4.1.1. Thu thập và đặc điểm bộ dữ liệu

Bộ dữ liệu thực nghiệm được xây dựng từ các mẫu Sổ đỏ/Sổ hồng ở nhiều dạng đầu vào khác nhau, bao gồm ảnh chụp bằng điện thoại, bản scan từ máy quét, file PDF được chuyển thành ảnh, và các ảnh ghép hai trang nằm cạnh nhau. Trong mã nguồn hiện tại, API xử lý dữ liệu hỗ trợ trực tiếp các định dạng `JPEG`, `PNG`, `JPG`, `PDF`, `DOCX` và `DOC`. Với PDF, hệ thống chuyển các trang thành ảnh trước khi đưa vào pipeline. Với ảnh ghép hai trang, hệ thống phát hiện tỉ lệ ngang lớn và tự động tách thành từng trang đơn để xử lý.

Đặc trưng quan trọng nhất của dữ liệu Sổ đỏ/Sổ hồng là cấu trúc bán cố định nhưng chất lượng ảnh rất không đồng đều. Một số bản scan có chữ rõ, đúng chiều và ít nhiễu; trong khi ảnh chụp thực tế có thể bị nghiêng, mờ, thiếu sáng, lóa, cong mép giấy, hoặc chứa hai trang trên cùng một ảnh. Ngoài ra, tài liệu địa chính có nhiều trường số nhạy cảm như số phát hành, số vào sổ, số thửa, tờ bản đồ, diện tích, số CMND/CCCD, ngày ký và bảng tọa độ. Chỉ một lỗi OCR nhỏ cũng có thể làm sai nghĩa pháp lý của kết quả.

**Bảng 4.1. Đặc điểm dữ liệu đầu vào của hệ thống**

| Nhóm dữ liệu | Ví dụ đầu vào | Vấn đề thường gặp | Cách xử lý trong hệ thống |
|---|---|---|---|
| Ảnh chụp điện thoại | Ảnh Sổ đỏ/Sổ hồng định dạng JPG/PNG | Nghiêng, lệch phối cảnh, bóng sáng, nhiễu nền | OpenCV tiền xử lý, phát hiện chiều ảnh, tách vùng nội dung, smart crop |
| Bản scan | Ảnh scan từ máy quét | Độ phân giải khác nhau, chữ mờ, scan hai trang | Denoise, CLAHE, tự tách trang nếu ảnh nằm ngang |
| PDF | Hồ sơ scan lưu dạng PDF | Nhiều trang, mỗi trang có kích thước khác nhau | Chuyển PDF sang danh sách ảnh, giới hạn xử lý tối đa 4 trang trong một lượt |
| Ảnh ghép hai trang | Hai mặt Sổ đỏ nằm cạnh nhau | OCR đọc sai thứ tự, vùng giữa trang gây nhiễu | `split_side_by_side_pages()` tìm rãnh trắng và tách trái/phải |
| Vùng bảng tọa độ | Bảng điểm, X, Y, cạnh | Dấu phẩy/dấu chấm dễ bị đọc sai, thiếu dòng | Trích xuất riêng vùng `COORD_TABLE`, chuẩn hóa số và kiểm tra khoảng cách cạnh |

Về mặt nghiệp vụ, mỗi hồ sơ được xem như một mẫu tài liệu địa chính (`CADASTRAL`). Hệ thống hiện tại đặt `doc_type = "CADASTRAL"` làm mặc định trong `DocumentOrchestrator`, tức là toàn bộ pipeline ưu tiên xử lý Sổ đỏ/Sổ hồng thay vì phân loại đa tài liệu như hóa đơn, hợp đồng hay chứng từ thông thường. Điều này giúp pipeline tập trung hơn vào các trường dữ liệu có giá trị pháp lý.

Một mẫu Sổ đỏ/Sổ hồng thường được chia thành bốn nhóm nội dung chính để phục vụ trích xuất:

**Bảng 4.2. Bốn phần dữ liệu chính cần trích xuất trong Sổ đỏ/Sổ hồng**

| Phần | Tên nghiệp vụ | Nhóm trường chính | Vai trò trong đánh giá |
|---|---|---|---|
| Phần I | Người sử dụng đất, chủ sở hữu tài sản | Họ tên, năm sinh, CMND/CCCD, địa chỉ thường trú | Đánh giá khả năng đọc tên riêng, số định danh và nhiều chủ sở hữu |
| Phần II | Thửa đất, nhà ở và tài sản gắn liền với đất | Số thửa, tờ bản đồ, địa chỉ thửa đất, diện tích, mục đích sử dụng, thời hạn, nguồn gốc | Đánh giá khả năng đọc trường pháp lý phức tạp và quan hệ giữa diện tích, mục đích, thời hạn |
| Phần III | Sơ đồ thửa đất và bảng tọa độ | Điểm ranh, tọa độ X/Y, cạnh, chuyển đổi VN-2000 sang WGS84 | Đánh giá khả năng xử lý bảng số và kiểm tra hình học |
| Phần IV | Những thay đổi sau khi cấp giấy chứng nhận/trang bổ sung | Ngày ký, nội dung biến động, thế chấp, xóa thế chấp | Đánh giá khả năng đọc văn bản dài, lịch sử biến động và trạng thái pháp lý |

Ngoài dữ liệu chính, hệ thống còn sinh dữ liệu trung gian để hỗ trợ kiểm thử và phân tích lỗi. Thư mục `ai_service/debug_crops` lưu các vùng ảnh đã cắt theo nhãn như `SECTION_I`, `SECTION_II`, `COORD_TABLE`, `SIGNATORY`; các file `.md` đi kèm lưu kết quả đọc thô hoặc kết quả VLM cho từng vùng. Cơ chế này giúp người phát triển truy vết lỗi theo từng phần thay vì chỉ nhìn kết quả JSON cuối cùng.

### 4.1.2. Phân loại và gán nhãn Ground Truth

Để đánh giá khách quan, mỗi mẫu dữ liệu trong test set cần có một file JSON chuẩn, gọi là ground truth. File này được gán nhãn thủ công từ ảnh gốc và dùng làm thước đo so sánh với kết quả trích xuất tự động. Trong hệ thống hiện tại, JSON đầu ra của pipeline có cấu trúc lồng nhau, phản ánh trực tiếp cấu trúc nghiệp vụ của Sổ đỏ/Sổ hồng.

Quy trình gán nhãn được thực hiện theo bốn bước. Trước hết, người gán nhãn mở ảnh gốc hoặc crop debug của từng phần tài liệu để đọc thông tin. Tiếp theo, dữ liệu được nhập vào JSON theo schema thống nhất. Sau đó, JSON được kiểm tra thủ công để tránh nhầm dấu phẩy, dấu chấm, ngày tháng và số định danh. Cuối cùng, ground truth được dùng để so sánh với JSON dự đoán bằng module đánh giá trường (`field_eval_service.py`).

**Bảng 4.3. Quy ước gán nhãn cho test set JSON**

| Nhóm trường | Kiểu dữ liệu | Quy ước gán nhãn | Ví dụ |
|---|---|---|---|
| `thong_tin_gcn` | Object | Ghi đúng số phát hành, số vào sổ, ngày cấp, cơ quan cấp | `{"so_phat_hanh": "DD 123456"}` |
| `chu_so_huu` | Array object | Mỗi chủ sở hữu là một object riêng, không gộp vợ chồng vào một chuỗi | `[{"ho_ten": "...", "cmnd_so": "..."}]` |
| `thua_dat` | Object | Giữ nguyên số thửa, tờ bản đồ, địa chỉ, diện tích, nguồn gốc | `{"thua_dat_so": "45", "dien_tich_phap_ly": "120,5 m2"}` |
| `chi_tiet_su_dung` | Array object | Tách riêng từng mục đích sử dụng đất nếu có nhiều loại đất | `[{"muc_dich": "Đất ở", "dien_tich": "80 m2"}]` |
| `nha_o` | Object | Ghi `null` hoặc `-/-` nếu giấy không có tài sản | `{"loai_nha": "-/-"}` |
| `bang_toa_do_goc_ranh` | Object + Array | Mỗi điểm ranh là một dòng gồm điểm, X, Y, cạnh | `{"diem": "1", "x": "...", "y": "..."}` |
| `lich_su_bien_dong` | Array object | Mỗi lần biến động là một object riêng, không tóm tắt | `[{"ngay_ky": "...", "noi_dung": "..."}]` |

Schema ground truth đề xuất cho một mẫu test như sau:

```json
{
  "sample_id": "GCN_001",
  "source_file": "GCN_001.png",
  "document_type": "CADASTRAL",
  "quality_tags": ["scan", "two_pages", "clear_text"],
  "ground_truth": {
    "thong_tin_gcn": {
      "so_phat_hanh": null,
      "so_vao_so_cap": null,
      "ngay_ky_cap": null,
      "co_quan_cap": null
    },
    "chu_so_huu": [
      {
        "ho_ten": null,
        "nam_sinh": null,
        "cmnd_so": null,
        "dia_chi_thuong_tru": null
      }
    ],
    "thua_dat": {
      "thua_dat_so": null,
      "to_ban_do_so": null,
      "dia_chi": null,
      "dien_tich_phap_ly": null,
      "dien_tich_do_dac_moi": null,
      "hinh_thuc_su_dung": null,
      "chi_tiet_su_dung": [
        {
          "muc_dich": null,
          "dien_tich": null,
          "thoi_han": null
        }
      ],
      "nguon_goc": null
    },
    "nha_o": {
      "loai_nha": null,
      "dien_tich_xay_dung_bandau": null,
      "dien_tich_san_bandau": null,
      "dien_tich_xay_dung_cap_nhat": null,
      "dien_tich_san_cap_nhat": null,
      "cap_hang": null,
      "hinh_thuc_so_huu": null
    },
    "bang_toa_do_goc_ranh": {
      "he_toa_do": "VN-2000",
      "diem_chi_tiet": [
        {
          "diem": null,
          "x": null,
          "y": null,
          "canh": null
        }
      ]
    },
    "lich_su_bien_dong": [
      {
        "ngay_ky": null,
        "noi_dung": null
      }
    ],
    "mortgage_status": null
  }
}
```

Trong quá trình đánh giá, hệ thống làm phẳng JSON lồng nhau thành các đường dẫn trường, ví dụ `thua_dat.dien_tich_phap_ly`, `chu_so_huu[0].ho_ten`, `bang_toa_do_goc_ranh.diem_chi_tiet[0].x`. Sau đó, từng đường dẫn được so sánh giữa ground truth và kết quả dự đoán. Module `field_eval_service.py` hiện hỗ trợ các nhãn trạng thái như `correct`, `incorrect`, `missing`, `unexpected`, `filled` và `empty`.

**Bảng 4.4. Chỉ số đánh giá JSON theo trường**

| Chỉ số | Ý nghĩa | Công thức/diễn giải |
|---|---|---|
| Correct fields | Số trường dự đoán đúng hoàn toàn sau chuẩn hóa | Đếm các đường dẫn có giá trị dự đoán bằng ground truth |
| Missing fields | Trường có trong ground truth nhưng hệ thống không trích xuất được | Phản ánh lỗi bỏ sót |
| Unexpected fields | Trường hệ thống sinh ra nhưng không có trong ground truth | Phản ánh lỗi dư hoặc suy diễn |
| Precision | Tỷ lệ trường dự đoán đúng trên tổng trường hệ thống dự đoán | `TP / (TP + FP)` |
| Recall | Tỷ lệ trường đúng trên tổng trường cần trích xuất | `TP / (TP + FN)` |
| F1-score | Trung bình điều hòa giữa Precision và Recall | `2 * Precision * Recall / (Precision + Recall)` |
| Trust score | Điểm tin cậy sau kiểm tra rule nghiệp vụ | `1.0 - 0.2 * error - 0.05 * warning`, chặn dưới 0 |

Đối với Sổ đỏ/Sổ hồng, đánh giá trường cần được ưu tiên theo mức độ rủi ro. Các trường như số phát hành GCN, họ tên chủ sở hữu, số CMND/CCCD, số thửa, diện tích, tọa độ và lịch sử thế chấp có trọng số nghiệp vụ cao hơn các trường mô tả phụ. Vì vậy, ngoài F1-score tổng thể, báo cáo thực nghiệm cần tách kết quả theo nhóm phần I, II, III và IV để biết pipeline yếu ở đâu.

**Bảng 4.5. Ma trận đánh giá theo nhóm nghiệp vụ**

| Nhóm đánh giá | Trường đại diện | Lỗi cần theo dõi | Tác động nghiệp vụ |
|---|---|---|---|
| Thông tin GCN | `so_phat_hanh`, `so_vao_so_cap`, `ngay_ky_cap` | Sai ký tự mã giấy, sai ngày | Khó định danh hồ sơ |
| Chủ sở hữu | `ho_ten`, `nam_sinh`, `cmnd_so`, `dia_chi_thuong_tru` | Bỏ sót đồng sở hữu, sai số định danh | Sai chủ thể quyền sử dụng đất |
| Thửa đất | `thua_dat_so`, `to_ban_do_so`, `dien_tich_phap_ly`, `nguon_goc` | Nhầm số, nhầm diện tích, sai mục đích sử dụng | Sai thông tin tài sản |
| Tọa độ | `x`, `y`, `canh`, `wgs84` | Nhầm dấu phân cách, thiếu điểm, sai cạnh | Sai vị trí hình học thửa đất |
| Biến động | `ngay_ky`, `noi_dung`, `mortgage_status` | Bỏ sót thế chấp/xóa thế chấp, gộp nhiều biến động | Sai trạng thái pháp lý |

### 4.1.3. Cấu hình môi trường AI

Hệ thống Veritas được triển khai theo kiến trúc nhiều lớp, gồm frontend, backend và AI service. Trong phạm vi thực nghiệm OCR/VLM, thành phần quan trọng nhất là `ai_service`, được xây dựng bằng FastAPI, OpenCV, EasyOCR, Transformers, BitsAndBytes, Qdrant và các module xử lý chuyên biệt cho dữ liệu địa chính. API chính của hệ thống là `/api/v1/document/extract`, nhận tài liệu đầu vào và trả về đồng thời văn bản OCR, JSON trích xuất, thời gian xử lý và thông tin debug.

**Bảng 4.6. Cấu hình phần cứng thực nghiệm**

| Thành phần | Cấu hình ghi nhận từ hệ thống | Vai trò |
|---|---|---|
| GPU | NVIDIA GeForce RTX 3050 Laptop GPU | Tăng tốc EasyOCR và VLM |
| VRAM | 4096 MiB | Giới hạn quan trọng khi chạy VLM cục bộ |
| Driver | NVIDIA Driver 555.99 | Điều kiện chạy CUDA |
| CUDA | CUDA 12.5 theo `nvidia-smi` | Tăng tốc PyTorch/VLM |
| Nhiệt độ lúc ghi nhận | 43°C | Trạng thái GPU khi kiểm tra |
| Bộ nhớ GPU đang dùng | 77 MiB / 4096 MiB | Cho thấy GPU còn trống trước thực nghiệm |

Do VRAM thực tế chỉ khoảng 4 GB, hệ thống cần cơ chế tiết kiệm bộ nhớ khi chạy mô hình thị giác-ngôn ngữ. Trong `VLMManager`, nếu phát hiện GPU CUDA và VRAM nhỏ hơn 4.5 GB, hệ thống tự bật lượng tử hóa 4-bit bằng BitsAndBytes. Cấu hình dùng `load_in_4bit=True`, kiểu lượng tử `nf4`, tính toán bằng `torch.float16`, và bật `bnb_4bit_use_double_quant=True`. Đây là lựa chọn phù hợp với máy thực nghiệm vì Vintern-1B vẫn có thể chạy cục bộ mà không yêu cầu GPU VRAM lớn.

**Bảng 4.7. Cấu hình mô hình và engine OCR/VLM**

| Engine | Model/thư viện | Cách chạy | Vai trò trong pipeline |
|---|---|---|---|
| EasyOCR | EasyOCR `vi` + `en` | OCR truyền thống, trả về text, confidence, bounding box | Đọc nhanh, tạo segment và vùng crop |
| Hybrid | EasyOCR + Vintern | EasyOCR trước, sau đó VLM đọc/cải thiện vùng quan trọng | Engine mặc định phù hợp Sổ đỏ/Sổ hồng |
| Vintern VLM | `5CD-AI/Vintern-1B-v2` | Transformers, local model, dynamic image tiling | Đọc ngữ nghĩa, tạo JSON, sửa lỗi OCR |
| Chandra OCR 2 | `chandra-ocr-2-Q4_K_S.gguf` | GGUF qua `llama-server.exe`, port `8080` | Phương án OCR/VLM cục bộ tốc độ cao |
| PaddleOCR | PaddleOCR/PaddlePaddle GPU | Engine bổ sung | Dự phòng/thử nghiệm so sánh |

Các thông số chính của AI service được đặt trong `ai_service/core/config.py`. Hệ thống dùng `VLM_TEMPERATURE = 0.0` để giảm tính ngẫu nhiên và hạn chế hallucination; `VLM_IMAGE_SIZE = 448` cho từng tile ảnh; `VLM_MAX_NUM = 6` ở cấu hình chung; `VLM_USE_THUMBNAIL = True`; `VLM_REPETITION_PENALTY = 1.2`; `VLM_MAX_NEW_TOKENS = 800`; và `DEBUG_SAVE_CROPS = True` để lưu vùng crop phục vụ debug. Riêng prompt cho tài liệu `CADASTRAL` có thể dùng số token lớn hơn, ví dụ `max_new_tokens = 1536`, để đủ chỗ cho phần thông tin chủ sở hữu, thửa đất, tọa độ và lịch sử biến động.

**Bảng 4.8. Thông số cấu hình quan trọng của pipeline**

| Tham số | Giá trị hiện tại | Ý nghĩa |
|---|---:|---|
| `DEFAULT_MIN_CONFIDENCE` | `0.5` | Ngưỡng tin cậy tối thiểu khi validate |
| `VLM_MODEL_ID` | `5CD-AI/Vintern-1B-v2` | Mô hình VLM chính |
| `CHANDRA_MODEL_ID` | `chandra_ocr_2` | Model Chandra trong registry |
| `CHANDRA_SERVER_PORT` | `8080` | Port llama.cpp server |
| `CHANDRA_CONTEXT_SIZE` | `4096` | Context cho Chandra GGUF |
| `CHANDRA_GGUF_MMPROJ_PATH` | `models/chandra-ocr-2.mmproj-f16.gguf` | File projector đa phương thức |
| `VLM_TEMPERATURE` | `0.0` | Sinh kết quả ổn định, ít ngẫu nhiên |
| `VLM_IMAGE_SIZE` | `448` | Kích thước tile ảnh đưa vào VLM |
| `VLM_MAX_NUM` | `6` | Số tile tối đa mặc định |
| `VLM_REPETITION_PENALTY` | `1.2` | Giảm lặp câu/lặp ký tự |
| `EASYOCR_TEXT_THRESHOLD` | `0.7` | Ngưỡng phát hiện chữ của EasyOCR |
| `EASYOCR_LINK_THRESHOLD` | `0.4` | Ngưỡng liên kết vùng chữ |
| `EASYOCR_LOW_TEXT` | `0.4` | Ngưỡng phát hiện chữ mờ |
| `EASYOCR_MAG_RATIO` | `1.5` | Tỉ lệ phóng ảnh trước OCR |
| `EASYOCR_DECODER` | `beamsearch` | Cách giải mã ký tự |

Về quy trình xử lý, tài liệu đi qua các bước chính sau:

1. Nhận file từ API và chuyển thành ảnh hoặc danh sách ảnh.
2. Phát hiện chiều ảnh, tự xoay nếu ảnh bị xoay 90°/270°.
3. Tách ảnh hai trang nếu tỉ lệ ngang lớn hơn ngưỡng.
4. Chuẩn hóa kích thước các trang và ghép thành ảnh xử lý chung, tối đa 4 trang.
5. Tiền xử lý ảnh bằng denoise, CLAHE, blur/adaptive threshold/auto invert nếu được bật.
6. Chạy OCR/VLM theo engine được chọn.
7. Với Sổ đỏ/Sổ hồng, crop theo các vùng như phần I, phần II, bảng tọa độ, ký duyệt, phần biến động.
8. Dùng VLM và prompt chuyên biệt để đọc vùng khó, sau đó hợp nhất với kết quả regex/heuristic.
9. Chuẩn hóa địa chỉ hành chính, trích xuất tọa độ VN-2000 và chuyển đổi sang WGS84 nếu đủ dữ liệu.
10. Validate kết quả bằng rule nghiệp vụ và lưu dữ liệu vào Qdrant phục vụ truy vấn/lịch sử.

**Bảng 4.9. Pipeline thực nghiệm cho một mẫu Sổ đỏ/Sổ hồng**

| Bước | Module chính | Đầu vào | Đầu ra | Thông tin đo lường |
|---|---|---|---|---|
| 1. Decode | `image_utils`, API router | File JPG/PNG/PDF/DOCX | Ảnh hoặc danh sách ảnh | Thời gian đọc file |
| 2. Tiền xử lý trang | `image_processing.py` | Ảnh gốc | Ảnh xoay đúng, tách trang | Số trang, kích thước ảnh |
| 3. OCR nền | `ocr_service.py` | Ảnh đã xử lý | Segment text + bounding box | `inference_time_ms`, confidence |
| 4. Smart crop | `cluster_segments_density`, crop utilities | Segment OCR | Vùng ảnh theo phần tài liệu | File debug crop |
| 5. VLM refinement | `vlm_service.py`, `prompts.py` | Crop + OCR tham khảo | Text/JSON theo từng phần | Số tile, thời gian VLM |
| 6. Trích xuất trường | `extraction_service.py` | Text + VLM JSON | JSON nghiệp vụ | Số trường có giá trị |
| 7. Tọa độ | `coordinate_service.py` | Text/bảng tọa độ | Điểm, cạnh, WGS84 | Hợp lệ hình học, sai số cạnh |
| 8. Kiểm tra logic | `validation_service.py` | JSON dự đoán | Flags + trust score | Số lỗi, cảnh báo |
| 9. Lưu trữ | `vector_db_service.py` | JSON + raw text | Điểm Qdrant | `vector_point_ids` |

Để đánh giá hiệu năng, API trả về `latency_breakdown_ms`, bao gồm thời gian tiền xử lý, phân loại, OCR engine, refinement, field extraction, AI fallback và tổng thời gian. Đây là cơ sở để so sánh các engine trong cùng điều kiện phần cứng. Ví dụ, EasyOCR thường nhanh hơn nhưng yếu ở thông tin ngữ nghĩa; Vintern đọc tốt hơn các vùng phức tạp nhưng tốn VRAM và thời gian; Chandra GGUF là hướng tối ưu cục bộ qua llama.cpp; còn Hybrid là phương án cân bằng giữa tốc độ, độ chính xác và khả năng debug.

**Bảng 4.10. Mẫu bảng ghi kết quả thực nghiệm theo engine**

| Mẫu | Engine | Precision | Recall | F1-score | Trust score | Tổng thời gian (s) | Ghi chú lỗi chính |
|---|---|---:|---:|---:|---:|---:|---|
| GCN_001 | EasyOCR |  |  |  |  |  | Dễ sai tên riêng/tọa độ |
| GCN_001 | Vintern VLM |  |  |  |  |  | Chậm hơn, đọc ngữ cảnh tốt hơn |
| GCN_001 | Chandra GGUF |  |  |  |  |  | Phụ thuộc cấu hình llama.cpp |
| GCN_001 | Hybrid |  |  |  |  |  | Cân bằng giữa OCR nhanh và VLM crop |

Tóm lại, phần chuẩn bị dữ liệu và cấu hình môi trường của hệ thống không chỉ phục vụ việc chạy mô hình, mà còn tạo nền tảng cho đánh giá định lượng. Việc chuẩn hóa ground truth theo JSON, chia tài liệu thành bốn phần nghiệp vụ, lưu crop debug, và đo latency theo từng bước giúp quá trình thực nghiệm có khả năng lặp lại, truy vết lỗi rõ ràng và phù hợp với yêu cầu của một bài luận kỹ sư.
