# API Reference

Base URL: `http://localhost:8000/api/v1`

Swagger UI: `http://localhost:8000/docs`

---

## 1. Document Extraction

### `POST /document/extract`

Trich xuat thong tin tu anh tai lieu. Day la endpoint chinh cua he thong.

**Content-Type**: `multipart/form-data`

| Parameter | Type | Default | Mo ta |
|-----------|------|---------|-------|
| `file` | File (required) | - | Anh tai lieu (JPEG/PNG) |
| `engine` | string | `"easyocr"` | OCR engine: `"easyocr"`, `"hybrid"`, `"vintern_vlm"` |
| `refine` | bool | `false` | Bat VLM Refinement (sua loi chinh ta + trich xuat JSON) |
| `preprocess` | bool | `true` | Bat tien xu ly anh (denoise, CLAHE) |
| `use_blur` | bool | `false` | Ap dung Gaussian Blur |
| `blur_kernel` | int | `5` | Kich thuoc kernel blur (3, 5, 7, 9) |
| `use_adaptive` | bool | `false` | Ap dung Adaptive Threshold |
| `adaptive_block_size` | int | `11` | Block size cho adaptive threshold (3-51, so le) |
| `adaptive_c` | int | `2` | Hang so C (-5 den 15) |
| `use_invert` | bool | `false` | Tu dong dao mau (den thanh trang) |
| `custom_refine_prompt` | string | `null` | Prompt tuy chinh cho VLM Refinement |
| `custom_fallback_prompt` | string | `null` | Prompt tuy chinh cho Smart Fallback |

**Response** (JSON):
```json
{
  "status": "success",
  "document_type": "INVOICE",
  "type_confidence": 0.85,
  "extracted_data": {
    "invoice_number": {"value": "HD-001", "confidence": 0.9},
    "date": {"value": "15/03/2024", "confidence": 0.85},
    "vendor": {"value": "CONG TY ABC", "confidence": 0.8},
    "tax_code": {"value": "0123456789", "confidence": 0.9},
    "total_amount": {"value": 15000000, "confidence": 0.85},
    "vat_amount": {"value": 1500000, "confidence": 0.8},
    "vat_rate": {"value": 10, "confidence": 0.85},
    "subtotal": {"value": 13500000, "confidence": 0.8},
    "amount_in_words": {"value": "muoi lam trieu dong", "numeric_value": 15000000, "confidence": 0.8},
    "line_items": {
      "value": [{"quantity": 10, "unit_price": 1350000, "line_total": 13500000}],
      "count": 1,
      "sum": 13500000,
      "confidence": 0.75
    }
  },
  "ocr": {
    "engine": "EasyOCR + VinternOCR (Hybrid)",
    "segments": [...],
    "full_text": "...",
    "inference_time_ms": 5234.5,
    "refine_used": false,
    "fallback_used": true,
    "fallback_reason": "missing: vendor, tax_code"
  },
  "images": {
    "original_b64": "...",
    "processed_b64": "..."
  },
  "processing_time": 8.123,
  "latency_breakdown_ms": {
    "preprocessing": 45.2,
    "ocr_engine": 5234.5,
    "refinement": 0,
    "field_extraction": 12.3,
    "ai_fallback": 2800.1,
    "total": 8123.4
  }
}
```

**Luong xu ly noi bo**:
1. Decode image + EXIF transpose
2. Preprocessing (neu bat): Denoise, CLAHE, Blur*, Adaptive*, Invert*
3. OCR Engine chay theo `engine` da chon
4. VLM Consolidation (neu `refine=true` va engine la `easyocr`): Sua loi + Trich xuat JSON 1 lan
5. Regex/Keyword field extraction + Merge VLM data
6. Smart Fallback (neu con thieu truong va chua dung VLM)
7. Luu vao Qdrant Vector DB
8. Tra ve ket qua

---

## 2. Document Validation

### `POST /document/validate`

Kiem dinh logic nghiep vu tren du lieu da trich xuat.

**Content-Type**: `application/json`

**Request Body**:
```json
{
  "document_type": "INVOICE",
  "extracted_data": { ... },
  "min_confidence": 0.5,
  "doc_name": "invoice_001.jpg",
  "engine": "hybrid",
  "inference_time": 8.123
}
```

**Response**:
```json
{
  "status": "success",
  "validation": {
    "is_valid": false,
    "trust_score": 0.75,
    "flags": [
      {
        "rule": "VAT_MISMATCH",
        "severity": "error",
        "message": "VAT amount mismatch: extracted 1500000, expected ~1350000",
        "field": "vat_amount"
      }
    ],
    "summary": "Validation FAILED: 1 error(s), 0 warning(s)"
  }
}
```

### Danh sach Validation Rules:

**Invoice (Hoa don)**:
| Rule | Severity | Mo ta |
|------|----------|-------|
| `REQUIRED_FIELD_MISSING` | error | Thieu truong bat buoc (invoice_number, date, vendor, tax_code, total_amount) |
| `LOW_CONFIDENCE` | warning | Do tin cay < min_confidence |
| `VAT_MISMATCH` | error | VAT tinh toan khong khop (sai lech > tolerance) |
| `AMOUNT_OVER_LIMIT` | warning | Tong tien vuot gioi han (5 ty VND) |
| `INVALID_TAX_CODE_FORMAT` | warning | MST khong dung dinh dang (10 hoac 13 so) |
| `AMOUNT_WORDS_MISMATCH` | error | So tien bang chu khong khop so |
| `LINE_ITEMS_SUM_MISMATCH` | error | Tong dong hang khong khop subtotal/total |
| `SUBTOTAL_TOTAL_MISMATCH` | error | Subtotal + VAT != Total |

