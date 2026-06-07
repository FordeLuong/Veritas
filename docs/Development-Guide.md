# Development Guide

## Cau truc Thu muc

```
Veritas/
├── app.py                          # Streamlit Frontend (Portal)
├── requirements.txt                # Python dependencies
├── backend/
│   ├── main.py                     # FastAPI entrypoint
│   ├── core/
│   │   ├── config.py               # Cau hinh he thong (Settings)
│   │   └── dependencies.py         # Dependency injection (VLM singleton)
│   ├── api/
│   │   └── routers/
│   │       ├── document.py         # /document/extract, /document/validate, /document/compare
│   │       ├── vlm.py              # /vlm/chat, /vlm/extract_json
│   │       ├── metrics.py          # /metrics
│   │       └── config.py           # /settings (MOI v1.3.0)
│   ├── services/
│   │   ├── extraction_service.py   # Regex/Keyword field extraction + VLM refinement
│   │   ├── validation_service.py   # Business logic validation
│   │   ├── compare_service.py      # Document comparison (diff)
│   │   ├── vector_db_service.py    # Qdrant integration (MOI v1.3.0)
│   │   └── metrics_service.py      # Logging & metrics tracking
│   ├── ocr/
│   │   ├── engine_manager.py       # OCR Engine Manager
│   │   ├── easyocr_engine.py       # EasyOCR Engine
│   │   ├── hybrid_engine.py        # Hybrid Engine (MOI v1.3.0)
│   │   ├── vintern_ocr_engine.py   # Vintern VLM OCR Engine
│   │   └── preprocessing.py        # Image preprocessing pipeline
│   └── vlm/
│       ├── vlm_manager.py          # VLM Manager (model loading, inference)
│       └── model_assets.py         # Model verification & download (MOI v1.3.0)
└── tests/                          # Test files
```

---

## Them Loai Tai Lieu Moi

### Buoc 1: Dinh nghia Document Type

Trong `extraction_service.py`, them loai tai lieu vao ham `classify_document()`:

```python
def classify_document(text: str) -> Tuple[str, float]:
    keywords = {
        "INVOICE": ["hoa don", "invoice", "VAT", "GTGT", "ma so thue"],
        "CONTRACT": ["hop dong", "contract", "ben a", "ben b"],
        "CADASTRAL": ["giay chung nhan", "quyen su dung dat", "thua dat"],
        "YOUR_NEW_TYPE": ["keyword1", "keyword2", "keyword3"],  # THEM MOI
    }
```

### Buoc 2: Them ham Extraction

Tao ham trich xuat truong cho loai tai lieu moi:

```python
def extract_your_new_type_fields(ocr_text: str) -> Dict[str, Any]:
    fields = {}
    
    # Trich xuat tung truong bang regex
    pattern = r"ten_truong.*?:\s*(.+)"
    match = re.search(pattern, ocr_text, re.IGNORECASE)
    fields["field_name"] = {
        "value": match.group(1).strip() if match else None,
        "confidence": 0.8 if match else 0.0
    }
    
    return fields
```

### Buoc 3: Goi ham trong `extract_fields()`

```python
def extract_fields(text, doc_type, ...):
    if doc_type == "INVOICE":
        fields = extract_invoice_fields(text)
    elif doc_type == "CONTRACT":
        fields = extract_contract_fields(text)
    elif doc_type == "CADASTRAL":
        fields = extract_cadastral_fields(text)
    elif doc_type == "YOUR_NEW_TYPE":           # THEM MOI
        fields = extract_your_new_type_fields(text)
```

### Buoc 4: Them Validation Rules (tuy chon)

Trong `validation_service.py`:

```python
def validate_your_new_type_fields(data, config):
    flags = []
    
    # Kiem tra truong bat buoc
    required = ["field1", "field2"]
    for f in required:
        if not data.get(f, {}).get("value"):
            flags.append(ValidationFlag(
                field=f,
                rule="REQUIRED_FIELD_MISSING",
                severity="error",
                message=f"Thieu truong bat buoc: {f}"
            ))
    
    return flags
```

---

## Them Validation Rule Moi

### Vi du: Them rule kiem tra ngay het han

```python
# Trong validation_service.py

def validate_invoice_fields(data, config):
    flags = []
    
    # ... cac rule hien tai ...
    
    # RULE MOI: Kiem tra hoa don qua han
    date_field = data.get("date", {})
    if date_field.get("value"):
        from datetime import datetime
        try:
            doc_date = datetime.strptime(date_field["value"], "%d/%m/%Y")
            if (datetime.now() - doc_date).days > 365:
                flags.append(ValidationFlag(
                    field="date",
                    rule="INVOICE_EXPIRED",
                    severity="warning",
                    message=f"Hoa don da qua 1 nam: {date_field['value']}"
                ))
        except ValueError:
            pass
    
    return flags
```

---

## Tuy chinh VLM Prompts

### Thay doi prompt mac dinh

Trong `extraction_service.py`, ham `refine_ocr_with_vlm()`:

```python
# Prompt Refinement (sua loi chinh ta)
prompt = f"Sua loi chinh ta va dinh dang van ban sau...\nOCR: {raw_ocr_text}\nFixed Text:"

# Prompt Extraction (trich xuat JSON)
prompt = f"Van ban OCR:\n{context_text}\n\nTrich xuat JSON..."
```

### Prompt tu Frontend

Nguoi dung co the truyen custom prompt qua sidebar:
- `custom_refine_prompt`: Thay prompt sua loi chinh ta
- `custom_fallback_prompt`: Thay prompt trich xuat JSON Smart Fallback

Placeholder ho tro:
- `{raw_ocr_text}`: Van ban OCR tho
- `{fields_str}`: Danh sach truong can trich xuat
- `{raw_text}`: Van ban tho (dung trong fallback)

---

## Them OCR Engine Moi

### Buoc 1: Tao Engine class

```python
# backend/ocr/your_engine.py
class YourOCREngine:
    def __init__(self, gpu=False):
        # Khoi tao model/reader
        pass
    
    def run(self, image) -> list:
        """
        Tra ve danh sach segments:
        [{"text": "...", "confidence": 0.9, "box": [[x1,y1], ...]}]
        """
        pass
```

### Buoc 2: Dang ky trong Engine Manager

```python
# backend/ocr/engine_manager.py
class OCREngineManager:
    def __init__(self, gpu=False):
        self.engines["your_engine"] = YourOCREngine(gpu)
```

### Buoc 3: Them vao Frontend

```python
# app.py
engine_options = {
    "Vintern VLM (Full)": "vintern_vlm",
    "EasyOCR + VinternOCR (Hybrid)": "hybrid",
    "EasyOCR (Pure)": "easyocr",
    "Your Engine": "your_engine",  # THEM MOI
}
```

---

## Chay Tests

```bash
# Chay tat ca tests
python -m pytest tests/ -v

# Chay 1 file test cu the
python -m pytest tests/test_extraction.py -v

# Chay voi coverage
python -m pytest tests/ --cov=backend --cov-report=html
```

---

## Environment Variables

| Bien | Mo ta | Mac dinh |
|------|-------|----------|
| `CUDA_VISIBLE_DEVICES` | GPU ID su dung | `""` (CPU) |
| `VERITAS_ENV` | Moi truong (dev/prod) | `dev` |
| `LOG_LEVEL` | Cap do log | `INFO` |
