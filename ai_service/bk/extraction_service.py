import json
import math
import re
import unicodedata
import logging
from typing import Any, Dict, List, Optional, Tuple, Union

import numpy as np

from ai_service.core.config import settings
from ai_service.core.prompts import PROMPT_TEMPLATES
from ai_service.core.constants import (
    FIELD_KEYWORDS, INVOICE_KEYWORDS, CONTRACT_KEYWORDS,
    RECEIPT_KEYWORDS, ID_KEYWORDS, REPORT_KEYWORDS,
    FORM_KEYWORDS, CADASTRAL_KEYWORDS,
)

logger = logging.getLogger(__name__)


# ==============================================================================
# 1. TEXT UTILITIES
# ==============================================================================

def _fix_vietnamese_ocr_noise(text: str) -> str:
    """Heuristic Vietnamese spell-corrector for common OCR/VLM typos."""
    if not text:
        return text

    text = unicodedata.normalize("NFC", text)

    # FIX: removed entries that mapped a word to itself (QUẬN→QUẬN, PHƯỜNG→PHƯỜNG)
    typo_map = {
        r"Lâu đài": "Lâu dài",
        r"Lâu dái": "Lâu dài",
        r"Lau dai": "Lâu dài",
        r"mảy phẩy": ",",
        r"Nhà ở lẻ": "Nhà ở riêng lẻ",
        r"Thứa": "Thửa",
        r"Thủa": "Thửa",
        r"Thuá": "Thửa",
    }
    for pattern, replacement in typo_map.items():
        text = re.sub(pattern, replacement, text)

    if text.isupper():
        text = text.replace("ÈN", "ỀN")
        text = text.replace("È", "Ề")

    return text


def _safe_float(text: str) -> Optional[float]:
    """Parse Vietnamese/English number formats."""
    if not text:
        return None
    cleaned = text.replace(".", "").replace(",", ".").replace(" ", "")
    cleaned = re.sub(r"[^\d.]", "", cleaned)
    try:
        return float(cleaned)
    except ValueError:
        return None


def _find_near(text: str, anchor: str, pattern: str, window: int = 200) -> Optional[str]:
    """Find regex pattern near an anchor keyword within a character window."""
    idx = text.lower().find(anchor.lower())
    if idx == -1:
        return None
    region = text[max(0, idx - 20):idx + window]
    m = re.search(pattern, region, re.IGNORECASE)
    return m.group(1).strip() if m else None


def _vn_words_to_number(text: str) -> Optional[float]:
    """Convert Vietnamese number words to numeric value.

    Example: 'một trăm mười lăm nghìn' → 115000.0
    """
    if not text:
        return None

    text = text.lower().strip()
    for term in ["đồng", "vnd", "vnđ", "dong", "đ", ".", ",", ";", ":"]:
        text = text.replace(term, " ")

    DIGITS = {
        "không": 0, "một": 1, "hai": 2, "ba": 3, "bốn": 4, "bon": 4,
        "năm": 5, "sáu": 6, "bảy": 7, "bẩy": 7, "tám": 8, "chín": 9,
        "linh": 0, "lẻ": 0, "lăm": 5, "mốt": 1, "tư": 4,
    }
    TEN_VALUES = {"mười": 10, "muời": 10}
    MULTIPLIERS = {
        "mươi": 10,
        "trăm": 100,
        "nghìn": 1000, "ngàn": 1000,
        "triệu": 1_000_000,
        "tỷ": 1_000_000_000, "tỉ": 1_000_000_000,
    }

    words = text.split()
    if not words:
        return None

    total = 0
    current_acc = 0
    temp_val = 0

    for word in words:
        word = word.strip()
        if not word:
            continue
        if word in DIGITS:
            temp_val += DIGITS[word]
        elif word in TEN_VALUES:
            if temp_val == 0:
                temp_val = 10
            else:
                current_acc += temp_val
                temp_val = 10
        elif word in MULTIPLIERS:
            mult = MULTIPLIERS[word]
            if word == "mươi":
                temp_val = temp_val * 10 if temp_val else 10
            elif mult >= 1_000_000:
                total += (current_acc + temp_val) * mult
                current_acc = temp_val = 0
            elif mult == 100:
                if temp_val == 0:
                    temp_val = 1
                current_acc += temp_val * 100
                temp_val = 0
            elif mult == 1000:
                if temp_val == 0 and current_acc == 0:
                    temp_val = 1
                total += (current_acc + temp_val) * 1000
                current_acc = temp_val = 0

    total += current_acc + temp_val
    return float(total) if total > 0 else None


# ==============================================================================
# 2. DOCUMENT CLASSIFICATION
# ==============================================================================

def classify_document(ocr_text: str) -> Tuple[str, float]:
    """Classify document type from OCR text using keyword scoring.

    Returns:
        (doc_type, confidence)
    """
    if not ocr_text or not ocr_text.strip():
        return "OTHER", 0.0

    text_lower = ocr_text.lower()

    categories = {
        "INVOICE": INVOICE_KEYWORDS,
        "CONTRACT": CONTRACT_KEYWORDS,
        "RECEIPT": RECEIPT_KEYWORDS,
        "ID_DOCUMENT": ID_KEYWORDS,
        "REPORT": REPORT_KEYWORDS,
        "FORM": FORM_KEYWORDS,
        "CADASTRAL": CADASTRAL_KEYWORDS,
    }

    scores: Dict[str, int] = {}
    for doc_type, keywords in categories.items():
        score = 0
        for kw in keywords:
            count = text_lower.count(kw)
            if count > 0:
                score += count * len(kw)
        scores[doc_type] = score

    total = sum(scores.values())
    if total == 0:
        return "OTHER", 0.0

    best_type = max(scores, key=scores.get)
    confidence = min(scores[best_type] / total, 1.0)

    if best_type == "INVOICE" and re.search(r"mã\s*số\s*thuế|mst\s*:?\s*\d", text_lower):
        confidence = min(confidence + 0.15, 1.0)
    if best_type == "CONTRACT" and re.search(
        r"bên\s+[ab]|party\s+[ab]|hợp\s*đồng|đại\s*diện", text_lower
    ):
        confidence = min(confidence + 0.25, 1.0)
    if best_type == "CADASTRAL" and re.search(
        r"quyền\s+sử\s+dụng\s+đất|thửa\s+đất", text_lower
    ):
        confidence = min(confidence + 0.2, 1.0)

    return best_type, round(confidence, 3)


# ==============================================================================
# 3. COORDINATE EXTRACTION & VALIDATION
# ==============================================================================

