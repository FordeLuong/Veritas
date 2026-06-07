from __future__ import annotations

import logging
from typing import Optional, List, Dict

import cv2
import numpy as np

logger = logging.getLogger(__name__)

# ─────────────────────────────────────────────────────────────────────────────
# Low-level helpers (Giữ nguyên độ trâu bò của Adaptive Threshold)
# ─────────────────────────────────────────────────────────────────────────────

def _to_gray(image: np.ndarray) -> np.ndarray:
    if len(image.shape) == 2:
        return image
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

def _binary(gray: np.ndarray) -> np.ndarray:
    """Adaptive threshold — xử lý tốt ảnh scan bị chói sáng hoặc tối góc."""
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    binary  = cv2.adaptiveThreshold(
        blurred, 255,
        cv2.ADAPTIVE_THRESH_MEAN_C,
        cv2.THRESH_BINARY_INV,
        blockSize=15, C=3,
    )
    return binary

def _extract_lines(
    binary: np.ndarray,
    direction: str,          # "h" or "v"
    min_fraction: float,     # minimum line length as fraction of image dimension
) -> np.ndarray:
    """Trích xuất đường thẳng bằng Morphology."""
    h, w = binary.shape
    if direction == "h":
        length = max(30, int(w * min_fraction))
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (length, 1))
    else:
        length = max(30, int(h * min_fraction))
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, length))

    eroded   = cv2.erode(binary, kernel)
    dilated  = cv2.dilate(eroded, kernel)
    return dilated

def _merge_close_lines(positions: list[int], gap: int = 15) -> list[int]:
    """Gộp các đường thẳng quá sát nhau (nét mực đậm/nhiễu)."""
    if not positions:
        return []
    positions = sorted(positions)
    merged    = [positions[0]]
    for p in positions[1:]:
        if p - merged[-1] <= gap:
            merged[-1] = (merged[-1] + p) // 2
        else:
            merged.append(p)
    return merged

def _iou(a: tuple, b: tuple) -> float:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw = max(0, ix2 - ix1)
    ih = max(0, iy2 - iy1)
    inter = iw * ih
    union = (ax2-ax1)*(ay2-ay1) + (bx2-bx1)*(by2-by1) - inter
    return inter / union if union > 0 else 0.0

# ─────────────────────────────────────────────────────────────────────────────
# Core: Cỗ máy quét tất cả các loại bảng
# ─────────────────────────────────────────────────────────────────────────────

def detect_table_regions(
    image: np.ndarray,
    *,
    h_min_fraction: float = 0.10,  # Hạ ngưỡng để bắt nét kẻ ngắn của bảng tọa độ
    v_min_fraction: float = 0.04,
    min_rows:       int   = 2,
    min_cols:       int   = 1,
    padding:        int   = 6,
) -> list[dict]:
    h, w = image.shape[:2]
    gray   = _to_gray(image)
    binary = _binary(gray)

    h_mask = _extract_lines(binary, "h", h_min_fraction)
    v_mask = _extract_lines(binary, "v", v_min_fraction)

    grid_mask = cv2.bitwise_or(h_mask, v_mask)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
    dilated = cv2.dilate(grid_mask, kernel, iterations=1) # Nối các nét đứt
    
    contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    
    tables = []
    for cnt in contours:
        x, y, cw, ch = cv2.boundingRect(cnt)
        
        # Bỏ qua viền toàn trang hoặc các block rác quá nhỏ
        if cw > w * 0.98 or ch > h * 0.98: continue
        if cw < w * 0.05 or ch < 30: continue
            
        roi_h = h_mask[y:y+ch, x:x+cw]
        roi_v = v_mask[y:y+ch, x:x+cw]
        
        h_proj = np.sum(roi_h, axis=1).astype(np.float32)
        local_h_ys = [y + ry for ry in range(ch) if h_proj[ry] >= cw * 0.2]
        local_h_ys = _merge_close_lines(local_h_ys, gap=15)
        
        v_proj = np.sum(roi_v, axis=0).astype(np.float32)
        local_v_xs = [x + rx for rx in range(cw) if v_proj[rx] >= ch * 0.2]
        local_v_xs = _merge_close_lines(local_v_xs, gap=15)
        
        if len(local_h_ys) >= min_rows + 1 and len(local_v_xs) >= min_cols + 1:
            tables.append({
                "x1": max(0, x - padding),
                "y1": max(0, y - padding),
                "x2": min(w, x + cw + padding),
                "y2": min(h, y + ch + padding),
                "h_lines": local_h_ys,
                "v_lines": local_v_xs,
                "cols": len(local_v_xs) - 1, # Số lượng cột thực tế
                "rows": len(local_h_ys) - 1, # Số lượng dòng thực tế
                "width_ratio": cw / w,       # Tỷ lệ bề ngang so với trang
            })

    # Lọc trùng lặp
    unique_tables = []
    tables.sort(key=lambda t: (t["x2"]-t["x1"])*(t["y2"]-t["y1"]), reverse=True)
    for t in tables:
        if not any(_iou((t["x1"], t["y1"], t["x2"], t["y2"]), 
                        (ex["x1"], ex["y1"], ex["x2"], ex["y2"])) > 0.5 
                   for ex in unique_tables):
            unique_tables.append(t)

    return sorted(unique_tables, key=lambda t: t["y1"])

