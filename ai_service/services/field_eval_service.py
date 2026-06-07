import math
import json
import re
import unicodedata
from collections import defaultdict
from datetime import datetime
from difflib import SequenceMatcher
from typing import Any, Dict, Iterable, List, Optional


REDBOOK_FIXED_TARGET_FIELDS = [
    "thong_tin_gcn.so_phat_hanh",
    "thong_tin_gcn.so_vao_so_cap",
    "thong_tin_gcn.ngay_ky_cap",
    "thong_tin_gcn.co_quan_cap",
    "thua_dat.thua_dat_so",
    "thua_dat.to_ban_do_so",
    "thua_dat.dia_chi",
    "thua_dat.dien_tich_phap_ly",
    "thua_dat.dien_tich_do_dac_moi",
    "thua_dat.hinh_thuc_su_dung",
    "thua_dat.nguon_goc",
    "bang_toa_do_goc_ranh.he_toa_do",
]

REDBOOK_OWNER_TARGET_FIELDS = ["ho_ten", "nam_sinh", "cmnd_so", "dia_chi_thuong_tru"]
REDBOOK_USAGE_TARGET_FIELDS = ["muc_dich", "dien_tich", "thoi_han"]
REDBOOK_TARGET_PROFILE = "redbook_soft"
ALL_FIELDS_PROFILE = "all_exact"