def _extract_coordinates_from_text(text: str) -> List[Dict[str, Any]]:
    coords = []
    
    # Pre-process: normalize separators
    clean = text.replace(",", ".").replace("'", ".").replace("|", " ")
    # Fix common OCR: "1194 488" → "1194488"
    clean = re.sub(r'(\d{3,4})\s+(\d{3})', r'\1\2', clean)
    
    for line in clean.split("\n"):
        line = line.strip()
        if not line:
            continue
        
        # Pattern: [point_num] X Y [side_length]
        # X là 7 chữ số (VN-2000 northing), Y là 6 chữ số (easting)
        m = re.search(
            r'(?:^|\s)(\d{1,2})\s+'           # point number
            r'(1[01]\d{5}(?:\.\d{1,3})?)\s+'  # X: 1xxxxxx (northing ~1,000,000-1,200,000)
            r'(6\d{5}(?:\.\d{1,3})?)'          # Y: 6xxxxx (easting ~600,000-700,000)
            r'(?:\s+([\d.]+))?',               # optional side length
            line
        )
        if m:
            try:
                x, y = float(m.group(2)), float(m.group(3))
                if 1_000_000 <= x <= 1_300_000 and 500_000 <= y <= 800_000:
                    coords.append({
                        "diem": m.group(1),
                        "x": m.group(2),
                        "y": m.group(3),
                        "canh": m.group(4),
                    })
            except ValueError:
                continue
    
    # Deduplicate
    seen = set()
    unique = []
    for c in coords:
        sig = f"{c['x']}-{c['y']}"
        if sig not in seen:
            unique.append(c)
            seen.add(sig)
    
    return unique[:20]


def validate_and_correct_coordinates(
    coords: List[Dict[str, Any]], tolerance: float = 0.1
) -> Dict[str, Any]:
    """Enhanced closure check for cadastral coordinates.

    Handles loop-back (point N → point 1) and flags side-length mismatches.
    """
    if not coords or len(coords) < 3:
        return {"coords": coords, "valid": False, "report": "Insufficient points"}

    # FIX: coords store x/y as strings → convert to float for geometry
    refined: List[Dict[str, Any]] = []
    for c in coords:
        rc = c.copy()
        try:
            rc["x"] = float(c["x"])
            rc["y"] = float(c["y"])
        except (ValueError, KeyError):
            return {"coords": coords, "valid": False, "report": "Invalid coordinate values"}
        # FIX: side-length key is "canh", not "length"
        raw_canh = c.get("canh")
        rc["canh"] = _safe_float(str(raw_canh)) if raw_canh is not None else None
        refined.append(rc)

    def _dist(p1: Dict, p2: Dict) -> float:
        return math.sqrt((p2["x"] - p1["x"]) ** 2 + (p2["y"] - p1["y"]) ** 2)

    issues: List[str] = []
    total_error = 0.0
    n = len(refined)

    for i in range(n):
        curr = refined[i]
        nxt = refined[(i + 1) % n]
        calc_dist = _dist(curr, nxt)
        reported = curr.get("canh")
        if reported is not None:
            diff = abs(calc_dist - reported)
            if diff > tolerance:
                # FIX: key is "diem", not "point"
                issues.append(
                    f"Segment P{curr['diem']}-P{nxt['diem']} mismatch: {diff:.3f}m"
                )
            total_error += diff

    p_first, p_last = refined[0], refined[-1]
    is_closed = (
        abs(p_first["x"] - p_last["x"]) < 0.001
        and abs(p_first["y"] - p_last["y"]) < 0.001
    )

    return {
        "coords": refined,
        "valid": len(issues) == 0,
        "is_closed": is_closed,
        "total_error": round(total_error, 3),
        "issues": issues,
        "confidence": 0.98 if not issues else max(0.4, 0.9 - len(issues) * 0.1),
    }


# ==============================================================================
# 4. HISTORY EXTRACTION
# ==============================================================================

def _extract_history_from_text(text: str) -> List[Dict[str, Any]]:
    history_out = []
    
    # Nếu text có section separators từ get_section
    entries = text.split("\n---\n") if "\n---\n" in text else [text]
    
    date_pat = re.compile(
        r'ng[àa]y[\s,:.]*(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{2,4})',
        re.IGNORECASE
    )
    
    actions = [
        (r"(?:đã\s*xóa|xóa\s*đăng\s*ký)\s*(?:đăng\s*ký)?", "Xóa đăng ký thế chấp"),
        (r"thay\s*đổi\s*(?:diện\s*tích|DT đất|DT sàn|DTXD|DT sàn XD)", "Thay đổi diện tích"),
        (r"bổ\s*sung\s*nghĩa\s*vụ", "Bổ sung nghĩa vụ bảo đảm"),
        (r"(?:thế\s*chấp|đăng\s*ký\s*thế\s*chấp)", "Đăng ký thế chấp"),
    ]
    
    for entry_text in entries:
        entry_text = entry_text.strip()
        if not entry_text:
            continue
        
        # Tìm ngày trong entry — ưu tiên ngày nằm sau nội dung (right-col stamp)
        dates = list(date_pat.finditer(entry_text))
        if not dates:
            continue
        
        # Lấy ngày cuối cùng trong entry (là stamp date, không phải ngày trong body)
        dm = dates[-1]
        date_str = f"{dm.group(1).zfill(2)}/{dm.group(2).zfill(2)}/{dm.group(3)}"
        
        # Nội dung = phần text trước ngày cuối, bỏ authority lines
        content = entry_text[:dm.start()].strip()
        content = re.sub(
            r'(?:KT\.?\s*GIÁM\s*ĐỐC|PHÓ\s*GIÁM\s*ĐỐC|Tổng\s*Đức\s*Tạo'
            r'|con\s*dấu|chữ\s*ký)',
            '', content, flags=re.I
        ).strip()
        content = re.sub(r'\s+', ' ', content)
        
        if len(content) < 10:
            continue
            
        # Classify action
        matched_canonical = None
        for kw, canonical in actions:
            if re.search(kw, content, re.I):
                matched_canonical = canonical
                break
        
        display = content if len(content) > 20 else (matched_canonical or content)
        if display:
            history_out.append({"ngay_ky": date_str, "noi_dung": display})
    
    # Deduplicate và sort theo ngày
    def _date_key(h):
        try:
            p = h["ngay_ky"].split("/")
            return int(p[2]) * 10000 + int(p[1]) * 100 + int(p[0])
        except Exception:
            return 0
    
    seen = set()
    final = []
    for h in sorted(history_out, key=_date_key):
        sig = h["ngay_ky"] + h["noi_dung"][:30]
        if sig not in seen:
            final.append(h)
            seen.add(sig)
    
    return final


