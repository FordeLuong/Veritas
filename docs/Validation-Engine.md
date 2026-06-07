# Validation Engine

## Tong quan

Validation Engine la he thong kiem dinh logic nghiep vu, kiem tra tinh hop le cua du lieu da trich xuat. He thong hoat dong **doc lap voi OCR** - chi can du lieu JSON dau vao.

---

## Kien truc

```
Extracted Data (JSON)
        |
        v
+------------------+
| classify by      |
| document_type    |
+--------+---------+
         |
   +-----+------+--------+
   |            |         |
   v            v         v
INVOICE     CONTRACT    OTHER
validate    validate    (generic
_invoice    _contract    confidence
_fields()  _fields()    check)
   |            |         |
   +-----+------+---------+
         |
         v
  ValidationResult
  - is_valid (bool)
  - flags[] (errors/warnings)
  - trust_score (0.0 - 1.0)
  - summary (string)
```

---

## Cau truc Du lieu

### ValidationFlag
```python
class ValidationFlag:
    field: str        # Ten truong ("vat_amount", "tax_code", ...)
    rule: str         # Ma rule ("VAT_MISMATCH", "REQUIRED_FIELD_MISSING")
    severity: str     # "error" | "warning" | "info"
    message: str      # Mo ta chi tiet
    details: Any      # Du lieu bo sung (optional)
```

### ValidationResult
```python
class ValidationResult:
    is_valid: bool        # True neu khong co error nao
    flags: List[Flag]     # Danh sach loi/canh bao
    trust_score: float    # 0.0 - 1.0
    summary: str          # Tom tat ket qua
```

### Cong thuc Trust Score:
```python
trust_score = max(0.0, 1.0 - errors * 0.2 - warnings * 0.05)
```
- Moi **error**: tru 0.2 diem (20%)
- Moi **warning**: tru 0.05 diem (5%)
- `is_valid = True` chi khi `errors == 0`

---

## Cau hinh Mac dinh

```python
DEFAULT_CONFIG = {
    "vatRate": 0.1,                    # 10% VAT (Viet Nam)
    "maxContractAmount": 10_000_000_000,  # 10 ty VND
    "tolerancePercent": 0.01,          # 1% sai so chap nhan
    "minConfidence": 0.5,              # Nguong tin cay toi thieu
    "maxInvoiceAmount": 5_000_000_000, # 5 ty VND
}
```

---

## Invoice Validation Rules (8 rules)

### Rule 1: REQUIRED_FIELD_MISSING
- **Severity**: error
- **Truong bat buoc**: `invoice_number`, `date`, `vendor`, `tax_code`, `total_amount`
- **Dieu kien**: Truong khong ton tai hoac `value = null`

### Rule 2: LOW_CONFIDENCE
- **Severity**: warning
- **Dieu kien**: `confidence > 0` va `confidence < minConfidence`
- **Mac dinh**: Bat khi confidence < 50%

### Rule 3: VAT_MISMATCH
- **Severity**: error
- **Logic**:
```
pre_tax = total_amount / (1 + vat_rate)
expected_vat = pre_tax * vat_rate
sai_lech = |vat_amount - expected_vat|
tolerance = expected_vat * tolerancePercent (1%)

Neu sai_lech > tolerance -> ERROR
```
- **Vi du**: Total = 11,000,000; VAT rate = 10%; Expected VAT = 1,000,000. Neu extracted VAT = 1,500,000 -> ERROR

### Rule 4: AMOUNT_OVER_LIMIT
- **Severity**: warning
- **Dieu kien**: `total_amount > 5,000,000,000` (5 ty VND)

### Rule 5: INVALID_TAX_CODE_FORMAT
- **Severity**: warning
- **Regex**: `^\d{10}(\d{3}|-\d{3})?$`
- **Hop le**: MST 10 so hoac 13 so (co the co dau gach ngang)
- **Vi du**: `0123456789` (OK), `0123456789-001` (OK), `ABC123` (FAIL)

### Rule 6: AMOUNT_WORDS_MISMATCH
- **Severity**: error
- **Logic**: So sanh `total_amount` voi `amount_in_words.numeric_value`
- **Tolerance**: max(1% cua total, 1000 VND)
- **Vi du**: Total = 15,000,000 nhung "Bang chu" = "muoi trieu dong" (10,000,000) -> ERROR

### Rule 7: LINE_ITEMS_SUM_MISMATCH
- **Severity**: error
- **Logic**: Tong `line_total` cua tat ca dong hang != subtotal (hoac total_amount)
- **Tolerance**: max(1% cua so so sanh, 1000 VND)

### Rule 8: SUBTOTAL_TOTAL_MISMATCH
- **Severity**: error
- **Logic**: `subtotal + vat_amount != total_amount`
- **Tolerance**: max(1% cua total, 1000 VND)

---

## Contract Validation Rules (6 rules)

### Rule 1: REQUIRED_FIELD_MISSING
- **Truong bat buoc**: `contract_number`, `date`, `party_a`, `party_b`

### Rule 2: LOW_CONFIDENCE
- Tuong tu Invoice

### Rule 3: CONTRACT_OVER_LIMIT
- **Severity**: error
- **Dieu kien**: `contract_value > 10,000,000,000` (10 ty VND)

### Rule 4: NO_CLAUSES_FOUND
- **Severity**: warning
- **Dieu kien**: Khong tim thay dieu khoan (`clauses_count == 0`)

### Rule 5: LINE_ITEM_MATH_MISMATCH (MOI)
- **Severity**: warning
- **Logic**: Kiem tra tung dong hang: `quantity * unit_price != line_total`
- **Tolerance**: max(1% cua expected, 100 VND)
- **Vi du**: Dong 1: SL=10 x Don gia=500,000 = 5,000,000 nhung trich xuat duoc 4,500,000 -> WARNING

### Rule 6: LINE_ITEMS_SUM_MISMATCH
- **Severity**: error
- **Logic**: Tong line items != contract_value

---

## Generic Validation (Other document types)

Voi cac loai tai lieu khac (RECEIPT, ID_DOCUMENT, REPORT, FORM, CADASTRAL), he thong chi kiem tra:
- **LOW_CONFIDENCE**: Canh bao khi confidence thap

---

## Su dung qua API

```bash
curl -X POST http://localhost:8000/api/v1/document/validate \
  -H "Content-Type: application/json" \
  -d '{
    "document_type": "INVOICE",
    "extracted_data": {
      "invoice_number": {"value": "HD-001", "confidence": 0.9},
      "total_amount": {"value": 15000000, "confidence": 0.85},
      "vat_amount": {"value": 1500000, "confidence": 0.8}
    },
    "min_confidence": 0.5,
    "doc_name": "test.jpg",
    "engine": "hybrid",
    "inference_time": 5.0
  }'
```
