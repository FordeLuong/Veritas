# OCR Pipeline

## Tong quan

Veritas ho tro **3 OCR engine** khac nhau, moi engine phu hop voi mot truong hop su dung cu the:

```
                        +------------------+
                        |   Upload Image   |
                        +--------+---------+
                                 |
                    +------------+------------+
                    |            |            |
              +-----+----+ +----+-----+ +----+-----+
              | EasyOCR  | | Hybrid   | | Vintern  |
              | (Pure)   | | Engine   | | VLM Full |
              +-----+----+ +----+-----+ +----+-----+
                    |            |            |
                    +------------+------------+
                                 |
                        +--------+---------+
                        |   OCR Segments   |
                        |  (text + conf    |
                        |   + bounding box)|
                        +------------------+
```

---

## 1. EasyOCR Engine (Pure)

**Class**: `EasyOCREngine`

Engine OCR truyen thong su dung **EasyOCR** voi ho tro tieng Viet va tieng Anh.

### Dac diem:
- Ngon ngu: Vietnamese (`vi`) + English (`en`)
- Toc do: **Nhanh** (~5-8 giay)
- Do chinh xac: Trung binh (phu thuoc chat luong anh)
- GPU: Tuy chon (nhanh hon ~3x neu co GPU)

### Tham so cau hinh (tu `config.py`):

| Tham so | Gia tri | Mo ta |
|---------|---------|-------|
| `EASYOCR_LINK_THRESHOLD` | 0.4 | Nguong lien ket giua cac vung text |
| `EASYOCR_LOW_TEXT` | 0.4 | Nguong text thap (phat hien chu mo) |
| `EASYOCR_MAG_RATIO` | 1.5 | Ty le phong to anh truoc khi doc |
| `EASYOCR_TEXT_THRESHOLD` | 0.7 | Nguong tin cay text |
| `EASYOCR_USE_TPS` | true | Bat rectification cho chu cong/nghieng |
| `EASYOCR_DECODER` | "beamsearch" | Phuong phap decode: "greedy" hoac "beamsearch" |

### Output:
```json
[
  {
    "text": "CONG TY ABC",
    "confidence": 0.92,
    "box": [[10, 20], [200, 20], [200, 50], [10, 50]]
  }
]
```

---

## 2. Hybrid OCR Engine (EasyOCR + VinternOCR)

**Class**: `HybridOCREngine`

Engine thong minh ket hop **EasyOCR** (nhanh) va **Vintern VLM** (chinh xac) voi co che **CheckConfidence**.

### Nguyen ly hoat dong:

```
Image Input
     |
     v
[Step 1] EasyOCR chay truoc (luon chay)
     |
     v
[Step 2] Tinh avg_confidence tu tat ca segments
     |
     +── avg_conf >= 0.70 ──> ACCEPT EasyOCR (Fast Path)
     |                         Toc do: ~5-8 giay
     |
     +── avg_conf < 0.70  ──> FALLBACK to Vintern VLM (Accurate Path)
                               Toc do: ~80 giay
```

### Nguong Confidence:
```python
CONFIDENCE_THRESHOLD = 0.70  # 70%
```

### Logic chi tiet:

1. **Buoc 1**: Chay EasyOCR voi cau hinh toi uu (beamsearch decoder, TPS rectification)
2. **Buoc 2**: Tinh trung binh confidence cua tat ca segment:
   ```python
   avg_conf = sum(seg["confidence"] for seg in segments) / len(segments)
   ```
3. **Quyet dinh**:
   - `avg_conf >= 0.70`: Chap nhan ket qua EasyOCR (tiet kiem thoi gian)
   - `avg_conf < 0.70`: Chuyen sang Vintern VLM doc lai toan bo anh
4. **Fallback an toan**: Neu VLM khong kha dung, tra ve ket qua EasyOCR

### Khi nao nen dung Hybrid:
- Tai lieu co chat luong anh trung binh
- Can can bang giua toc do va chinh xac
- Day la **engine mac dinh duoc khuyen nghi**

