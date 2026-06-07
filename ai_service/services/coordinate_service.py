import math
import re
import logging
import httpx
from typing import Any, Dict, List, Optional
from ai_service.core.config import settings

logger = logging.getLogger(__name__)

def _safe_float(text: str) -> Optional[float]:
    """Parse Vietnamese/English number formats for coordinates."""
    if not text:
        return None
    
    # Pre-clean
    val = text.strip().replace(" ", "").replace("..", ".")
    
    # For coordinates, "3.10" or "3,10" is almost always 3 meters 10 cm.
    # If there's only one dot or comma, and it looks like a decimal separator, use it.
    if ("." in val and val.count(".") == 1 and "," not in val) or \
       ("," in val and val.count(",") == 1 and "." not in val):
        cleaned = val.replace(",", ".")
    else:
        # Default behavior: remove dots (thousands) and replace commas (decimals)
        cleaned = val.replace(".", "").replace(",", ".")
    
    cleaned = re.sub(r"[^\d.]", "", cleaned)
    try:
        return float(cleaned)
    except ValueError:
        return None

def _dist(p1: Dict, p2: Dict) -> float:
    """Calculate Euclidean distance between two points."""
    try:
        # Support both string and float types
        p1x, p1y = float(p1["x"]), float(p1["y"])
        p2x, p2y = float(p2["x"]), float(p2["y"])
        return math.sqrt((p2x - p1x) ** 2 + (p2y - p1y) ** 2)
    except:
        # Avoid crashing during validation if inputs are invalid
        return 999_999.9

def _normalize_coord_token(token: str) -> Optional[float]:
    """Normalize noisy VN-2000 coordinate tokens from OCR/VLM output."""
    if not token:
        return None

    raw = re.sub(r"[^\d.,]", "", str(token))
    if not raw:
        return None

    # OCR often prepends the point index to X: "12,359,618.68" -> "2,359,618.68".
    if re.match(r"^1[,.]2[,.]\d{3}[,.]\d{3}", raw):
        raw = raw[2:]
    elif re.match(r"^1[,.]23\d{2}[,.]\d{3}", raw):
        raw = raw[1:]
    elif re.match(r"^12[,.]3\d{2}[,.]\d{3}", raw):
        raw = raw[1:]

    # Fix compact OCR: "12359,626.22" -> "2359626.22".
    digits = re.sub(r"\D", "", raw)
    if len(digits) >= 8 and raw.startswith("1") and digits[1] == "2":
        digits = digits[1:]

    value = _safe_float(raw)
    if value is not None and 1_000_000 <= value <= 2_600_000:
        return value
    if value is not None and 400_000 <= value <= 950_000:
        return value

    # Rebuild from digits when separators are badly merged.
    if len(digits) >= 8:
        for int_len in (7, 6):
            if len(digits) > int_len:
                candidate = float(f"{digits[:int_len]}.{digits[int_len:int_len + 2]}")
                if 1_000_000 <= candidate <= 2_600_000 or 400_000 <= candidate <= 950_000:
                    return candidate

    return value

