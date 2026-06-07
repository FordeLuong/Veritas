import cv2
import logging
import math
import numpy as np
from typing import Any, Dict, List, Optional, Tuple

from ai_service.core.config import settings

logger = logging.getLogger(__name__)


# ==============================================================================
# Page-Level Preprocessing
# ==============================================================================


def detect_and_fix_orientation(image: np.ndarray) -> np.ndarray:
    """
    Detect if the image text is rotated 90° or 270° and auto-correct.

    Strategy:
        1. Run a lightweight EasyOCR pass on a downscaled copy (max 800px).
        2. For each detected text box, compute the aspect ratio of the
           bounding rectangle.  If the majority of boxes are taller than
           they are wide, the text is likely rotated 90° or 270°.
        3. Use the dominant text-direction angle (left-to-right vs top-
           to-bottom) to decide which rotation to apply.

    Falls back to the original image on any error.
    """
    try:
        h, w = image.shape[:2]
        # Skip if already clearly portrait and not too extreme
        if 0.6 < (w / h) < 1.7:
            return image

        # Downscale for speed
        scale = min(1.0, 800 / max(h, w))
        small = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)

        import easyocr
        reader = easyocr.Reader(['vi', 'en'], gpu=False, verbose=False)
        results = reader.readtext(small, detail=1)

        if len(results) < 5:
            return image

        # Analyse bounding-box geometry
        vertical_count = 0
        horizontal_count = 0
        for box, text, conf in results:
            xs = [p[0] for p in box]
            ys = [p[1] for p in box]
            bw = max(xs) - min(xs)
            bh = max(ys) - min(ys)
            if bh > bw * 1.5:
                vertical_count += 1
            elif bw > bh * 1.2:
                horizontal_count += 1

        total = vertical_count + horizontal_count
        if total == 0:
            return image

        vert_ratio = vertical_count / total
        if vert_ratio > 0.5:
            # Text is vertical → image needs 90° rotation
            # Determine direction: check if text flows top-right-to-bottom-left
            # (needs 90° CW) or top-left-to-bottom-right (needs 90° CCW)
            avg_x = np.mean([min(p[0] for p in box) for box, _, _ in results])
            mid_x = small.shape[1] / 2
            if avg_x > mid_x:
                rotated = cv2.rotate(image, cv2.ROTATE_90_COUNTERCLOCKWISE)
                logger.info("[Orientation] Rotated 90° CCW (text was vertical-right).")
            else:
                rotated = cv2.rotate(image, cv2.ROTATE_90_CLOCKWISE)
                logger.info("[Orientation] Rotated 90° CW (text was vertical-left).")
            return rotated

        return image
    except Exception as e:
        logger.warning(f"[Orientation] Detection failed, keeping original: {e}")
        return image


def split_side_by_side_pages(image: np.ndarray) -> List[np.ndarray]:
    """
    Detect if the image contains two pages side-by-side and split them.

    Decision:
        - If width > height * 1.3, assume side-by-side.
        - Scan the middle 30% of the image for a vertical whitespace strip.
        - If found, split at that strip.  Otherwise split at exact center.

    Returns:
        List of 1 or 2 page images (left-to-right order).
    """
    if image is None or image.size == 0:
        return [image]

    h, w = image.shape[:2]

    # Not wide enough to be two pages (Raised threshold from 1.05 to 1.25 to prevent false-positives on portrait scans)
    if w < h * 1.25:
        return [image]

    logger.info(f"[PageSplit] Multi-page layout suspected ({w}×{h}, ratio={w/h:.2f}). Finding the gutter.")

    # [COLD ZONE DETECTION] Using Vertical Projection Profile
    # 1. Convert to grayscale and find edges (Sobel is better for density than Canny here)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    sobelx = cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=3)
    sobely = cv2.Sobel(gray, cv2.CV_64F, 0, 1, ksize=3)
    mag = np.sqrt(sobelx**2 + sobely**2)
    mag = cv2.normalize(mag, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)

    # 2. Focus on the middle 40% to find the "spine"
    mid_start = int(w * 0.3)
    mid_end = int(w * 0.7)
    mid_mag = mag[:, mid_start:mid_end]

    # 3. Calculate Vertical Projection (Energy Map)
    # Sum of edge magnitude in each column
    energy_map = np.sum(mid_mag, axis=0)

    # 4. Smooth the energy map to ignore small gaps between letters
    # Kernel size proportional to image width (approx 2% of width)
    kernel_size = max(5, int(w * 0.02) | 1) # Ensure odd
    energy_smoothed = cv2.GaussianBlur(energy_map.reshape(1, -1), (1, kernel_size), 0).flatten()

    # 5. Find the "Coldest" spot (Global Minimum) in the energy map
    # This is the vertical line with the least text/detail activity
    min_idx = np.argmin(energy_smoothed)
    split_x = mid_start + min_idx

    # 6. Quality Check: If the "coldest" spot is still very "hot", 
    # it might not be a split page after all (e.g., long text crossing center of single landscape page)
    avg_energy = np.mean(energy_smoothed)
    if energy_smoothed[min_idx] > avg_energy * 0.8:
        logger.info(f"[PageSplit] No clear gutter found (energy too uniform: min={energy_smoothed[min_idx]:.2f}, avg={avg_energy:.2f}). Keeping as one page.")
        return [image]

    logger.info(f"[PageSplit] Found gutter (Cold Zone) at X={split_x}. Splitting.")

    left_page = image[:, :split_x].copy()
    right_page = image[:, split_x:].copy()

    # Validate: both halves should have some content
    pages = []
    for i, page in enumerate([left_page, right_page]):
        pg_gray = cv2.cvtColor(page, cv2.COLOR_BGR2GRAY)
        if np.std(pg_gray) > 10:  # Has content (not blank)
            pages.append(page)
        else:
            logger.info(f"[PageSplit] Page {i} appears blank, skipping.")

    return pages if pages else [image]


