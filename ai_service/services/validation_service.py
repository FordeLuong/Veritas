from typing import Dict, Any, List, Optional
import math

# ==============================================================================
# 0. TYPES & INTERFACES (Python Dicts/Classes)
# ==============================================================================

class ValidationFlag:
    def __init__(self, field: str, rule: str, severity: str, message: str, details: Any = None):
        self.field = field
        self.rule = rule
        self.severity = severity # "error", "warning", "info"
        self.message = message
        self.details = details

    def to_dict(self):
        return {
            "field": self.field,
            "rule": self.rule,
            "severity": self.severity,
            "message": self.message,
            "details": self.details
        }

class ValidationResult:
    def __init__(self, is_valid: bool, flags: List[ValidationFlag], trust_score: float, summary: str):
        self.is_valid = is_valid
        self.flags = flags
        self.trust_score = trust_score
        self.summary = summary
    
    def to_dict(self):
        return {
            "isValid": self.is_valid,
            "flags": [f.to_dict() for f in self.flags],
            "trustScore": self.trust_score,
            "summary": self.summary
        }

# ==============================================================================
# 1. CONFIG DEFAULTS
# ==============================================================================
DEFAULT_CONFIG = {
    "vatRate": 0.1,               # 10% VAT in Vietnam
    "maxContractAmount": 10_000_000_000, # 10 billion VND
    "tolerancePercent": 0.01,     # 1% tolerance for calculation checks
    "minConfidence": 0.5,         # Minimum acceptable AI confidence
    "maxInvoiceAmount": 5_000_000_000,   # 5 billion VND
}

# ==============================================================================
# 2. INVOICE VALIDATORS
# ==============================================================================