# ==============================================================================
# 5. HALLUCINATION CLEANER
# ==============================================================================

def _clean_hallucinations(data: Any) -> Any:
    """Recursively strip common VLM hallucinations from extracted data."""
    if isinstance(data, dict):
        return {k: _clean_hallucinations(v) for k, v in data.items()}
    if isinstance(data, list):
        return [_clean_hallucinations(i) for i in data]
    if isinstance(data, str):
        val = data.strip().strip('"').strip("'").strip("~")
        # Remove explicit section headers if they appear at the end (VLM hallucination)
        stops = ["Nhà ở:", "Thửa đất:", "Sơ đồ", "BẢNG LIỆT KÊ", "Người sử dụng"]
        for s in stops:
            if s in val:
                val = val.split(s)[0].strip()
        
        # Increase limit for supplement entries and legal text
        if len(val) > 2000:
            val = val[:1000] + "..."
        
        # Check for numeric/repetitive junk
        if len(val) > 50 and len(set(val)) < 15:
            return None
        return val
    return data


# ==============================================================================
# 6. INVOICE EXTRACTION
# ==============================================================================

def _extract_line_items_from_text(text: str) -> Dict[str, Any]:
    line_items: List[Dict[str, Any]] = []

    for line in text.split("\n"):
        line = line.strip()
        if not line:
            continue

        m1 = re.search(r"(\d+)\s*[x×X]\s*([\d\.,]+)\s*[=]\s*([\d\.,]+)", line)
        if m1:
            qty = _safe_float(m1.group(1))
            price = _safe_float(m1.group(2))
            total = _safe_float(m1.group(3))
            if qty and price and total:
                line_items.append({"quantity": qty, "unit_price": price, "line_total": total})
            continue

        m2 = re.search(
            r"^(?:\|\s*)?(?:\d+[\.\)]?\s*\|?\s*)?"
            r"(?:[A-Za-zÀ-ỹ].*?)[\|\s]+([\d\.,]+)[\|\s]+([\d\.,]+)[\|\s]+([\d\.,]+)[\|\s]*\|?$",
            line,
        )
        if m2:
            qty = _safe_float(m2.group(1))
            price = _safe_float(m2.group(2))
            total = _safe_float(m2.group(3))
            if qty and price and total and total > 0:
                line_items.append({"quantity": qty, "unit_price": price, "line_total": total})

    total_sum = sum(item["line_total"] for item in line_items)
    return {
        "value": line_items,
        "count": len(line_items),
        "sum": total_sum if line_items else None,
        "confidence": 0.75 if line_items else 0.0,
    }


def extract_invoice_fields(ocr_text: str) -> Dict[str, Any]:
    """Extract structured fields from invoice OCR text."""
    fields: Dict[str, Any] = {}
    text = ocr_text

    # Invoice number
    for pat in [
        r"(?:số\s*(?:hóa\s*đơn|hd)?|invoice\s*(?:no|number|#)?)\s*[:\-]?\s*([A-Z0-9\-/]+)",
        r"(?:ký\s*hiệu|serial)\s*[:\-]?\s*([A-Z0-9\-/]+)",
        r"No\.?\s*[:\-]?\s*([A-Z0-9\-/]+)",
    ]:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            fields["invoice_number"] = {"value": m.group(1), "confidence": 0.85}
            break
    fields.setdefault("invoice_number", {"value": None, "confidence": 0.0})

    # Date
    for pat in [
        r"(?:ngày|date)\s*[:\-]?\s*(\d{1,2}[/\-\.]\d{1,2}[/\-\.]\d{2,4})",
        r"(\d{1,2}[/\-\.]\d{1,2}[/\-\.]\d{4})",
        r"(?:ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4}))",
    ]:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            if m.lastindex and m.lastindex >= 3:
                fields["date"] = {
                    "value": f"{m.group(1)}/{m.group(2)}/{m.group(3)}", "confidence": 0.9
                }
            else:
                fields["date"] = {"value": m.group(1), "confidence": 0.85}
            break
    fields.setdefault("date", {"value": None, "confidence": 0.0})

    # Vendor
    for pat in [
        r"(?:đơn\s*vị\s*bán\s*hàng|người\s*bán|seller|vendor|nhà\s*cung\s*cấp)\s*[:\-]?\s*(.+?)(?:\n|$)",
        r"(?:công\s*ty|company)\s*[:\-]?\s*(.+?)(?:\n|$)",
    ]:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            fields["vendor"] = {"value": m.group(1).strip()[:100], "confidence": 0.8}
            break
    fields.setdefault("vendor", {"value": None, "confidence": 0.0})

    # Tax code
    m = re.search(r"(?:mã\s*số\s*thuế|mst|tax\s*code)\s*[:\-]?\s*(\d[\d\-]{8,14})", text, re.I)
    fields["tax_code"] = {"value": m.group(1) if m else None, "confidence": 0.9 if m else 0.0}

    # VAT rate
    for pat in [
        r"(?:thuế\s*suất|vat\s*rate|tax\s*rate)\s*[:\-]?\s*(\d+)\s*%",
        r"(\d+)\s*%\s*(?:vat|thuế)",
    ]:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            fields["vat_rate"] = {"value": int(m.group(1)), "confidence": 0.85}
            break
    fields.setdefault("vat_rate", {"value": None, "confidence": 0.0})

    # VAT amount
    vat_raw = _find_near(text, "tiền thuế", r"[:\-]?\s*([\d\.,]+)") or \
              _find_near(text, "vat amount", r"[:\-]?\s*([\d\.,]+)")
    vat_val = _safe_float(vat_raw) if vat_raw else None
    fields["vat_amount"] = {"value": vat_val, "confidence": 0.8 if vat_val else 0.0}

    # Subtotal
    for pat in [
        r"(?:cộng\s*tiền\s*hàng|tiền\s*hàng\s*chưa\s*thuế|subtotal|cộng\s*thành\s*tiền)"
        r"\s*[:\-]?\s*([\d\.,\s]+)",
    ]:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            val = _safe_float(m.group(1))
            fields["subtotal"] = {"value": val, "confidence": 0.8 if val else 0.0}
            break
    fields.setdefault("subtotal", {"value": None, "confidence": 0.0})

    # Total amount
    for pat in [
        r"(?:tổng\s*(?:cộng\s*)?tiền\s*thanh\s*toán|tổng\s*tiền|grand\s*total|total\s*amount)"
        r"\s*[:\-]?\s*([\d\.,\s]+)",
        r"(?:thành\s*tiền|amount)\s*[:\-]?\s*([\d\.,\s]+)",
    ]:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            val = _safe_float(m.group(1))
            fields["total_amount"] = {"value": val, "confidence": 0.85 if val else 0.0}
            break
    fields.setdefault("total_amount", {"value": None, "confidence": 0.0})

    # Amount in words
    for pat in [
        r"(?:bằng\s*chữ|số\s*tiền\s*(?:bằng\s*)?chữ|in\s*words?)\s*[:\-]?\s*(.+?)(?:\n|$)",
    ]:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            words_raw = m.group(1).strip()[:200]
            fields["amount_in_words"] = {
                "value": words_raw,
                "numeric_value": _vn_words_to_number(words_raw),
                "confidence": 0.8 if words_raw else 0.0,
            }
            break
    fields.setdefault("amount_in_words", {"value": None, "numeric_value": None, "confidence": 0.0})

    fields["line_items"] = _extract_line_items_from_text(text)
    return fields


