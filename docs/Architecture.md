# Kien truc He thong (Architecture)

## Tong quan

Veritas duoc thiet ke theo chuan **Microservices**, phan tach ro rang giua **Backend (FastAPI)** va **Frontend (Streamlit)**. Giao tiep giua 2 thanh phan thong qua REST API. Backend ho tro **CORS middleware** cho phep ket noi tu bat ky frontend nao (React, Vue, v.v.).

---

## So do Kien truc Chi tiet

```
+================================================================+
|                    FRONTEND (Streamlit)                         |
|                       app.py                                    |
|  +----------+  +-----------+  +-----------+  +-------------+   |
|  | Tab 1:   |  | Tab 2:    |  | Tab 3:    |  | Tab 4:      |   |
|  | Trich    |  | VLM       |  | Doi chieu |  | Thong ke    |   |
|  | xuat     |  | Chatbot   |  | Ho so     |  | & Quan tri  |   |
|  +----------+  +-----------+  +-----------+  +-------------+   |
+========================== HTTP ================================+
                             |
+======================== BACKEND ===============================+
|                    FastAPI Server                               |
|                   backend/main.py                               |
|  Middleware: CORS + HTTP Request Logger                         |
|                                                                 |
|  +------------------+  +------------------+                     |
|  | API Routers      |  | Schemas          |                     |
|  | - document.py    |  | - payload.py     |                     |
|  | - vlm.py         |  +------------------+                     |
|  | - compare.py     |                                           |
|  | - metrics.py     |                                           |
|  | - config.py (NEW)|                                           |
|  +------------------+                                           |
|           |                                                     |
|  +------------------+  +------------------+  +--------------+   |
|  | Core             |  | Services         |  | External     |   |
|  | - config.py      |  | - ocr_service    |  | - Qdrant     |   |
|  | - dependencies   |  | - vlm_service    |  |   Cloud      |   |
|  | - image_utils    |  | - extraction_svc |  | (Vector DB)  |   |
|  | - model_registry |  | - validation_svc |  +--------------+   |
|  +------------------+  | - comparator_svc |                     |
|                         | - audit_service  |                     |
|                         | - exporter_svc   |                     |
|                         | - image_proc(NEW)|                     |
|                         | - vector_db (NEW)|                     |
|                         +------------------+                     |
+================================================================+
```

---

## Cau truc Thu muc

```
Veritas/
├── app.py                          # Frontend Streamlit Portal (v2.0.0)
├── run.py                          # Entrypoint chay Backend
├── requirements.txt                # Dependencies (PyTorch CUDA 12.4)
├── requirements_utf8.txt           # Dependencies (UTF-8 version)
├── research_report.md              # Bao cao ky thuat Hybrid OCR/VLM
├── .gitignore
├── backend/
│   ├── __init__.py
│   ├── main.py                     # FastAPI app factory + CORS + Logger
│   ├── api/
│   │   ├── __init__.py
│   │   ├── routers/
│   │   │   ├── __init__.py
│   │   │   ├── document.py         # /extract, /validate + Smart Fallback
│   │   │   ├── vlm.py              # /vlm/chat, /vlm/extract_json
│   │   │   ├── compare.py          # /document/compare
│   │   │   ├── metrics.py          # /metrics endpoint
│   │   │   └── config.py           # /settings endpoint (NEW)
│   │   └── schemas/
│   │       ├── __init__.py
│   │       └── payload.py          # Pydantic models
│   ├── core/
│   │   ├── __init__.py
│   │   ├── config.py               # Settings (48 config params)
│   │   ├── dependencies.py         # Singleton service management
│   │   ├── image_utils.py          # Image decode + EXIF utilities
│   │   ├── model_registry.py       # AI model registry (JSON-based)
│   │   └── models_registry.json    # Model configurations
│   └── services/
│       ├── __init__.py
│       ├── ocr_service.py          # 3 engines: EasyOCR, Hybrid, Vintern
│       ├── vlm_service.py          # Vintern-1B VLM + Anti-hallucination
│       ├── extraction_service.py   # Field extraction + Classification (7 types)
│       ├── validation_service.py   # Business rule validation
│       ├── comparator_service.py   # Document comparison (Diff)
│       ├── audit_service.py        # Logging & metrics
│       ├── exporter_service.py     # PDF/DOCX export
│       ├── image_processing.py     # Whitespace segmentation (NEW)
│       └── vector_db_service.py    # Qdrant vector storage (NEW)
├── scripts/
│   ├── benchmark_pipeline.py       # Performance benchmarking
│   └── check_memory.py             # RAM/VRAM diagnostic tool
└── test/
    ├── test_api.py                 # API integration test
    ├── test_vlm.py                 # VLM unit test
    ├── test_hybrid_ocr.py          # Hybrid OCR test
    └── temp_chunks/                # Test image chunks
```

---

## Luong Du lieu (Data Flow)