def validate_invoice_fields(fields: Dict[str, Any], config: Dict = DEFAULT_CONFIG) -> List[ValidationFlag]:
    flags = []

    # 1. Required fields check
    required_fields = ["invoice_number", "date", "vendor", "tax_code", "total_amount"]
    for field in required_fields:
        if field not in fields or fields[field].get("value") is None:
            flags.append(ValidationFlag(
                field=field,
                rule="REQUIRED_FIELD_MISSING",
                severity="error",
                message=f"Required field '{field}' is missing"
            ))

    # 2. Low confidence check
    for field, data in fields.items():
        conf = data.get("confidence", 0)
        if conf > 0 and conf < config["minConfidence"]:
            flags.append(ValidationFlag(
                field=field,
                rule="LOW_CONFIDENCE",
                severity="warning",
                message=f"Field '{field}' has low confidence: {(conf * 100):.1f}%",
                details={"confidence": conf}
            ))

    # 3. VAT calculation cross-check
    vat_amount = fields.get("vat_amount", {}).get("value")
    total_amount = fields.get("total_amount", {}).get("value")
    vat_rate_val = fields.get("vat_rate", {}).get("value")
    
    # Use extracted rate or default 10%
    vat_rate = (vat_rate_val if vat_rate_val is not None else (config["vatRate"] * 100)) / 100

    if vat_amount is not None and total_amount is not None and vat_rate > 0:
        pre_tax = total_amount / (1 + vat_rate)
        expected_vat = pre_tax * vat_rate
        diff = abs(vat_amount - expected_vat)
        tolerance = expected_vat * config["tolerancePercent"]

        if diff > tolerance:
            flags.append(ValidationFlag(
                field="vat_amount",
                rule="VAT_MISMATCH",
                severity="error",
                message=f"VAT amount mismatch: extracted {vat_amount}, expected ~{expected_vat:.0f}",
                details={"extracted": vat_amount, "expected": expected_vat, "difference": diff}
            ))

    # 4. Over-limit amount check
    if total_amount is not None and total_amount > config["maxInvoiceAmount"]:
        flags.append(ValidationFlag(
            field="total_amount",
            rule="AMOUNT_OVER_LIMIT",
            severity="warning",
            message=f"Invoice total ({total_amount}) exceeds limit ({config['maxInvoiceAmount']})",
            details={"amount": total_amount, "limit": config["maxInvoiceAmount"]}
        ))

    # 5. Tax code format check (10 or 13 digits for Vietnam)
    tax_code = fields.get("tax_code", {}).get("value")
    # Simple regex check for 10-13 digits, optionally with a dash
    import re
    if tax_code:
        # Check if it generally looks like a tax code
        if not re.match(r"^\d{10}(\d{3}|-\d{3})?$", str(tax_code)):
             flags.append(ValidationFlag(
                field="tax_code",
                rule="INVALID_TAX_CODE_FORMAT",
                severity="warning",
                message=f"Tax code '{tax_code}' does not match Vietnamese MST format (10 or 13 digits)"
            ))

    # 6. Amount in words vs numeric cross-check
    amount_words_data = fields.get("amount_in_words", {})
    words_numeric = amount_words_data.get("numeric_value")
    if total_amount is not None and words_numeric is not None and words_numeric > 0:
        diff = abs(total_amount - words_numeric)
        tolerance = max(total_amount * 0.01, 1000)  # 1% or 1000 VND minimum
        if diff > tolerance:
            flags.append(ValidationFlag(
                field="amount_in_words",
                rule="AMOUNT_WORDS_MISMATCH",
                severity="error",
                message=f"Amount in words ({words_numeric:,.0f}) does not match total ({total_amount:,.0f})",
                details={"numeric_total": total_amount, "words_numeric": words_numeric, "difference": diff}
            ))

    # 7. Line items sum vs subtotal/total cross-check
    line_items_data = fields.get("line_items", {})
    items_sum = line_items_data.get("sum")
    items_count = line_items_data.get("count", 0)
    subtotal = fields.get("subtotal", {}).get("value")
    
    if items_sum is not None and items_count > 0:
        # Check against subtotal first, then total_amount
        check_against = subtotal if subtotal is not None else total_amount
        check_label = "subtotal" if subtotal is not None else "total_amount"
        
        if check_against is not None:
            diff = abs(items_sum - check_against)
            tolerance = max(check_against * config["tolerancePercent"], 1000)
            if diff > tolerance:
                flags.append(ValidationFlag(
                    field="line_items",
                    rule="LINE_ITEMS_SUM_MISMATCH",
                    severity="error",
                    message=f"Sum of {items_count} line items ({items_sum:,.0f}) does not match {check_label} ({check_against:,.0f})",
                    details={"items_sum": items_sum, "expected": check_against, "difference": diff, "items_count": items_count}
                ))

    # 8. Subtotal + VAT = Total cross-check
    if subtotal is not None and vat_amount is not None and total_amount is not None:
        expected_total = subtotal + vat_amount
        diff = abs(expected_total - total_amount)
        tolerance = max(total_amount * config["tolerancePercent"], 1000)
        if diff > tolerance:
            flags.append(ValidationFlag(
                field="total_amount",
                rule="SUBTOTAL_TOTAL_MISMATCH",
                severity="error",
                message=f"Subtotal ({subtotal:,.0f}) + VAT ({vat_amount:,.0f}) = {expected_total:,.0f} does not match total ({total_amount:,.0f})",
                details={"subtotal": subtotal, "vat_amount": vat_amount, "expected_total": expected_total, "actual_total": total_amount}
            ))

    return flags


# ==============================================================================
# 3. CONTRACT VALIDATORS
# ==============================================================================