**Contract (Hop dong)**:
| Rule | Severity | Mo ta |
|------|----------|-------|
| `REQUIRED_FIELD_MISSING` | error | Thieu truong (contract_number, date, party_a, party_b) |
| `LOW_CONFIDENCE` | warning | Do tin cay thap |
| `CONTRACT_OVER_LIMIT` | error | Gia tri vuot 10 ty VND |
| `NO_CLAUSES_FOUND` | warning | Khong tim thay dieu khoan |
| `LINE_ITEM_MATH_MISMATCH` | warning | SL x Don gia != Thanh tien (theo dong) |
| `LINE_ITEMS_SUM_MISMATCH` | error | Tong dong hang khong khop gia tri hop dong |

---

## 3. VLM Chat

### `POST /vlm/chat`

Hoi dap truc tiep voi tai lieu qua Vision Language Model.

**Content-Type**: `multipart/form-data`

| Parameter | Type | Default | Mo ta |
|-----------|------|---------|-------|
| `file` | File | required | Anh tai lieu |
| `prompt` | string | "Hay trich xuat..." | Cau hoi cho VLM |
| `history` | string (JSON) | `"[]"` | Lich su hoi thoai [(user, assistant), ...] |
| `temperature` | float | `0.7` | Do ngau nhien (0.0 = greedy) |
| `top_p` | float | `0.9` | Nucleus sampling |
| `top_k` | int | `50` | Top-k sampling |
| `max_new_tokens` | int | `2048` | So token toi da sinh ra |
| `repetition_penalty` | float | `1.1` | Phat lap lai |

**Response**:
```json
{
  "status": "success",
  "response": "Hoa don nay duoc phat hanh boi CONG TY ABC..."
}
```

---

## 4. VLM JSON Extraction

### `POST /vlm/extract_json`

Trich xuat du lieu co cau truc (JSON) tu anh bang VLM.

**Content-Type**: `multipart/form-data`

| Parameter | Type | Default | Mo ta |
|-----------|------|---------|-------|
| `file` | File | required | Anh tai lieu |
| `prompt` | string | "Hay trich xuat MST..." | Huong dan trich xuat |

**Response**:
```json
{
  "status": "success",
  "data": {
    "ma_so_thue": "0123456789",
    "ten_ben_a": "CONG TY ABC",
    "tong_tien": 15000000
  },
  "raw_response": "..."
}
```

---

## 5. Document Comparison

### `POST /document/compare`

So sanh 2 tai lieu (Image hoac DOCX).

**Content-Type**: `multipart/form-data`

| Parameter | Type | Default | Mo ta |
|-----------|------|---------|-------|
| `file_a` | File | required | Tai lieu A (Image/DOCX) |
| `file_b` | File | required | Tai lieu B (Image/DOCX) |
| `ocr_engine` | string | `"easyocr"` | OCR engine cho anh |

**Response**:
```json
{
  "status": "success",
  "source_a": {"type": "Image (OCR)", "raw_text": "..."},
  "source_b": {"type": "DOCX", "raw_text": "..."},
  "diff_html": "<table>...</table>"
}
```

---

## 6. Metrics & Audit

### `GET /metrics`

Lay thong ke va log he thong.

**Response**:
```json
{
  "status": "success",
  "metrics": {
    "total_requests": 42,
    "success_rate": 0.95,
    "average_processing_time": 6.5,
    ...
  },
  "logs": [
    {"action": "API_EXTRACT", "doc_name": "invoice.jpg", "timestamp": "...", "status": "SUCCESS"},
    ...
  ]
}
```

---

## 7. System Settings

### `GET /settings`

Tra ve cau hinh he thong (dung cho frontend clients).

**Response**:
```json
{
  "status": "success",
  "ocr_engines": [
    {"id": "vintern_vlm", "label": "Vintern VLM (Full)"},
    {"id": "hybrid", "label": "EasyOCR + VinternOCR (Hybrid)"},
    {"id": "easyocr", "label": "EasyOCR (Pure)"}
  ],
  "preprocessing_defaults": {
    "enable_preprocess": true,
    "use_blur": false,
    "blur_kernel": 5,
    "blur_kernel_options": [3, 5, 7, 9],
    "use_adaptive": false,
    "adaptive_block_size": 11,
    "adaptive_c": 2,
    "use_invert": false
  },
  "vlm_defaults": {
    "enable_refine": true,
    "refine_prompt": "Correct the spelling...",
    "fallback_prompt": "Trich xuat JSON...",
    "generation_params": {
      "max_new_tokens": 2048,
      "temperature": 0.7,
      "top_p": 0.9,
      "top_k": 50,
      "repetition_penalty": 1.5
    }
  },
  "validation_defaults": {
    "min_confidence": 0.5,
    "vat_rate": 0.1,
    "tolerance_percent": 0.01
  },
  "version_info": {
    "project_name": "Veritas",
    "version": "1.3.0"
  }
}
```

---

## Xu ly Loi (Error Handling)

Tat ca endpoint tra ve HTTP 4xx/5xx khi gap loi:

```json
{
  "detail": "Mo ta loi chi tiet..."
}
```

| Status Code | Mo ta |
|-------------|-------|
| 400 | Bad Request (sai file type, khong decode duoc anh) |
| 500 | Internal Server Error (OCR/VLM loi, Qdrant loi) |