def segment_image_by_whitespace(
    image: np.ndarray,
    threshold: int = 250,
    min_whitespace_height: int = 20,
) -> List[Tuple[np.ndarray, Tuple[int, int, int, int]]]:
    """
    Segments an image into chunks based on horizontal whitespace (empty lines).

    Args:
        image: BGR image.
        threshold: Pixel value threshold to consider "white" (0-255).
        min_whitespace_height: Minimum number of consecutive white rows to trigger a cut.

    Returns:
        List of (chunk_image, (x, y, w, h)).
    """
    if image is None or image.size == 0:
        return []

    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    _, binary = cv2.threshold(gray, threshold, 255, cv2.THRESH_BINARY)
    row_means = np.mean(binary, axis=1)
    is_empty = row_means > (threshold - 5)

    h, w = image.shape[:2]
    content_blocks: List[Tuple[int, int]] = []
    current_start = -1
    whitespace_count = 0

    for y in range(h):
        if not is_empty[y]:
            if current_start == -1:
                current_start = y
            whitespace_count = 0
        else:
            whitespace_count += 1
            if current_start != -1 and whitespace_count >= min_whitespace_height:
                content_blocks.append((current_start, y - whitespace_count + 1))
                current_start = -1

    if current_start != -1:
        content_blocks.append((current_start, h))

    if not content_blocks:
        return [(image, (0, 0, w, h))]

    chunks = []
    for s_y, e_y in content_blocks:
        if e_y - s_y < 5:
            continue
        chunk = image[s_y:e_y, 0:w]
        chunks.append((chunk, (0, s_y, w, e_y - s_y)))

    return chunks


# ==============================================================================
# Smart-Crop Utilities
# ==============================================================================