def is_empty_value(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return value.strip() == ""
    if isinstance(value, (list, dict)):
        return len(value) == 0
    return False


def flatten_json(data: Any, prefix: str = "") -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    if isinstance(data, dict):
        if not data and prefix:
            out[prefix] = data
        for key, value in data.items():
            path = f"{prefix}.{key}" if prefix else str(key)
            out.update(flatten_json(value, path))
        return out

    if isinstance(data, list):
        if not data and prefix:
            out[prefix] = data
        for idx, value in enumerate(data):
            path = f"{prefix}[{idx}]"
            out.update(flatten_json(value, path))
        return out

    if prefix:
        out[prefix] = data
    return out


def extract_root_key(data: Any, root_key: Optional[str]) -> Any:
    if not root_key:
        return data
    cur = data
    for part in root_key.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            raise KeyError(f"Root key '{root_key}' not found")
    return cur


def unwrap_evaluation_payload(data: Any) -> Any:
    if not isinstance(data, dict):
        return data

    for key in ("ground_truth", "extracted_data", "extractedData"):
        value = data.get(key)
        if isinstance(value, dict):
            return value

    nested_data = data.get("data")
    if isinstance(nested_data, dict):
        for key in ("ground_truth", "extracted_data", "extractedData"):
            value = nested_data.get(key)
            if isinstance(value, dict):
                return value

    result = data.get("result")
    if isinstance(result, dict):
        return unwrap_evaluation_payload(result)

    predictions = data.get("predictions")
    if isinstance(predictions, list) and predictions:
        return unwrap_evaluation_payload(predictions[0])

    return data


def strip_accents(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in normalized if not unicodedata.combining(ch))


def repair_mojibake(text: str) -> str:
    """Best-effort repair for common UTF-8 text read as latin/cp1252."""
    if not text:
        return text

    candidates = [text]
    for encoding in ("latin1", "cp1252"):
        try:
            candidates.append(text.encode(encoding).decode("utf-8"))
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass

    markers = ("Ã", "Ä", "Æ", "Â", "�")

    def score(candidate: str) -> tuple[int, int]:
        marker_count = sum(candidate.count(marker) for marker in markers)
        control_count = sum(1 for ch in candidate if unicodedata.category(ch) == "Cc")
        return marker_count + control_count, -len(candidate)

    return min(candidates, key=score)


def normalize_scalar(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if isinstance(value, float) and math.isfinite(value):
            return f"{value:.8f}".rstrip("0").rstrip(".")
        return str(value)

    text = repair_mojibake(str(value)).strip().lower()
    text = text.replace("đ", "d").replace("Đ", "d")
    text = strip_accents(text)
    text = text.replace("mÃ‚Â²", "m2").replace("mÂ²", "m2").replace("m²", "m2")
    text = re.sub(r"\s+", " ", text)
    return text


def is_blankish_value(value: Any) -> bool:
    if is_empty_value(value):
        return True
    if isinstance(value, str):
        text = normalize_for_soft_match(value)
        return text in {
            "",
            "null",
            "none",
            "na",
            "n a",
            "-",
            "- -",
            "/",
            "/ /",
            "khong",
            "khong co",
            "khong co tai san",
        }
    return False


def normalize_for_soft_match(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return normalize_scalar(value)

    text = repair_mojibake(str(value)).strip().lower()
    text = text.replace("đ", "d").replace("Đ", "d")
    text = strip_accents(text)
    text = text.replace("mÃ‚Â²", "m2").replace("mÂ²", "m2").replace("m²", "m2")
    text = re.sub(r"(?<=\d)\s*[.,]\s*(?=\d)", ",", text)
    text = re.sub(r"(?<=\d)\s*m\s*(?:2|²|\?)?\b", " m2", text)
    text = re.sub(r"[^a-z0-9,]+", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def token_set(value: Any) -> set[str]:
    return {token for token in normalize_for_soft_match(value).split() if token}


def numeric_tokens(value: Any) -> List[str]:
    text = normalize_for_soft_match(value)
    return [item.replace(".", ",") for item in re.findall(r"\d+(?:[,.]\d+)?", text)]


def first_number(value: Any) -> Optional[float]:
    numbers = numeric_tokens(value)
    if not numbers:
        return None
    try:
        return float(numbers[0].replace(",", "."))
    except ValueError:
        return None


def normalized_identifier(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "", normalize_for_soft_match(value))


def canonical_date(value: Any) -> Optional[str]:
    text = repair_mojibake(str(value or "")).strip().lower()
    text = text.replace("đ", "d").replace("Đ", "d")
    text = strip_accents(text)
    text = re.sub(r"\s+", " ", text)
    match = re.search(r"\b(\d{1,2})\s*[,/\-.]\s*(\d{1,2})\s*[,/\-.]\s*(\d{4})\b", text)
    if not match:
        match = re.search(r"\bngay\s*(\d{1,2})\s*thang\s*(\d{1,2})\s*nam\s*(\d{4})\b", text)
    if not match:
        return None
    day, month, year = (int(match.group(1)), int(match.group(2)), int(match.group(3)))
    try:
        parsed = datetime(year, month, day)
    except ValueError:
        return None
    return parsed.strftime("%d/%m/%Y")


def long_term_value(value: Any) -> bool:
    tokens = token_set(value)
    return "lau" in tokens and "dai" in tokens


def no_asset_value(value: Any) -> bool:
    text = normalize_for_soft_match(value)
    return is_blankish_value(value) or text in {"khong", "khong co", "khong co tai san"}


def name_tokens(value: Any) -> List[str]:
    tokens = [token for token in normalize_for_soft_match(value).split() if token]
    prefixes = {"ong", "ba", "ho", "vo", "chong"}
    return [token for token in tokens if token not in prefixes]


def land_purpose_codes(value: Any) -> set[str]:
    tokens = token_set(value)
    codes: set[str] = set()
    if "ont" in tokens or ({"dat", "o"} <= tokens and ("nong" in tokens or "thon" in tokens)):
        codes.add("ONT")
    if "odt" in tokens or ({"dat", "o"} <= tokens and "do" in tokens and "thi" in tokens):
        codes.add("ODT")
    if "tcln" in tokens or "cln" in tokens or ("lau" in tokens and "nam" in tokens):
        codes.add("TCLN")
    if "hnk" in tokens or ("hang" in tokens and "nam" in tokens and "khac" in tokens):
        codes.add("HNK")
    if "luc" in tokens or ("lua" in tokens and ("nuoc" in tokens or "dat" in tokens)):
        codes.add("LUC")
    if "nong" in tokens and "nghiep" in tokens and not codes:
        codes.add("NN")
    return codes


def address_tokens(value: Any) -> set[str]:
    generic = {
        "dia",
        "chi",
        "thuong",
        "tru",
        "thon",
        "ban",
        "pho",
        "xom",
        "xa",
        "x",
        "phuong",
        "p",
        "thi",
        "tran",
        "tt",
        "huyen",
        "h",
        "quan",
        "q",
        "thanh",
        "tp",
        "tinh",
        "t",
    }
    return {token for token in token_set(value) if token not in generic}


def origin_charge_status(value: Any) -> Optional[str]:
    text = normalize_for_soft_match(value)
    if not re.search(r"\bthu\s+tien\b", text):
        return None
    if re.search(r"\bkhong\s+thu\s+tien\b", text):
        return "khong_thu_tien"
    if re.search(r"\bco\s+thu\s+tien\b", text):
        return "co_thu_tien"
    return "thu_tien_unspecified"


def mortgage_category(value: Any) -> Optional[str]:
    if no_asset_value(value):
        return "none"
    text = normalize_for_soft_match(value)
    if "xoa" in text and ("the chap" in text or "chap" in text):
        return "xoa_the_chap"
    if "the chap" in text or "chap" in text or "ngan hang" in text:
        return "the_chap"
    return text or None


def similarity_ratio(left: Any, right: Any) -> float:
    left_text = normalize_for_soft_match(left)
    right_text = normalize_for_soft_match(right)
    if not left_text and not right_text:
        return 1.0
    if not left_text or not right_text:
        return 0.0
    return SequenceMatcher(None, left_text, right_text).ratio()


def text_for_error_rate(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, (dict, list)):
        text = json.dumps(value, ensure_ascii=False, sort_keys=True)
    else:
        text = str(value)
    text = repair_mojibake(text)
    text = unicodedata.normalize("NFC", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def edit_distance(left: List[str], right: List[str]) -> int:
    if not left:
        return len(right)
    if not right:
        return len(left)

    previous = list(range(len(right) + 1))
    for i, left_item in enumerate(left, start=1):
        current = [i]
        for j, right_item in enumerate(right, start=1):
            cost = 0 if left_item == right_item else 1
            current.append(
                min(
                    previous[j] + 1,
                    current[j - 1] + 1,
                    previous[j - 1] + cost,
                )
            )
        previous = current
    return previous[-1]


def error_rate_metrics(expected: Any, predicted: Any) -> Dict[str, Any]:
    expected_text = text_for_error_rate(expected)
    predicted_text = text_for_error_rate(predicted)
    expected_chars = list(expected_text)
    predicted_chars = list(predicted_text)
    expected_words = expected_text.split()
    predicted_words = predicted_text.split()

    char_ref_len = len(expected_chars)
    char_edit_distance = edit_distance(expected_chars, predicted_chars) if char_ref_len else 0
    cer = char_edit_distance / char_ref_len if char_ref_len else None
    car = 1 - cer if cer is not None else None

    word_ref_len = len(expected_words)
    word_edit_distance = edit_distance(expected_words, predicted_words) if word_ref_len else 0
    wer = word_edit_distance / word_ref_len if word_ref_len else None

    return {
        "char_ref_len": char_ref_len,
        "char_edit_distance": char_edit_distance,
        "cer": cer,
        "car": car,
        "word_ref_len": word_ref_len,
        "word_edit_distance": word_edit_distance,
        "wer": wer,
    }


def values_match(expected: Any, predicted: Any) -> bool:
    return normalize_scalar(expected) == normalize_scalar(predicted)


def path_get(data: Any, path: str) -> Any:
    cur = data
    for part in path.split("."):
        match = re.fullmatch(r"([^\[]+)(?:\[(\d+)\])?", part)
        if not match:
            return None
        key, index = match.group(1), match.group(2)
        if not isinstance(cur, dict) or key not in cur:
            return None
        cur = cur[key]
        if index is not None:
            if not isinstance(cur, list):
                return None
            idx = int(index)
            if idx >= len(cur):
                return None
            cur = cur[idx]
    return cur


def list_length_at(data: Any, path: str) -> int:
    value = path_get(data, path)
    return len(value) if isinstance(value, list) else 0


def build_redbook_target_paths(expected_payload: Any, predicted_payload: Optional[Any] = None) -> List[str]:
    reference = expected_payload if expected_payload is not None else predicted_payload
    owner_count = list_length_at(reference, "chu_so_huu") or list_length_at(predicted_payload, "chu_so_huu") or 1
    usage_count = (
        list_length_at(reference, "thua_dat.chi_tiet_su_dung")
        or list_length_at(predicted_payload, "thua_dat.chi_tiet_su_dung")
        or 1
    )

    paths = list(REDBOOK_FIXED_TARGET_FIELDS)
    for idx in range(owner_count):
        paths.extend(f"chu_so_huu[{idx}].{field}" for field in REDBOOK_OWNER_TARGET_FIELDS)
    for idx in range(usage_count):
        paths.extend(f"thua_dat.chi_tiet_su_dung[{idx}].{field}" for field in REDBOOK_USAGE_TARGET_FIELDS)
    return paths


def redbook_soft_match(path: str, expected: Any, predicted: Any) -> tuple[bool, str, float]:
    expected_blank = is_blankish_value(expected)
    predicted_blank = is_blankish_value(predicted)
    if expected_blank and predicted_blank:
        return True, "both_blank", 1.0
    if expected_blank != predicted_blank:
        return False, "missing_or_unexpected_value", 0.0
    if values_match(expected, predicted):
        return True, "exact", 1.0

    expected_text = normalize_for_soft_match(expected)
    predicted_text = normalize_for_soft_match(predicted)
    ratio = similarity_ratio(expected, predicted)

    if path.endswith(".cmnd_so") or path.endswith(".cccd_so"):
        if normalized_identifier(expected) == normalized_identifier(predicted):
            return True, "same_strict_identifier", ratio
        return False, "different_identifier_digits", ratio

    if path.endswith(".so_phat_hanh") or path.endswith(".so_vao_so_cap"):
        if normalized_identifier(expected) == normalized_identifier(predicted):
            return True, "same_certificate_identifier", ratio
        return False, "different_certificate_identifier", ratio

    if path.endswith(".ngay_ky_cap") or path.endswith(".ngay_ky"):
        expected_date = canonical_date(expected)
        predicted_date = canonical_date(predicted)
        if expected_date and predicted_date and expected_date == predicted_date:
            return True, "same_date", ratio
        return False, "different_or_invalid_date", ratio

    if path.endswith(".thua_dat_so") or path.endswith(".to_ban_do_so"):
        expected_numbers = numeric_tokens(expected)
        predicted_numbers = numeric_tokens(predicted)
        if expected_numbers and predicted_numbers and expected_numbers[0] == predicted_numbers[0]:
            return True, "same_primary_number", ratio
        return False, "different_primary_number", ratio

    if path.endswith(".ho_ten"):
        expected_name_tokens = name_tokens(expected)
        predicted_name_tokens = name_tokens(predicted)
        if expected_name_tokens and expected_name_tokens == predicted_name_tokens:
            return True, "same_name_tokens", ratio
        if (
            expected_name_tokens
            and predicted_name_tokens
            and expected_name_tokens[0] == predicted_name_tokens[0]
            and expected_name_tokens[-1] == predicted_name_tokens[-1]
            and ratio >= 0.92
        ):
            return True, "high_similarity_same_name_edges", ratio
        return False, "different_name", ratio

    if path.endswith(".dien_tich_phap_ly") or path.endswith(".dien_tich_do_dac_moi") or path.endswith(".dien_tich"):
        expected_area = first_number(expected)
        predicted_area = first_number(predicted)
        if expected_area is not None and predicted_area is not None and abs(expected_area - predicted_area) <= 0.05:
            return True, "same_area_number", ratio
        return False, "different_area_number", ratio

    if path.startswith("nha_o.") and (no_asset_value(expected) or no_asset_value(predicted)):
        if no_asset_value(expected) and no_asset_value(predicted):
            return True, "same_no_asset_marker", ratio
        return False, "missing_or_unexpected_asset_value", ratio

    if path.endswith(".hinh_thuc_su_dung"):
        expected_tokens = token_set(expected)
        predicted_tokens = token_set(predicted)
        if "rieng" in expected_tokens and "rieng" not in predicted_tokens:
            return False, "missing_rieng", ratio
        if "chung" in expected_tokens and "chung" not in predicted_tokens:
            return False, "missing_chung", ratio
        if {"rieng", "chung"} & expected_tokens:
            return True, "same_usage_form_keywords", ratio

    if path.endswith(".muc_dich"):
        expected_codes = land_purpose_codes(expected)
        predicted_codes = land_purpose_codes(predicted)
        if expected_codes and predicted_codes:
            if expected_codes == predicted_codes:
                return True, "same_land_purpose_code", ratio
            return False, "different_land_purpose_code", ratio
        expected_tokens = token_set(expected) - {"tai"}
        predicted_tokens = token_set(predicted) - {"tai"}
        overlap = expected_tokens & predicted_tokens
        if len(overlap) >= min(3, len(expected_tokens)) or ratio >= 0.78:
            return True, "same_land_purpose", ratio

    if path.endswith(".thoi_han"):
        expected_date = canonical_date(expected)
        predicted_date = canonical_date(predicted)
        if expected_date or predicted_date:
            if expected_date and predicted_date and expected_date == predicted_date:
                return True, "same_term_date", ratio
            return False, "different_term_date", ratio
        if long_term_value(expected) and long_term_value(predicted):
            return True, "same_long_term", ratio

    if "dia_chi" in path:
        expected_core = address_tokens(expected)
        predicted_core = address_tokens(predicted)
        overlap = expected_core & predicted_core
        if ratio >= 0.78 or (expected_core and len(overlap) / len(expected_core) >= 0.7 and len(overlap) >= 2):
            return True, "fuzzy_address", ratio

    if path.endswith(".nguon_goc"):
        expected_charge = origin_charge_status(expected)
        predicted_charge = origin_charge_status(predicted)
        if expected_charge and predicted_charge and expected_charge != predicted_charge:
            return False, "different_origin_charge_status", ratio
        expected_numbers = set(numeric_tokens(expected))
        predicted_numbers = set(numeric_tokens(predicted))
        expected_tokens = token_set(expected)
        predicted_tokens = token_set(predicted)
        required = {"qsd", "dat", "giao", "thu", "tien"}
        number_ok = expected_numbers.issubset(predicted_numbers) if expected_numbers else True
        keyword_ok = len((expected_tokens & predicted_tokens) & required) >= 4
        if (number_ok and keyword_ok) or ratio >= 0.68:
            return True, "same_origin_key_tokens", ratio

    if path.endswith(".mortgage_status"):
        if mortgage_category(expected) == mortgage_category(predicted):
            return True, "same_mortgage_status", ratio
        return False, "different_mortgage_status", ratio

    if expected_text and predicted_text and (expected_text in predicted_text or predicted_text in expected_text):
        return True, "contained_text", ratio
    if ratio >= 0.88:
        return True, "high_similarity", ratio
    return False, "different", ratio


def filter_non_empty(flattened: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in flattened.items() if not is_empty_value(v)}


def build_field_rows(
    predicted_fields: Dict[str, Any],
    expected_fields: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    expected_fields = expected_fields or {}
    all_paths = sorted(set(predicted_fields.keys()) | set(expected_fields.keys()))
    rows: List[Dict[str, Any]] = []

    for path in all_paths:
        predicted = predicted_fields.get(path)
        expected = expected_fields.get(path)
        predicted_empty = is_empty_value(predicted)
        expected_empty = is_empty_value(expected)

        if expected_fields:
            if not expected_empty and not predicted_empty:
                status = "correct" if values_match(expected, predicted) else "incorrect"
            elif not expected_empty and predicted_empty:
                status = "missing"
            elif expected_empty and not predicted_empty:
                status = "unexpected"
            else:
                status = "empty"
        else:
            status = "filled" if not predicted_empty else "empty"

        rate_metrics = error_rate_metrics(expected, predicted)
        rows.append(
            {
                "path": path,
                "predicted": predicted,
                "expected": expected,
                "predicted_empty": predicted_empty,
                "expected_empty": expected_empty,
                "status": status,
                **rate_metrics,
            }
        )

    return rows


def build_redbook_target_rows(predicted_payload: Any, expected_payload: Any) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for path in build_redbook_target_paths(expected_payload, predicted_payload):
        expected = path_get(expected_payload, path)
        predicted = path_get(predicted_payload, path)
        predicted_empty = is_blankish_value(predicted)
        expected_empty = is_blankish_value(expected)
        matched, match_reason, score = redbook_soft_match(path, expected, predicted)

        if expected_empty and predicted_empty:
            status = "empty"
        elif matched:
            status = "correct"
        elif expected_empty and not predicted_empty:
            status = "unexpected"
        elif not expected_empty and predicted_empty:
            status = "missing"
        else:
            status = "incorrect"

        rate_metrics = error_rate_metrics(expected, predicted)
        rows.append(
            {
                "path": path,
                "predicted": predicted,
                "expected": expected,
                "predicted_empty": predicted_empty,
                "expected_empty": expected_empty,
                "status": status,
                "match_reason": match_reason,
                "similarity": round(score, 4),
                "profile": REDBOOK_TARGET_PROFILE,
                **rate_metrics,
            }
        )
    return rows


def summarize_comparison(
    predicted_fields: Dict[str, Any],
    expected_fields: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    expected_fields = expected_fields or {}
    predicted_non_empty = filter_non_empty(predicted_fields)
    expected_non_empty = filter_non_empty(expected_fields)

    expected_paths = set(expected_non_empty.keys())
    predicted_paths = set(predicted_non_empty.keys())
    common_paths = expected_paths & predicted_paths

    correct_paths: List[str] = []
    incorrect_paths: List[str] = []
    for path in sorted(common_paths):
        if values_match(expected_non_empty[path], predicted_non_empty[path]):
            correct_paths.append(path)
        else:
            incorrect_paths.append(path)

    if expected_fields:
        tp = len(correct_paths)
        fp = len(predicted_paths - expected_paths) + len(incorrect_paths)
        fn = len(expected_paths - predicted_paths) + len(incorrect_paths)
        precision = tp / (tp + fp) if (tp + fp) else 0.0
        recall = tp / (tp + fn) if (tp + fn) else 0.0
        f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    else:
        tp = len(predicted_non_empty)
        fp = 0
        fn = 0
        precision = 1.0 if tp else 0.0
        recall = 1.0 if tp else 0.0
        f1 = 1.0 if tp else 0.0

    metric_rows = [
        error_rate_metrics(expected_fields.get(path), predicted_fields.get(path))
        for path in sorted(expected_non_empty.keys())
    ]
    char_ref_len = sum(int(row.get("char_ref_len") or 0) for row in metric_rows)
    char_edit_distance = sum(int(row.get("char_edit_distance") or 0) for row in metric_rows)
    word_ref_len = sum(int(row.get("word_ref_len") or 0) for row in metric_rows)
    word_edit_distance = sum(int(row.get("word_edit_distance") or 0) for row in metric_rows)
    cer = char_edit_distance / char_ref_len if char_ref_len else None
    car = 1 - cer if cer is not None else None
    wer = word_edit_distance / word_ref_len if word_ref_len else None

    return {
        "predicted_total_leaf_fields": len(predicted_fields),
        "predicted_non_empty_fields": len(predicted_non_empty),
        "expected_total_leaf_fields": len(expected_fields),
        "expected_non_empty_fields": len(expected_non_empty),
        "matched_paths": len(common_paths),
        "correct_fields": tp if expected_fields else len(predicted_non_empty),
        "incorrect_shared_fields": len(incorrect_paths),
        "unexpected_fields": len(predicted_paths - expected_paths) if expected_fields else 0,
        "missing_fields": len(expected_paths - predicted_paths) if expected_fields else 0,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "cer": cer,
        "car": car,
        "wer": wer,
        "char_ref_len": char_ref_len,
        "char_edit_distance": char_edit_distance,
        "word_ref_len": word_ref_len,
        "word_edit_distance": word_edit_distance,
        "correct_paths": correct_paths,
        "incorrect_paths": incorrect_paths,
        "missing_paths": sorted(expected_paths - predicted_paths),
        "unexpected_paths": sorted(predicted_paths - expected_paths),
    }


def summarize_redbook_target_rows(rows: List[Dict[str, Any]], predicted_fields: Dict[str, Any], expected_fields: Dict[str, Any]) -> Dict[str, Any]:
    target_paths = [str(row["path"]) for row in rows]
    correct_paths = [str(row["path"]) for row in rows if row.get("status") == "correct"]
    incorrect_paths = [str(row["path"]) for row in rows if row.get("status") == "incorrect"]
    missing_paths = [str(row["path"]) for row in rows if row.get("status") == "missing"]
    unexpected_paths = [str(row["path"]) for row in rows if row.get("status") == "unexpected"]

    total = len(rows)
    correct = len(correct_paths)
    predicted_filled = sum(1 for row in rows if not row.get("predicted_empty"))
    expected_filled = sum(1 for row in rows if not row.get("expected_empty"))
    incorrect = len(incorrect_paths)
    missing = len(missing_paths)
    unexpected = len(unexpected_paths)
    fp = incorrect + unexpected
    fn = incorrect + missing
    precision = correct / (correct + fp) if (correct + fp) else 0.0
    recall = correct / (correct + fn) if (correct + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    char_ref_len = sum(int(row.get("char_ref_len") or 0) for row in rows)
    char_edit_distance = sum(int(row.get("char_edit_distance") or 0) for row in rows)
    word_ref_len = sum(int(row.get("word_ref_len") or 0) for row in rows)
    word_edit_distance = sum(int(row.get("word_edit_distance") or 0) for row in rows)
    cer = char_edit_distance / char_ref_len if char_ref_len else None
    car = 1 - cer if cer is not None else None
    wer = word_edit_distance / word_ref_len if word_ref_len else None

    return {
        "profile": REDBOOK_TARGET_PROFILE,
        "target_fields": total,
        "target_paths": target_paths,
        "predicted_total_leaf_fields": len(predicted_fields),
        "predicted_non_empty_fields": predicted_filled,
        "expected_total_leaf_fields": len(expected_fields),
        "expected_non_empty_fields": expected_filled,
        "expected_non_empty_target_fields": expected_filled,
        "matched_paths": correct,
        "correct_fields": correct,
        "incorrect_shared_fields": incorrect,
        "unexpected_fields": unexpected,
        "missing_fields": missing,
        "coverage": predicted_filled / total if total else 0.0,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "cer": cer,
        "car": car,
        "wer": wer,
        "char_ref_len": char_ref_len,
        "char_edit_distance": char_edit_distance,
        "word_ref_len": word_ref_len,
        "word_edit_distance": word_edit_distance,
        "correct_paths": correct_paths,
        "incorrect_paths": incorrect_paths,
        "missing_paths": missing_paths,
        "unexpected_paths": unexpected_paths,
    }


def evaluate_field_mapping(
    predicted: Any,
    expected: Optional[Any] = None,
    root_key: Optional[str] = None,
    profile: str = REDBOOK_TARGET_PROFILE,
) -> Dict[str, Any]:
    predicted_payload = unwrap_evaluation_payload(extract_root_key(predicted, root_key))
    expected_payload = unwrap_evaluation_payload(extract_root_key(expected, root_key)) if expected is not None else None

    predicted_fields = flatten_json(predicted_payload)
    expected_fields = flatten_json(expected_payload) if expected_payload is not None else {}

    if expected_payload is not None and profile == REDBOOK_TARGET_PROFILE:
        rows = build_redbook_target_rows(predicted_payload, expected_payload)
        return {
            "summary": summarize_redbook_target_rows(rows, predicted_fields, expected_fields),
            "fields": rows,
            "predicted_flat": predicted_fields,
            "expected_flat": expected_fields,
        }

    return {
        "summary": summarize_comparison(predicted_fields, expected_fields if expected is not None else None),
        "fields": build_field_rows(predicted_fields, expected_fields if expected is not None else None),
        "predicted_flat": predicted_fields,
        "expected_flat": expected_fields,
    }


def summarize_batch_evaluations(evaluations: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    items = list(evaluations)
    field_stats: Dict[str, Dict[str, int]] = defaultdict(
        lambda: {"correct": 0, "incorrect": 0, "missing": 0, "unexpected": 0, "empty": 0, "filled": 0, "total": 0}
    )
    redbook_target_mode = bool(items) and all(
        item.get("summary", {}).get("profile") == REDBOOK_TARGET_PROFILE for item in items
    )

    total_tp = 0
    total_fp = 0
    total_fn = 0
    total_target_fields = 0
    total_incorrect = 0
    total_missing = 0
    total_unexpected = 0
    total_expected_non_empty = 0
    total_predicted_non_empty = 0
    total_char_ref_len = 0
    total_char_edit_distance = 0
    total_word_ref_len = 0
    total_word_edit_distance = 0

    for item in items:
        summary = item.get("summary", {})
        correct = int(summary.get("correct_fields", 0))
        incorrect = int(summary.get("incorrect_shared_fields", 0))
        unexpected = int(summary.get("unexpected_fields", 0))
        missing = int(summary.get("missing_fields", 0))

        total_tp += correct
        total_fp += unexpected + incorrect
        total_fn += missing + incorrect
        total_incorrect += incorrect
        total_missing += missing
        total_unexpected += unexpected
        total_expected_non_empty += int(summary.get("expected_non_empty_fields", 0))
        total_predicted_non_empty += int(summary.get("predicted_non_empty_fields", 0))
        total_target_fields += int(summary.get("target_fields") or summary.get("expected_non_empty_fields", 0))
        total_char_ref_len += int(summary.get("char_ref_len") or 0)
        total_char_edit_distance += int(summary.get("char_edit_distance") or 0)
        total_word_ref_len += int(summary.get("word_ref_len") or 0)
        total_word_edit_distance += int(summary.get("word_edit_distance") or 0)

        for row in item.get("fields", []):
            path = row.get("path")
            status = row.get("status")
            if not path or not status:
                continue
            stats = field_stats[str(path)]
            stats["total"] += 1
            if status in stats:
                stats[status] += 1
            stats["char_ref_len"] = stats.get("char_ref_len", 0) + int(row.get("char_ref_len") or 0)
            stats["char_edit_distance"] = stats.get("char_edit_distance", 0) + int(row.get("char_edit_distance") or 0)
            stats["word_ref_len"] = stats.get("word_ref_len", 0) + int(row.get("word_ref_len") or 0)
            stats["word_edit_distance"] = stats.get("word_edit_distance", 0) + int(row.get("word_edit_distance") or 0)

    if redbook_target_mode:
        precision = total_tp / (total_tp + total_fp) if (total_tp + total_fp) else 0.0
        recall = total_tp / (total_tp + total_fn) if (total_tp + total_fn) else 0.0
        f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    else:
        precision = total_tp / (total_tp + total_fp) if (total_tp + total_fp) else 0.0
        recall = total_tp / (total_tp + total_fn) if (total_tp + total_fn) else 0.0
        f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0

    per_field = []
    for path, stats in sorted(field_stats.items()):
        expected_count = stats["correct"] + stats["incorrect"] + stats["missing"]
        accuracy = stats["correct"] / expected_count if expected_count else None
        field_cer = stats.get("char_edit_distance", 0) / stats.get("char_ref_len", 0) if stats.get("char_ref_len", 0) else None
        field_car = 1 - field_cer if field_cer is not None else None
        field_wer = stats.get("word_edit_distance", 0) / stats.get("word_ref_len", 0) if stats.get("word_ref_len", 0) else None
        per_field.append({"path": path, **stats, "accuracy": accuracy, "cer": field_cer, "car": field_car, "wer": field_wer})

    cer = total_char_edit_distance / total_char_ref_len if total_char_ref_len else None
    car = 1 - cer if cer is not None else None
    wer = total_word_edit_distance / total_word_ref_len if total_word_ref_len else None

    return {
        "sample_count": len(items),
        "profile": REDBOOK_TARGET_PROFILE if redbook_target_mode else ALL_FIELDS_PROFILE,
        "target_fields": total_target_fields if redbook_target_mode else None,
        "expected_non_empty_fields": total_expected_non_empty,
        "predicted_non_empty_fields": total_predicted_non_empty,
        "correct_fields": total_tp,
        "incorrect_shared_fields": total_incorrect,
        "missing_fields": total_missing,
        "unexpected_fields": total_unexpected,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "cer": cer,
        "car": car,
        "wer": wer,
        "char_ref_len": total_char_ref_len,
        "char_edit_distance": total_char_edit_distance,
        "word_ref_len": total_word_ref_len,
        "word_edit_distance": total_word_edit_distance,
        "per_field": per_field,
    }