# ==============================================================================
# 7. CONTRACT EXTRACTION
# ==============================================================================

def _clean_party_name(text: str) -> Optional[str]:
    """Clean and normalise extracted party/company name.

    FIX: no longer prepends "CÔNG TY " to individual person names.
    Only prepends when the text has no known business prefix AND looks like
    a company name (contains abbreviations like TNHH, CP, JSC, Co., Ltd).
    """
    if not text:
        return None
    text = text.strip()[:200]
    text = re.sub(
        r"^(?:(?:\(|\[)?(?:bên\s*[ab]|party\s*[ab]|bên\s*bán|bên\s*mua)(?:\)|\])?)\s*",
        "", text, flags=re.IGNORECASE,
    )
    text = re.sub(r"^[\-\:\.\,\)\(\]>]+\s*", "", text)
    text = re.sub(r'["\)]+$', "", text).strip()

    if not text:
        return None

    lower = text.lower()

    business_prefixes = [
        "công ty", "company", "doanh nghiệp", "tổng công ty",
        "chi nhánh", "cửa hàng", "ngân hàng", "trung tâm",
        "hợp tác xã", "htx", "trường", "bệnh viện", "ủy ban",
        "ubnd", "sở ", "tập đoàn",
    ]
    business_keywords = ["tnhh", "cổ phần", "jsc", "co.", "ltd", "inc.", "corp"]

    if any(lower.startswith(p) for p in business_prefixes) or "công ty" in lower:
        return text

    # FIX: only add prefix if it looks like a company abbreviation, not a person
    if any(kw in lower for kw in business_keywords):
        return "CÔNG TY " + text

    # Looks like a personal name — return as-is
    return text


def extract_contract_fields(ocr_text: str) -> Dict[str, Any]:
    """Extract structured fields from contract OCR text."""
    fields: Dict[str, Any] = {}
    text = ocr_text

    # Contract number
    m = re.search(
        r"(?:số\s*(?:hợp\s*đồng|hđ)?|contract\s*(?:no|number|#)?)\s*[:\-]?\s*([A-Z0-9\-/]+)",
        text, re.IGNORECASE,
    )
    fields["contract_number"] = {
        "value": m.group(1) if m else None, "confidence": 0.85 if m else 0.0
    }

    # Date
    for pat in [
        r"(?:hôm\s*nay,?\s*)?ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})",
        r"(?:ngày|date)\s*[:\-]?\s*(\d{1,2}[/\-\.]\d{1,2}[/\-\.]\d{2,4})",
    ]:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            if m.lastindex and m.lastindex >= 3:
                fields["date"] = {
                    "value": f"{m.group(1)}/{m.group(2)}/{m.group(3)}", "confidence": 0.9
                }
            else:
                fields["date"] = {"value": m.group(1), "confidence": 0.85}
            break
    fields.setdefault("date", {"value": None, "confidence": 0.0})

    # Party A / B
    _JUNK_NAMES = {"hộp", "tháng", "ngày"}
    for field_key, pat in [
        ("party_a",
         r"(?:bên\s*a|party\s*a|bên\s*bán|bên\s*bán\s*\(?bên\s*a\)?)"
         r"\s*[:\-\(\"\)]*\s*(.+?)(?:\n|địa\s*chỉ|mã\s*số|bên\s*b|party\s*b|$)"),
        ("party_b",
         r"(?:bên\s*b\b|party\s*b\b|bên\s*mua|bên\s*mua\s*\(?bên\s*b\)?)"
         r"\s*[:\-\(\"\)]*\s*(.+?)(?:\n|địa\s*chỉ|mã\s*số|điều|article|$)"),
    ]:
        m = re.search(pat, text, re.IGNORECASE | re.DOTALL)
        party = _clean_party_name(m.group(1).strip()) if m else None
        if party and len(party) > 3 and party.lower() not in _JUNK_NAMES:
            fields[field_key] = {"value": party, "confidence": 0.8}
        else:
            fields[field_key] = {"value": None, "confidence": 0.0}

    # Duration
    for pat in [
        r"(?:thời\s*hạn|duration|term)\s*[:\-]?\s*(\d+)\s*(?:tháng|months?|năm|years?)",
        r"(?:hiệu\s*lực|effective)\s*[:\-]?\s*(.+?)(?:\n|$)",
    ]:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            fields["duration"] = {"value": m.group(1).strip(), "confidence": 0.75}
            break
    fields.setdefault("duration", {"value": None, "confidence": 0.0})

    # Contract value
    for pat in [
        r"(?:tổng\s*(?:giá\s*trị|tiền)\s*(?:hợp\s*đồng)?|giá\s*trị\s*(?:hợp\s*đồng)?"
        r"|contract\s*value|total\s*(?:value|amount|price))\s*[:\-]?\s*\|?\s*([\d\.,\s]+)",
        r"(?:tổng\s*cộng|grand\s*total)\s*[:\-]?\s*\|?\s*([\d\.,\s]+)",
    ]:
        m = re.search(pat, text, re.IGNORECASE)
        if m:
            val = _safe_float(m.group(1).split("|")[-1].strip())
            if val and val > 1000:
                fields["contract_value"] = {"value": val, "confidence": 0.8}
                break
    fields.setdefault("contract_value", {"value": None, "confidence": 0.0})

    # Clauses
    clauses = re.findall(r"(?:điều\s+\d+|article\s+\d+)", text, re.IGNORECASE)
    fields["clauses_count"] = {"value": len(clauses), "confidence": 0.9 if clauses else 0.0}

    fields["line_items"] = _extract_line_items_from_text(text)
    return fields


# ==============================================================================
# 8. CADASTRAL EXTRACTION
# ==============================================================================