def validate_contract_fields(fields: Dict[str, Any], config: Dict = DEFAULT_CONFIG) -> List[ValidationFlag]:
    flags = []

    # 1. Required fields
    required_fields = ["contract_number", "date", "party_a", "party_b"]
    for field in required_fields:
        if field not in fields or fields[field].get("value") is None:
            flags.append(ValidationFlag(
                field=field,
                rule="REQUIRED_FIELD_MISSING",
                severity="error",
                message=f"Required field '{field}' is missing"
            ))

    # 2. Low confidence
    for field, data in fields.items():
        conf = data.get("confidence", 0)
        if conf > 0 and conf < config["minConfidence"]:
            flags.append(ValidationFlag(
                field=field,
                rule="LOW_CONFIDENCE",
                severity="warning",
                message=f"Field '{field}' has low confidence: {(conf * 100):.1f}%",
                details={"confidence": conf}
            ))

    # 3. Over-limit contract amount
    contract_value = fields.get("contract_value", {}).get("value")
    if contract_value is not None and contract_value > config["maxContractAmount"]:
        flags.append(ValidationFlag(
            field="contract_value",
            rule="CONTRACT_OVER_LIMIT",
            severity="error",
            message=f"Contract value ({contract_value}) exceeds maximum ({config['maxContractAmount']})",
            details={"amount": contract_value, "limit": config["maxContractAmount"]}
        ))

    # 4. No clauses found
    clauses_count = fields.get("clauses_count", {}).get("value")
    if clauses_count == 0:
        flags.append(ValidationFlag(
            field="clauses_count",
            rule="NO_CLAUSES_FOUND",
            severity="warning",
            message="No contract clauses/articles detected"
        ))

    # 5. Row-level math check for line items
    line_items_data = fields.get("line_items", {})
    items_list = line_items_data.get("value", [])
    items_count = line_items_data.get("count", 0)
    
    for i, item in enumerate(items_list):
        qty = item.get("quantity")
        price = item.get("unit_price")
        total = item.get("line_total")
        
        if qty is not None and price is not None and total is not None:
            expected = qty * price
            diff = abs(expected - total)
            tolerance = max(expected * config["tolerancePercent"], 100)
            
            if diff > tolerance:
                flags.append(ValidationFlag(
                    field=f"line_items[{i}]",
                    rule="LINE_ITEM_MATH_MISMATCH",
                    severity="warning",
                    message=f"Dòng {i+1}: Số lượng ({qty}) x Đơn giá ({price:,.0f}) = {expected:,.0f} nhưng trích xuất được {total:,.0f}"
                ))

    # 6. Line items sum vs contract_value cross-check
    items_sum = line_items_data.get("sum")
    
    if items_sum is not None and items_count > 0 and contract_value is not None:
        diff = abs(items_sum - contract_value)
        tolerance = max(contract_value * config["tolerancePercent"], 1000)
        if diff > tolerance:
            flags.append(ValidationFlag(
                field="line_items",
                rule="LINE_ITEMS_SUM_MISMATCH",
                severity="error",
                message=f"Sum of {items_count} line items ({items_sum:,.0f}) does not match contract value ({contract_value:,.0f})",
                details={"items_sum": items_sum, "expected": contract_value, "difference": diff, "items_count": items_count}
            ))

    return flags

# ==============================================================================
# 4. CADASTRAL VALIDATORS
# ==============================================================================

