# Troubleshooting

## Loi Thuong Gap & Cach Khac Phuc

---

### 1. Khong cai duoc Dependencies

| Loi | Nguyen nhan | Cach khac phuc |
|-----|-------------|----------------|
| `error: Microsoft Visual C++ 14.0 or greater is required` | Thieu C++ Build Tools (Windows) | Cai [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) |
| `ERROR: No matching distribution found for torch` | Sai phien ban Python hoac pip | Dung Python 3.10+, cap nhat pip: `pip install --upgrade pip` |
| `CUDA driver version is insufficient` | Driver GPU cu | Cap nhat NVIDIA Driver >= 525 |
| `Could not find a version that satisfies the requirement easyocr` | Pip cache cu | `pip install --no-cache-dir easyocr` |

### 2. Loi Khoi dong Backend

| Loi | Nguyen nhan | Cach khac phuc |
|-----|-------------|----------------|
| `ModuleNotFoundError: No module named 'backend'` | Chay tu sai thu muc | Chay tu thu muc goc: `cd Veritas && uvicorn backend.main:app` |
| `Address already in use: 8000` | Port 8000 da bi chiem | Tim va tat process: `lsof -i :8000` roi `kill -9 <PID>` |
| `torch.cuda.OutOfMemoryError` | Khong du VRAM GPU | Dung CPU: `CUDA_VISIBLE_DEVICES="" uvicorn backend.main:app` |
| `OSError: [Errno 28] No space left on device` | Het dung luong dia | Xoa cache: `pip cache purge` va `rm -rf ~/.cache/huggingface` |

### 3. Loi Model AI

| Loi | Nguyen nhan | Cach khac phuc |
|-----|-------------|----------------|
| `Model not found: 5CD-AI/Vintern-1B-v2` | Chua tai model | He thong se tu tai lan dau. Dam bao co internet |
| `RuntimeError: Expected all tensors on same device` | Mix CPU/GPU tensors | Set `CUDA_VISIBLE_DEVICES=""` de dung CPU thuan |
| Model tai rat cham | Mang cham hoac HuggingFace bi limit | Dung `huggingface-cli download 5CD-AI/Vintern-1B-v2` truoc |
| `KeyError: 'Qwen/Qwen2-VL-2B-Instruct'` | Qwen model chua duoc tai | Chay `model_assets.py` de kiem tra va tai model |

### 4. Loi Frontend (Streamlit)

| Loi | Nguyen nhan | Cach khac phuc |
|-----|-------------|----------------|
| `API Disconnected` (do) | Backend chua chay | Chay backend truoc: `uvicorn backend.main:app --port 8000` |
| `API is Loading Models...` (vang) | Backend dang tai model AI | Doi 1-3 phut de model load xong |
| `StreamlitAPIException` | Loi render UI | Reload trang (F5) hoac khoi dong lai Streamlit |
| Upload file khong duoc | File qua lon hoac sai dinh dang | Chi ho tro PNG/JPG/JPEG, kich thuoc < 200MB |

### 5. Loi OCR & Extraction

| Loi | Nguyen nhan | Cach khac phuc |
|-----|-------------|----------------|
| OCR tra ve text rong | Anh qua mo hoac qua nho | Tang do phan giai anh, su dung preprocessing |
| Ket qua trich xuat sai nhieu | Chat luong anh kem | Bat Advanced Preprocessing (Blur, Adaptive Threshold) |
| Hybrid engine luon fallback | Anh nhieu, contrast thap | Bat preprocessing + Gaussian Blur |
| VLM tra ve "hallucinated" data | Temperature qua cao | Giam temperature ve 0.0 (greedy) |
| Smart Fallback khong hoat dong | `refine` chua duoc bat | Bat "VLM Context Refinement" trong sidebar |

### 6. Loi Qdrant (Vector Database)

| Loi | Nguyen nhan | Cach khac phuc |
|-----|-------------|----------------|
| `Connection refused` | Qdrant server khong kha dung | Kiem tra QDRANT_URL trong config.py |
| `Collection not found` | Collection chua duoc tao | He thong se tu tao. Kiem tra quyen API key |
| `Timeout` | Mang cham toi Qdrant Cloud | Kiem tra ket noi internet, thu lai |
| Embedding loi | Thieu sentence-transformers | `pip install sentence-transformers` |

**Luu y**: Loi Qdrant **khong lam gian doan** extraction. Tai lieu van duoc trich xuat binh thuong, chi khong luu vao vector DB.

---

## Kiem tra Trang thai He thong

### Backend Health Check:
```bash
curl http://localhost:8000/api/v1/settings
```
Neu tra ve JSON voi `"status": "success"` -> Backend hoat dong binh thuong.

### Kiem tra GPU:
```bash
python -c "import torch; print(f'CUDA: {torch.cuda.is_available()}, Device: {torch.cuda.get_device_name(0) if torch.cuda.is_available() else \"CPU\"}')"
```

### Kiem tra Model:
```bash
python -c "from backend.core.dependencies import get_vlm; vlm = get_vlm(); print('VLM loaded:', vlm is not None)"
```

### Kiem tra Qdrant:
```bash
python -c "from backend.services.vector_db_service import VectorDBService; vdb = VectorDBService(); print('Qdrant connected')"
```

---

## Toi uu Hieu nang

| Van de | Giai phap |
|--------|-----------|
| OCR cham tren CPU | Cai PyTorch CUDA: `pip install torch --index-url https://download.pytorch.org/whl/cu121` |
| VLM inference cham | Giam `VLM_MAX_NEW_TOKENS` (1024 thay vi 2000) |
| RAM su dung cao | Dung EasyOCR Pure thay vi VLM/Hybrid |
| Nhieu request dong thoi | Tang `--workers` khi chay uvicorn |
| Preprocessing cham | Tat cac buoc khong can thiet (Blur, Adaptive, Invert) |