def _clean_cadastral_name(name: str) -> Optional[str]:
    """Strip document titles and OCR noise from owner names."""
    if not name:
        return None

    junk = [
        r"GI[ẤÁ]Y\s*CH[ỨU]NG\s*NH[ẬA]N",
        r"TRANG\s*B[ỔO]\s*SUNG",
        r"KH[ÁA]C\s*G[ẮA]N\s*LI[ỀÈ]N\s*V[ỚO][Iil1|]\s*Đ[ẤÁ]T",
        r"V[ÀA]\s*T[ÀA][Iil1|]\s*S[ẢA]N\s*KH[ÁA]C\s*G[ẮA]N\s*LI[ỀÈ]N",
        r"QUY[ÈỀ]N\s*S[ỬU]\s*D[ỤU]NG\s*Đ[ẤÁ]T",
        r"QUY[ÈỀ]N\s*S[ỞO]\s*H[ỮU]U?",
        r"V[ÀA]\s*T[ÀA][Iil1|]\s*S[ẢA]N",
        r"GI[ÁA]M\s*Đ[ỐO]C", r"PH[ÓO]\s*GI[ÁA]M\s*Đ[ỐO]C",
        r"NH[ÀA]\s*[ỞO]", r"T[ÀA][Iil1|]\s*S[ẢA]N",
        r"S[ỬU]\s*D[ỤU]NG\s*Đ[ẤÁ]T",
        r"KH[ÁA]C\s*G[ẮA]N\s*LI[ỀÈ]N", r"V[ỚO][Iil1|]\s*Đ[ẤÁ]T", r"Đ[ẤÁ]T",
        r"V[ỚO][Iil1|]", r"V[ÀA]",
        r"N[ĂA]M\s*SINH", r"CMND\s*S[ỐO]", r"CCCD\s*S[ỐO]",
        r"Đ[ỊI]A\s*CH[ỈI]\s*THƯỜNG\s*TRÚ", r"H[ỘO]\s*GIA\s*ĐÌNH",
        r"S[ỞỜ]\s*T[ÀA][Iil1|]\s*NGUY[ÊỀ]N\s*V[ÀA]\s*M[ÔO][Iil1|]\s*TRƯỜNG",
        r"BẢNG\s*LIỆT\s*KÊ\s*TOA?\s*ĐỘ",
        r"HỆ\s*TOA?\s*ĐỘ\s*VN\s*2000",
        r"ĐIỂM\s*CHI\s*TIẾT",
        r"SƠ\s*ĐỒ\s*THỬA\s*ĐẤT",
        r"THÀNH\s*PHỐ\s*HỒ\s*CHÍ\s*MINH",
        r"TP\.?\s*HỒ\s*CHÍ\s*MINH",
        r"SỞ\s*TÀI\s*NGUYÊN\s*VÀ\s*MÔI\s*TRƯỜNG",
    ]
    cleaned = name
    for pattern in junk:
        cleaned = re.sub(pattern, "", cleaned, flags=re.I).strip()

    cleaned = re.sub(r"^[0-9\s.,-]+", "", cleaned)
    cleaned = re.sub(r"[0-9\s.,-]+$", "", cleaned)
    cleaned = re.sub(r"^[Vv][ÀàAa]\s+", "", cleaned).strip()
    
    # Filter out misread department titles
    if cleaned.upper() in ["GAIDE", "GIAM DOC", "PHO GIAM DOC", "BAN VE", "SO DO"]:
        return None

    return cleaned if len(cleaned) > 2 else None


