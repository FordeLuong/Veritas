# Smart Fallback & VLM Consolidation

## Tong quan

Smart Fallback la co che **tu dong goi VLM** khi ket qua OCR + Regex khong trich xuat du cac truong can thiet. Trong phien ban 1.3.0, co che nay duoc nang cap voi **VLM Consolidation** - gop nhieu buoc VLM thanh 1 lan goi duy nhat.

---

## Luong xu ly chi tiet

```
OCR Text (raw)
     |
     v
[Regex/Keyword Extraction]
     |
     v
Kiem tra truong da trich xuat
     |
     +── Du 5 truong chinh ──> XONG (khong can VLM)
     |
     +── Thieu truong ──> SMART FALLBACK
                              |
                              v
                    [Smart Crop + VLM Call]
                              |
                              v
                    [Parse JSON response]
                              |
                              v
                    [Merge vao ket qua]
```

---

## VLM Consolidation (Moi - v1.3.0)

### Van de cu (v1.2.0):
- **2 lan goi VLM rieng biet**: Refinement (sua loi) va Fallback (trich xuat JSON)
- Ton thoi gian vi VLM inference cham (~60-80s moi lan)

### Giai phap moi (v1.3.0):
- Khi `refine=True` va engine la `easyocr`, he thong gop ca 2 buoc thanh **1 lan goi VLM duy nhat**
- VLM vua sua loi chinh ta vua trich xuat JSON cung luc

### Logic Consolidation:
```python
# Trong document.py
if refine and engine == "easyocr":
    # VLM lam 2 viec cung luc: refine + extract JSON
    vlm_result = refine_ocr_with_vlm(
        image=processed_img,
        raw_ocr_text=full_text,
        custom_prompt=custom_refine_prompt,
        extract_fields_list=["party_a", "party_b", "invoice_number", ...]
    )
    # Ket qua tra ve la Dict (JSON) thay vi string
    if isinstance(vlm_result, dict):
        refined_text = vlm_result.get("_refined_text", full_text)
        vlm_extracted_data = vlm_result  # JSON da trich xuat
```

---

## Smart Cropping

Truoc khi goi VLM Fallback, he thong co the **crop phan quan trong** cua anh de tang do chinh xac:

### Logic crop:
```python
def smart_crop(image, target_fields, segments):
    # Tim bounding box cua cac segment lien quan den truong can thiet
    # Mo rong (pad) 20% de co them ngu canh
    # Crop va tra ve anh nho hon -> VLM inference nhanh hon
```

### Khi nao dung Smart Crop:
- Khi chi thieu 1-2 truong (khong can doc lai toan bo anh)
- Khi biet vi tri xap xi cua truong (tu bounding box EasyOCR)

---

## Danh sach Truong Trich xuat

### Invoice (Hoa don):

| Truong | Mo ta | Regex Pattern |
|--------|-------|---------------|
| `invoice_number` | So hoa don | `so[:\s]*([A-Z0-9/-]+)` |
| `date` | Ngay phat hanh | `\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}` |
| `vendor` | Ten nguoi ban | `nguoi ban.*?:\s*(.+)` |
| `buyer` | Ten nguoi mua | `nguoi mua.*?:\s*(.+)` |
| `tax_code` | Ma so thue | `MST.*?:\s*(\d{10,13})` |
| `total_amount` | Tong tien | `tong.*?(?:tien|cong).*?([\d.,]+)` |
| `vat_amount` | Tien thue VAT | `thue.*?GTGT.*?([\d.,]+)` |
| `vat_rate` | Thue suat | `thue suat.*?(\d+)\s*%` |
| `subtotal` | Tien truoc thue | `chua.*?thue.*?([\d.,]+)` |
| `amount_in_words` | So tien bang chu | `bang chu.*?:\s*(.+)` |
| `line_items` | Danh sach hang hoa | Bang voi cot SL, Don gia, Thanh tien |

### Contract (Hop dong):

| Truong | Mo ta |
|--------|-------|
| `contract_number` | So hop dong |
| `date` | Ngay ky |
| `party_a` | Ben A (Ben ban) |
| `party_b` | Ben B (Ben mua) |
| `contract_value` | Gia tri hop dong |
| `payment_term` | Dieu khoan thanh toan |
| `line_items` | Danh sach hang hoa/dich vu |
| `clauses_count` | So dieu khoan |

### Cadastral (So do/So hong) - MOI v1.3.0:

| Truong | Mo ta | Regex Pattern |
|--------|-------|---------------|
| `certificate_code` | So phat hanh (Seri) | `[A-Z]{1,2}\s*\d{6}` |
| `land_parcel_no` | So thua dat | `(?:Thua|Thửa).*?so\s*(\d+)` |
| `map_sheet_no` | So to ban do | `(?:To|Tờ).*?ban do.*?so\s*(\d+)` |
| `land_address` | Dia chi thua dat | `(?:tai|tại).*?(?:xa|xã|phuong|phường)` |
| `land_area` | Dien tich (m²) | `(\d[\d.,]+)\s*m` |
| `land_use_purpose` | Muc dich su dung | `muc dich.*?:\s*(.+)` |
| `land_use_term` | Thoi han su dung | `thoi han.*?:\s*(.+)` |
| `land_use_origin` | Nguon goc su dung | `nguon goc.*?:\s*(.+)` |
| `owner_name` | Chu so huu | `ong|ba|anh|chi.*?\n(.+)` |
| `owner_id` | CMND/CCCD | `(\d{9}|\d{12})` |

---

## Hallucination Prevention

VLM co the sinh ra noi dung khong co trong anh (hallucination). He thong ap dung cac bien phap:

### 1. Greedy Decoding
```python
VLM_TEMPERATURE = 0.0  # Khong ngau nhien -> on dinh nhat
```

### 2. Repetition Penalty
```python
VLM_REPETITION_PENALTY = 1.1  # Giam lap lai
```

### 3. Regex Safety Checks
Sau khi VLM tra ve JSON, he thong kiem tra bang regex:
```python
# Kiem tra MST co dung dinh dang khong
if tax_code and not re.match(r'^\d{10}(\d{3})?$', tax_code):
    tax_code = None  # Loai bo ket qua sai

# Kiem tra so tien co hop ly khong
if total_amount and total_amount > 999_999_999_999:
    total_amount = None  # Loai bo
```

### 4. Confidence Floor
- VLM-extracted fields duoc gan confidence thap hon OCR-extracted fields
- Cho phep Validation Engine phat hien va canh bao