---

## 3. Vintern VLM Engine (Full)

**Class**: `VinternOCREngine`

Engine su dung **Vision Language Model** (Vintern-1B-v2) de doc truc tiep toan bo noi dung anh.

### Dac diem:
- Model: `5CD-AI/Vintern-1B-v2` (InternVL architecture)
- Toc do: **Cham** (~60-80 giay tren GPU, cham hon nhieu tren CPU)
- Do chinh xac: **Cao nhat** (hieu ngu canh, bang bieu, so lieu)
- Temperature: 0.0 (greedy decoding, khong hallucination)

### Prompt OCR:
```
Hay doc va trich xuat toan bo noi dung van ban trong anh nay mot cach chinh xac nhat.
Doc tu tren xuong duoi. Giu nguyen dinh dang, so lieu, ten rieng, dia chi.
Neu co bang, dung dau | de ngan cach cac cot. Chi tra loi bang tieng Viet.
```

### Output:
Tra ve **1 segment duy nhat** chua toan bo text:
```json
[{
  "text": "CONG HOA XA HOI CHU NGHIA VIET NAM...",
  "confidence": 0.95,
  "box": [[0, 0], [w, 0], [w, h], [0, h]]
}]
```

---

## Image Preprocessing Pipeline

Truoc khi dua anh vao OCR, he thong ap dung cac buoc tien xu ly (chi cho EasyOCR Pure, **bo qua cho VLM/Hybrid engines**):

### Buoc mac dinh (luon ap dung):

| Buoc | Ham | Mo ta |
|------|-----|-------|
| Denoise | `denoise()` | Giam nhieu bang `fastNlMeansDenoisingColored`. Cuong do: 6 |
| CLAHE | `apply_clahe()` | Can bang sang tuong phan (chi khi `std_dev < 30`, tuc anh low-contrast) |

### Buoc tuy chon (bat tu sidebar):

| Buoc | Ham | Mo ta |
|------|-----|-------|
| Gaussian Blur | `gaussian_blur()` | Lam min anh, kernel = 3/5/7/9 |
| Adaptive Threshold | `adaptive_threshold()` | Nguong thich ung cho anh sang khong deu |
| Auto-Invert | `auto_invert()` | Dao mau neu nen toi (mean < 127) |
| Sharpen | `sharpen()` | Tang net (chi bat khi `PREPROCESS_SHARPEN=True` trong config) |

### Logic xu ly thong minh:
```python
# CLAHE chi ap dung khi anh co contrast thap
gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
std_dev = np.std(gray)
is_low_contrast = std_dev < 30

if step == 'clahe' and not is_low_contrast:
    continue  # Bo qua CLAHE
```

### Thu tu ap dung:
1. Sharpen (neu bat trong config)
2. Blur (neu chon)
3. Denoise
4. CLAHE (neu low contrast)
5. Adaptive Threshold (neu chon)
6. Auto-Invert (neu chon)

---

## OCR Engine Manager

**Class**: `OCREngineManager`

Quan ly vong doi va truy cap cac OCR engine:

```python
class OCREngineManager:
    def __init__(self, gpu=False):
        self.engines = {}
        self.engines["easyocr"] = EasyOCREngine(gpu)        # Luon load
        self.engines["hybrid"] = HybridOCREngine(gpu)        # Luon load
        self.engines["vintern_vlm"] = VinternOCREngine(gpu)  # Load neu kha dung
```

### Phuong thuc chinh:

| Method | Mo ta |
|--------|-------|
| `get_available_engines()` | Tra ve danh sach engine kha dung |
| `preprocess(image, steps, params)` | Ap dung preprocessing pipeline |
| `run_ocr(image, engine_name)` | Chay OCR va tra ve segments + full_text |

### Xu ly text output:
- Neu engine tra ve **1 segment** voi `\n` (VLM): giu nguyen text goc
- Neu engine tra ve **nhieu segments** (EasyOCR): noi cac segment bang dau cach