# ─────────────────────────────────────────────────────────────────────────────
# Phân loại chuyên sâu (Phân tách COORDS và SECTION_IV)
# ─────────────────────────────────────────────────────────────────────────────

def detect_coordinate_table(image: np.ndarray, *, padding: int = 15) -> Optional[dict]:
    """
    Bắt ĐÚNG bảng 'Bảng Liệt Kê Tọa Độ Góc Ranh'.
    Đặc điểm: Có >= 3 cột (thường là 4), chiều rộng KHÔNG phủ kín trang (< 70%).
    """
    h, w = image.shape[:2]
    tables = detect_table_regions(image, min_rows=3, min_cols=2) # Tối thiểu 3 dòng, 2 cột

    best = None
    for t in tables:
        # 1. Chặn bảng Mục IV: Bảng mục IV thường rộng > 80% trang, bảng Tọa độ hẹp hơn.
        if t["width_ratio"] > 0.75:
            continue
            
        # 2. Chặn nhiễu: Bảng tọa độ phải có ít nhất 4 đường dọc (3 cột). Chuẩn là 5 đường.
        if len(t["v_lines"]) < 4:
            continue

        # Nếu thỏa mãn, ưu tiên bảng nằm nửa dưới trang (y > 0.3*h)
        cy = (t["y1"] + t["y2"]) / 2
        if cy > h * 0.3:
            # --- refinement: Tách Map khỏi Table nếu dính chùm ---
            # Tìm gap lớn nhất giữa các dòng h_lines (thường gap giữa map và table title rất lớn)
            h_lines = sorted(t["h_lines"])
            if len(h_lines) > 5:
                gaps = [h_lines[i+1] - h_lines[i] for i in range(len(h_lines)-1)]
                avg_gap = np.median(gaps)
                
                # Tìm gap lớn bất thường ở nửa trên (thường gap giữa map và table title rất lớn)
                split_idx = -1
                for i in range(len(gaps)-1, -1, -1): 
                     # Nếu gap > avg_gap * 4 và phần còn lại ở dưới vẫn đủ số dòng table (>=3)
                     if gaps[i] > avg_gap * 4 and (len(h_lines) - i - 1) >= 4:
                         split_idx = i
                         break
                
                if split_idx != -1:
                    t["h_lines"] = h_lines[split_idx+1:]
                    t["y1"] = min(t["h_lines"]) # Update y1 immediately after split
                    
            best = t
            break # Lấy thằng thỏa mãn đầu tiên (theo thứ tự từ trên xuống)

    if best:
        # Tighten to the grid boundaries
        grid_y1 = min(best["h_lines"])
        grid_y2 = max(best["h_lines"])
        grid_x1 = min(best["v_lines"])
        grid_x2 = max(best["v_lines"])
        
        # Nới lên trên một chút để ôm trọn dòng title "BẢNG LIỆT KẾ..."
        h_gaps = [
            best["h_lines"][i + 1] - best["h_lines"][i]
            for i in range(len(best["h_lines"]) - 1)
        ]
        median_row_gap = float(np.median(h_gaps)) if h_gaps else 30.0
        title_expansion = min(int(h * 0.04), max(25, int(median_row_gap * 1.5)))
        best["y1"] = max(0, grid_y1 - title_expansion)
        best["y2"] = min(h, grid_y2 + padding)
        best["x1"] = max(0, grid_x1 - padding)
        best["x2"] = min(w, grid_x2 + padding)
        
        logger.info(f"[TableDetect] Found COORDS_TABLE: {best['cols']} cols, width {best['width_ratio']:.0%}")
        return best
    
    return None

def detect_section_iv_table(image: np.ndarray) -> Optional[dict]:
    """
    Bắt cái bảng 'IV. Những thay đổi sau khi cấp giấy chứng nhận' ở đáy trang.
    Đặc điểm: Chiều rộng phủ gần kín trang (> 80%), ít cột (thường là 2).
    """
    h, w = image.shape[:2]
    tables = detect_table_regions(image, min_rows=1, min_cols=1)

    for t in tables:
        # Bảng này cực rộng
        if t["width_ratio"] > 0.80:
            # Và thường nằm tuốt ở đáy (y > 0.6*h)
            cy = (t["y1"] + t["y2"]) / 2
            if cy > h * 0.5:
                logger.info(f"[TableDetect] Found SECTION_IV Table.")
                return t
    return None

