# Giao dien Portal (Frontend)

Frontend cua Veritas duoc xay dung bang **Streamlit**, giao tiep voi Backend qua REST API.

**URL**: http://localhost:8501

---

## Sidebar - Cau hinh He thong

Sidebar chua tat ca cac tuy chon cau hinh truoc khi xu ly tai lieu:

### 1. Chon OCR Engine

| Engine | Mo ta | Toc do | Do chinh xac |
|--------|-------|--------|-------------|
| **Vintern VLM (Full)** | VLM doc truc tiep toan bo anh | Cham (~80s) | Cao nhat |
| **EasyOCR + VinternOCR (Hybrid)** | EasyOCR truoc, VLM fallback khi confidence < 70% | Nhanh/Cham | Cao |
| **EasyOCR (Pure)** | Chi dung EasyOCR truyen thong | Nhanh (~5-8s) | Trung binh |

Mac dinh chon **Hybrid** (index=1).

### 2. Cac Checkbox

- **Enable Image Pre-processing**: Bat/tat tien xu ly anh (Denoise + CLAHE). Mac dinh: bat
- **VLM Context Refinement**: Bat/tat VLM de sua loi chinh ta tu OCR. Mac dinh: bat

### 3. Advanced Preprocessing (Expander)

| Tuy chon | Mo ta | Mac dinh |
|----------|-------|----------|
| **Gaussian Blur** | Lam min anh de giam nhieu | Tat |
| Blur Kernel | Kich thuoc kernel (3, 5, 7, 9) | 5 |
| **Adaptive Threshold** | Giai quyet anh sang khong deu (loa, bong guong) | Tat |
| Block Size | Cang lon cang net (3-51, so le) | 11 |
| C Constant | Tang de giam nhieu (-5 den 15) | 2 |
| **Auto-Invert (B&W)** | Tu dong chuyen chu trang nen den thanh chu den nen trang | Tat |

### 4. Validation Rules

- **Min Confidence**: Nguong tin cay toi thieu (0.0 - 1.0). Mac dinh: 0.5

### 5. VLM Prompts Configuration (Expander)

Cho phep tuy chinh prompt gui toi VLM:

- **Refinement Prompt**: Prompt sua loi chinh ta. Su dung `{raw_ocr_text}` lam placeholder
- **Smart Fallback Prompt**: Prompt trich xuat JSON. Su dung `{fields_str}` va `{raw_text}` lam placeholders

### 6. Generation Params (VLM)

| Param | Range | Mac dinh | Mo ta |
|-------|-------|----------|-------|
| Max new tokens | 128-4096 | 2048 | So token toi da VLM sinh ra |
| Temperature | 0.0-1.0 | 0.7 | Do ngau nhien (0 = greedy) |
| Top-p | 0.0-1.0 | 0.9 | Nucleus sampling |
| Top-k | 1-100 | 50 | Top-k sampling |
| Repetition penalty | 1.0-2.0 | 1.1 | Phat lap lai |

### 7. Trang thai API

Sidebar hien thi trang thai ket noi Backend:
- **API Connected** (xanh): Backend dang chay binh thuong
- **API Connected (Non-200)** (vang): Ket noi duoc nhung khong phai HTTP 200
- **API is Loading Models...** (vang): Backend dang tai model AI
- **API Disconnected** (do): Khong ket noi duoc - Portal se dung lai

---

## Tab 1: Trich xuat & So hoa

### Luong su dung:
1. Upload anh tai lieu (PNG/JPG/JPEG)
2. Nhan nut **"Process Document"**
3. He thong goi API `/document/extract` roi tu dong goi `/document/validate`
4. Hien thi ket qua

### Thanh phan hien thi:

**Cot trai - Ban goc & Ket qua OCR**:
- Anh da xu ly (processed) tu backend
- Thong tin engine va thoi gian
- Expander "Xem van ban tho (Raw OCR)"

**Cot phai - Du lieu Trich xuat**:
- Loai tai lieu + Do tin cay phan loai
- **Trust Score**: Xanh (>80), Cam (>50), Do (<50)
- **Validation Flags**: Loi (do), Canh bao (vang), Thong tin (xanh)
- **Thoi gian xu ly**: 6 metric (Tien xu ly, OCR Engine, Refinement, Trich xuat, AI Fallback, Tong cong)
- **Bang trich xuat**: Truong du lieu, Gia tri, Do tin cay
- **Bang chi tiet hang hoa**: Neu co line items, hien bang voi **highlight do** cho dong tinh toan sai (qty * unit_price != line_total)

---

## Tab 2: Tro ly AI (VLM)

### Yeu cau:
- Phai upload tai lieu o Tab 1 truoc

### Tinh nang:
- Chat truc tiep voi VLM (Vintern-1B) ve noi dung tai lieu
- Ho tro **lich su hoi thoai** (multi-turn)
- Tham so VLM lay tu sidebar (temperature, top_p, top_k, ...)
- Gui anh + prompt + history toi API `/vlm/chat`

### Vi du cau hoi:
- "Tong tien cua hoa don nay la bao nhieu?"
- "Ai la ben ban, ai la ben mua?"
- "Hop dong nay co bao nhieu dieu khoan?"
- "Trich xuat MST va dia chi nguoi ban"

---

## Tab 3: Doi chieu Ho so

### Tinh nang:
- Upload 2 tai lieu (Nguon A va Nguon B)
- Ho tro Image (PNG/JPG/JPEG) va DOCX
- Nhan **"So sanh A vs B qua API"**
- Hien thi **Diff HTML** side-by-side (highlight thay doi)
- Xem van ban tho cua ca 2 nguon

### Luu y:
- Anh se duoc OCR truoc khi so sanh
- DOCX duoc doc truc tiep (khong can OCR)

---

## Tab 4: Thong ke & Quan tri

### Tinh nang:
- Hien thi du lieu tu API `/metrics`
- **API Metrics**: Tong request, ti le thanh cong, thoi gian trung binh
- **Audit Logs**: 100 log gan nhat (hanh dong, ten tai lieu, trang thai, thoi gian)
- Nut **"Refresh"** de cap nhat du lieu moi nhat