def validate_cadastral_fields(fields: Dict[str, Any], config: Dict = DEFAULT_CONFIG) -> List[ValidationFlag]:
    """Basic validation for Cadastral (Sổ đỏ) documents."""
    flags = []
    
    # 1. Check for required sections (these are nested objects or lists)
    required_sections = ["thong_tin_gcn", "chu_so_huu", "thua_dat"]
    for section in required_sections:
        if section not in fields or not fields[section]:
            flags.append(ValidationFlag(
                field=section,
                rule="REQUIRED_SECTION_MISSING",
                severity="error",
                message=f"Required cadastral section '{section}' is missing or empty"
            ))

    # 2. Check for history/mortgage status
    if "lich_su_bien_dong" not in fields:
        flags.append(ValidationFlag(
            field="lich_su_bien_dong",
            rule="HISTORY_SECTION_MISSING",
            severity="warning",
            message="History of changes (Lịch sử biến động) section not found"
        ))

    # 3. Check for specific critical fields inside sections
    thong_tin = fields.get("thong_tin_gcn")
    if isinstance(thong_tin, dict):
        if not thong_tin.get("so_phat_hanh"):
            flags.append(ValidationFlag(
                field="thong_tin_gcn.so_phat_hanh",
                rule="GCN_NUMBER_MISSING",
                severity="error",
                message="Số phát hành GCN (CE...) không tìm thấy"
            ))

    # 4. Area Cross-Check
    thua_dat = fields.get("thua_dat")
    if isinstance(thua_dat, dict):
        area_legal = thua_dat.get("dien_tich_phap_ly")
        area_new = thua_dat.get("dien_tich_do_dac_moi")
        if area_legal and area_new:
            try:
                def _parse_area(s):
                    num = "".join(filter(lambda c: c.isdigit() or c in ',.', str(s)))
                    return float(num.replace(',', '.'))
                val_legal = _parse_area(area_legal)
                val_new = _parse_area(area_new)
                if abs(val_legal - val_new) > val_legal * 0.2: # 20% variance warning
                    flags.append(ValidationFlag(
                        field="thua_dat.dien_tich",
                        rule="AREA_MISMATCH",
                        severity="warning",
                        message=f"Diện tích pháp lý ({val_legal}) và đo đạc mới ({val_new}) lệch quá 20%",
                        details={"legal": val_legal, "new": val_new}
                    ))
            except: pass

    # 5. Coordinate Table Check
    coords_section = fields.get("bang_toa_do_goc_ranh")
    if isinstance(coords_section, dict):
        points = coords_section.get("diem_chi_tiet", [])
        if points and len(points) < 3:
            flags.append(ValidationFlag(
                field="bang_toa_do_goc_ranh",
                rule="INSUFFICIENT_POINTS",
                severity="error",
                message=f"Bảng tọa độ chỉ tìm thấy {len(points)} điểm (cần ít nhất 3)"
            ))

    # 6. History Chronology Check
    history = fields.get("lich_su_bien_dong", [])
    if isinstance(history, list) and len(history) > 1:
        import re
        dates = []
        for entry in history:
            d_match = re.search(r'(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})', entry.get("ngay_ky") or "")
            if d_match:
                d, m, y = map(int, d_match.groups())
                dates.append(y * 10000 + m * 100 + d)
        
        # Check if dates are NOT in descending order (usually history is LATEST to OLDEST or vice versa)
        # Sổ đỏ history is usually chronological (Oldest first) in Section IV.
        if dates and dates != sorted(dates) and dates != sorted(dates, reverse=True):
             flags.append(ValidationFlag(
                field="lich_su_bien_dong",
                rule="HISTORY_CHRONOLOGY_WARNING",
                severity="info",
                message="Lịch sử biến động có thể không theo thứ tự thời gian"
            ))

    return flags

# ==============================================================================
# 5. MAIN VALIDATE FUNCTION
# ==============================================================================

def validate_document(doc_type: str, fields: Dict[str, Any], config: Dict = DEFAULT_CONFIG) -> ValidationResult:
    flags = []

    # Type-specific validation
    if doc_type == "INVOICE" or doc_type == "RECEIPT":
        flags = validate_invoice_fields(fields, config)
    elif doc_type == "CONTRACT":
        flags = validate_contract_fields(fields, config)
    elif doc_type == "CADASTRAL":
        flags = validate_cadastral_fields(fields, config)
    else:
        # Generic: just check confidence
        for field, data in fields.items():
            if isinstance(data, dict):
                conf = data.get("confidence", 0)
                if conf > 0 and conf < config["minConfidence"]:
                    flags.append(ValidationFlag(
                        field=field,
                        rule="LOW_CONFIDENCE",
                        severity="warning",
                        message=f"Field '{field}' has low confidence: {(conf * 100):.1f}%",
                        details={"confidence": conf}
                    ))

    # Compute trust score
    errors = len([f for f in flags if f.severity == "error"])
    warnings = len([f for f in flags if f.severity == "warning"])
    trust_score = max(0.0, 1.0 - errors * 0.2 - warnings * 0.05)

    is_valid = (errors == 0)
    summary = f"Validation passed with {warnings} warning(s)" if is_valid else f"Validation FAILED: {errors} error(s), {warnings} warning(s)"

    return ValidationResult(is_valid, flags, round(trust_score, 3), summary)
