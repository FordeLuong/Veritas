# Huong dan Cai dat (Installation)

## Yeu cau He thong

| Thanh phan | Yeu cau |
|------------|---------|
| Python | 3.10+ |
| RAM | >= 8GB (khuyen nghi 16GB) |
| GPU | NVIDIA VRAM >= 6GB (cho Vintern-1B) |
| OS | Windows 10/11, Ubuntu 20.04+, macOS |
| Disk | >= 10GB (cho model weights) |

> **Luu y**: Neu khong co GPU NVIDIA, he thong van chay duoc tren CPU nhung se cham hon dang ke (VLM inference ~5-10x cham hon).

---

## Buoc 1: Clone Repository

```bash
git clone https://github.com/SILVESTRIKE/Veritas.git
cd Veritas
git checkout develop   # Branch moi nhat voi Hybrid OCR
```

## Buoc 2: Tao Virtual Environment

```bash
# Tao moi truong ao
python -m venv .venv

# Kich hoat (Linux/Mac)
source .venv/bin/activate

# Kich hoat (Windows)
.venv\Scripts\activate
```

## Buoc 3: Cai dat Dependencies

```bash
pip install -r requirements.txt
```

### Cac dependency chinh:

| Package | Phien ban | Muc dich |
|---------|-----------|----------|
| `fastapi` | 0.115+ | Backend API framework |
| `uvicorn` | 0.34+ | ASGI server |
| `streamlit` | 1.41+ | Frontend portal |
| `easyocr` | 1.7+ | OCR engine (Vietnamese + English) |
| `torch` | 2.5+ | Deep learning (CUDA 12.4) |
| `transformers` | 4.47+ | HuggingFace model loading |
| `opencv-python` | 4.10+ | Image processing |
| `qdrant-client` | 1.12+ | Vector database client |
| `sentence-transformers` | 3.3+ | Text embedding |
| `reportlab` | 4.2+ | PDF export |
| `python-docx` | 1.1+ | DOCX processing |
| `bitsandbytes` | 0.45+ | 4-bit quantization (tuy chon, chi GPU) |
| `pydantic-settings` | 2.7+ | Configuration management |

### Cai dat PyTorch voi CUDA (neu co GPU):

```bash
# CUDA 12.4
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124
```

## Buoc 4: Tai Model AI

Khi khoi dong lan dau, he thong se **tu dong tai** cac model AI ve thu muc `models/`:

| Model | Kich thuoc | Mo ta |
|-------|-----------|-------|
| `5CD-AI/Vintern-1B-v2` | ~2GB | Vision Language Model chinh |
| `Qwen/Qwen2-VL-2B-Instruct` | ~4GB | Model bo sung (tu dong tai kem) |
| `all-MiniLM-L6-v2` | ~80MB | Embedding model cho Qdrant |
| EasyOCR models | ~200MB | OCR models (vi + en) |

> **Luu y**: Lan dau khoi dong se mat 5-15 phut de tai model. Cac lan sau se load tu local cache.

## Buoc 5: Cau hinh (Tuy chon)

Cau hinh mac dinh nam trong `backend/core/config.py`. Cac gia tri quan trong:

```python
# Qdrant Vector Database
QDRANT_URL = "https://..."          # URL Qdrant Cloud
QDRANT_API_KEY = "..."              # API Key
QDRANT_COLLECTION_NAME = "veritas_documents"

# VLM Configuration
VLM_MODEL_ID = "5CD-AI/Vintern-1B-v2"
QWEN_MODEL_ID = "Qwen/Qwen2-VL-2B-Instruct"
VLM_MAX_NUM = 6                    # So tile toi da
VLM_TEMPERATURE = 0.0             # Greedy decoding (on dinh nhat)
VLM_MAX_NEW_TOKENS = 2000         # Token output toi da

# EasyOCR Tuning
EASYOCR_DECODER = "beamsearch"     # "greedy" hoac "beamsearch"
EASYOCR_MAG_RATIO = 1.5           # Ty le phong to anh
EASYOCR_USE_TPS = True            # Rectification cho chu cong

# Preprocessing
PREPROCESS_SHARPEN = False         # Tat mac dinh (co the lam hu OCR)
PREPROCESS_DENOISE_STRENGTH = 6   # Cuong do giam nhieu
```

---

## Khoi chay He thong

### Terminal 1: Backend (FastAPI)
```bash
python run.py
```
Backend se chay tai:
- **API**: http://localhost:8000
- **Swagger UI**: http://localhost:8000/docs

### Terminal 2: Frontend (Streamlit)
```bash
python -m streamlit run app.py
```
Frontend se chay tai:
- **Portal**: http://localhost:8501

---

## Kiem tra Trang thai

Khi ca hai terminal deu chay:
1. Mo http://localhost:8501 tren trinh duyet
2. Sidebar se hien **"API Connected"** mau xanh
3. Chon engine va upload anh de bat dau

## Khac phuc Su co

| Van de | Nguyen nhan | Giai phap |
|--------|------------|-----------|
| `API Disconnected` | Backend chua chay | Chay `python run.py` truoc |
| `API is Loading Models...` | Dang tai model AI | Doi 2-5 phut |
| `CUDA out of memory` | Thieu VRAM | Dung 4-bit quantization hoac chay tren CPU |
| `ModuleNotFoundError` | Thieu dependency | Chay `pip install -r requirements.txt` |
| `easyocr` cham | Khong co GPU | Cai dat CUDA va chay tren GPU |