def extract_cadastral_fields(ocr_text: str) -> Dict[str, Any]:
    """Extract structured fields from cadastral (Sổ đỏ / Sổ hồng) OCR text."""
    text = ocr_text
    text_lower = text.lower()

    # ---- 0. Section Parsing -------------------------------------------
    # Use markers from HybridOCREngine if present, fallback to regex markers
    def get_section(name: str, fallback_regex: str) -> str:
        marker = f"[{name}]"
        if marker in text:
            parts = text.split(marker)
            if len(parts) > 1:
                # Lấy tất cả các phần sau marker, mỗi phần đến marker tiếp theo
                contents = []
                for part in parts[1:]:
                    content = part.split("[")[0].strip()
                    if content:
                        contents.append(content)
                return "\n---\n".join(contents) if contents else ""
        
        # Fallback to regex-based extraction
        m = re.search(fallback_regex, text, re.I | re.S)
        return m.group(0) if m else ""

    sec_header = get_section("HEADER", r"(?:^|Tiêu đề).*?(?=I\.|Người\s*sử\s*dụng|\[SECTION_I\]|$)")
    sec_i = get_section("SECTION_I", r"(?:I\.|Người\s*sử\s*dụng|\[SECTION_I\]).*?(?=II\.|Thửa\s*đất|\[SECTION_II\]|$)")
    sec_ii = get_section("SECTION_II", r"(?:II\.|Thửa\s*đất|\[SECTION_II\]).*?(?=III\.|Sơ\s*đồ|\[COORDS\]|$)")
    sec_coords = get_section("COORDS", r"(?:III\.|Sơ\s*đồ|\[COORDS\]).*?(?=BẢNG\s*LIỆT\s*KÊ|\[COORD_TABLE\]|$)")
    sec_coord_table = get_section("COORD_TABLE", r"(?:BẢNG\s*LIỆT\s*KÊ|\[COORD_TABLE\]).*?(?=IV\.|Những\s*thay\s*đổi|\[SECTION_IV\]|Tp\.Hồ\s*Chí|$)")
    sec_iv = get_section("SECTION_IV", r"(?:IV\.|Những\s*thay\s*đổi|\[SECTION_IV\]).*?(?=Trang\s*bổ\s*sung|\[SUPPLEMENT_HEADER\]|$)")
    sec_supp_hdr = get_section("SUPPLEMENT_HEADER", r"(?:Trang\s*bổ\s*sung|\[SUPPLEMENT_HEADER\]).*?(?=Nội\s*dung\s*thay\s*đổi|\[SUPPLEMENT\]|$)")
    sec_supp = get_section("SUPPLEMENT", r"(?:Nội\s*dung\s*thay\s*đổi|\[SUPPLEMENT\]).*?(?=$|\[SIGNATORY\])")
    sec_signatory = get_section("SIGNATORY", r"(?:Văn\s*phòng|Sở\s*Tài\s*nguyên|\[SIGNATORY\]).*?$")

    # Combined history text for processing area updates
    hist_text = f"{sec_iv}\n{sec_supp_hdr}\n{sec_supp}"
    
    # ---- 1. GCN header info -------------------------------------------
    # Global search for these critical IDs
    header_ctx = f"{sec_supp_hdr}\n{sec_header}\n{text[:2000]}"
    
    series = re.search(r"(?:S[ốO]\s*ph[áa]t\s*h[àa]nh|Số\s*GCN|Số\s*phát\s*hành\s*GCN).*?\b([A-Z]{2})\s?(\d{6,7})", header_ctx, re.I)
    if not series:
        series = re.search(r"\b([A-Z]{2})\s?(\d{6,7})\b", header_ctx)

    entry_num = re.search(
        r"(?:v[àa]o\s*s[ốo]\s*(?:c[ấa]p)?\s*(?:G?CN)?|vào\s*sổ\s*cấp\s*GCN)\s*[ :\-]*"
        r"(CS\s?\d{4,10}|[A-Z]{1,3}\s?\d{3,10}|[A-Z]{1,3}\d{3,10})",
        header_ctx + sec_signatory, re.I,
    )
    if not entry_num:
        entry_num = re.search(r"\b(CS\s?\d{4,8}|[A-Z]{1,2}\s?\d{3,8})\b", text, re.I)

    auth_val = "Sở Tài nguyên và Môi trường"
    authority_match = re.search(
        r"S[ỜỞ]T?[ÀA]I\s*NGUY[ÊÊ]N\s*V?[ÀA]?\s*M?[ÔO]I?\s*TRƯỜNG\s*(.+?)(?:\n|$|\d|\.|\,)",
        text, re.I,
    )
    if authority_match:
        content = authority_match.group(1).strip()
        if content:
            auth_val = f"Sở Tài nguyên và Môi trường {content}"

    appr_date: Optional[str] = None
    # Look specifically in signatory section for the issue date
    date_ctx = sec_signatory if sec_signatory else text[-2000:]
    date_m = re.search(
        r"ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})"
        r"(?!\s+có\s+thay\s+đổi)",
        date_ctx, re.I,
    )
    if date_m:
        appr_date = (
            f"{date_m.group(1).zfill(2)}/"
            f"{date_m.group(2).zfill(2)}/"
            f"{date_m.group(3)}"
        )

    def _norm_entry(val: Optional[str]) -> Optional[str]:
        if not val: return None
        val = val.strip().upper().replace(" ", "")
        if val.startswith("CS") and len(val) > 2:
            return f"CS {val[2:]}"
        return val

    thong_tin_gcn = {
        "so_phat_hanh": f"{series.group(1)} {series.group(2)}" if series else None,
        "so_vao_so_cap": _norm_entry(entry_num.group(1)) if entry_num else None,
        "ngay_ky_cap": appr_date,
        "co_quan_cap": auth_val,
    }

    # ---- 2. Owner(s) ---------------------------------------------------
    owner_text = sec_i if sec_i else text
    owner_starts = list(re.finditer(r"(?:\bBà\b|\bÔng\b|Bà:|Ông:)", owner_text, re.I))

    extracted_owners: List[Dict[str, Any]] = []
    if owner_starts:
        for i, start_m in enumerate(owner_starts):
            start_pos = start_m.start()
            end_pos = owner_starts[i + 1].start() if i + 1 < len(owner_starts) else len(owner_text)
            block = owner_text[start_pos:end_pos]

            name_m = re.search(
                r"(?:\bBà\b|\bÔng\b|Bà:|Ông:)\s*([A-ZÀ-Ỹ\s]{5,100})", block, re.I
            )
            if not name_m:
                continue
            name_part = name_m.group(1).split("\n")[0].strip()
            if re.search(r"năm sinh|cmnd|cccd|địa chỉ", name_part, re.I):
                name_part = re.split(r"năm sinh|cmnd|cccd|địa chỉ", name_part, flags=re.I)[0].strip()

            cn = _clean_cadastral_name(name_part)
            if not cn: continue

            id_m = re.search(r"(?:cmnd|cccd|số|giấy|thẻ)\s*(?:số)?\s*[:\- ]*(\d{9,12})", block, re.I)
            birth_m = re.search(r"n[ăa]m\s*sinh\s*[:\- ]*(\d{4})", block, re.I)
            addr_m = re.search(
                r"(?i:địa\s*chỉ)\s*(?:thường\s*trú)?\s*[:\- ]*(.+?)"
                r"(?=\nII\.|\n\d\.|\nThửa|\nBà:|\nÔng:|\n[A-Z]{2}\s?\d{6}|$|\[)",
                block, re.S,
            )
            addr_raw = addr_m.group(1).replace("\n", " ").strip() if addr_m else None
            if addr_raw:
                addr_raw = re.split(
                    r"(?:\bCE\b|\bCS\b|\bCG\b|Số\s*phát\s*hành|Tờ\s*bản\s*đồ|\[)",
                    addr_raw, flags=re.I,
                )[0].strip()

            extracted_owners.append({
                "ho_ten": _fix_vietnamese_ocr_noise(cn).upper(),
                "nam_sinh": int(birth_m.group(1)) if birth_m else None,
                "cmnd_so": id_m.group(1) if id_m else None,
                "dia_chi_thuong_tru": _fix_vietnamese_ocr_noise(addr_raw),
            })

    # Standardize result schema (no 'value' wrapper)
    out_dict: Dict[str, Any] = {
        "thong_tin_gcn": thong_tin_gcn,
        "chu_so_huu": extracted_owners[0] if extracted_owners else {
            "ho_ten": None, "nam_sinh": None, "cmnd_so": None, "dia_chi_thuong_tru": None
        }
    }

    # ---- 3. Land parcel -------------------------------------------------
    parcel_text = sec_ii if sec_ii else text
    parcel_num = re.search(r"Thửa\s*đất\s*số\s*[: ]*\b(\d+)\b", parcel_text, re.I)
    map_sheet = re.search(r"tờ\s*bản\s*đồ\s*số\s*[: ]*\b(\d+)\b", parcel_text, re.I)
    par_addr = re.search(
        r"địa\s*chỉ\s*[:\- ]*(.+?)(?=\n?[b-g]\)|c\)|Diện|\[|IV\.|Những\s*thay\s*đổi|$)", parcel_text, re.I | re.S
    )
    
    area_ptr = r"([\d\.,]{1,10})\s*(?:m[2²]|mét|vuông|m\b)"
    area_legal = re.search(r"Diện\s*tích\s*[: ]*" + area_ptr, parcel_text, re.I)
    
    # Updated Area / Floor from history (Last entry is latest)
    area_new, floor_new = None, None
    for m in re.finditer(
        r'(?:diện\s*tích\s*(?:thửa\s*đất\s*)?(?:đo\s*đạc\s*lại\s*là|=)|DT\s*đất\s*=)\s*'
        r'([\d,\.]+)\s*m[2²]?',
        hist_text, re.I
    ):
        area_new = m.group(1) # Keep overwriting to get the last (latest) match
        
    for m in re.finditer(
        r'(?:diện\s*tích\s*sàn\s*(?:xây\s*dựng\s*)?(?:là|=)|DT\s*sàn\s*(?:XD\s*)?=)\s*'
        r'([\d,\.]+)\s*m[2²]?',
        hist_text, re.I
    ):
        floor_new = m.group(1) # Keep overwriting to get the last (latest) match

    u_form = re.search(r"hình\s*thức\s*sử\s*dụng\s*[: ]*(.+?)(?:\n|$|\[)", parcel_text, re.I)
    u_type = re.search(r"mục\s*đích\s*sử\s*dụng\s*[: ]*(.+?)(?:\n|$|\[)", parcel_text, re.I)
    u_term = re.search(r"thời\s*hạn\s*sử\s*dụng\s*[: ]*(.+?)(?=\n?[g]\)|Nguồn|\[|$)", parcel_text, re.I)
    orig = re.search(r"nguồn\s*gốc\s*(?:sử\s*dụng)?\s*[: ]*(.+?)(?=\n|III\.|6\.|Ghi\s*chú|\[|$)", parcel_text, re.I)

    out_dict["thua_dat"] = {
        "thua_dat_so": parcel_num.group(1) if parcel_num else None,
        "to_ban_do_so": map_sheet.group(1) if map_sheet else None,
        "dia_chi": _fix_vietnamese_ocr_noise(
            par_addr.group(1).replace("\n", " ").strip() if par_addr else None
        ),
        "dien_tich_phap_ly": f"{area_legal.group(1).replace('.', ',')} m2" if area_legal else None,
        "dien_tich_do_dac_moi": f"{area_new.replace('.', ',')} m2" if area_new else None,
        "hinh_thuc_su_dung": u_form.group(1).strip() if u_form else None,
        "muc_dich_su_dung": u_type.group(1).strip() if u_type else None,
        "thoi_han_su_dung": u_term.group(1).strip() if u_term else None,
        "nguon_goc": orig.group(1).replace("\n", " ").strip() if orig else None,
    }

    # ---- 4. Building ---------------------------------------------------
    house_text = sec_ii if sec_ii else text
    h_type = re.search(
        r"(?:loại\s*nhà\s*(?:ở)?|Loại\s*nhà)\s*[:\- ]*\s*([A-ZÀ-Ỹa-zà-ỹ\s]+)(?=\n|b\)|Diện|\[|$)", house_text, re.I
    )
    a_built_init = re.search(
        r"(?:diện\s*tích\s*xây\s*dựng|dtxd|dt\s*x\s*d)\s*[:= ]*" + area_ptr, house_text, re.I
    )
    a_floor_init = re.search(
        r"(?:diện\s*tích\s*sàn|dt\s*sàn)(?:\s*xây\s*dựng|xd|x\s*d)?\s*[:= ]*" + area_ptr,
        house_text, re.I,
    )

    a_built_upd: Optional[str] = None
    a_floor_upd: Optional[str] = None
    # Updated built area from history
    for m in re.finditer(
        r"(?:DTXD|DT\s*xây\s*dựng)\s*[:= ]*" + area_ptr, hist_text, re.I
    ):
        a_built_upd = m.group(1)
    # Updated floor area from history
    for m in re.finditer(
        r"(?:DT\s*sàn|DT\s*sàn\s*XD)\s*[:= ]*" + area_ptr, hist_text, re.I
    ):
        a_floor_upd = m.group(1)

    grade = re.search(
        r"(?:cấp|hạng)\s*(?:công\s*trình)?\s*[: ]*\s*([\w\s]+?)(?:\n|$|\d\s|h\)|f\)|\[)",
        house_text, re.I,
    )
    house_own = re.search(
        r"hình\s*thức\s*sở\s*hữu\s*[: ]*\s*(.+?)(?:\n|$|e\)|\[)", house_text, re.I
    )

    out_dict["nha_o"] = {
        "loai_nha": h_type.group(1).strip() if h_type else None,
        "dien_tich_xay_dung_cu": f"{a_built_init.group(1).replace('.', ',')} m2" if a_built_init else None,
        "dien_tich_san_cu": f"{a_floor_init.group(1).replace('.', ',')} m2" if a_floor_init else None,
        "dien_tich_xay_dung_moi": f"{a_built_upd.replace('.', ',')} m2" if a_built_upd else None,
        "dien_tich_san_moi": f"{a_floor_upd.replace('.', ',')} m2" if a_floor_upd else None,
        "cap_hang": grade.group(1).strip() if grade else None,
        "hinh_thuc_so_huu": house_own.group(1).strip() if house_own else None,
    }

    # ---- 5. Coordinates & History --------------------------------------
    coord_text = sec_coord_table if sec_coord_table else text
    coords = _extract_coordinates_from_text(coord_text)
    out_dict["bang_toa_do_goc_ranh"] = {
        "he_toa_do": "VN-2000",
        "diem_chi_tiet": validate_and_correct_coordinates(coords),
    }

    # Extract history using specifically tagged sections first
    history_source = f"{sec_iv}\n{sec_supp}" if (sec_iv or sec_supp) else text
    out_dict["lich_su_bien_dong"] = _extract_history_from_text(history_source)

    # ---- 6. Cleanup & Final Polish -------------------------------------
    out_dict = _clean_hallucinations(out_dict)

    # If multiple owners requested, this format handles one naturally. 
    # For many owners, extraction_service traditionally used chu_so_huu_1, 2...
    if len(extracted_owners) > 1:
        for idx, owner in enumerate(extracted_owners, 1):
            out_dict[f"chu_so_huu_{idx}"] = owner

    # ---- 7. Mortgage status & summary ----------------------------------
    has_mortgage = any(kw in text_lower for kw in ["thế chấp", "thẻ chấp", "đảm bảo"])
    is_cleared = any(kw in text_lower for kw in ["xòa", "xóa", "giải chấp"])
    mort_status = (
        "Cleared" if (has_mortgage and is_cleared)
        else ("Mortgaged" if has_mortgage else "None")
    )

    owner_name = extracted_owners[0]["ho_ten"] if extracted_owners else "None"
    recent_hist = out_dict["lich_su_bien_dong"][-1]["noi_dung"] if out_dict["lich_su_bien_dong"] else "Không có"
    summary = (
        f"Sổ đỏ số {thong_tin_gcn['so_phat_hanh']}. "
        f"Chủ sở hữu: {owner_name}. "
        f"Thửa {out_dict['thua_dat']['thua_dat_so']}, "
        f"diện tích {out_dict['thua_dat']['dien_tich_phap_ly']}. "
        f"Tình trạng: {'Cleared' if is_cleared or not has_mortgage else 'Mortgaged'}. "
        f"Biến động gần nhất: {recent_hist[:60]}..."
    )
    out_dict["consultation_summary"] = summary
    out_dict["mortgage_status"] = mort_status

    return out_dict