def cluster_segments(
    segments: List[Dict[str, Any]],
    gap_threshold: int = 60,
    max_clusters: int = 3,
) -> List[Dict[str, Any]]:
    """
    Groups close-proximity EasyOCR segments into unified crop regions.

    Uses a greedy top-to-bottom sweep: each segment is merged into the nearest
    existing cluster if within *gap_threshold* pixels in both axes.  When more
    than *max_clusters* clusters exist, the two closest (by centroid) are merged
    until the limit is met.

    Args:
        segments:      EasyOCR segment dicts that each contain a ``'box'`` key
                       in [[x1,y1],[x2,y1],[x2,y2],[x1,y2]] format.
        gap_threshold: Maximum pixel gap between bounding boxes (Y-axis) to be
                       considered the same cluster.  X-axis tolerance is 2×.
        max_clusters:  Hard upper-bound on returned clusters.

    Returns:
        List of cluster dicts::

            {
                "x1": int, "y1": int, "x2": int, "y2": int,
                "indices": List[int]   # positions inside *segments*
            }
    """
    if not segments:
        return []

    def _to_aabb(seg: Dict) -> Optional[Tuple[int, int, int, int]]:
        box = seg.get("box", [])
        if not box or len(box) < 2:
            return None
        xs = [int(p[0]) for p in box]
        ys = [int(p[1]) for p in box]
        return min(xs), min(ys), max(xs), max(ys)

    # Build (orig_index, x1, y1, x2, y2), sorted top-to-bottom.
    items: List[Tuple[int, int, int, int, int]] = []
    for i, seg in enumerate(segments):
        aabb = _to_aabb(seg)
        if aabb:
            items.append((i, *aabb))
    items.sort(key=lambda it: it[2])  # sort by y1

    if not items:
        return []

    clusters: List[Dict[str, Any]] = []

    for orig_idx, x1, y1, x2, y2 in items:
        best: Optional[Dict] = None
        best_score = float("inf")

        for c in clusters:
            y_gap = max(0, y1 - c["y2"], c["y1"] - y2)
            x_gap = max(0, x1 - c["x2"], c["x1"] - x2)
            if y_gap <= gap_threshold and x_gap <= gap_threshold * 2:
                score = y_gap + x_gap
                if score < best_score:
                    best_score = score
                    best = c

        if best is not None:
            best["x1"] = min(best["x1"], x1)
            best["y1"] = min(best["y1"], y1)
            best["x2"] = max(best["x2"], x2)
            best["y2"] = max(best["y2"], y2)
            best["indices"].append(orig_idx)
        else:
            clusters.append({
                "x1": x1, "y1": y1, "x2": x2, "y2": y2,
                "indices": [orig_idx],
            })

    # Reduce to max_clusters by merging the two closest centroids each pass.
    while len(clusters) > max_clusters:
        min_dist = float("inf")
        mi, mj = 0, 1
        for i in range(len(clusters)):
            for j in range(i + 1, len(clusters)):
                cxi = (clusters[i]["x1"] + clusters[i]["x2"]) / 2
                cyi = (clusters[i]["y1"] + clusters[i]["y2"]) / 2
                cxj = (clusters[j]["x1"] + clusters[j]["x2"]) / 2
                cyj = (clusters[j]["y1"] + clusters[j]["y2"]) / 2
                d = math.hypot(cxi - cxj, cyi - cyj)
                if d < min_dist:
                    min_dist, mi, mj = d, i, j

        a, b = clusters[mi], clusters[mj]
        clusters[mi] = {
            "x1": min(a["x1"], b["x1"]),
            "y1": min(a["y1"], b["y1"]),
            "x2": max(a["x2"], b["x2"]),
            "y2": max(a["y2"], b["y2"]),
            "indices": a["indices"] + b["indices"],
        }
        clusters.pop(mj)

    return clusters