### 1. Luong Trich xuat (Extraction Flow) - 8 Buoc

```
Upload Image
     |
     v
[1] Preprocessing ──> Denoise, CLAHE, Blur*, Adaptive Thresh*, Auto-Invert*
     |                  (* = tuy chon qua Advanced Preprocessing)
     |                  (bo qua cho VLM engines de giu chat luong anh goc)
     v
[2] OCR Engine Selection:
     +── "easyocr"     ──> EasyOCR doc truc tiep
     +── "hybrid"      ──> EasyOCR truoc, neu avg_conf < 0.70 -> Vintern VLM
     +── "vintern_vlm" ──> Vintern VLM doc truc tiep (full image)
     |
     v
[3] VLM Consolidated Refinement (tuy chon, chi cho EasyOCR Pure):
     |   Sua loi chinh ta + Trich xuat JSON trong 1 lan goi VLM
     v
[4] Field Extraction ──> Regex + Keyword matching (7 loai tai lieu)
     |
     v
[5] Merge VLM Data ──> Ket hop ket qua VLM consolidated voi ket qua Regex
     |                   (chi ghi de khi confidence < 0.8)
     v
[6] Smart Fallback (neu can):
     |   Chi goi neu KHONG da dung VLM o buoc 3
     |   Smart Crop vung anh -> Vintern VLM (temp=0.0, max_tokens=250)
     v
[7] Persist to Qdrant ──> Luu embedding vao Vector DB
     v
[8] Response JSON ──> Ket qua + Latency Breakdown (6 metrics)
```

### 2. Luong Hybrid OCR (CheckConfidence)

```
Image Input
     |
     v
[EasyOCR] ──> segments + avg_confidence
     |
     +── avg_conf >= 0.70 ──> ACCEPT (Fast Path, ~5-8s)
     |
     +── avg_conf < 0.70  ──> FALLBACK to Vintern VLM (Accurate Path, ~80s)
```

### 3. Luong Chat VLM (Q&A Flow)

```
User Question + Document Image
     |
     v
[1] Image Preprocessing ──> Decode, EXIF transpose
     v
[2] Dynamic Preprocess ──> Chia anh thanh N tiles (max 6)
     v
[3] VLM Inference ──> Vintern-1B chat() voi history, generation params
     v
[4] Anti-Hallucination ──> Regex post-processing (3 tang)
     v
[5] Response ──> Tra ve van ban tra loi
```

### 4. Luong Doi chieu (Comparison Flow)

```
Document A + Document B
     |
     v
[1] Extract Text ──> OCR (neu anh) hoac read_docx (neu DOCX)
     v
[2] Diff ──> HtmlDiff side-by-side
     v
[3] Response ──> HTML diff + Raw text
```

---

## Middleware

### CORS Middleware
Cho phep tat ca origins ket noi toi Backend:
```python
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

### HTTP Request Logger
Log moi request/response len console:
```python
@app.middleware("http")
async def log_requests(request, call_next):
    print(f"[DEBUG] Request: {request.method} {request.url}")
    response = await call_next(request)
    print(f"[DEBUG] Response: {response.status_code}")
    return response
```

---

## Quan ly Dependency (Singleton Pattern)

He thong su dung **Singleton Pattern** de quan ly cac ML model nang:

```python
# backend/core/dependencies.py
_ocr_manager = None   # OCREngineManager (EasyOCR + Hybrid + Vintern)
_vlm_manager = None   # VLMManager (Vintern-1B)
_audit_service = AuditService()  # In-memory audit log

def init_services():
    global _ocr_manager, _vlm_manager
    _ocr_manager = OCREngineManager(gpu=torch.cuda.is_available())
    _vlm_manager = get_vlm_manager()
```

Cac model duoc load **1 lan duy nhat** khi server khoi dong (event `startup`).

---

## Cong nghe Su dung

| Thanh phan | Cong nghe |
|------------|-----------|
| Backend Framework | FastAPI |
| Frontend Framework | Streamlit |
| OCR Engine 1 | EasyOCR (vi + en) |
| OCR Engine 2 | Hybrid (EasyOCR + VLM Smart Fallback) |
| Vision Language Model | Vintern-1B-v2 (5CD-AI/Vintern-1B-v2) |
| Supplementary VLM | Qwen2-VL-2B-Instruct |
| Deep Learning | PyTorch + CUDA 12.4 |
| Transformers | HuggingFace Transformers |
| Vector Database | Qdrant Cloud |
| Embedding Model | all-MiniLM-L6-v2 (SentenceTransformers) |
| Image Processing | OpenCV, Pillow |
| Data Processing | Pandas, NumPy |
| PDF Export | ReportLab |
| DOCX Processing | python-docx |
| HTTP Server | Uvicorn |
| Validation | Pydantic, pydantic-settings |
| Quantization (tuy chon) | BitsAndBytes (4-bit NF4) |