# ─────────────────────────────────────────────────────────────────────────────
# Helper xuất data cho luồng HybridOCREngine
# ─────────────────────────────────────────────────────────────────────────────

def detect_coordinate_table(image: np.ndarray, *, padding: int = 15) -> Optional[dict]:
    """Detect the coordinate table by dense grid structure, not fixed position."""
    h, w = image.shape[:2]
    tables = detect_table_regions(image, min_rows=3, min_cols=2, padding=padding)

    best = None
    best_score = -1.0
    for t in tables:
        width = t["x2"] - t["x1"]
        height = t["y2"] - t["y1"]
        height_ratio = height / max(1, h)

        if t["rows"] < 5 or t["cols"] < 3:
            continue
        if t["width_ratio"] < 0.25 or t["width_ratio"] > 0.98:
            continue
        if height_ratio < 0.025 or height_ratio > 0.45:
            continue

        h_lines = sorted(t["h_lines"])
        if len(h_lines) > 5:
            gaps = [h_lines[i + 1] - h_lines[i] for i in range(len(h_lines) - 1)]
            median_gap = float(np.median(gaps)) if gaps else 0.0
            split_idx = -1
            for i in range(len(gaps) - 1, -1, -1):
                if median_gap > 0 and gaps[i] > median_gap * 4 and (len(h_lines) - i - 1) >= 4:
                    split_idx = i
                    break
            if split_idx != -1:
                t["h_lines"] = h_lines[split_idx + 1:]
                t["y1"] = min(t["h_lines"])

        grid_score = t["rows"] * t["cols"]
        compactness = grid_score / max(1.0, width * height / 10000.0)
        score = grid_score + compactness * 4.0
        if score > best_score:
            best_score = score
            best = t

    if not best:
        return None

    grid_y1 = min(best["h_lines"])
    grid_y2 = max(best["h_lines"])
    grid_x1 = min(best["v_lines"])
    grid_x2 = max(best["v_lines"])

    h_gaps = [
        best["h_lines"][i + 1] - best["h_lines"][i]
        for i in range(len(best["h_lines"]) - 1)
    ]
    median_row_gap = float(np.median(h_gaps)) if h_gaps else 30.0
    title_expansion = min(int(h * 0.04), max(25, int(median_row_gap * 1.5)))

    best["y1"] = max(0, grid_y1 - title_expansion)
    best["y2"] = min(h, grid_y2 + padding)
    best["x1"] = max(0, grid_x1 - padding)
    best["x2"] = min(w, grid_x2 + padding)

    logger.info(
        f"[TableDetect] Found COORD_TABLE: rows={best['rows']} cols={best['cols']} "
        f"width={best['width_ratio']:.0%} score={best_score:.1f}"
    )
    return best

def detect_section_iv_table(image: np.ndarray, *, padding: int = 15) -> Optional[dict]:
    """Detect the Section IV change table near the bottom of a cadastral page."""
    h, w = image.shape[:2]
    tables = detect_table_regions(image, min_rows=1, min_cols=1, padding=padding)

    candidates = []
    for t in tables:
        cy = (t["y1"] + t["y2"]) / 2
        height_ratio = (t["y2"] - t["y1"]) / max(1, h)

        # Section IV is the broad, sparse 2-column change/confirmation table.
        # Coordinate tables are also wide, but much denser, so reject them here.
        if t["width_ratio"] < 0.75:
            continue
        if cy < h * 0.50:
            continue
        if t["cols"] > 4 or t["rows"] > 8:
            continue
        if height_ratio < 0.04 or height_ratio > 0.35:
            continue

        score = cy + (t["width_ratio"] * h * 0.1) - (t["rows"] * t["cols"] * 5)
        candidates.append((score, t))

    if not candidates:
        return None

    _, best = max(candidates, key=lambda item: item[0])
    best["x1"] = max(0, best["x1"] - padding)
    best["y1"] = max(0, best["y1"] - padding)
    best["x2"] = min(w, best["x2"] + padding)
    best["y2"] = min(h, best["y2"] + padding)
    logger.info(
        f"[TableDetect] Found SECTION_IV table: rows={best['rows']} cols={best['cols']} "
        f"width={best['width_ratio']:.0%}"
    )
    return best

def get_coordinate_cluster_from_table(image: np.ndarray, *, padding: int = 20) -> Optional[dict]:
    h, w = image.shape[:2]
    table = detect_coordinate_table(image)
    if not table:
        return None
        
    return {
        "type": "COORD_TABLE",
        "x1": max(0, table["x1"] - padding),
        "y1": max(0, table["y1"] - padding),
        "x2": min(w, table["x2"] + padding),
        "y2": min(h, table["y2"] + padding),
        "indices": [], 
    }