# ==============================================================================
# 9. VLM REFINEMENT  (thin wrapper — heavy logic lives in ocr_service.py)
# ==============================================================================

def refine_ocr_with_vlm(
    image: np.ndarray,
    raw_ocr_text: str,
    custom_prompt: Optional[str] = None,
    extract_fields_list: Optional[List[str]] = None,
    doc_type: str = "default",
    model_key: Optional[str] = None,
) -> Union[str, Dict[str, Any]]:
    """Thin wrapper: call VLM for OCR refinement or single-pass field extraction.

    NOTE: this function is intentionally kept minimal.  Complex routing
    (smart-crop, tiling) is handled by HybridOCREngine in ocr_service.py.
    """
    _EMPTY = {"refined_text": raw_ocr_text, "extracted_json": {}}
    try:
        # FIX: align import with the rest of the codebase (vlm_service, not dependencies)
        from ai_service.services.vlm_service import get_vlm_manager
        vlm_manager = get_vlm_manager()

        if not model_key:
            engine_name = getattr(vlm_manager, "engine_name", "vintern").lower()
            for candidate in ("vintern-3b", "vintern", "glm", "chandra"):
                if candidate in engine_name:
                    model_key = candidate
                    break
            else:
                model_key = "vintern"

        model_templates = PROMPT_TEMPLATES.get(model_key, PROMPT_TEMPLATES["vintern"])
        templates = model_templates.get(doc_type, model_templates.get("default", {}))
        default_tpls = model_templates.get("default", {})

        rep_penalty = settings.VLM_REPETITION_PENALTY

        if extract_fields_list:
            template = templates.get(
                "json_extraction", default_tpls.get("json_extraction", "")
            )
            prompt = template.format(ocr_text=raw_ocr_text[:1200])
            max_tokens = templates.get(
                "max_new_tokens", default_tpls.get("max_new_tokens", settings.VLM_MAX_NEW_TOKENS)
            )
            max_num = templates.get(
                "max_num", default_tpls.get("max_num", settings.VLM_MAX_NUM)
            )
        elif custom_prompt:
            prompt = f"{custom_prompt}\n\nOCR: {raw_ocr_text[:2000]}"
            max_tokens = templates.get(
                "max_new_tokens", default_tpls.get("max_new_tokens", settings.VLM_MAX_NEW_TOKENS)
            )
            max_num = templates.get(
                "max_num", default_tpls.get("max_num", settings.VLM_MAX_NUM)
            )
        else:
            template = templates.get("refinement", default_tpls.get("refinement", ""))
            prompt = template.format(ocr_text=raw_ocr_text[:2000])
            max_tokens = templates.get("max_new_tokens", default_tpls.get("max_new_tokens", 2048))
            max_num = templates.get("max_num", default_tpls.get("max_num", 6))

        response = vlm_manager.run_vlm(
            image,
            prompt=prompt,
            temperature=0.0,
            max_new_tokens=max_tokens,
            repetition_penalty=rep_penalty,
            max_num=max_num,
        )

        if extract_fields_list:
            res = response.strip()
            if "JSON:" in res:
                res = res.split("JSON:", 1)[1].strip()
            json_part: Dict[str, Any] = {}
            try:
                if "```" in res:
                    res = res.split("```")[1].replace("json", "").strip()
                start, end = res.find("{"), res.rfind("}")
                if start != -1 and end != -1:
                    json_part = json.loads(res[start:end + 1])
            except Exception:
                logger.error(f"[VLM Parse] Failed to parse JSON: {res[:100]}...")
            return {"refined_text": raw_ocr_text, "extracted_json": json_part}

        if "JSON:" in response:
            try:
                json_str = response.split("JSON:", 1)[1].strip()
                if "```" in json_str:
                    json_str = json_str.split("```")[1].replace("json", "").strip()
                return {
                    "refined_text": response.split("JSON:", 1)[0].strip(),
                    "extracted_json": json.loads(json_str),
                }
            except Exception:
                pass

        return response.strip()

    except Exception as e:
        logger.error(f"[VLM Refine] Error: {e}")
        return raw_ocr_text if not extract_fields_list else _EMPTY