def cluster_segments_density(
    segments: List[Dict[str, Any]],
    max_clusters: int = 15,
    region_score: float = 0.4,
    affinity_score: float = 0.4,
) -> List[Dict[str, Any]]:
    """
    Grid-based Heatmap Clustering (Visual-First Approach).
    
    Args:
        region_score: Min 'heat' (density) to keep a cell active.
        affinity_score: Connection strength. Higher = larger dilation kernel.
    """
    if not segments:
        return []

    # 1. Coordinate Setup
    xs_all = [p[0] for s in segments for p in s["box"]]
    ys_all = [p[1] for s in segments for p in s["box"]]
    min_x, min_y = min(xs_all), min(ys_all)
    max_x, max_y = max(xs_all), max(ys_all)
    w, h = max_x - min_x + 1, max_y - min_y + 1

    # 2. Grid Creation (Resolution = 20px)
    res = 20
    grid_w = (w // res) + 1
    grid_h = (h // res) + 1
    grid = np.zeros((grid_h, grid_w), dtype=np.float32)

    for seg in segments:
        box = seg.get("box", [])
        xs = [int((p[0] - min_x) // res) for p in box]
        ys = [int((p[1] - min_y) // res) for p in box]
        x1, y1, x2, y2 = min(xs), min(ys), max(xs), max(ys)
        # Mark the grid cells: add contribution (region score)
        grid[y1:y2+1, x1:x2+1] += 0.5

    # Apply Region Thresholding
    binary_grid = (grid >= region_score).astype(np.uint8) * 255

    # 3. Morphology: Merge nearby 'heat' (Dilation)
    # Affinity scales the kernel size
    kw = int(2 * (affinity_score / 0.4))  # Reduced from 3
    kh = int(3 * (affinity_score / 0.4))  # Reduced from 5
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (max(1, kw), max(1, kh)))
    dilated = cv2.dilate(binary_grid, kernel, iterations=1)

    # -------------------------------------------------------------
    # [DEBUG] Save heatmap visibility if enabled
    # -------------------------------------------------------------
    try:
        from ai_service.core.config import settings
        if getattr(settings, "DEBUG_SAVE_CROPS", False):
            import os, time
            debug_dir = os.path.join(os.getcwd(), "debug_crops")
            os.makedirs(debug_dir, exist_ok=True)
            
            # Use JET colormap (0=Blue, 255=Red)
            # Upscale 4x for better viewing of 20px grid cells
            heatmap_color = cv2.applyColorMap(dilated, cv2.COLORMAP_JET)
            h_vis, w_vis = dilated.shape[:2]
            vis_grid = cv2.resize(heatmap_color, (w_vis * 4, h_vis * 4), interpolation=cv2.INTER_NEAREST)
            
            ts = int(time.time() * 1000)
            cv2.imwrite(os.path.join(debug_dir, f"heatmap_{ts}.png"), vis_grid)
    except Exception:
        pass

    # 4. Find Connected Components (Contours)
    num_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(dilated, connectivity=8)
    
    raw_clusters = []
    # Index 0 is background
    for i in range(1, num_labels):
        x, y, cw, ch, area = stats[i]
        # Ignore tiny isolated specs (noise filtering)
        if area < 2: continue
        
        raw_clusters.append({
            "gx1": x, "gy1": y, "gx2": x + cw, "gy2": y + ch,
            "indices": [],
            "texts": []
        })

    # 5. Assign original segments to the best overlapping grid cluster
    for i, seg in enumerate(segments):
        box = seg.get("box", [])
        sx1, sy1 = (min(p[0] for p in box) - min_x) // res, (min(p[1] for p in box) - min_y) // res
        
        # Simple point-in-bbox check
        assigned = False
        for rc in raw_clusters:
            if rc["gx1"] <= sx1 < rc["gx2"] and rc["gy1"] <= sy1 < rc["gy2"]:
                rc["indices"].append(i)
                rc["texts"].append(seg.get("text", ""))
                assigned = True
                break
        
        # Fallback: nearest cluster if not inside
        if not assigned and raw_clusters:
            dists = [math.hypot(sx1 - (c["gx1"]+c["gx2"])/2, sy1 - (c["gy1"]+c["gy2"])/2) for c in raw_clusters]
            best_idx = dists.index(min(dists))
            raw_clusters[best_idx]["indices"].append(i)
            raw_clusters[best_idx]["texts"].append(seg.get("text", ""))

    # 6. Final conversion (Back to image coordinates)
    final = []
    for rc in raw_clusters:
        if not rc["indices"]: continue
        
        c_segs = [segments[idx] for idx in rc["indices"]]
        xs = [p[0] for s in c_segs for p in s["box"]]
        ys = [p[1] for s in c_segs for p in s["box"]]
        
        # Sort text reading order
        c_segs.sort(key=lambda s: min(p[1] for p in s["box"]))
        txt = " ".join(s.get("text", "") for s in c_segs if s.get("text"))
        
        final.append({
            "x1": min(xs), "y1": min(ys), "x2": max(xs), "y2": max(ys),
            "indices": rc["indices"],
            "text": txt
        })

    # 7. HAC Reduction (Safeguard for max_clusters)
    while len(final) > max_clusters:
        min_dist = float("inf")
        mi, mj = 0, 1
        for i in range(len(final)):
            for j in range(i + 1, len(final)):
                d = math.hypot(
                    (final[i]["y1"] + final[i]["y2"]) / 2 - (final[j]["y1"] + final[j]["y2"]) / 2,
                    (final[i]["x1"] + final[i]["x2"]) / 2 - (final[j]["x1"] + final[j]["x2"]) / 2
                )
                if d < min_dist:
                    min_dist, mi, mj = d, i, j
        
        a, b = final[mi], final[mj]
        all_idxs = a["indices"] + b["indices"]
        all_segs = [segments[idx] for idx in all_idxs]
        all_segs.sort(key=lambda s: min(p[1] for p in s["box"]))
        
        final[mi] = {
            "x1": min(a["x1"], b["x1"]), "y1": min(a["y1"], b["y1"]),
            "x2": max(a["x2"], b["x2"]), "y2": max(a["y2"], b["y2"]),
            "indices": all_idxs,
            "text": " ".join(s.get("text", "") for s in all_segs if s.get("text"))
        }
        final.pop(mj)

    return final


def crop_with_padding(
    image: np.ndarray,
    bbox: Tuple[int, int, int, int],
    padding: int = 20,
) -> Tuple[Optional[np.ndarray], Optional[Tuple[int, int, int, int]]]:
    """
    Safely crop a rectangular region from *image* with symmetric padding.

    Args:
        image:   BGR numpy array.
        bbox:    ``(x1, y1, x2, y2)`` pixel coordinates before padding.
        padding: Extra pixels to add on each side, clamped to image bounds.

    Returns:
        ``(cropped_image, actual_bbox)`` where *actual_bbox* includes padding,
        or ``(None, None)`` if the resulting region is degenerate.
    """
    if image is None or image.size == 0:
        return None, None

    h, w = image.shape[:2]
    x1, y1, x2, y2 = (int(v) for v in bbox)

    px1 = max(0, x1 - padding)
    py1 = max(0, y1 - padding)
    px2 = min(w, x2 + padding)
    py2 = min(h, y2 + padding)

    if px2 <= px1 or py2 <= py1:
        return None, None

    return image[py1:py2, px1:px2].copy(), (px1, py1, px2, py2)


# ==============================================================================
# Pixel-Level Preprocessing (Filters & Transforms)
# ==============================================================================

def order_points(pts):
    rect = np.zeros((4, 2), dtype="float32")
    s = pts.sum(axis=1)
    rect[0] = pts[np.argmin(s)]
    rect[2] = pts[np.argmax(s)]
    diff = np.diff(pts, axis=1)
    rect[1] = pts[np.argmin(diff)]
    rect[3] = pts[np.argmax(diff)]
    return rect

def four_point_transform(image, pts):
    rect = order_points(pts)
    (tl, tr, br, bl) = rect
    widthA = np.sqrt(((br[0] - bl[0]) ** 2) + ((br[1] - bl[1]) ** 2))
    widthB = np.sqrt(((tr[0] - tl[0]) ** 2) + ((tr[1] - tl[1]) ** 2))
    maxWidth = max(int(widthA), int(widthB))
    heightA = np.sqrt(((tr[0] - br[0]) ** 2) + ((tr[1] - br[1]) ** 2))
    heightB = np.sqrt(((tl[0] - bl[0]) ** 2) + ((tl[1] - bl[1]) ** 2))
    maxHeight = max(int(heightA), int(heightB))
    dst = np.array([
        [0, 0],
        [maxWidth - 1, 0],
        [maxWidth - 1, maxHeight - 1],
        [0, maxHeight - 1]], dtype="float32")
    M = cv2.getPerspectiveTransform(rect, dst)
    warped = cv2.warpPerspective(image, M, (maxWidth, maxHeight))
    return warped

# ==============================================================================
# YOLO Segmentation-based Deskew
# ==============================================================================

class DocumentWarper:
    def __init__(self, model_path: Optional[str] = None):
        """
        Initialize Warper with YOLOv11 Segmentation model.
        """
        self.model_path = model_path or settings.YOLO_SEG_MODEL_PATH
        self.model = None
        self._initialized = False

    def load_model(self):
        if self._initialized:
            return
        try:
            from ultralytics import YOLO
            self.model = YOLO(self.model_path)
            logger.info(f"[DocumentWarper] Loaded YOLO model from {self.model_path}")
            self._initialized = True
        except Exception as e:
            logger.error(f"[DocumentWarper] Error loading YOLO model: {e}")
            self.model = None
            self._initialized = True # Mark as tried

    def deskew(self, image: np.ndarray, conf_threshold: float = 0.5) -> Optional[np.ndarray]:
        """
        Perform document deskew using YOLOv11 Segmentation.
        Returns warped image or None if detection fails.
        """
        if not self._initialized:
            self.load_model()
            
        if self.model is None or image is None:
            return None

        orig_h, orig_w = image.shape[:2]

        try:
            # 1. YOLOv11 Inference
            results = self.model.predict(
                source=image, 
                conf=conf_threshold, 
                retina_masks=True, 
                verbose=False
            )

            result = results[0]

            if result.masks is None or len(result.masks.data) == 0:
                logger.warning("[DocumentWarper] No document mask detected.")
                return None

            # 2. Identify largest mask by bounding box area
            masks = result.masks.data.cpu().numpy()
            boxes = result.boxes.data.cpu().numpy()
            
            # Filter for likely document classes if possible, 
            # but usually largest detection is the target paper.
            areas = [(box[2] - box[0]) * (box[3] - box[1]) for box in boxes]
            largest_idx = np.argmax(areas)
            
            # Log what we found
            conf = boxes[largest_idx][4] if len(boxes[largest_idx]) > 4 else 0.0
            label_idx = int(boxes[largest_idx][5]) if len(boxes[largest_idx]) > 5 else -1
            logger.info(f"[DocumentWarper] Detected object (class index {label_idx}) with confidence {conf:.2f}")

            mask_raw = masks[largest_idx]
            best_mask = (mask_raw * 255).astype(np.uint8)

            if best_mask.shape[:2] != (orig_h, orig_w):
                best_mask = cv2.resize(best_mask, (orig_w, orig_h), interpolation=cv2.INTER_NEAREST)

            # 3. Robust Corner Detection (Envelope Search)
            # Instead of simple approxPolyDP, we use the convex hull to find 4 extreme points
            cnts, _ = cv2.findContours(best_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            if not cnts:
                return None
                
            largest_cnt = max(cnts, key=cv2.contourArea)
            hull = cv2.convexHull(largest_cnt)
            pts = hull.reshape(-1, 2)
            
            # Find 4 corners that maximize the quadrilateral area (standard scanning approach)
            # rect[0]=TL, rect[1]=TR, rect[2]=BR, rect[3]=BL
            screenCnt = order_points(pts)

            # --- DEBUG: Save corner visualization ---
            if getattr(settings, "DEBUG_SAVE_CROPS", False):
                try:
                    import os, time
                    debug_dir = os.path.join(os.getcwd(), "debug_crops")
                    os.makedirs(debug_dir, exist_ok=True)
                    vis = image.copy()
                    for i, p in enumerate(screenCnt):
                        cv2.circle(vis, (int(p[0]), int(p[1])), 20, (0, 0, 255), -1)
                        cv2.putText(vis, str(i), (int(p[0]), int(p[1])), cv2.FONT_HERSHEY_SIMPLEX, 2, (255, 255, 255), 5)
                    cv2.drawContours(vis, [hull], -1, (0, 255, 0), 3)
                    cv2.imwrite(os.path.join(debug_dir, f"debug_deskew_{int(time.time())}.png"), vis)
                except Exception as de:
                    logger.warning(f"[DocumentWarper] Debug vis failed: {de}")

            # 5. Perspective Transform
            warped = four_point_transform(image, screenCnt)
            logger.info(f"[DocumentWarper] Deskew successful. Shape: {orig_w}x{orig_h} -> {warped.shape[1]}x{warped.shape[0]}")
            return warped

        except Exception as e:
            logger.error(f"[DocumentWarper] Deskew processing error: {e}")
            return None


_warper_instance: Optional[DocumentWarper] = None

def get_warper() -> DocumentWarper:
    global _warper_instance
    if _warper_instance is None:
        _warper_instance = DocumentWarper()
    return _warper_instance


def deskew(image: np.ndarray) -> np.ndarray:
    """
    Document Scanning / Perspective Deskew (Hybrid Mode).
    Prioritizes YOLOv11 Segmentation with OpenCV heuristic fallback.
    """
    if image is None:
        return image

    # --- PRIMARY: YOLOv11 Segmentation ---
    try:
        yolo_warped = get_warper().deskew(image)
        if yolo_warped is not None:
            return yolo_warped
    except Exception as e:
        logger.warning(f"[Deskew] YOLO path failed: {e}")

    # --- SECONDARY: OpenCV Heuristic Fallback ---
    try:
        orig = image.copy()
        h, w = image.shape[:2]
        
        # Resize for faster processing and better contour detection
        target_h = 800
        ratio = h / target_h
        r_w = int(w / ratio)
        resized = cv2.resize(image, (r_w, target_h))
        
        # 1. Edge-aware Threshold Detection
        gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)
        blur = cv2.GaussianBlur(gray, (7, 7), 0)
        
        # Canny is better at finding borders than simple Otsu in complex photos
        edged = cv2.Canny(blur, 50, 150)
        
        # Dilate to close gaps in paper edges
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (9, 9))
        dilated = cv2.dilate(edged, kernel, iterations=2)
        
        # 2. Find Largest Contour (The document envelope)
        cnts, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        cnts = sorted(cnts, key=cv2.contourArea, reverse=True)
        
        if not cnts:
            raise ValueError("No contours found")
            
        best_cnt = cnts[0]
        
        if cv2.contourArea(best_cnt) < (r_w * target_h * 0.1):
             raise ValueError("Detected document is too small for quality deskew")

        # 3. Robust 4-Point Force
        hull = cv2.convexHull(best_cnt)
        pts = hull.reshape(-1, 2)
        screenCnt = order_points(pts)
            
        # 5. Warp using original image and scaled points
        warped = four_point_transform(orig, screenCnt * ratio)
        logger.info("[Deskew] OpenCV heuristic (Canny-Hull) deskew successful.")
        return warped
        
    except Exception as e:
        logger.warning(f"Advanced deskew failed: {e}. Falling back to simple rotation.")
        try:
            # Fallback to simple rotation logic (center-based)
            gray_full = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
            blur_f = cv2.GaussianBlur(gray_full, (5, 5), 0)
            _, thresh_f = cv2.threshold(blur_f, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            
            coords = np.column_stack(np.where(thresh_f == 0)) 
            if len(coords) < 100: 
                coords = np.column_stack(np.where(thresh_f > 0))
            
            if len(coords) == 0: return image
            
            rect = cv2.minAreaRect(coords)
            angle = rect[-1]
            if angle < -45: angle = -(90 + angle)
            else: angle = -angle
            
            if abs(angle) > 25: 
                logger.info(f"[Deskew] Ignored extreme rotation angle: {angle:.2f}°")
                return image

            (h, w) = image.shape[:2]
            M = cv2.getRotationMatrix2D((w // 2, h // 2), angle, 1.0)
            logger.info(f"[Deskew] Rotating image by {angle:.2f}°")
            return cv2.warpAffine(image, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        except Exception as e2:
            logger.warning(f"Final rotation fallback failed: {e2}")
            return image

def denoise(image: np.ndarray, strength: Optional[int] = None) -> np.ndarray:
    h = strength if strength is not None else settings.PREPROCESS_DENOISE_STRENGTH
    return cv2.fastNlMeansDenoisingColored(image, None, h, h, 7, 21)

def sharpen(image: np.ndarray) -> np.ndarray:
    blurred = cv2.GaussianBlur(image, (0, 0), 3)
    return cv2.addWeighted(image, 1.3, blurred, -0.3, 0)

def apply_clahe(image: np.ndarray) -> np.ndarray:
    try:
        lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
        l, a, b = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        limg = cv2.merge((clahe.apply(l), a, b))
        return cv2.cvtColor(limg, cv2.COLOR_LAB2BGR)
    except Exception:
        return image

def binarize(image: np.ndarray) -> np.ndarray:
    try:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        _, thresh = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        return cv2.cvtColor(thresh, cv2.COLOR_GRAY2BGR)
    except Exception:
        return image

def gaussian_blur(image: np.ndarray, kernel_size: int = 5) -> np.ndarray:
    try:
        if kernel_size % 2 == 0:
            kernel_size += 1
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        blur = cv2.GaussianBlur(gray, (kernel_size, kernel_size), 0)
        return cv2.cvtColor(blur, cv2.COLOR_GRAY2BGR)
    except Exception:
        return image

def adaptive_threshold(image: np.ndarray, block_size: int = 11, c: int = 2) -> np.ndarray:
    try:
        if block_size % 2 == 0:
            block_size += 1
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        thresh = cv2.adaptiveThreshold(
            gray, 255,
            cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
            cv2.THRESH_BINARY, block_size, c,
        )
        return cv2.cvtColor(thresh, cv2.COLOR_GRAY2BGR)
    except Exception:
        return image

def auto_invert(image: np.ndarray) -> np.ndarray:
    try:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        if np.mean(gray) < 127:
            return cv2.cvtColor(cv2.bitwise_not(gray), cv2.COLOR_GRAY2BGR)
        return image
    except Exception:
        return image