def extract_coordinates(text: str) -> List[Dict[str, Any]]:
    """
    Extract coordinate rows from OCR text using a robust 'scavenger' approach.
    """
    clean_text = text.replace(",", ".").replace("'", ".").replace(":", " ")
    coords = []
    
    # Pass 1: Strict Line-by-Line
    for line in clean_text.split("\n"):
        m = re.search(
            r'(?:^|[|\s])\s*([A-Za-z]?\d{1,3})\s*[|:\s]+\s*'
            r'([1-2]\d{6}(?:\.\d+)?)\s*[|:\s]+\s*'
            r'([4-9]\d{5}(?:\.\d+)?)'
            r'(?:\s*[|:\s]+\s*([\d.]+))?',
            line
        )
        if m:
            coords.append({"diem": m.group(1), "x": m.group(2), "y": m.group(3), "canh": m.group(4)})

    # Pass 1b: Coordinate-table OCR often drops the point-id column but keeps
    # one X/Y pair per line. Preserve row order as the point label.
    xy_only = []
    for line in clean_text.split("\n"):
        if len(re.findall(r"[1-2]\d{6}(?:\.\d+)?|[4-9]\d{5}(?:\.\d+)?", line)) < 2:
            continue
        m = re.search(
            r'([1-2]\d{6}(?:\.\d+)?)\s+([4-9]\d{5}(?:\.\d+)?)',
            line,
        )
        if m:
            xy_only.append({
                "diem": str(len(xy_only) + 1),
                "x": m.group(1),
                "y": m.group(2),
                "canh": None,
            })
    if len(xy_only) > len(coords):
        coords = xy_only

    # Pass 2: Scavenger Pass (if Line-by-Line failed)
    if len(coords) < 3:
        all_numbers = re.findall(r"[\d\.]+", clean_text)
        candidates = []
        for val in all_numbers:
            f_val = _safe_float(val)
            if f_val: candidates.append({"val": f_val, "str": val})

        scavenged = []
        i = 0
        point_counter = 1
        while i < len(candidates) - 1:
            c1, c2 = candidates[i], candidates[i+1]
            x, y = None, None
            if (1_000_000 <= c1["val"] <= 2_600_000) and (400_000 <= c2["val"] <= 950_000):
                x, y, i = c1, c2, i + 2
            elif (400_000 <= c1["val"] <= 950_000) and (1_000_000 <= c2["val"] <= 2_600_000):
                x, y, i = c2, c1, i + 2
            else:
                i += 1
                continue
            if x and y:
                scavenged.append({"diem": str(point_counter), "x": str(x["val"]), "y": str(y["val"]), "canh": None})
                point_counter += 1
        if len(scavenged) > len(coords):
            coords = scavenged

    # Pass 3: VN-2000 noisy-token pass for cropped coordinate tables.
    number_tokens = re.findall(r"\d[\d.,]*(?:[a-zA-Z]*)", text)
    values = []
    for token in number_tokens:
        value = _normalize_coord_token(token)
        if value is None:
            continue
        if 1_000_000 <= value <= 2_600_000 or 400_000 <= value <= 950_000:
            values.append(value)

    xs = [v for v in values if 1_000_000 <= v <= 2_600_000]
    ys = [v for v in values if 400_000 <= v <= 950_000]
    paired = []
    used_y = 0
    for x in xs:
        if used_y >= len(ys):
            break
        y = ys[used_y]
        used_y += 1
        paired.append({
            "diem": str(len(paired) + 1),
            "x": str(x),
            "y": str(y),
            "canh": None,
        })

    if len(coords) < 7 and len(paired) > len(coords):
        coords = paired

    try:
        ys_for_repair = [float(c["y"]) for c in coords if "y" in c]
        if len(ys_for_repair) >= 3:
            median_y = sorted(ys_for_repair)[len(ys_for_repair) // 2]
            median_prefix = str(int(round(median_y)))[:2]
            for c in coords:
                y_val = float(c.get("y", 0))
                if abs(y_val - median_y) <= 5000:
                    continue
                y_str = re.sub(r"\D", "", str(c.get("y", "")))
                if len(y_str) >= 6:
                    repaired = float(median_prefix + y_str[2:])
                    if abs(repaired - median_y) <= 5000:
                        c["y"] = str(repaired)
    except Exception:
        pass

    seen = set()
    unique = []
    for c in coords:
        try:
            sig = f"{round(float(c['x']), 1)}-{round(float(c['y']), 1)}"
            if sig not in seen:
                unique.append(c); seen.add(sig)
        except: unique.append(c)
    return unique[:40]

def validate_coordinates(coords: List[Dict[str, Any]], tolerance: float = 0.3) -> Dict[str, Any]:
    """
    Perform validation and automatic error correction.
    Now includes 'segments' for x1, y1 -> x2, y2 edge-based representation.
    """
    if not coords or len(coords) < 1:
        return {"coords": coords, "valid": False, "report": "No points found", "segments": []}

    refined: List[Dict[str, Any]] = []
    for c in coords:
        rc = c.copy()
        try:
            rc["x"] = float(c["x"])
            rc["y"] = float(c["y"])
        except (ValueError, KeyError):
            continue
        raw_canh = c.get("canh")
        rc["canh"] = _safe_float(str(raw_canh)) if raw_canh is not None else None
        refined.append(rc)

    if not refined or len(refined) < 3:
        return {"coords": refined, "valid": False, "report": "Insufficient points (min 3)", "segments": []}

    issues: List[str] = []
    total_error = 0.0
    n = len(refined)

    # 1. Error Correction Logic (Reed-Solomon style)
    for i in range(n):
        curr = refined[i]
        nxt = refined[(i + 1) % n]
        
        reported_nxt = curr.get("canh")
        if reported_nxt is None: continue
            
        calc_dist_nxt = _dist(curr, nxt)
        
        # Heuristic: Correct misread side length (missing decimal point like 310 for 3.10)
        # If the gap between calculated and reported is huge, try dividing by 10/100.
        if reported_nxt > 20 and abs(calc_dist_nxt - reported_nxt) > 2.0:
            for divisor in [10.0, 100.0]:
                if abs(calc_dist_nxt - reported_nxt / divisor) < tolerance * 2:
                    logger.info(f"[Coord Repair] Side length {curr['diem']}: {reported_nxt} -> {reported_nxt/divisor}")
                    reported_nxt /= divisor
                    curr["canh"] = reported_nxt
                    break

        # Check for OCR 5/6 swap in Y-coordinate (Crucial for VLM/OCR noise)
        y_str = str(curr["y"])
        # If Y starts with 5 but calculated distance to next point is massive (~100km), try fixing to 6.
        if y_str.startswith("5") and abs(calc_dist_nxt - reported_nxt) > 50_000:
            y_fixed = float("6" + y_str[1:])
            temp_curr = {**curr, "y": y_fixed}
            
            err_before = abs(calc_dist_nxt - reported_nxt)
            err_after = abs(_dist(temp_curr, nxt) - reported_nxt)
            
            if err_after < tolerance * 20: # Allow larger margin during initial repair
                logger.info(f"[Coord Repair] Point {curr['diem']}: Fixed Y {curr['y']} -> {y_fixed} (huge gap fix)")
                curr["y"] = y_fixed
                curr["y_fixed"] = True
                # Refresh calc_dist after repair
                calc_dist_nxt = _dist(curr, nxt)

    # 2. Generate Segments (requested by user: x1, y1 -> x2, y2)
    segments = []
    for i in range(n):
        curr = refined[i]
        nxt = refined[(i + 1) % n]
        calc_d = _dist(curr, nxt)
        reported_d = curr.get("canh")
        
        segments.append({
            "from": curr["diem"],
            "to": nxt["diem"],
            "x1": round(curr["x"], 3),
            "y1": round(curr["y"], 3),
            "x2": round(nxt["x"], 3),
            "y2": round(nxt["y"], 3),
            "canh_ocr": reported_d,
            "canh_calc": round(calc_d, 2),
            "error": round(abs(calc_d - reported_d), 3) if reported_d is not None else 0
        })
        
        if reported_d is not None:
            diff = abs(calc_d - reported_d)
            if diff > tolerance:
                issues.append(f"Segment P{curr['diem']}-P{nxt['diem']} mismatch: {diff:.3f}m")
            total_error += diff

    # Polygon closure check
    p_first, p_last = refined[0], refined[-1]
    is_closed_geom = _dist(p_first, p_last) < tolerance or abs(p_first["x"] - p_last["x"]) < 0.1
    
    is_valid = total_error < (tolerance * n) and len(issues) == 0

    return {
        "coords": refined,
        "segments": segments,
        "valid": is_valid,
        "is_closed": is_closed_geom,
        "total_error": round(total_error, 3),
        "issues": issues,
        "confidence": 0.98 if is_valid else max(0.4, 0.9 - len(issues) * 0.1),
    }

async def convert_vn2000_to_wgs84(x: float, y: float, province: Optional[str] = None) -> Optional[Dict[str, float]]:
    """
    Call the external API to convert VN-2000 (X, Y) coordinates to WGS-84 (Lat, Lng).
    Endpoint: /api/convert
    """
    if not x or not y:
        return None

    configured_url = (settings.ADDRESS_API_URL or "").strip()
    api_key = (settings.ADDRESS_API_KEY or "").strip() or None
    if configured_url and not configured_url.lower().startswith(("http://", "https://")):
        if not api_key:
            api_key = configured_url
        configured_url = "https://vn-ward-migration.vercel.app/api"

    api_url = f"{(configured_url or 'https://vn-ward-migration.vercel.app/api').rstrip('/')}/convert"

    api_x, api_y = float(x), float(y)
    # Land-cert tables commonly print X as Northing (~2.3M) and Y as Easting
    # (~400-900K), while the API expects x=Easting and y=Northing.
    if api_x > 1_000_000 and 400_000 <= api_y <= 950_000:
        api_x, api_y = api_y, api_x

    def _find_lat_lng(payload: Any) -> Optional[Dict[str, float]]:
        if not isinstance(payload, dict):
            return None
        lat = payload.get("lat")
        lng = payload.get("lng")
        if lat is None:
            lat = payload.get("latitude", payload.get("y_wgs84"))
        if lng is None:
            lng = payload.get("lng", payload.get("lon", payload.get("longitude", payload.get("x_wgs84"))))
        if lat is not None and lng is not None:
            return {"lat": float(lat), "lng": float(lng)}
        for value in payload.values():
            nested = _find_lat_lng(value)
            if nested:
                return nested
        return None
    
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            params = {
                "x": api_x,
                "y": api_y
            }
            if province:
                params["province"] = province
            
            headers = {"x-api-key": api_key} if api_key else {}
            
            logger.info(f"[Coord API] Converting VN2000 table X={x}, Y={y} as api x={api_x}, y={api_y} for province={province or 'Default'}")
            response = await client.get(api_url, params=params, headers=headers)
            
            if response.status_code == 200:
                data = response.json()
                result = _find_lat_lng(data)
                if result:
                    return result
                logger.error(f"[Coord API] Missing lat/lng in response: {data}")
            else:
                logger.error(f"[Coord API] Failed: {response.status_code} - {response.text}")
                
    except Exception as e:
        logger.error(f"[Coord API] Exception: {e}")
        
    return None