# ==============================================================================
# 10. FIELD EXTRACTION ROUTER
# ==============================================================================

def extract_fields(ocr_text: str, doc_type: str) -> Dict[str, Any]:
    """Route to the appropriate extractor based on document type."""
    vlm_json: Dict[str, Any] = {}
    stripped = ocr_text.strip()
    if stripped.startswith("{") and stripped.endswith("}"):
        try:
            vlm_json = json.loads(stripped)
        except Exception:
            pass

    extractors = {
        "INVOICE": extract_invoice_fields,
        "CONTRACT": extract_contract_fields,
        "RECEIPT": extract_invoice_fields,
        "CADASTRAL": extract_cadastral_fields,
    }

    extractor = extractors.get(doc_type)
    if extractor:
        fields = extractor(ocr_text)
    else:
        inv_fields = extract_invoice_fields(ocr_text)
        con_fields = extract_contract_fields(ocr_text)

        # FIX: safe confidence sum — only sum values that are dicts with a "confidence" key
        def _score(f: Dict[str, Any]) -> float:
            return sum(
                v["confidence"]
                for v in f.values()
                if isinstance(v, dict) and "confidence" in v
            )

        fields = inv_fields if _score(inv_fields) >= _score(con_fields) else con_fields

    if vlm_json:
        mapping = {
            "vendor": ["vendor", "party_a"],
            "customer": ["customer", "party_b"],
            "doc_number": ["invoice_number", "contract_number"],
            "total_amount": ["total_amount", "contract_value"],
        }
        for v_key, targets in mapping.items():
            if vlm_json.get(v_key):
                for target in targets:
                    if (
                        target in fields
                        and isinstance(fields[target], dict)
                        and (
                            not fields[target].get("value")
                            or fields[target].get("confidence", 0) < 0.5
                        )
                    ):
                        fields[target] = {
                            "value": vlm_json[v_key],
                            "confidence": 0.9,
                            "source": "vlm_json_direct",
                        }

        for k, v in vlm_json.items():
            if (
                k in fields
                and v
                and isinstance(fields[k], dict)
                and (
                    not fields[k].get("value")
                    or fields[k].get("confidence", 0) < 0.5
                )
            ):
                fields[k] = {"value": v, "confidence": 0.9, "source": "vlm_json_match"}

    return fields