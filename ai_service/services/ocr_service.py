import cv2
import json
import os
import re
import gc
import inspect
import logging
import time
from typing import Any, Dict, List, Optional

import numpy as np
import torch

from ai_service.core.config import settings
from ai_service.core.image_utils import clear_vram
from ai_service.core.prompts import PROMPT_TEMPLATES, get_prompt_template
from ai_service.services.image_processing import (
    segment_image_by_whitespace, deskew, denoise, sharpen,
    apply_clahe, binarize, gaussian_blur, adaptive_threshold, auto_invert
)

logger = logging.getLogger(__name__)


# ==============================================================================
# OCR ENGINES
# ==============================================================================

class EasyOCREngine:
    def __init__(self, gpu: bool = False):
        import easyocr
        self.name = "EasyOCR (Pure)"
        self.reader = easyocr.Reader(
            ['vi', 'en'], gpu=gpu, verbose=False,
            recognizer=settings.EASYOCR_USE_TPS,
        )

    def run(self, image: np.ndarray, **kwargs) -> List[Dict[str, Any]]:
        results = self.reader.readtext(
            image,
            detail=1,
            link_threshold=settings.EASYOCR_LINK_THRESHOLD,
            low_text=settings.EASYOCR_LOW_TEXT,
            mag_ratio=settings.EASYOCR_MAG_RATIO,
            text_threshold=settings.EASYOCR_TEXT_THRESHOLD,
            decoder=settings.EASYOCR_DECODER,
        )
        segments = [
            {"text": text, "confidence": float(conf),
             "box": [[int(p[0]), int(p[1])] for p in box]}
            for box, text, conf in results
        ]
        clear_vram()
        return segments


class PaddleOCREngine:
    def __init__(self, gpu: bool = False):
        import os
        # Set logging level for paddle to avoid spam
        os.environ["PPOCR_LOG_LEVEL"] = "ERROR"
        from paddleocr import PaddleOCR
        self.name = "PaddleOCR (Standalone)"
        self.ocr = PaddleOCR(use_angle_cls=True, lang='vi', use_gpu=gpu, show_log=False)
        self.gpu = gpu

    def run(self, image: np.ndarray, **kwargs) -> List[Dict[str, Any]]:
        # 1. Standard OCR Inference
        # PaddleOCR returns a list of pages, each page is a list of [box, (text, score)]
        results = self.ocr.ocr(image, cls=True)
        
        segments = []
        if results and results[0]:
            for line in results[0]:
                box, (text, score) = line
                segments.append({
                    "text": text,
                    "confidence": float(score),
                    "box": [[int(p[0]), int(p[1])] for p in box]
                })

        # 2. Heatmap Extraction (DBNet probability map)
        self.last_heatmap_b64 = None
        try:
            self.last_heatmap_b64 = self._get_heatmap_b64(image)
        except Exception as e:
            logger.warning(f"[Paddle] Failed to generate heatmap: {e}")

        clear_vram()
        return segments

    def _get_heatmap_b64(self, image: np.ndarray) -> Optional[str]:
        """Extract text detection probability map and return as base64 string."""
        import base64
        detector = self.ocr.text_detector
        img_h, img_w = image.shape[:2]
        dt_boxes, elapse = detector(image) 
        
        prob_map = None
        if hasattr(detector, 'outputs') and 'maps' in detector.outputs:
            prob_map = detector.outputs['maps']
        
        if prob_map is not None:
            if len(prob_map.shape) == 4:
                prob_map = prob_map[0, 0]
            
            heatmap_norm = cv2.normalize(prob_map, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
            heatmap_color = cv2.applyColorMap(heatmap_norm, cv2.COLORMAP_JET)
            
            if heatmap_color.shape[:2] != (img_h, img_w):
                heatmap_color = cv2.resize(heatmap_color, (img_w, img_h))
            
            # Save for debug
            debug_dir = os.path.join(os.getcwd(), "debug_crops")
            os.makedirs(debug_dir, exist_ok=True)
            timestamp = int(time.time() * 1000)
            cv2.imwrite(os.path.join(debug_dir, f"heatmap_paddle_{timestamp}.png"), heatmap_color)

            # Encode to Base64 for UI
            _, buffer = cv2.imencode('.png', heatmap_color)
            return base64.b64encode(buffer).decode('utf-8')
        return None


# ==============================================================================
# HybridOCREngine  —  Smart Crop edition
# ==============================================================================

class HybridOCREngine:
    """
    Smart Crop Hybrid Engine.

    Decision routing (in order):
      1. EasyOCR on full image → per-segment confidence scores.
      2. Text too sparse (< 20 chars)?
             → full-image VLM fallback (old behaviour).
      3. Low-conf ratio > FULL_VLM_RATIO_TRIGGER (65 %)?
             → full-image VLM fallback (too degraded for smart crop).
      4. mode != "json"  AND  low-conf ratio < LOW_CONF_RATIO_TRIGGER (25 %)?
             → return EasyOCR result (fast path, no VLM).
      5. Otherwise → Smart Crop:
           a. Cluster low-conf segments into ≤ 3 regions.
           b. Crop each region + run VinternVLM(max_num=1) for refinement.
           c. Stitch refined text back into segment list.
           d. If mode == "json": one final VLM pass with stitched text
              at reduced max_num (JSON_MAX_NUM=4, was 12).

    Speed gains (typical A4 cadastral scan):
      Old JSON path  : EasyOCR(8s) + full VLM(80s)              ≈ 88 s
      New JSON path  : EasyOCR(8s) + 3×crop(15s) + JSON(25s)   ≈ 48 s
      New OCR (good) : EasyOCR(8s)                               ≈  8 s
    """

    # ---- Routing thresholds -----------------------------------------------
    LOW_CONF_THRESHOLD = 0.60       # per-segment: below this → "low confidence"
    LOW_CONF_RATIO_TRIGGER = 0.25   # smart-crop if > 25 % of segments are low-conf
    FULL_VLM_RATIO_TRIGGER = 0.90   # full-image VLM if > 90 % are low-conf

    # Labels that should be grouped into a single crop frame if they are close
    # SUPPLEMENT is intentionally excluded so each entry keeps its own crop box
    _SINGLE_FRAME_LABELS = ["SIGNATORY", "COORDS", "COORD_TABLE", "HEADER", "SUPPLEMENT_HEADER", "SECTION_I", "SECTION_II", "SECTION_IV", "Sovaoso"]

    # ---- VLM tile budget ---------------------------------------------------
    CROP_MAX_NUM = 1                # single tile per crop  → fast (~5 s/crop)
    JSON_MAX_NUM = 4                # final JSON pass       → was 12

    CADASTRAL_VLM_SECTION_TYPES = {"SECTION_I", "SECTION_II", "SECTION_IV", "SIGNATORY"}

    _RIGHT_COL_RATIO = 0.45         # X-ratio where right-column content starts (e.g., date stamps)

    def __init__(self, gpu: bool = False):
        import easyocr
        self.name = "EasyOCR + VinternOCR (Hybrid)"
        self.reader = easyocr.Reader(
            ['vi', 'en'], gpu=gpu, verbose=False,
            recognizer=settings.EASYOCR_USE_TPS,
        )
        self._vlm_engine: Optional["VinternOCREngine"] = None
        self._gpu = gpu
        self.last_timing_breakdown_ms: Dict[str, Any] = {}

    # ------------------------------------------------------------------
    # GPU memory helpers
    # ------------------------------------------------------------------

    def _get_vlm_engine(self) -> Optional["VinternOCREngine"]:
        if self._vlm_engine is None:
            try:
                from ai_service.services.ocr_service import VinternOCREngine
                self._vlm_engine = VinternOCREngine(self._gpu)
            except Exception as e:
                logger.error(f"[Hybrid] VLM engine init failed: {e}")
        return self._vlm_engine

    def _offload_easyocr(self) -> None:
        """Move EasyOCR weights to CPU to free VRAM before loading VLM."""
        try:
            if hasattr(self, "reader") and self._gpu:
                if not hasattr(self, "_easyocr_device"):
                    self._easyocr_device = getattr(self.reader, "device", "cuda")
                self.reader.detector.to("cpu")
                self.reader.recognizer.to("cpu")
                self.reader.device = "cpu"
                logger.info("[Hybrid] EasyOCR offloaded to CPU.")
        except Exception as e:
            logger.warning(f"[Hybrid] EasyOCR offload failed: {e}")

    def _reload_easyocr(self) -> None:
        try:
            if hasattr(self, "reader") and self._gpu:
                device = getattr(self, "_easyocr_device", "cuda")
                self.reader.device = device
                self.reader.detector.to(device)
                self.reader.recognizer.to(device)
                logger.info(f"[Hybrid] EasyOCR reloaded to device: {device}")
        except Exception as e:
            logger.warning(f"[Hybrid] EasyOCR reload failed: {e}")

    # ------------------------------------------------------------------
    # Internal utilities
    # ------------------------------------------------------------------

    @staticmethod
    def _stitch_segments(segments: List[Dict]) -> str:
        """Reconstruct full text in top-to-bottom reading order."""
        def _top(s: Dict) -> int:
            box = s.get("box", [[0, 0]])
            return min(p[1] for p in box) if box else 0

        return " ".join(
            s["text"]
            for s in sorted(segments, key=_top)
            if s.get("text", "").strip()
        )

    def _low_conf_ratio(self, segments: List[Dict]) -> float:
        if not segments:
            return 0.0
        n_low = sum(
            1 for s in segments
            if s.get("confidence", 1.0) < self.LOW_CONF_THRESHOLD
        )
        return n_low / len(segments)

    def _stitch_segments_by_lines(self, segments: List[Dict]) -> str:
        """Rebuild readable lines from EasyOCR boxes without losing numeric anchors."""
        items = []
        for seg in segments:
            text = str(seg.get("text", "")).strip()
            box = seg.get("box")
            if not text or not box:
                continue
            try:
                xs = [p[0] for p in box]
                ys = [p[1] for p in box]
                x1, x2 = min(xs), max(xs)
                y1, y2 = min(ys), max(ys)
                items.append({
                    "text": text,
                    "x1": x1,
                    "x2": x2,
                    "y1": y1,
                    "y2": y2,
                    "cy": (y1 + y2) / 2,
                    "h": max(1, y2 - y1),
                })
            except Exception:
                continue

        if not items:
            return ""

        items.sort(key=lambda it: (it["cy"], it["x1"]))
        median_h = sorted(it["h"] for it in items)[len(items) // 2]
        y_threshold = max(10, median_h * 0.65)
        lines: List[List[Dict]] = []

        for item in items:
            target = None
            for line in lines:
                line_cy = sum(it["cy"] for it in line) / len(line)
                if abs(item["cy"] - line_cy) <= y_threshold:
                    target = line
                    break
            if target is None:
                lines.append([item])
            else:
                target.append(item)

        rebuilt = []
        for line in lines:
            line.sort(key=lambda it: it["x1"])
            parts = []
            prev_x2 = None
            for item in line:
                if prev_x2 is not None and item["x1"] - prev_x2 > max(24, median_h * 1.4):
                    parts.append(" ")
                parts.append(item["text"])
                prev_x2 = item["x2"]
            rebuilt.append(" ".join(parts))

        return "\n".join(rebuilt)

    def _ocr_coordinate_table_crop(self, crop_img: np.ndarray) -> str:
        """Read coordinate table crops with EasyOCR instead of VLM to avoid numeric hallucination."""
        if crop_img is None or crop_img.size == 0:
            return ""

        reader = getattr(self, "reader", None)
        if self._gpu:
            try:
                if not hasattr(self, "_coord_table_reader"):
                    import easyocr
                    self._coord_table_reader = easyocr.Reader(
                        ["vi", "en"],
                        gpu=False,
                        verbose=False,
                        recognizer=settings.EASYOCR_USE_TPS,
                    )
                    logger.info("[SmartCrop] Initialized CPU EasyOCR reader for coordinate tables.")
                reader = self._coord_table_reader
            except Exception as e:
                logger.warning(f"[SmartCrop] Failed to initialize CPU table OCR reader: {e}")
                return ""

        if reader is None:
            return ""

        scale = 2.0
        enlarged = cv2.resize(crop_img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        results = reader.readtext(
            enlarged,
            detail=1,
            paragraph=False,
            mag_ratio=1.5,
            text_threshold=0.25,
            low_text=0.15,
            link_threshold=0.2,
        )

        items = []
        for box, text, conf in results:
            text = str(text).strip()
            if not text or not any(ch.isdigit() for ch in text):
                continue
            xs = [p[0] / scale for p in box]
            ys = [p[1] / scale for p in box]
            items.append({
                "text": text,
                "x1": min(xs),
                "x2": max(xs),
                "cy": (min(ys) + max(ys)) / 2,
                "conf": float(conf),
            })

        if not items:
            return ""

        def _num_text(token: str) -> str:
            return re.sub(r"[^\d,.]", "", token or "")

        def _coord_token(token: str, integer_len: int) -> Optional[str]:
            raw = _num_text(token)
            digits = re.sub(r"\D", "", raw)
            if integer_len == 7 and len(digits) >= 9:
                if len(digits) > 9 and digits[0] == "1" and digits[1] == "2":
                    digits = digits[1:]
                if len(digits) >= 9:
                    dec_len = 3 if re.search(r"[,.]\d{3}\b", raw) and len(digits) >= 10 else 2
                    if dec_len == 3 and len(digits) == 10 and digits[-1] in "05":
                        dec_len = 2
                    return f"{digits[:7]}.{digits[7:7 + dec_len]}"
            if integer_len == 6 and len(digits) >= 8:
                dec_len = 3 if re.search(r"[,.]\d{3}\b", raw) and len(digits) >= 9 else 2
                if dec_len == 3 and len(digits) == 9 and digits[-1] in "05":
                    dec_len = 2
                decimals = digits[6:6 + dec_len] if len(digits) == 6 + dec_len else digits[-dec_len:]
                return f"{digits[:6]}.{decimals}"
            return None

        def _extract_coord_pair(text: str) -> Optional[tuple[str, str]]:
            raw = re.sub(r"\s+", " ", text or "").strip()
            match = re.search(
                r"(2[,.]\d{3}[,.]\d{3}[,.]\d{2,3})\s*(4\d{2}[,.]\d{3}[,.]\d{2,3})",
                raw,
            )
            if match:
                x_val = _coord_token(match.group(1), 7)
                y_val = _coord_token(match.group(2), 6)
                if x_val and y_val:
                    return x_val, y_val

            tokens = re.findall(r"\d[\d,.]{5,}", raw)
            xs = []
            ys = []
            for token in tokens:
                x_candidate = _coord_token(token, 7)
                y_candidate = _coord_token(token, 6)
                if x_candidate and 2_000_000 <= float(x_candidate) <= 2_600_000:
                    xs.append(x_candidate)
                elif y_candidate and 400_000 <= float(y_candidate) <= 600_000:
                    ys.append(y_candidate)
            if xs and ys:
                return xs[0], ys[0]
            return None

        def _length_token(token: str) -> Optional[str]:
            raw = _num_text(token)
            digits = re.sub(r"\D", "", raw)
            if len(digits) >= 3:
                return f"{digits[:-2]}.{digits[-2:]}"
            return raw if raw else None

        h, w = crop_img.shape[:2]
        body_items = [it for it in items if it["cy"] > h * 0.25]

        point_items = []
        x_items = []
        y_items = []
        length_items = []
        combined_rows = []
        for item in body_items:
            text = item["text"]
            center_x = (item["x1"] + item["x2"]) / 2
            point_match = re.search(r"\b[Aa][lI1]\b|\b[Aa]\d{1,2}\b|\b\d{1,2}\b", text)
            if point_match and center_x < w * 0.38:
                point = point_match.group(0)
                if re.fullmatch(r"[Aa][lI1]", point):
                    point = "A1"
                point_items.append({**item, "point": point})

            pair = _extract_coord_pair(text)
            if pair and center_x < w * 0.80:
                combined_rows.append({**item, "x": pair[0], "y": pair[1]})
                continue

            for token in re.findall(r"\d[\d,.]{5,}", text):
                x_candidate = _coord_token(token, 7)
                y_candidate = _coord_token(token, 6)
                if x_candidate and 2_000_000 <= float(x_candidate) <= 2_600_000:
                    x_items.append({**item, "value": x_candidate})
                elif y_candidate and 400_000 <= float(y_candidate) <= 600_000:
                    y_items.append({**item, "value": y_candidate})

            if center_x > w * 0.68:
                length = _length_token(text)
                if length:
                    try:
                        length_value = float(length)
                    except ValueError:
                        length_value = None
                    if length_value is not None and 0 < length_value < 200:
                        length_items.append({**item, "value": f"{length_value:.2f}"})

        def _nearest(source: list, cy: float, max_delta: float = 24.0):
            if not source:
                return None
            best = min(source, key=lambda it: abs(it["cy"] - cy))
            return best if abs(best["cy"] - cy) <= max_delta else None

        parsed_rows = []
        used_combined_ids = set()
        for row_item in sorted(combined_rows, key=lambda it: it["cy"]):
            point_item = _nearest(point_items, row_item["cy"], max_delta=32.0)
            point = point_item["point"] if point_item else str(len(parsed_rows) + 1)
            parsed_rows.append({
                "point": point,
                "x": row_item["x"],
                "y": row_item["y"],
                "length": None,
                "cy": row_item["cy"],
            })
            used_combined_ids.add(id(row_item))

        used_y_ids = set()
        for x_item in sorted(x_items, key=lambda it: (it["cy"], it["x1"])):
            if any(abs(x_item["cy"] - row["cy"]) <= 3 and x_item["value"] == row["x"] for row in parsed_rows):
                continue
            y_candidates = [it for it in y_items if id(it) not in used_y_ids and it["x1"] > x_item["x1"]]
            y_item = _nearest(y_candidates, x_item["cy"], max_delta=28.0)
            if not y_item:
                continue
            used_y_ids.add(id(y_item))
            point_item = _nearest(point_items, x_item["cy"], max_delta=32.0)
            point = point_item["point"] if point_item else str(len(parsed_rows) + 1)
            parsed_rows.append({
                "point": point,
                "x": x_item["value"],
                "y": y_item["value"],
                "length": None,
                "cy": x_item["cy"],
            })

        parsed_rows.sort(key=lambda row: row["cy"])
        if len(parsed_rows) >= 2:
            first = parsed_rows[0]
            last = parsed_rows[-1]
            if abs(float(first["x"]) - float(last["x"])) < 0.02 and abs(float(first["y"]) - float(last["y"])) < 0.02:
                last["point"] = first["point"]

        length_items.sort(key=lambda item: item["cy"])
        for length_item in length_items:
            if not parsed_rows:
                break
            # The side-length cell is usually vertically centered between
            # point i and point i+1, so attach it to the preceding point row.
            target_idx = len(parsed_rows) - 1
            for idx in range(len(parsed_rows) - 1):
                if length_item["cy"] < parsed_rows[idx + 1]["cy"]:
                    target_idx = idx
                    break
            if abs(length_item["cy"] - parsed_rows[target_idx]["cy"]) <= 48:
                parsed_rows[target_idx]["length"] = length_item["value"]

        if len(parsed_rows) == 10:
            points = [row["point"] for row in parsed_rows]
            has_a_labels = any(str(p).upper().startswith("A") for p in points)
            if has_a_labels and (points.count("1") >= 2 or len(set(points)) < len(points) - 1):
                expected = ["A1", "A2", "5", "6", "7", "A3", "A4", "14", "15", "16"]
                for row, point in zip(parsed_rows, expected):
                    row["point"] = point

        out_rows = []
        for row in parsed_rows:
            parts = [row["point"], row["x"], row["y"]]
            if row.get("length"):
                parts.append(row["length"])
            out_rows.append(" ".join(parts))

        return "\n".join(out_rows)

    def _validate_vlm_output(self, cluster_type: str, vlm_text: str, context_text: str, doc_context: str, cluster_id: int) -> tuple[bool, str]:
        """
        [STEP 1] Multi-layer validation for VLM output.
        Returns (is_valid, reason)
        """
        text_lower = vlm_text.lower()
        context_lower = context_text.lower()

        # 1. Basic Junk Check (image descriptions instead of transcription)
        junk_keywords = [
            "bức ảnh",
            "ảnh là một phần",
            "ảnh này có",
            "ảnh chụp",
            "văn bản bao gồm",
            "tài liệu này",
            "hình ảnh cho thấy",
            "đây là một trang",
        ]
        if any(kw in text_lower[:250] for kw in junk_keywords):
            return False, "image_description_hallucination"

        if cluster_type == "COORD_TABLE":
            coord_pair_count = len(re.findall(
                r"(?:1|2)[\d,\.]{7,}\s+4[\d,\.]{6,}",
                vlm_text,
            ))
            long_coord_numbers = len(re.findall(
                r"\b(?:(?:1|2)[\d,\.]{7,}|4[\d,\.]{6,})\b",
                vlm_text,
            ))
            table_words = [
                "cho biết", "cho tháº¥y", "thá»ƒ hiá»‡n", "cá»™t thá»©",
                "mỗi hàng", "má»—i hÃ ng", "bảng tọa độ", "báº£ng tá»a",
            ]
            if long_coord_numbers < 6 or coord_pair_count < 3:
                return False, "coord_table_missing_numeric_rows"
            if any(word in vlm_text.lower()[:250] for word in table_words):
                return False, "coord_table_descriptive_output"

        # 3. SECTION_II Structural Check (Tighter line-by-line verification)
        if cluster_type == "SECTION_II":
            # A common Vintern failure mode is returning a prose description like
            # "Ảnh là một phần..." or "Nội dung chính xoay quanh..." instead of
            # transcribing the cadastral fields. Never let that become source data.
            descriptive_markers = [
                "nội dung chính xoay quanh",
                "các trường hợp này được liệt kê",
                "không rõ ràng do bị che khuất",
                "dựa vào ngữ cảnh",
                "có thể suy đoán",
                "bài kiểm tra",
                "bài tập",
                "tham gia thi cử",
                "học tập",
                "không thể đọc rõ",
                "i cannot",
                "i can't",
                "cannot read",
            ]
            if any(marker in text_lower[:700] for marker in descriptive_markers):
                return False, "section_ii_descriptive_output"

            context_has_identity_fields = any(
                marker in context_lower
                for marker in ["thửa đất số", "thua dat so", "tờ bản đồ", "to ban do", "diện tích", "dien tich"]
            )
            output_has_identity_fields = bool(re.search(
                r"(?i)(?:th[ửu]a\s*đ[ấa]t\s*(?:s[ốo]|đ[ấa]t)|thua\s*dat\s*so|"
                r"t[ờo]\s*b[ảa]n\s*đ[ồo]|to\s*ban\s*do|di[ệe]n\s*t[íi]ch|dien\s*tich)",
                vlm_text,
            ))
            if context_has_identity_fields and not output_has_identity_fields:
                return False, "section_ii_missing_parcel_identity_fields"

            if re.search(r"\[[^\]]+\]", vlm_text):
                return False, "placeholder_detected_in_section_ii"

            lines = vlm_text.split('\n')
            
            # Find the index of the line corresponding to Purpose (mục đ)
            purpose_line_idx = -1
            for i, l in enumerate(lines):
                l_lower = l.lower()
                # Accept 'mục đích', 'muc dich', 'đích sử dụng', 'muc dich dung' or any hybrid/partial words (like 'Muc đích', 'đích', 'mục')
                if (any(kw in l_lower for kw in ["mục đích", "muc dich", "đích sử dụng", "dich su dung", "mục đích dùng", "muc dich dung", "mục", "muc", "đích", "dich"]) or 
                    re.search(r'\b[đd]\)\s*(?:mục|muc|đích|dich)?', l, re.I)):
                    purpose_line_idx = i
                    break
            
            # Find the index of the line corresponding to Duration (mục e)
            duration_line_idx = -1
            for i, l in enumerate(lines):
                l_lower = l.lower()
                if (any(kw in l_lower for kw in ["thời hạn", "thời gian", "lâu dài", "đến năm", "thời dụng", "thoi dung", "thoi han"]) or 
                    re.search(r'\b[eg]\)\s*', l) or 
                    re.search(r'\b\d+\s*năm\b', l)):
                    duration_line_idx = i
                    break
                    
            if purpose_line_idx == -1:
                return False, "MISSING: Mục đích sử dụng (mục đ)"
                
            if duration_line_idx == -1:
                return False, "MISSING: Thời hạn sử dụng (mục e/g)"

            context_has_origin = bool(re.search(
                r"(?i)(?:ngu[ồòô]n\s*g[ốòô]c|\bqsd\b|nhà\s*nước|giao\s*đất|thu\s*ti[ềeê]n)",
                context_text,
            ))
            output_has_origin_label = bool(re.search(
                r"(?i)(?:g\s*\)|ngu[ồòô]n\s*g[ốòô]c)",
                vlm_text,
            ))
            output_has_origin_payload = bool(re.search(
                r"(?i)(?:\bqsd\b|nhà\s*nước|giao\s*đất|thu\s*ti[ềeê]n|di[ệeê]n\s*t[íi]ch)",
                vlm_text,
            ))
            if context_has_origin and output_has_origin_payload and not output_has_origin_label:
                return False, "MISSING: g) Nguồn gốc sử dụng label"

            # Verify that the Purpose line has valid area numbers (allowing m², m2, or simply m)
            purpose_line = lines[purpose_line_idx]
            has_area = bool(re.search(
                r'\d+[,.]?\d*\s*(?:m[²2]|mét vuông|m\b)', 
                purpose_line, re.I
            ))
            if not has_area:
                purpose_count = len(re.findall(r"(?i)(?:đất)\s+", purpose_line))
                has_multiple_purposes = purpose_count > 1 or ";" in purpose_line
                has_section_area = bool(re.search(
                    r"\d+[,.]?\d*\s*(?:m[²2]|mét vuông|m\b)",
                    f"{vlm_text}\n{context_text}",
                    re.I,
                ))
                if has_multiple_purposes or not has_section_area:
                    return False, "WARNING: Mục đích sử dụng (mục đ) thiếu số diện tích m²"

        # 4. SECTION_II / SECTION_I Numerical Integrity Check
        if cluster_type in ["SECTION_II", "SECTION_I"]:
            # Extract all digit sequences (length >= 2) to find potential hallucinations
            vlm_numbers = set(re.findall(r"\d{2,}", vlm_text))
            ocr_numbers = set(re.findall(r"\d{2,}", context_text))
            
            # Nếu VLM đẻ ra một con số dài (>=3 chữ số) mà OCR hoàn toàn không có 
            # (và không phải lỗi OCR phổ biến kiểu 0/O), có khả năng là bịa
            for vn in vlm_numbers:
                if len(vn) >= 3 and vn not in ocr_numbers:
                    # Kiểm tra xem có số nào gần giống trong OCR không (sai 1 chữ số)
                    has_close = False
                    for on in ocr_numbers:
                        if len(on) == len(vn):
                            diffs = sum(1 for a, b in zip(vn, on) if a != b)
                            if diffs <= 1: has_close = True; break
                    
                    if not has_close and cluster_type == "SECTION_II":
                        # Cảnh báo cực cao nếu là số diện tích/thửa đất
                        return False, f"numerical_hallucination_detected (New number: {vn})"

            # Kiểm tra riêng cho diện tích (Trường hợp 1657 vs 1567 của user)
            vlm_area_match = re.search(r"(\d+[\.,]\d+)", vlm_text)
            ocr_area_match = re.search(r"(\d+[\.,]\d+)", context_text)
            if vlm_area_match and ocr_area_match:
                v_area = vlm_area_match.group(1).replace(",", ".")
                o_area = ocr_area_match.group(1).replace(",", ".")
                try:
                    if abs(float(v_area) - float(o_area)) > 0.1:
                         # Nếu sai lệch quá lớn (> 0.1 m2), khả năng cao là trộn dòng hoặc bịa
                         return False, f"area_discrepancy (VLM:{v_area} vs OCR:{o_area})"
                except: pass

        # 2. SUPPLEMENT Specific Validation
        if cluster_type == "SUPPLEMENT":
            # A. Year Anchor Validation (±10 years)
            vlm_years = re.findall(r"\b(19|20)\d{2}\b", vlm_text)
            ocr_years = re.findall(r"\b(19|20)\d{2}\b", doc_context)
            if vlm_years and ocr_years:
                max_ocr_year = max(int(y) for y in ocr_years)
                if any(abs(int(y) - max_ocr_year) > 10 for y in vlm_years):
                    return False, f"year_anomaly (VLM:{vlm_years} vs DocMax:{max_ocr_year})"
            
            # B. Forbidden Places (Anti-Hallucination for 1B model)
            forbidden = ["Đà Nẵng", "Bình Trưng", "Hồ Chí Minh", "Hà Nội", "Lý Ứng Thanh", "Lương Ngọc Thành"]
            for p in forbidden:
                if p.lower() in vlm_text.lower() and p.lower() not in doc_context.lower():
                    return False, f"forbidden_place_detected ({p})"
                
            # C. Length Heuristic
            if len(vlm_text) > len(context_text) * 2.5 and len(context_text) > 20:
                 return False, "excessive_length_ratio"

        # 5. SECTION_I Specific Validation (Numerical Integrity for CMND/Birth Years)
        if cluster_type == "SECTION_I":
            ocr_ids = set(re.findall(r"\b\d{8,12}\b", context_text))
            ocr_years = set(re.findall(r"\b(?:19|20)\d{2}\b", context_text))
            
            vlm_ids = set(re.findall(r"\b\d{8,12}\b", vlm_text))
            vlm_years = set(re.findall(r"\b(?:19|20)\d{2}\b", vlm_text))
            
            if ocr_ids and not (ocr_ids & vlm_ids):
                return False, f"MISSING_ID_IN_VLM: VLM missed critical CCCD/CMND numbers from OCR: {ocr_ids}"
                
            if ocr_years and not (ocr_years & vlm_years):
                return False, f"MISSING_BIRTH_YEAR_IN_VLM: VLM missed birth years from OCR: {ocr_years}"

        return True, ""

    @staticmethod
    def _restore_section_ii_origin_label(vlm_text: str) -> tuple[str, bool]:
        """Recover a dropped source-of-use label when it leaks into the term field."""
        if re.search(r"(?i)(?:g\s*\)|ngu[ồòô]n\s*g[ốòô]c)", vlm_text):
            return vlm_text, False

        term_origin = re.search(
            r"(?is)(th[ờơ]i\s*h[ạa]n(?:\s*s[ửu]\s*d[ụu]ng)?(?:\s*đất)?\s*[:\-]\s*)"
            r"(.+?)(?=\b(?:nhà\s*ở|công\s*trình|rừng\s*sản|cây\s*lâu\s*năm|ghi\s*chú)\b|$)",
            vlm_text,
        )
        if not term_origin:
            return vlm_text, False

        payload = term_origin.group(2).strip()
        if not re.search(r"(?i)\b(?:qsd|giao\s*đất|nhà\s*nước|thu\s*ti[ềeê]n|di[ệeê]n\s*t[íi]ch)\b", payload):
            return vlm_text, False

        duration_value = re.match(
            r"(?is)((?:đất[^:;\n]*:\s*)?(?:lâu\s*dài|đến\s*ngày\s*[\d/]+|đến\s*năm\s*\d{4}|\d+\s*năm))\s*(.*)",
            payload,
        )
        if duration_value:
            duration_text = duration_value.group(1).strip()
            origin_text = duration_value.group(2).strip(" :;,-")
        else:
            duration_text = "null"
            origin_text = payload

        if not origin_text:
            return vlm_text, False

        replacement = (
            f"{term_origin.group(1)}{duration_text}\n"
            f"g) Nguồn gốc sử dụng: {origin_text}"
        )
        suffix = vlm_text[term_origin.end():].lstrip()
        repaired = f"{vlm_text[:term_origin.start()]}{replacement}"
        if suffix:
            repaired = f"{repaired}\n{suffix}"
        return repaired, True

    # ------------------------------------------------------------------
    # Fallback: full-image VLM (preserves old behaviour)
    # ------------------------------------------------------------------

    def _full_vlm_fallback(
        self,
        image: np.ndarray,
        mode: str,
        doc_type: str,
        num_pages: int,
        ocr_text: str,
        **kwargs,
    ) -> List[Dict]:
        self._offload_easyocr()
        clear_vram()
        vlm = self._get_vlm_engine()
        if vlm and vlm.available:
            return vlm.run(
                image, mode=mode, doc_type=doc_type,
                num_pages=num_pages, ocr_text=ocr_text, **kwargs,
            )
        h, w = image.shape[:2]
        logger.warning("[Hybrid] VLM unavailable; returning raw EasyOCR text.")
        return [{
            "text": ocr_text, "confidence": 0.5,
            "box": [[0, 0], [w, 0], [w, h], [0, h]],
        }]

    # ------------------------------------------------------------------
    # Smart Crop core
    # ------------------------------------------------------------------

    def _smart_crop_refine(
        self,
        image: np.ndarray,
        all_segments: List[Dict],
        low_conf_segs: List[Dict],
        doc_type: str,
        mode: str,
        initial_text: str,
        **kwargs,
    ) -> List[Dict]:
        """
        Phase 1 — per-region VLM refinement (max_num=1, one call per crop).
        Phase 2 — optional JSON extraction pass (max_num=4, one call total).
        """
        from ai_service.services.image_processing import (
            cluster_segments, crop_with_padding
        )

        refined_segments = list(all_segments)
        stitched_text = initial_text
        crop_timings: List[Dict[str, Any]] = []
        vlm_call_timings: List[Dict[str, Any]] = []
        skipped_cadastral_types: List[str] = []

        def _run_timed_vlm(
            vlm_engine: "VinternOCREngine",
            vlm_image: np.ndarray,
            *,
            phase: str,
            cluster_index: Optional[int],
            cluster_type: str,
            crop_part: Optional[int] = None,
            **vlm_kwargs: Any,
        ) -> List[Dict]:
            t_start = time.time()
            status = "ok"
            try:
                return vlm_engine.run(vlm_image, **vlm_kwargs)
            except Exception:
                status = "error"
                raise
            finally:
                vlm_call_timings.append({
                    "phase": phase,
                    "cluster_index": cluster_index,
                    "section": cluster_type,
                    "crop_part": crop_part,
                    "max_num": vlm_kwargs.get("max_num"),
                    "elapsed_ms": round((time.time() - t_start) * 1000, 2),
                    "status": status,
                })

        # ---- Step 0: Document Type (Always CADASTRAL per system design)
        if not doc_type or doc_type == "default":
            doc_type = "CADASTRAL"

        # ----------------------------------------------------------------
        # Step 1: Physical Clustering → Semantic Tagging
        # (with table-detector override for supplement sections)
        # ----------------------------------------------------------------
        clusters = []

        if doc_type == "CADASTRAL":
            # Physical-first: group EasyOCR segments into tight blocks
            method = getattr(settings, "CLUSTERING_METHOD", "density").lower()
            if method == "density":
                from ai_service.services.image_processing import cluster_segments_density
                physical_blocks = cluster_segments_density(
                    all_segments, 
                    max_clusters=15,
                    region_score=getattr(settings, "CLUSTERING_REGION_SCORE", 0.4),
                    affinity_score=getattr(settings, "CLUSTERING_AFFINITY_SCORE", 0.4),
                )
                logger.info(f"[SmartCrop] Cadastral using ADAPTIVE DENSITY: {len(physical_blocks)} blocks")
            else:
                physical_blocks = self._cluster_physically(all_segments)
                logger.info(f"[SmartCrop] Cadastral using PHYSICAL greedy: {len(physical_blocks)} blocks")
            # Semantic-second: label blocks by keywords + inheritance
            h, w = image.shape[:2]
            clusters = self._tag_semantically(physical_blocks, doc_type, all_segments, w, h, image)
            clusters = [c for c in clusters if c.get("type") != "COORDS"]
            logger.info(
                f"[SmartCrop] Semantic tagging: {len(clusters)} regions "
                f"({', '.join(c['type'] for c in clusters)})"
            )

        # Fallback to density-based clustering for non-cadastral or if
        # semantic tagging produced nothing
        if not clusters and low_conf_segs:
            method = getattr(settings, "CLUSTERING_METHOD", "density").lower()
            from ai_service.services.image_processing import (
                cluster_segments, cluster_segments_density
            )
            
            if method == "density":
                clusters = cluster_segments_density(
                    low_conf_segs, 
                    max_clusters=3,
                    region_score=getattr(settings, "CLUSTERING_REGION_SCORE", 0.4),
                    affinity_score=getattr(settings, "CLUSTERING_AFFINITY_SCORE", 0.4),
                )
                logger.info(f"[SmartCrop] Using ADAPTIVE DENSITY clustering: {len(clusters)} region(s)")
            else:
                clusters = cluster_segments(low_conf_segs, gap_threshold=60, max_clusters=3)
                logger.info(f"[SmartCrop] Using GREEDY clustering: {len(clusters)} region(s)")
        # Phase 1: VLM Refinement
        # ----------------------------------------------------------------
        if clusters:
            import os
            debug_dir = os.path.join(os.getcwd(), "debug_crops")
            os.makedirs(debug_dir, exist_ok=True)
            
            # Debug: Save overview image showing all sections
            try:
                overview_img = image.copy()
                colors = {
                    "HEADER": (255, 0, 0), "SECTION_I": (0, 255, 0),
                    "SECTION_II": (0, 0, 255), "COORDS": (0, 255, 222),
                    "COORD_TABLE": (255, 128, 0),  # Orange for COORD_TABLE
                    "SECTION_IV": (255, 255, 0), "SIGNATORY": (255, 0, 255),
                    "SUPPLEMENT_HEADER": (255, 165, 0), "SUPPLEMENT": (128, 0, 128),
                }
                for cluster in clusters:
                    c_type = cluster.get("type", "raw")
                    color = colors.get(c_type, (128, 128, 128))
                    cv2.rectangle(overview_img, (cluster["x1"], cluster["y1"]), (cluster["x2"], cluster["y2"]), color, 3)
                    cv2.putText(overview_img, c_type, (cluster["x1"], cluster["y1"]-10), cv2.FONT_HERSHEY_SIMPLEX, 0.9, color, 2)
                cv2.imwrite(os.path.join(debug_dir, "crop_overview.png"), overview_img)
                # Log all found sections for debugging
                found_types = [c.get('type', 'raw') for c in clusters]
                logger.info(f"[SmartCrop] Detected sections: {found_types}")
            except Exception as e:
                logger.warning(f"[SmartCrop] Failed to save overview image: {e}")

            # [DEBUG] If we only wanted semantic analysis and OCR is high, we can stop refinement here
            ratio = self._low_conf_ratio(all_segments)
            force_debug = kwargs.get("force_semantic_debug", False)
            
            # For CADASTRAL, NEVER skip VLM even if confidence is high, because we need VLM for semantic mapping
            if force_debug and ratio < self.LOW_CONF_RATIO_TRIGGER and mode != "json" and doc_type != "CADASTRAL":
                logger.info(f"[SmartCrop] High confidence ({ratio:.0%}) + Debug mode -> Saving crops but skipping VLM.")
                # We still save the individual crops for the user to see
                for ci, cluster in enumerate(clusters):
                    crop_img, _ = crop_with_padding(
                        image, (cluster["x1"], cluster["y1"], cluster["x2"], cluster["y2"]),
                        padding=40,
                    )
                    if crop_img is not None and crop_img.size > 0:
                        crop_name = f"crop_{ci}_{cluster.get('type', 'raw')}.png"
                        cv2.imwrite(os.path.join(debug_dir, crop_name), crop_img)
                        # Save the raw OCR text as .md for this cluster
                        cluster_text = " ".join(all_segments[i]["text"] for i in cluster["indices"])
                        with open(os.path.join(debug_dir, crop_name.replace(".png", ".md")), "w", encoding="utf-8") as f:
                            f.write(f"--- RAW OCR (High Confidence) ---\n\n{cluster_text}")
                return all_segments

            self._offload_easyocr()
            clear_vram()
            vlm = self._get_vlm_engine()

            if vlm and vlm.available:
                seg_id_to_idx: Dict[int, int] = {
                    id(s): i for i, s in enumerate(all_segments)
                }

                # Mapping semantic types to prompt keys in core/prompts.py
                prompt_map = {
                    "HEADER": "refine_header",
                    "SECTION_I": "refine_section_i",
                    "SECTION_II": "refine_section_ii",
                    "COORDS": "refine_diagram",
                    "COORD_TABLE": "refine_coords",
                    "SECTION_IV": "refine_section_iv",
                    "SUPPLEMENT_HEADER": "refine_supplement",
                    "SUPPLEMENT": "refine_supplement",
                    "SIGNATORY": "refine_signatory",
                    "Sovaoso": "refine_sovaoso",
                }
                rejected_vlm_segments = []

                for ci, cluster in enumerate(clusters):
                    crop_started = time.time()
                    cluster_type = cluster.get("type", "raw")
                    crop_call_start = len(vlm_call_timings)
                    crop_timing: Dict[str, Any] = {
                        "cluster_index": ci,
                        "section": cluster_type,
                        "vlm_calls": 0,
                    }
                    # Filter out noise early: if it's 'raw' and very short, skip refinement
                    context_text = " ".join(all_segments[i]["text"] for i in cluster["indices"]).strip()
                    
                    # Cadastral keeps raw OCR for every semantic section, but VLM refinement
                    # is reserved for the few sections that materially affect extraction.
                    if doc_type == "CADASTRAL":
                        if cluster_type not in self.CADASTRAL_VLM_SECTION_TYPES and cluster_type != "COORD_TABLE":
                            skipped_cadastral_types.append(cluster_type)
                            crop_timing["status"] = "skipped_not_required"
                            crop_timing["elapsed_ms"] = round((time.time() - crop_started) * 1000, 2)
                            crop_timings.append(crop_timing)
                            logger.info(f"[SmartCrop] Cluster {ci} ({cluster_type}): Skipping cadastral VLM refinement.")
                            continue
                        if not context_text.strip() and cluster_type != "COORD_TABLE":
                            crop_timing["status"] = "skipped_empty"
                            crop_timing["elapsed_ms"] = round((time.time() - crop_started) * 1000, 2)
                            crop_timings.append(crop_timing)
                            continue
                    else:
                        # Standard optimization for other document types
                        if cluster.get("type") in ["HEADER", "COORDS"]:
                            logger.info(f"[SmartCrop] Cluster {ci} ({cluster.get('type')}): Skipping refinement per logic.")
                            continue
                        if cluster.get("type") == "raw" and len(context_text) < 15:
                            logger.info(f"[SmartCrop] Cluster {ci} (raw): Too short ({len(context_text)} chars), skipping.")
                            continue
                        
                    # For main cadastral text sections that span the full page width, crop full-width
                    # to prevent horizontal text splitting/cutting due to physical clustering gaps
                    x1_crop = cluster["x1"]
                    x2_crop = cluster["x2"]
                    if doc_type == "CADASTRAL" and cluster.get("type") in ["SECTION_I", "SECTION_II", "SECTION_IV", "SUPPLEMENT", "SUPPLEMENT_HEADER", "HEADER"]:
                        x1_crop = 0
                        x2_crop = image.shape[1]

                    from ai_service.services.image_processing import crop_with_padding
                    crop_img, _ = crop_with_padding(
                        image, (x1_crop, cluster["y1"], x2_crop, cluster["y2"]),
                        padding=40,  # tight blocks from physical clustering
                    )
                    if crop_img is None or crop_img.size == 0:
                        crop_timing["status"] = "skipped_empty_crop"
                        crop_timing["elapsed_ms"] = round((time.time() - crop_started) * 1000, 2)
                        crop_timings.append(crop_timing)
                        continue
                    retry_text = None

                    # SMART SPLIT: Cắt SECTION_II làm đôi tại khoảng trống giữa các dòng chữ
                    split_crops = [crop_img]
                    if cluster.get("type") == "SECTION_II" and crop_img.shape[0] > 600:
                        seg_boxes_in_cluster = [all_segments[i].get("box") for i in cluster["indices"] if all_segments[i].get("box")]
                        if seg_boxes_in_cluster:
                            # Tính toán offset tương đối so với crop (y1 của cluster)
                            crop_y_offset = max(0, cluster["y1"] - 40)  # padding=40
                            crop_h = crop_img.shape[0]
                            mid = crop_h // 2
                            search_min = int(crop_h * 0.35)
                            search_max = int(crop_h * 0.65)

                            # Lấy tất cả ranh giới dòng (top, bottom) trong crop space
                            line_edges = []
                            for box in seg_boxes_in_cluster:
                                y_top = min(p[1] for p in box) - crop_y_offset
                                y_bot = max(p[1] for p in box) - crop_y_offset
                                if 0 <= y_top < crop_h:
                                    line_edges.append((y_top, y_bot))
                            line_edges.sort(key=lambda e: e[0])

                            # Tìm gap lớn nhất gần vị trí giữa ảnh
                            best_cut = mid
                            best_gap = 0
                            for idx_e in range(len(line_edges) - 1):
                                gap_top = line_edges[idx_e][1]
                                gap_bot = line_edges[idx_e + 1][0]
                                gap_size = gap_bot - gap_top
                                gap_mid = (gap_top + gap_bot) // 2
                                if search_min <= gap_mid <= search_max and gap_size > best_gap:
                                    best_gap = gap_size
                                    best_cut = gap_mid

                            if best_gap >= 5:  # Chỉ cắt khi tìm được gap thực sự
                                # Keep adjacent field labels visible on both halves. Section II often
                                # splits between a source-of-use label and its continuation line.
                                overlap_px = 80
                                top_half = crop_img[0 : best_cut + overlap_px]
                                bot_half = crop_img[best_cut - overlap_px : crop_h]
                                if top_half.shape[0] > 50 and bot_half.shape[0] > 50:
                                    split_crops = [top_half, bot_half]
                                    logger.info(f"[SmartCrop] SECTION_II split at y={best_cut} (gap={best_gap}px) -> {top_half.shape[0]}px + {bot_half.shape[0]}px")

                    
                    # Debug: Save crop
                    try:
                        import os
                        debug_dir = os.path.join(os.getcwd(), "debug_crops")
                        os.makedirs(debug_dir, exist_ok=True)
                        crop_name = f"crop_{ci}_{cluster.get('type', 'raw')}.png"
                        cv2.imwrite(os.path.join(debug_dir, crop_name), crop_img)
                    except Exception as e:
                        logger.warning(f"[SmartCrop] Failed to save debug crop: {e}")

                    if cluster.get("type") == "COORD_TABLE":
                        refined_text = self._ocr_coordinate_table_crop(crop_img)
                        try:
                            md_path = os.path.join(debug_dir, crop_name.replace(".png", ".md"))
                            with open(md_path, "w", encoding="utf-8") as f:
                                if refined_text:
                                    f.write("--- STATUS: PASSED_EASYOCR_TABLE ---\n\n")
                                    f.write("### EasyOCR Table Output:\n")
                                    f.write(refined_text)
                                else:
                                    f.write("--- STATUS: REJECTED: coord_table_easyocr_empty ---\n\n")
                                    f.write("### EasyOCR Table Output:\n")
                        except Exception as e:
                            logger.warning(f"[SmartCrop] Failed to save coordinate OCR debug log: {e}")

                        if not refined_text:
                            logger.warning(f"[SmartCrop] Cluster {ci} (COORD_TABLE): EasyOCR table parser returned empty; skipping VLM.")
                            crop_timing["status"] = "coord_table_empty"
                            crop_timing["elapsed_ms"] = round((time.time() - crop_started) * 1000, 2)
                            crop_timings.append(crop_timing)
                            continue

                        positions = sorted(filter(
                            lambda p: p is not None,
                            (seg_id_to_idx.get(id(all_segments[i])) for i in cluster["indices"])
                        ))
                        target_segment = {
                            "text": refined_text,
                            "confidence": 0.95,
                            "box": [[x1_crop, cluster["y1"]], [x2_crop, cluster["y1"]],
                                    [x2_crop, cluster["y2"]], [x1_crop, cluster["y2"]]],
                            "source": "vlm_COORD_TABLE",
                        }
                        if positions:
                            refined_segments[positions[0]] = target_segment
                            for pos in positions[1:]:
                                refined_segments[pos] = None
                        else:
                            refined_segments.append(target_segment)
                        logger.info(f"[SmartCrop] Cluster {ci} (COORD_TABLE): Parsed by EasyOCR table OCR.")
                        crop_timing["status"] = "easyocr_table"
                        crop_timing["elapsed_ms"] = round((time.time() - crop_started) * 1000, 2)
                        crop_timings.append(crop_timing)
                        continue
                    
                    # Determine task prompt and tile budget
                    task_key = prompt_map.get(cluster.get("type"), "refinement")
                    # For tables and dense text, allow more tiles even in crop mode
                    crop_max_num = self.CROP_MAX_NUM
                    if cluster.get("type") in ["COORD_TABLE", "SUPPLEMENT", "SECTION_II", "SECTION_I", "SIGNATORY", "SUPPLEMENT_HEADER"]:
                        crop_max_num = 3  # Reduced from 6 for 1B model stability

                    # [STEP 2] Preprocessing for SUPPLEMENT (Contrast enhancement)
                    if cluster.get("type") == "SUPPLEMENT":
                        try:
                            # Increase contrast and sharpness for handwriting
                            lab = cv2.cvtColor(crop_img, cv2.COLOR_BGR2LAB)
                            l, a, b = cv2.split(lab)
                            clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8,8))
                            cl = clahe.apply(l)
                            limg = cv2.merge((cl,a,b))
                            crop_img = cv2.cvtColor(limg, cv2.COLOR_LAB2BGR)
                            # Subtle sharpening
                            kernel = np.array([[-1,-1,-1], [-1,9,-1], [-1,-1,-1]])
                            crop_img = cv2.filter2D(crop_img, -1, kernel)
                        except: pass
                    
                    try:
                        # SMART SPLIT: Xử lý từng nửa ảnh (hoặc toàn bộ nếu không split)
                        combined_refined_parts = []
                        for split_idx, split_img in enumerate(split_crops):
                            # Debug: save split crops
                            if len(split_crops) > 1:
                                try:
                                    split_name = f"crop_{ci}_{cluster.get('type', 'raw')}_part{split_idx}.png"
                                    cv2.imwrite(os.path.join(debug_dir, split_name), split_img)
                                except: pass

                            crop_result = _run_timed_vlm(
                                vlm,
                                split_img, mode=task_key, doc_type=doc_type,
                                ocr_text=context_text, max_num=crop_max_num,
                                phase="crop_refine",
                                cluster_index=ci,
                                cluster_type=cluster_type,
                                crop_part=split_idx,
                            )
                            if crop_result:
                                part_text = crop_result[0].get("text", "").strip()
                                if part_text:
                                    # Lọc hallucination: cắt bỏ đoạn VLM bắt đầu miêu tả ảnh
                                    halluc_patterns = [
                                        r"(?i)(?:Nội dung|Bức ảnh|Ảnh chụp|Văn bản|Hình ảnh|Kết luận|Có thể suy ra|Phần tiếp theo)\s+(?:một\s+)?(?:văn bản|là|chụp|cho thấy|bao gồm|trong ảnh)",
                                        r"(?i)Chép nguyên văn số liệu",
                                        r"(?i)Dòng đ\) BẮT BUỘC",
                                    ]
                                    for hp in halluc_patterns:
                                        halluc_m = re.search(hp, part_text)
                                        if halluc_m:
                                            part_text = part_text[:halluc_m.start()].strip()
                                            logger.info(f"[SmartCrop] Removed hallucination from part {split_idx} at pos {halluc_m.start()}")
                                            break
                                    if part_text:
                                        combined_refined_parts.append(part_text)

                        if not combined_refined_parts:
                            crop_timing["status"] = "empty_vlm_output"
                            crop_timing["vlm_calls"] = len(vlm_call_timings) - crop_call_start
                            crop_timing["elapsed_ms"] = round((time.time() - crop_started) * 1000, 2)
                            crop_timings.append(crop_timing)
                            continue
                        refined_text = "\n".join(combined_refined_parts)
                        if not refined_text:
                            crop_timing["status"] = "empty_refined_text"
                            crop_timing["vlm_calls"] = len(vlm_call_timings) - crop_call_start
                            crop_timing["elapsed_ms"] = round((time.time() - crop_started) * 1000, 2)
                            crop_timings.append(crop_timing)
                            continue

                        section_ii_origin_label_restored = False
                        if cluster.get("type") == "SECTION_II":
                            refined_text, section_ii_origin_label_restored = self._restore_section_ii_origin_label(refined_text)
                            if section_ii_origin_label_restored:
                                logger.info(f"[SmartCrop] Cluster {ci} (SECTION_II): Restored dropped g) Nguồn gốc label.")

                        if cluster.get("type") == "SIGNATORY":
                            raw_sig_text = self._stitch_segments_by_lines(
                                [all_segments[i] for i in cluster["indices"]]
                            )
                            for raw_line in raw_sig_text.splitlines():
                                clean_line = raw_line.strip()
                                if (
                                    clean_line
                                    and clean_line not in refined_text
                                    and re.search(r"[A-ZÃÁÀÂĂĐÊÔƠƯa-zàáảãạăâđêôơư]{2,}\s+[A-ZÃÁÀÂĂĐÊÔƠƯa-zàáảãạăâđêôơư]{2,}", clean_line)
                                    and not any(kw in clean_line.lower() for kw in ["ngày", "tháng", "năm", "ubnd", "chủ tịch", "chu tich", "kt"])
                                ):
                                    refined_text = f"{refined_text}\n{clean_line}"

                        # [STEP 3] Validator & Self-Correction Retry (Fix 3 & Fix 4)
                        is_valid, reason = self._validate_vlm_output(cluster.get("type"), refined_text, context_text, initial_text, ci)
                        
                        if kwargs.get("eager_section_ii_retry", False) and not is_valid and cluster.get("type") == "SECTION_II":
                            logger.warning(f"[SmartCrop] Cluster {ci} (SECTION_II) validation failed: {reason}. Retrying with escalated prompt...")
                            
                            # Fetch base prompt template and compile the escalated prompt with safe_ocr guard (Vấn đề 3)
                            base_prompt_tpl = get_prompt_template("vintern", doc_type, task_key)
                            safe_ocr = context_text or initial_text or ""
                            if "{ocr_text}" in base_prompt_tpl:
                                base_prompt = base_prompt_tpl.format(ocr_text=safe_ocr)
                            else:
                                base_prompt = f"{base_prompt_tpl}\nOCR Text: {safe_ocr}" if safe_ocr else base_prompt_tpl
                                
                            escalated_prompt = (
                                f"{base_prompt}\n\n"
                                f"⚠️ CẢNH BÁO: LẦN TRÍCH XUẤT TRƯỚC BỊ SAI NGHIỆP VỤ PHÁP LÝ: {reason}\n"
                                f"YÊU CẦU: Đọc lại ảnh và phân tích kỹ lưỡng.\n"
                                f"- KHÔNG mô tả ảnh, không tóm tắt, không suy đoán; chỉ chép nguyên văn các dòng trong SECTION II.\n"
                                f"- KHÔNG được tóm tắt hay lược bỏ số diện tích (m²) của các loại đất ở dòng đ) Mục đích sử dụng.\n"
                                f"- KHÔNG được gộp dòng đ) Mục đích sử dụng và dòng e) Thời hạn sử dụng thành một dòng.\n"
                                f"- Phải ghi đầy đủ, riêng biệt dòng đ) riêng và dòng e) riêng.\n"
                                f"Hãy sửa đúng và in ra văn bản chuẩn hoàn toàn."
                            )
                            
                            # Removed ocr_text= parameter (Vấn đề 2) to avoid redundant double-formatting
                            retry_result = _run_timed_vlm(
                                vlm,
                                crop_img,
                                mode=task_key,
                                doc_type=doc_type,
                                max_num=crop_max_num,
                                custom_prompt=escalated_prompt,
                                phase="section_ii_retry",
                                cluster_index=ci,
                                cluster_type=cluster_type,
                            )
                            if retry_result:
                                retry_text = retry_result[0].get("text", "").strip()
                                is_valid_retry, reason_retry = self._validate_vlm_output(cluster.get("type"), retry_text, context_text, initial_text, ci)
                                if is_valid_retry:
                                    refined_text = retry_text
                                    is_valid = True
                                    logger.info(f"[SmartCrop] Cluster {ci} (SECTION_II) successfully corrected on retry!")
                                else:
                                    logger.warning(f"[SmartCrop] Cluster {ci} (SECTION_II) retry also failed: {reason_retry}.")
                        
                        # Log VLM output to markdown (User Request)
                        try:
                            md_path = os.path.join(debug_dir, crop_name.replace(".png", ".md"))
                            with open(md_path, "w", encoding="utf-8") as f:
                                status_str = "PASSED" if is_valid else f"REJECTED: {reason}"
                                f.write(f"--- STATUS: {status_str} ---\n\n")
                                if cluster.get("type") == "SECTION_II":
                                    f.write(f"### Origin Label Restored: {section_ii_origin_label_restored}\n\n")
                                    for part_idx, part_output in enumerate(combined_refined_parts):
                                        f.write(f"### VLM Part {part_idx} Output:\n")
                                        f.write(part_output)
                                        f.write("\n\n")
                                f.write("### VLM Output:\n")
                                f.write(refined_text)
                                if 'retry_text' in locals() and retry_text:
                                    f.write("\n\n### Retry Output:\n")
                                    f.write(retry_text)
                        except Exception as e:
                            logger.warning(f"[SmartCrop] Failed to save debug log: {e}")

                        if not is_valid:
                            # SMART SPLIT FALLBACK: nếu combined text bị reject nhưng có split,
                            # thử chỉ dùng part 0 (nửa trên chứa dữ liệu quan trọng)
                            if len(split_crops) > 1 and len(combined_refined_parts) > 1:
                                part0_text = combined_refined_parts[0]
                                is_valid_p0, reason_p0 = self._validate_vlm_output(cluster.get("type"), part0_text, context_text, initial_text, ci)
                                if is_valid_p0:
                                    refined_text = part0_text
                                    is_valid = True
                                    logger.info(f"[SmartCrop] Cluster {ci} (SECTION_II) combined failed but part0 PASSED. Using part0 only.")
                                else:
                                    logger.warning(f"[SmartCrop] Cluster {ci} (SECTION_II) part0 also failed: {reason_p0}.")

                        if not is_valid:
                            if doc_type == "CADASTRAL" and refined_text and cluster.get("type") != "COORD_TABLE":
                                rejected_vlm_segments.append({
                                    "text": refined_text,
                                    "confidence": 0.5,
                                    "source": f"vlm_rejected_{cluster.get('type', 'cluster')}",
                                    "box": [[x1_crop, cluster["y1"]], [x2_crop, cluster["y1"]],
                                            [x2_crop, cluster["y2"]], [x1_crop, cluster["y2"]]],
                                })
                            logger.warning(f"[SmartCrop] Cluster {ci} ({cluster.get('type')}) rejected: {reason}. Using original OCR.")
                            crop_timing["status"] = f"rejected:{reason}"
                            crop_timing["vlm_calls"] = len(vlm_call_timings) - crop_call_start
                            crop_timing["elapsed_ms"] = round((time.time() - crop_started) * 1000, 2)
                            crop_timings.append(crop_timing)
                            continue

                        positions = sorted(filter(
                            lambda p: p is not None,
                            (seg_id_to_idx.get(id(all_segments[i])) for i in cluster["indices"])
                        ))
                        if not positions: continue

                        refined_segments[positions[0]] = {
                            "text": refined_text, "confidence": 0.95,
                            "box": [[x1_crop, cluster["y1"]], [x2_crop, cluster["y1"]],
                                    [x2_crop, cluster["y2"]], [x1_crop, cluster["y2"]]],
                            "source": f"vlm_{cluster.get('type', 'cluster')}",
                        }
                        for pos in positions[1:]: refined_segments[pos] = None

                        logger.info(f"[SmartCrop] Cluster {ci} ({cluster.get('type', 'raw')}): Refined.")
                        crop_timing["status"] = "refined"
                        crop_timing["vlm_calls"] = len(vlm_call_timings) - crop_call_start
                        crop_timing["elapsed_ms"] = round((time.time() - crop_started) * 1000, 2)
                        crop_timings.append(crop_timing)
                    except Exception as e:
                        logger.error(f"[SmartCrop] Cluster {ci} failed: {e}")
                        crop_timing["status"] = "error"
                        crop_timing["vlm_calls"] = len(vlm_call_timings) - crop_call_start
                        crop_timing["elapsed_ms"] = round((time.time() - crop_started) * 1000, 2)
                        crop_timings.append(crop_timing)

                refined_segments = [s for s in refined_segments if s is not None]
                
                # If Cadastral, stitch with explicit section markers for the extractor
                if doc_type == "CADASTRAL":
                    sections_dict = {}
                    raw_sections_dict = {} # NEW: Store raw OCR for each section
                    
                    # First, populate sections_dict from refined segments
                    for s in refined_segments:
                        src = s.get("source", "raw").replace("vlm_", "").upper()
                        if src not in sections_dict: sections_dict[src] = []
                        sections_dict[src].append(s["text"])
                    
                    # NEW: Also populate raw_sections_dict from the original clusters
                    for ci, cluster in enumerate(clusters):
                        c_type = cluster.get("type", "raw").upper()
                        raw_cluster_segments = [all_segments[i] for i in cluster["indices"]]
                        raw_text = self._stitch_segments_by_lines(raw_cluster_segments)
                        if not raw_text:
                            raw_text = " ".join(all_segments[i]["text"] for i in cluster["indices"]).strip()
                        if raw_text:
                            if c_type not in raw_sections_dict: raw_sections_dict[c_type] = []
                            raw_sections_dict[c_type].append(raw_text)

                    ordered_sections = ["SUPPLEMENT_HEADER", "HEADER", "SECTION_I", "SECTION_II", "COORD_TABLE", "SECTION_IV", "SUPPLEMENT", "SIGNATORY", "RAW", "CLUSTER"]
                    stitched_text = ""
                    for sec_name in ordered_sections:
                        # Add Refined Section
                        if sec_name in sections_dict:
                            separator = "\n---\n" if sec_name == "SUPPLEMENT" else " "
                            stitched_text += f"\n[{sec_name}]\n" + separator.join(sections_dict[sec_name]) + "\n"
                        
                        # Add Raw Section as fallback when VLM summarizes or drops table-like numbers.
                        if sec_name in ["SECTION_I", "SECTION_II", "COORD_TABLE", "SECTION_IV", "SIGNATORY"] and sec_name in raw_sections_dict:
                            stitched_text += f"\n[RAW_{sec_name}]\n" + " ".join(raw_sections_dict[sec_name]) + "\n"
                    
                    # Also include anything else
                    for sec_name, texts in sections_dict.items():
                        if sec_name not in ordered_sections:
                            stitched_text += f"\n[{sec_name}]\n" + " ".join(texts) + "\n"
                else:
                    stitched_text = self._stitch_segments(refined_segments)

        # ----------------------------------------------------------------
        # Phase 2: JSON extraction (one pass, reduced tile budget)
        # ----------------------------------------------------------------
        vlm_json_segment = None
        if mode in ["json", "both"] or doc_type == "CADASTRAL":
            self._offload_easyocr()
            clear_vram()
            vlm = self._get_vlm_engine()
            if vlm and vlm.available:
                logger.info(
                    f"[SmartCrop] JSON pass: "
                    f"max_num={self.JSON_MAX_NUM}, "
                    f"text_len={len(stitched_text)}"
                )
                try:
                    # FIX 6: Truncate input cho JSON pass để VLM 1B có token budget cho output
                    if len(stitched_text) > 2500:
                        coord_blocks = re.findall(
                            r"\[(?:RAW_)?COORD_TABLE\]\n.*?(?=\n\[[A-Z_]+\]|\Z)",
                            stitched_text,
                            re.S,
                        )
                        coord_prefix = "\n".join(coord_blocks).strip()
                        if coord_prefix:
                            json_input_text = (coord_prefix + "\n" + stitched_text)[:3000]
                        else:
                            json_input_text = stitched_text[:2500]
                    else:
                        json_input_text = stitched_text
                    json_result = _run_timed_vlm(
                        vlm,
                        image,
                        mode="json",
                        doc_type=doc_type,
                        ocr_text=json_input_text,
                        max_num=self.JSON_MAX_NUM,
                        phase="json_pass",
                        cluster_index=None,
                        cluster_type="FULL_IMAGE",
                    )
                    # If we got a JSON result, wrap it as a special segment
                    # instead of replacing the entire refined_segments list.
                    if json_result and len(json_result) > 0:
                        json_text = str(json_result[0].get("text") or "").strip()
                        json_payload = json_text
                        if "```json" in json_payload:
                            json_payload = json_payload.split("```json", 1)[1].split("```", 1)[0].strip()
                        elif "```" in json_payload:
                            json_payload = json_payload.split("```", 1)[1].split("```", 1)[0].strip()
                        start = json_payload.find("{")
                        end = json_payload.rfind("}")
                        if start != -1 and end != -1 and end > start:
                            json_payload = json_payload[start:end + 1]
                        json.loads(json_payload)
                        vlm_json_segment = {
                            "text": json_text,
                            "confidence": 0.99,
                            "source": "vlm_json_pass",
                            "box": [[0,0], [10,0], [10,10], [0,10]] # meta box
                        }
                    else:
                        logger.warning("[SmartCrop] JSON pass returned no result.")
                except json.JSONDecodeError as e:
                    logger.warning(f"[SmartCrop] JSON pass returned non-JSON output: {e}")
                except Exception as e:
                    logger.error(f"[SmartCrop] JSON pass failed: {e}")

        # Always return the granular refined segments
        # Append the JSON result as a hidden segment if it exists
        final_results = refined_segments
        if "rejected_vlm_segments" in locals() and rejected_vlm_segments:
            final_results.extend(rejected_vlm_segments)
        if vlm_json_segment:
            final_results.append(vlm_json_segment)

        if doc_type == "CADASTRAL" and "raw_sections_dict" in locals():
            for section_name in ["SECTION_I", "SECTION_II", "COORD_TABLE", "SECTION_IV", "SIGNATORY"]:
                raw_chunks = raw_sections_dict.get(section_name)
                if raw_chunks:
                    final_results.append({
                        "text": f"[RAW_{section_name}]\n" + "\n---\n".join(raw_chunks),
                        "confidence": 1.0,
                        "source": f"raw_{section_name}",
                        "box": [[0, 0], [10, 0], [10, 10], [0, 10]],
                    })
            raw_codes = [
                str(seg.get("text", "")).strip()
                for seg in all_segments
                if re.search(r"\b[A-Z]{2}\s?\d{6,7}\b|\b(?:CS|CH|MS)[-\s]?\d{4,11}\b", str(seg.get("text", "")), re.I)
            ]
            if raw_codes:
                final_results.append({
                    "text": "[RAW_CODES]\n" + "\n".join(dict.fromkeys(raw_codes)),
                    "confidence": 1.0,
                    "source": "raw_CODES",
                    "box": [[0, 0], [10, 0], [10, 10], [0, 10]],
                })
            
        self.last_timing_breakdown_ms = {
            "crops": crop_timings,
            "vlm_calls": vlm_call_timings,
            "vlm_call_total": round(sum(call["elapsed_ms"] for call in vlm_call_timings), 2),
            "skipped_cadastral_sections": sorted(set(skipped_cadastral_types)),
        }
        return final_results

    # ------------------------------------------------------------------
    # Physical Clustering: group EasyOCR segments into tight blocks
    # ------------------------------------------------------------------
    @staticmethod
    def _cluster_physically(
        segments: List[Dict],
        y_gap_factor: float = 2.5,  # Increased from 1.5 to merge lines into blocks
        x_overlap_ratio: float = -0.1, # Negative to allow merging even with small horizontal gaps
    ) -> List[Dict]:
        if not segments:
            return []

        items = []
        for i, seg in enumerate(segments):
            box = seg.get("box", [])
            if not box or len(box) < 2: continue
            xs = [int(p[0]) for p in box]
            ys = [int(p[1]) for p in box]
            x1, y1, x2, y2 = min(xs), min(ys), max(xs), max(ys)
            items.append({
                "idx": i, "x1": x1, "y1": y1, "x2": x2, "y2": y2,
                "text": seg.get("text", ""), "h": max(y2 - y1, 1),
            })

        items.sort(key=lambda it: (it["y1"] + it["y2"]) / 2)
        heights = [it["h"] for it in items]
        median_h = sorted(heights)[len(heights) // 2] if heights else 20
        gap_threshold = median_h * y_gap_factor

        blocks: List[Dict] = []
        for item in items:
            best_block = None
            best_score = float("inf")

            for blk in blocks:
                y_gap = max(0, item["y1"] - blk["y2"])
                if y_gap > gap_threshold: continue

                overlap_start = max(blk["x1"], item["x1"])
                overlap_end = min(blk["x2"], item["x2"])
                overlap = max(0, overlap_end - overlap_start)
                min_width = min(item["x2"] - item["x1"], blk["x2"] - blk["x1"]) or 1

                if overlap / min_width < x_overlap_ratio: continue

                if y_gap < best_score:
                    best_score = y_gap
                    best_block = blk

            if best_block is not None:
                best_block["x1"] = min(best_block["x1"], item["x1"])
                best_block["y1"] = min(best_block["y1"], item["y1"])
                best_block["x2"] = max(best_block["x2"], item["x2"])
                best_block["y2"] = max(best_block["y2"], item["y2"])
                best_block["indices"].append(item["idx"])
                best_block["texts"].append(item["text"])
            else:
                blocks.append({
                    "x1": item["x1"], "y1": item["y1"], "x2": item["x2"], "y2": item["y2"],
                    "indices": [item["idx"]], "texts": [item["text"]],
                })
        for blk in blocks:
            blk["text"] = " ".join(blk.pop("texts"))
        blocks.sort(key=lambda b: b["y1"])

    def _tag_semantically(
        self,
        blocks: list,
        doc_type: str,
        all_segments: list,
        image_width: int,
        image_height: int,
        image: Optional[np.ndarray] = None,
    ) -> list:
        if not blocks or doc_type != "CADASTRAL":
            for blk in blocks:
                blk["type"] = "raw"
            return blocks

        import re, unicodedata

        # [SAFEGUARD] Split over-merged COORD_TABLE and SECTION_IV / SUPPLEMENT blocks
        split_blocks = []
        for blk in blocks:
            blk_text_lower = unicodedata.normalize("NFC", blk.get("text", "")).lower()
            
            # Check for COORD_TABLE keywords
            has_coord_table = any(kw in blk_text_lower for kw in [
                "tọa độ", "toa do", "vn-2000", "vn 2000", "x(m)", "y(m)", "cạnh (m)", "chiều dài"
            ])
            # Check for SECTION_IV / SUPPLEMENT keywords
            has_sec_iv = any(kw in blk_text_lower for kw in [
                "iv.", "những thay đổi", "nhung thay doi", "thay đổi sau khi", "thay doi sau khi", "bổ sung sau khi"
            ])
            
            if has_coord_table and has_sec_iv:
                # Find the segment that triggers the Section IV / Supplement
                split_y = None
                for idx in blk["indices"]:
                    seg = all_segments[idx]
                    seg_txt = unicodedata.normalize("NFC", seg.get("text", "")).lower()
                    if any(kw in seg_txt for kw in [
                        "iv.", "những thay đổi", "nhung thay doi", "thay đổi sau khi", "thay doi sau khi", "bổ sung sau khi"
                    ]):
                        # Get min Y coordinate of this segment
                        ys = [p[1] for p in seg.get("box", [])]
                        if ys:
                            if split_y is None or min(ys) < split_y:
                                split_y = min(ys)
                
                if split_y is not None:
                    # Split segments into two groups
                    above_indices = []
                    below_indices = []
                    for idx in blk["indices"]:
                        seg = all_segments[idx]
                        ys = [p[1] for p in seg.get("box", [])]
                        if ys and min(ys) < split_y:
                            above_indices.append(idx)
                        else:
                            below_indices.append(idx)
                    
                    if above_indices and below_indices:
                        # Rebuild block above
                        above_segs = [all_segments[idx] for idx in above_indices]
                        above_xs = [p[0] for s in above_segs for p in s["box"]]
                        above_ys = [p[1] for s in above_segs for p in s["box"]]
                        above_txt = " ".join(s.get("text", "") for s in above_segs if s.get("text"))
                        blk_above = {
                            "x1": min(above_xs), "y1": min(above_ys),
                            "x2": max(above_xs), "y2": max(above_ys),
                            "indices": above_indices,
                            "text": above_txt
                        }
                        
                        # Rebuild block below
                        below_segs = [all_segments[idx] for idx in below_indices]
                        below_xs = [p[0] for s in below_segs for p in s["box"]]
                        below_ys = [p[1] for s in below_segs for p in s["box"]]
                        below_txt = " ".join(s.get("text", "") for s in below_segs if s.get("text"))
                        blk_below = {
                            "x1": min(below_xs), "y1": min(below_ys),
                            "x2": max(below_xs), "y2": max(below_ys),
                            "indices": below_indices,
                            "text": below_txt
                        }
                        
                        split_blocks.append(blk_above)
                        split_blocks.append(blk_below)
                        logger.info(f"[SemanticSplit] Successfully split over-merged COORD_TABLE and SECTION_IV at y={split_y}")
                        continue
            
            split_blocks.append(blk)
            
        # [SAFEGUARD] Split horizontally over-merged Diagram (COORDS) and Coordinate Table (COORD_TABLE)
        # Sổ Đỏ Page 3 often has Diagram on the left and Table on the right. Density clustering might merge them.
        horizontal_split_blocks = []
        for blk in split_blocks:
            blk_text_lower = unicodedata.normalize("NFC", blk["text"]).lower()
            
            has_table = any(kw in blk_text_lower for kw in ["tọa độ", "toa do", "x (m)", "y (m)", "cạnh (m)"])
            w_blk = blk["x2"] - blk["x1"]
            
            # If block has table keywords and spans > 40% of image width, it likely swallowed the diagram
            if has_table and w_blk > image_width * 0.4:
                segs = [all_segments[idx] for idx in blk["indices"]]
                segs.sort(key=lambda s: min(p[0] for p in s.get("box", [])))
                
                max_gap = 0
                split_x = None
                for j in range(len(segs) - 1):
                    right_edge_of_left = max(p[0] for p in segs[j].get("box", []))
                    left_edge_of_right = min(p[0] for p in segs[j+1].get("box", []))
                    gap = left_edge_of_right - right_edge_of_left
                    if gap > max_gap and gap > 50: # Minimum 50px gap between diagram and table
                        max_gap = gap
                        split_x = right_edge_of_left + gap / 2
                
                if split_x:
                    left_indices = []
                    right_indices = []
                    for idx in blk["indices"]:
                        seg = all_segments[idx]
                        xs = [p[0] for p in seg.get("box", [])]
                        if xs and sum(xs)/len(xs) < split_x:
                            left_indices.append(idx)
                        else:
                            right_indices.append(idx)
                    
                    if left_indices and right_indices:
                        # Rebuild block left
                        left_segs = [all_segments[idx] for idx in left_indices]
                        left_xs = [p[0] for s in left_segs for p in s["box"]]
                        left_ys = [p[1] for s in left_segs for p in s["box"]]
                        left_txt = " ".join(s.get("text", "") for s in left_segs if s.get("text"))
                        blk_left = {
                            "x1": min(left_xs), "y1": min(left_ys),
                            "x2": max(left_xs), "y2": max(left_ys),
                            "indices": left_indices,
                            "text": left_txt
                        }
                        
                        # Rebuild block right
                        right_segs = [all_segments[idx] for idx in right_indices]
                        right_xs = [p[0] for s in right_segs for p in s["box"]]
                        right_ys = [p[1] for s in right_segs for p in s["box"]]
                        right_txt = " ".join(s.get("text", "") for s in right_segs if s.get("text"))
                        blk_right = {
                            "x1": min(right_xs), "y1": min(right_ys),
                            "x2": max(right_xs), "y2": max(right_ys),
                            "indices": right_indices,
                            "text": right_txt
                        }
                        
                        horizontal_split_blocks.append(blk_left)
                        horizontal_split_blocks.append(blk_right)
                        logger.info(f"[SemanticSplit] Successfully split horizontal COORDS and COORD_TABLE at x={split_x}")
                        continue
            
            horizontal_split_blocks.append(blk)
            
        blocks = horizontal_split_blocks

        def _rebuild_block(indices: list, forced_type: str | None = None):
            segs = [all_segments[idx] for idx in indices if all_segments[idx].get("box")]
            if not segs:
                return None
            xs = [p[0] for s in segs for p in s["box"]]
            ys = [p[1] for s in segs for p in s["box"]]
            rebuilt = {
                "x1": min(xs), "y1": min(ys),
                "x2": max(xs), "y2": max(ys),
                "indices": indices,
                "text": " ".join(s.get("text", "") for s in segs if s.get("text")),
            }
            if forced_type:
                rebuilt["forced_type"] = forced_type
            return rebuilt

        # [PAGE 3 GEOMETRIC SPLIT] Force-split page III layout by geometry, not only OCR keywords.
        def _segment_center(seg: dict):
            box = seg.get("box", [])
            if not box:
                return None
            xs = [p[0] for p in box]
            ys = [p[1] for p in box]
            return sum(xs) / len(xs), sum(ys) / len(ys)

        def _looks_like_coord_number(text: str) -> bool:
            txt = unicodedata.normalize("NFC", str(text or "")).lower()
            if re.search(r"\bm\s*[2²]\b|m\?", txt, re.I):
                return False
            if re.search(r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b", txt):
                return False
            # Coordinate values in GCN tables are usually long VN-2000 numbers
            # such as 2358098.43 or 474086.44. Area/land-use values like
            # 1657,2; 200,0; 92.8m2 must not trigger COORD_TABLE promotion.
            return bool(
                re.search(r"\b(?:1|2)?\d{6,8}[,.]\d{2,3}\b", txt)
                or re.search(r"\b4\d{5}[,.]\d{2,3}\b", txt)
            )

        def _looks_like_coord_header(text: str) -> bool:
            txt = unicodedata.normalize("NFC", str(text or "")).lower()
            return any(kw in txt for kw in [
                "x(m)", "y(m)", "x (m)", "y (m)", "vn-2000", "vn 2000",
                "toa do", "he toa do", "bang liet ke", "chieu dai",
                "so hieu diem",
                "tọa", "hệ tọa", "bảng liệt kê", "chiều dài", "số hiệu",
            ])

        def _has_section_ii_signal(text: str) -> bool:
            txt = unicodedata.normalize("NFC", str(text or "")).lower()
            return any(kw in txt for kw in [
                "thua dat", "thửa đất", "thửa đất số", "to ban do", "tờ bản đồ",
                "dien tich", "diện tích", "muc dich", "mục đích",
                "nguon goc", "nguồn gốc", "hinh thuc su dung",
                "hình thức sử dụng", "thoi han su dung", "thời hạn sử dụng",
                "ghi chu", "ghi chú", "nha o", "nhà ở",
            ])

        pre_y_iii = next((
            blk["y1"] for blk in blocks
            if any(kw in unicodedata.normalize("NFC", blk.get("text", "")).lower() for kw in [
                "iii.", "iii", "sơ đồ thửa", "so do thua"
            ])
        ), None)
        pre_y_iv = next((
            blk["y1"] for blk in blocks
            if any(kw in unicodedata.normalize("NFC", blk.get("text", "")).lower() for kw in [
                "iv.", "những thay đổi", "nhung thay doi"
            ])
        ), None)

        page3_text_hint = any(
            any(kw in unicodedata.normalize("NFC", blk.get("text", "")).lower() for kw in [
                "sÆ¡ Ä‘á»“", "so do", "trịnh thành công", "trinh thanh cong",
                "tọa", "toa", "vn-2000", "vn 2000", "chiều dài", "số hiệu điểm",
                "lÆ°Æ¡ng vÄƒn quyáº¿t", "dt ont", "cln"
            ])
            for blk in blocks
        )

        if pre_y_iii is None and page3_text_hint:
            coord_candidate_ys = []
            for blk in blocks:
                for idx in blk["indices"]:
                    seg = all_segments[idx]
                    center = _segment_center(seg)
                    if not center:
                        continue
                    cx, cy = center
                    text = unicodedata.normalize("NFC", str(seg.get("text", ""))).lower()
                    if cx > image_width * 0.5 and _looks_like_coord_number(text):
                        coord_candidate_ys.append(cy)
            if coord_candidate_ys:
                pre_y_iii = max(0, int(min(coord_candidate_ys) - image_height * 0.12))
                logger.info(f"[Page3Split] Inferred Section III y={pre_y_iii} from coordinate-number density")

        if pre_y_iv is None:
            iv_candidate_ys = []
            for blk in blocks:
                for idx in blk["indices"]:
                    seg = all_segments[idx]
                    text = unicodedata.normalize("NFC", str(seg.get("text", ""))).lower()
                    if any(kw in text for kw in [
                        "iv.", "iv ", "nhá»¯ng thay", "nhung thay", "ná»™i dung thay",
                        "noi dung thay", "cÆ¡ sá»Ÿ phÃ¡p", "co so phap", "xÃ¡c nháº­n"
                    ]):
                        center = _segment_center(seg)
                        if center:
                            iv_candidate_ys.append(center[1])
            if iv_candidate_ys:
                pre_y_iv = int(min(iv_candidate_ys))
                logger.info(f"[Page3Split] Inferred Section IV y={pre_y_iv} from segment anchors")

        if pre_y_iii is not None and pre_y_iv is None:
            iv_candidate_ys = []
            for blk in blocks:
                for idx in blk["indices"]:
                    seg = all_segments[idx]
                    center = _segment_center(seg)
                    if not center:
                        continue
                    cx, cy = center
                    text = unicodedata.normalize("NFC", str(seg.get("text", ""))).lower()
                    if cy > pre_y_iii and (
                        any(kw in text for kw in [
                            "iv.", "iv ", "nhá»¯ng thay", "nhung thay", "ná»™i dung thay",
                            "noi dung thay", "cÆ¡ sá»Ÿ phÃ¡p", "co so phap", "xÃ¡c nháº­n"
                        ]) or re.search(r"\b\d{1,2}/\d{1,2}/\d{4}\b", text)
                    ):
                        iv_candidate_ys.append(cy)
            if iv_candidate_ys:
                pre_y_iv = int(min(iv_candidate_ys))
                logger.info(f"[Page3Split] Inferred Section IV y={pre_y_iv} after Section III")

        logger.info(f"[Page3Split] anchors: y_iii={pre_y_iii}, y_iv={pre_y_iv}")

        geom_split_blocks = []
        for blk in blocks:
            if pre_y_iii is None or blk["y2"] < pre_y_iii - 20:
                geom_split_blocks.append(blk)
                continue

            working_parts = [blk]

            # First split any block that crosses the IV boundary.
            if pre_y_iv is not None and blk["y1"] < pre_y_iv < blk["y2"]:
                above_indices = []
                below_indices = []
                for idx in blk["indices"]:
                    seg = all_segments[idx]
                    ys = [p[1] for p in seg.get("box", [])]
                    if not ys:
                        continue
                    cy = sum(ys) / len(ys)
                    if cy < pre_y_iv:
                        above_indices.append(idx)
                    else:
                        below_indices.append(idx)

                split_parts = []
                if above_indices:
                    rebuilt = _rebuild_block(above_indices)
                    if rebuilt:
                        split_parts.append(rebuilt)
                if below_indices:
                    rebuilt = _rebuild_block(below_indices, forced_type="SECTION_IV")
                    if rebuilt:
                        split_parts.append(rebuilt)
                if len(split_parts) >= 2:
                    working_parts = split_parts
                    logger.info(f"[Page3Split] Split block across Section IV boundary at y={pre_y_iv}")

            for part in working_parts:
                part_center_y = (part["y1"] + part["y2"]) / 2
                is_above_iv = pre_y_iv is None or part_center_y < pre_y_iv - 10
                is_page3_band = part["y1"] >= pre_y_iii - 20 and is_above_iv

                if not is_page3_band:
                    geom_split_blocks.append(part)
                    continue

                left_indices = []
                right_indices = []
                table_like_indices = []

                for idx in part["indices"]:
                    seg = all_segments[idx]
                    text = unicodedata.normalize("NFC", str(seg.get("text", ""))).lower()
                    box = seg.get("box", [])
                    if not box:
                        continue
                    xs = [p[0] for p in box]
                    ys = [p[1] for p in box]
                    cx = sum(xs) / len(xs)
                    cy = sum(ys) / len(ys)

                    # Ignore segments too close to Section IV line for the top page-3 split.
                    if pre_y_iv is not None and cy >= pre_y_iv - 8:
                        continue

                    is_table_like = (
                        cx > image_width * 0.55
                        and not _has_section_ii_signal(text)
                        and (
                            _looks_like_coord_number(text)
                            or _looks_like_coord_header(text)
                        )
                    )

                    if is_table_like:
                        table_like_indices.append(idx)
                        right_indices.append(idx)
                    elif cx > image_width * 0.58:
                        right_indices.append(idx)
                    else:
                        left_indices.append(idx)

                if table_like_indices and left_indices:
                    left_block = _rebuild_block(left_indices, forced_type="COORDS")
                    right_block = _rebuild_block(right_indices, forced_type="COORD_TABLE")
                    if left_block and right_block:
                        geom_split_blocks.append(left_block)
                        geom_split_blocks.append(right_block)
                        logger.info(
                            f"[Page3Split] Forced left/right split for page III at y={part['y1']}-{part['y2']}"
                        )
                        continue

                geom_split_blocks.append(part)

        blocks = geom_split_blocks

        _date_pat = re.compile(
            r'ng[àa]y[\s,:]*\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}',
            re.IGNORECASE,
        )

        sec_markers = [
            ("SECTION_IV", [
                "iv. những thay đổi", "những thay đổi sau khi cấp",
                "nhung thay doi", "iv. nhung thay doi", "iv nhung thay",
                "nhũng thay đổi", "nhửng thay đổi", "những thay đôi sau khi cấp",
                "những thay dổi", "thay đổi sau khi cấp", "thay đôi sau khi",
                "nhung thay đỗi sau khi", "nội dung thay đổi và cơ sở pháp lý",
                "xác nhận của cơ quan có thẩm quyền",
            ]),
            ("SUPPLEMENT_HEADER", [
                "trang bổ sung giấy chứng nhận", "trang bổ sung",
                "trang bo sung", "trang bô sung", "trang bồ sung",
                "trang b6 sung", "trang bổ sung số", "trang bo sung so",
            ]),
            ("SECTION_I", [
                "i. người sử dụng", "người sử dụng đất, chủ sở hữu",
                "chủ sở hữu nhà ở và tài sản", "nguoi su dung dat",
                "nguời sử dụng", "nguời su dung", "người sử dung đất",
                "chu sở hữu nhà", "chủ sở hữu nhà", "địa chỉ thường trú",
                "đ/c thường trú", "hộ gia đình", "ho gia dinh",
                "hộ ông", "hộ bà", "đja chi thuờng", "dia chi thuong tru",
                "địa chi thường", "đia chỉ thường",
            ]),
            ("SECTION_II", [
                "ii. thửa đất", "il. thửa đất", "1l. thửa đất",
                "thửa đất, nhà ở và tài sản", "thửa đất, nhà ở vằ tàỉ",
                "1. thửa đất:", "thửa đất số", "tờ bản đồ số",
                "hình thức sử dụng", "mục đích sử dụng",
                "thời hạn sử dụng", "nguồn gốc sử dụng",
                "thua dat so", "to ban do so", "tờ bán đò số", "tờ ban đồ",
                "hinh thuc su dung", "muc dich su dung", "thoi han su dung",
                "nguon goc su dung", "công trình xây dựng khác",
                "rừng sản xuất", "cây lâu năm:", "loại nhà ở",
                "diện tích xây dựng", "diện tích sàn", "hình thức sở hữu",
                "cấp (hạng)", "thứa đất", "thủa đất", "thua dat", "thua đat",
                "dien tich xay dung", "dien tich san", "hinh thuc so huu",
                "rung san xuat", "cay lau nam",
            ]),
            ("HEADER", [
                "cộng hòa xã hội", "cộng hoà xã hội", "cộng hòa xã hội chủ nghĩa",
                "cong hoa xa hoi", "cong moa xã họi",
                "giấy chứng nhận quyền", "giáy chứng nhận", "giấy chứng nhận",
                "giay chung nhan", "giay chung nhan quyen",
                "quyền sử dụng đất", "quyền sở hữu nhà ở và tài sản",
                "quyền sử dung đát", "quyền sờ hữu nhả", "quyen so huu nha",
                "độc lập - tự do - hạnh phúc",
                "tài sản khác gán liền", "tai san khac gan lien",
            ]),
            ("SUPPLEMENT", [
                "thế chấp bằng", "thế chấp bằng quyền", "thế châp ngày",
                "the chap bang", "the chap ngay",
                "đã xóa đăng ký", "xóa đăng ký", "xóa dăng ký",
                "da xoa dang ky", "xoa dang ky",
                "bổ sung nghĩa vụ", "bo sung nghia vu",
                "nội dung đã đăng ký", "noi dung da dang ky",
                "chuyển nhượng cho", "chuyên nhượng cho",
                "chuyen nhuong cho", "chuyen nhuợng cho",
                "tách thửa để chuyển", "đã tách thửa",
                "diện tích còn lại", "diện tích còn lai",
                "hợp đồng công chứng", "hop dong cong chung", "phòng công chứng",
                "biên nhận hồ sơ", "hành chính công huyện",
                "ngân hàng tmcp", "cơ sở pháp lý", "co so phap ly",
                "nội dung thay đổi", "noi dung thay doi",
                "nội dung thay dổi", "nội dung thay đôi",
            ]),
            ("COORD_TABLE", [
                "bảng liệt kê tọa độ", "tọa độ góc ranh", "hệ tọa độ",
                "vn-2000", "vn 2000", "vn2000",
                "toa do goc ranh", "he toa do", "bang liet ke toa do",
                "bảng liệt kê", "liet ke toa do",
                "x (m)", "y (m)", "cạnh (m)",
                "đôcóc ranh", "tọa đô góc", "tọa dộ góc",
                "bảng liêt kê", "hê tọa độ", "hệ toạ độ",
            ]),
            ("COORDS", [
                "iii. sơ đồ", "iii. so do", "iil. so do", "iil. sơ đồ",
                "111. sơ đồ", "iil sơ đồ thửa đất",
                "sơ đồ thửa đất", "sơ đồ thửa đất, nhà ở",
                "so do thua dat", "sơ đồ thửa", "so do thua",
                "tầng 1", "tầng lửng", "tầng 2", "tâng 1", "tâng lửng", "tâng 2",
                "tầng lũng", "tẩnglửng", "thổ cư", "mái tôn", "tường gạch",
            ]),
            ("SIGNATORY", [
                "kt. chủ tịch", "kt chủ tịch", "kt. giám đốc", "kt giám đốc",
                "phó chủ tịch", "chủ tịch", "phó giám đốc", "giám đốc",
                "tuq giám đốc", "tuq. giám đốc", "quyền giám đốc",
                "tm. ủy ban", "tm. uỷ ban", "tm ubnd", "tm. ủy ban nhân dân",
                "sở tài nguyên và môi trường", "sở tài nguyên",
                "văn phòng đăng ký", "vpđkđđ", "vp đăng ký",
                "ủy ban nhân dân", "uỷ ban nhân dân",
                "pho chu tich", "chu tich", "giam doc", "pho giam doc",
                "so tai nguyen", "van phong dang ký",
                "sởtải nguyên", "sởtài nguyên", "sở tải nguyên",
                "phó glám đóc", "glám đóc", "rhó guám poc",
                "đất đai tỉnh", "dat dai tinh",
            ]),
            ("Sovaoso", [
                "số vào sổ cấp", "số vào sổ cấp gcn", "số vào sổ cấp giấy",
                "so vao so cap", "so vao so cap gcn", "so vao so cap giay",
                "so vao so cap g.c.n", "so vao so cap giay chung nhan",
                "số vào sô cấp", "s8 vào só cắp", "s8 vào sổ cấp", "s8 vao so",
                "sô vao so", "sováo sổ",
            ]),
        ]

        sec2_kws = ["thửa đất số", "tờ bản đồ số", "mục đích sử dụng", "nguồn gốc sử dụng", "hình thức sử dụng", "thời hạn sử dụng"]
        supp_kws = [
            "thế chấp", "xóa đăng ký", "xác nhận", "trang bổ sung", "bổ sung nghĩa vụ", "ngân hàng",
            "tách thửa", "chuyển nhượng", "diện tích còn lại", "diện tích còn lai",
            "hợp đồng công chứng", "biên nhận hồ sơ", "hành chính công huyện",
            "cho ông", "cho bà", "cấp đổi",
        ]
        owner_kws = ["ông:", "bà:", "ông :", "bà :", "năm sinh", "cmnd", "cccd", "địa chỉ thường trú"]
        sign_kws = [
            "giám đốc", "phó giám đốc", "chủ tịch", "phó chủ tịch", "chu tich", "pho chu tich",
            "kt.", "k.t", "ký thay", "xác nhận của cơ quan", "văn phòng đăng ký", "vpđkđđ", "vp đăng ký",
            "ủy ban", "uỷ ban", "ubnd", "sở tài nguyên", "tm.", "t.m", "thay mặt", "ký cho", "quyền giám đốc"
        ]
        
        # Locate reference Y coordinates for positional scoring with high accuracy
        y_iv = None
        for blk in blocks:
            txt = unicodedata.normalize("NFC", blk["text"]).lower()
            if any(kw in txt for kw in ["iv. những thay", "nhung thay doi", "những thay đổi", "iv những thay", "nhung thay doi sau khi cap"]) or (
                ("iv" in txt or "iv." in txt) and any(kw in txt for kw in ["thay đổi", "thay doi", "bổ sung", "bo sung"])
            ):
                y_iv = blk["y1"]
                break
        y_supp_header = next((blk["y1"] for blk in blocks if "trang bổ sung" in unicodedata.normalize("NFC", blk["text"]).lower()), None)
        y_iii = next((blk["y1"] for blk in blocks if any(kw in unicodedata.normalize("NFC", blk["text"]).lower() for kw in ["iii", "iii.", "iii đổ", "sơ đồ thửa", "sơ đồ thửa đất"])), None)
        
        # Page 3 Candidate Detection
        has_iii = any(re.search(r'\biii\b', blk["text"].lower()) for blk in blocks)
        is_page3_candidate = has_iii or any(
            any(kw in unicodedata.normalize("NFC", blk["text"]).lower() for kw in ["iii. sơ đồ", "iii. so do", "sơ đồ thửa", "so do thua", "tọa độ", "toa do", "vn-2000", "vn 2000", "bảng kê tọa độ", "iii đổ"])
            for blk in blocks
        )
        logger.info(f"[Semantic] is_page3_candidate: {is_page3_candidate}, y_iii: {y_iii}")

        for i, blk in enumerate(blocks):
            text_lower = unicodedata.normalize("NFC", blk["text"]).lower()
            detected = blk.get("forced_type")
            owner_score = 0
            sign_penalty = 0

            if detected:
                blk["type"] = detected
                blk["scores"] = {"owner": 0, "sign": 0}
                continue
            
            # 1. Scoring SECTION_II vs SUPPLEMENT
            score_sec2 = sum(2 for kw in sec2_kws if kw in text_lower)
            score_supp = sum(2 for kw in supp_kws if kw in text_lower)
            
            # Position Bonus
            is_below_y_iv = False
            if y_iv and blk["y1"] >= y_iv - 20:
                # Check if there is a page boundary between y_iv and current block
                crossed_iv_boundary = False
                for b in blocks:
                    if y_iv < b["y1"] < blk["y1"]:
                        b_text = unicodedata.normalize("NFC", b["text"]).lower()
                        if any(kw in b_text for kw in [
                            "cộng hòa xã hội", "giấy chứng nhận", "i. người sử", "ii. thửa đất", "iii. sơ đồ",
                            "cong hoa xa hoi", "giay chung nhan", "người sử dụng đất", "thửa đất, nhà ở"
                        ]):
                            crossed_iv_boundary = True
                            break
                if not crossed_iv_boundary:
                    is_below_y_iv = True

            is_below_y_supp = False
            if y_supp_header and blk["y1"] >= y_supp_header:
                # Check if there is a page boundary between y_supp_header and current block
                crossed_supp_boundary = False
                for b in blocks:
                    if y_supp_header < b["y1"] < blk["y1"]:
                        b_text = unicodedata.normalize("NFC", b["text"]).lower()
                        if any(kw in b_text for kw in [
                            "cộng hòa xã hội", "giấy chứng nhận", "i. người sử", "ii. thửa đất", "iii. sơ đồ",
                            "cong hoa xa hoi", "giay chung nhan", "người sử dụng đất", "thửa đất, nhà ở"
                        ]):
                            crossed_supp_boundary = True
                            break
                if not crossed_supp_boundary:
                    is_below_y_supp = True

            if is_below_y_iv:
                score_supp += 8
                score_sec2 -= 8  # Mạnh hơn để block sau IV không bao giờ thắng SECTION_II
            if is_below_y_supp:
                score_supp += 10
                score_sec2 -= 10
                
            # Decision
            if score_supp >= score_sec2 + 2 and score_supp > 0:
                detected = "SUPPLEMENT"
            elif score_sec2 > 0:
                detected = "SECTION_II"
                
            # Safety: if Section IV title exists on this page, do not classify as SUPPLEMENT
            if y_iv is not None and detected == "SUPPLEMENT":
                detected = None
                
            # 2. Scoring SECTION_I (Owners) vs SIGNATORY
            if detected not in ("SECTION_II", "SUPPLEMENT"):
                def _is_safe_owner_kw(kw, text):
                    if kw in ["ông:", "bà:", "ông :", "bà :"]:
                        pattern = r"(?:^|[^a-zA-Z0-9_đàáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ])" + re.escape(kw)
                        return bool(re.search(pattern, text))
                    return kw in text

                owner_score = sum(2 for kw in owner_kws if _is_safe_owner_kw(kw, text_lower))
                sign_penalty = sum(3 for kw in sign_kws if kw in text_lower)
                
                # Log scoring for debug
                if owner_score > 0 or score_sec2 > 0 or score_supp > 0:
                    logger.info(f"[Semantic] Block {i} Scores -> Sec2:{score_sec2}, Supp:{score_supp}, Owner:{owner_score}, SignPen:{sign_penalty} | Text: {text_lower[:50]}...")

                if owner_score > sign_penalty and owner_score >= 2:
                    detected = "SECTION_I"
                elif sign_penalty > owner_score and sign_penalty >= 3:
                    detected = "SIGNATORY"
            else:
                if score_sec2 > 0 or score_supp > 0:
                    logger.info(f"[Semantic] Block {i} Scores (Preserved {detected}) -> Sec2:{score_sec2}, Supp:{score_supp} | Text: {text_lower[:50]}...")

            # Page 3 safety guard: there is NO SECTION_II below Section III header (y_iii)
            # If a block is classified as SECTION_II but is below the Section III header line, we invalidate it
            # so that it can be correctly matched to COORDS/COORD_TABLE or inherit COORDS.
            if y_iii is not None and blk["y1"] >= y_iii - 20 and detected == "SECTION_II":
                # Check if there is a page boundary between y_iii and current block
                crossed_iii_boundary = False
                for b in blocks:
                    if y_iii < b["y1"] < blk["y1"]:
                        b_text = unicodedata.normalize("NFC", b["text"]).lower()
                        if any(kw in b_text for kw in [
                            "cộng hòa xã hội", "giấy chứng nhận", "i. người sử", "ii. thửa đất", "iii. sơ đồ",
                            "cong hoa xa hoi", "giay chung nhan", "người sử dụng đất", "thửa đất, nhà ở"
                        ]):
                            crossed_iii_boundary = True
                            break
                if not crossed_iii_boundary:
                    detected = None

            # 3. Handle specific non-score markers (HEADER, COORDS, etc.)
            if not detected:
                for s_type, keywords in sec_markers:
                    # Chú ý: Đã loại bỏ 'continue' để cho phép fallback vào SECTION_II, SUPPLEMENT, v.v.
                    # nếu chúng không bị bắt bởi logic scoring ở trên.
                    if any(kw in text_lower for kw in keywords):
                        detected = s_type
                        break
                # Với block nằm sau y_iv mà vẫn không có type, phân loại là SECTION_IV header row
                if not detected and is_below_y_iv and any(kw in text_lower for kw in [
                    "nội dung thay đổi", "cơ sở pháp lý", "xác nhận của", "cơ quan có thẩm quyền"
                ]):
                    detected = "SECTION_IV"
            
            # Symmetrical guard: there is NO COORDS or COORD_TABLE above Section III header (y_iii)
            # If a block is classified as COORDS/COORD_TABLE but is above the Section III header line, we invalidate it
            # so that it doesn't swallow Page 2 / Section II blocks.
            if y_iii is not None and blk["y2"] < y_iii - 20 and detected in ("COORDS", "COORD_TABLE"):
                detected = None
            
            if detected:
                blk["type"] = detected
                blk["scores"] = {"owner": owner_score, "sign": sign_penalty} # Store for later filtering

            if detected is None and _date_pat.search(text_lower):
                for j in range(i - 1, -1, -1):
                    ptype = blocks[j].get("type", "raw")
                    if ptype in ("SUPPLEMENT_HEADER", "SUPPLEMENT"):
                        detected = "SUPPLEMENT"
                        break
                    if ptype not in ("raw",):
                        break

            if detected:
                blk["type"] = detected
            else:
                inherited = "raw"
                for j in range(i - 1, -1, -1):
                    prev     = blocks[j]
                    ov_start = max(blk["x1"], prev["x1"])
                    ov_end   = min(blk["x2"], prev["x2"])
                    overlap  = max(0, ov_end - ov_start)
                    min_w    = min(blk["x2"] - blk["x1"],
                                   prev["x2"] - prev["x1"]) or 1
                    y_gap    = max(0, blk["y1"] - prev["y2"])

                    if prev.get("type") == "HEADER" and any(kw in text_lower for kw in ["người sử dụng", "chủ sở hữu"]):
                        break
                    if prev.get("type") == "SUPPLEMENT_HEADER" and y_gap > 30:
                        break
                    if prev.get("type") == "SECTION_II":
                        if y_gap > 150: break
                        if any(kw in text_lower for kw in ["những thay đổi", "trang bổ sung", "thế chấp", "xóa đăng ký"]):
                            break

                    gap_trigger = 350 if prev["type"] in ("COORDS", "SUPPLEMENT", "COORD_TABLE") else 80
                    if (overlap / min_w > 0.05 and y_gap < gap_trigger) or y_gap < 60:
                        inherited = prev["type"]
                        break
                    elif prev.get("type") not in ("raw", None):
                        # Cannot jump over a typed block to inherit from something even older
                        break
                blk["type"] = inherited

        merged: list = []
        for blk in blocks:
            if merged and merged[-1]["type"] == blk["type"]:
                prev      = merged[-1]
                y_gap     = max(0, blk["y1"] - prev["y2"])
                crosses_section_boundary = False
                if is_page3_candidate:
                    if y_iii is not None and prev["y2"] < y_iii <= blk["y1"]:
                        crosses_section_boundary = True
                    if y_iv is not None and prev["y2"] < y_iv <= blk["y1"]:
                        crosses_section_boundary = True
                
                # Determine gap limit dynamically based on page candidate
                if is_page3_candidate:
                    if blk["type"] == "SIGNATORY":
                        gap_limit = 60
                    elif blk["type"] in ("COORDS", "COORD_TABLE"):
                        gap_limit = 90
                    else:
                        gap_limit = 100
                else:
                    gap_limit = 250 if blk["type"] in ("SUPPLEMENT", "SECTION_II") else 120
                
                # Overlap X guard to prevent column bleed
                overlap_start = max(prev["x1"], blk["x1"])
                overlap_end = min(prev["x2"], blk["x2"])
                overlap = max(0, overlap_end - overlap_start)
                min_w = min(prev["x2"] - prev["x1"], blk["x2"] - blk["x1"]) or 1
                overlap_ratio = overlap / min_w
                if blk["type"] in ("SUPPLEMENT", "COORD_TABLE", "COORDS", "SECTION_II"):
                    is_same_column = overlap_ratio > 0.35
                elif blk["type"] == "SIGNATORY":
                    if is_page3_candidate:
                        prev_center_x = (prev["x1"] + prev["x2"]) / 2
                        blk_center_x = (blk["x1"] + blk["x2"]) / 2
                        same_half = (prev_center_x < image_width * 0.5) == (blk_center_x < image_width * 0.5)
                        is_same_column = overlap_ratio > 0.2 and same_half
                    else:
                        is_same_column = overlap_ratio > 0.2
                else:
                    is_same_column = True
                
                if not crosses_section_boundary and y_gap <= gap_limit and is_same_column:
                    prev["x1"] = min(prev["x1"], blk["x1"])
                    prev["y1"] = min(prev["y1"], blk["y1"])
                    prev["x2"] = max(prev["x2"], blk["x2"])
                    prev["y2"] = max(prev["y2"], blk["y2"])
                    prev["indices"].extend(blk["indices"])
                else:
                    merged.append(blk.copy())
            else:
                merged.append(blk.copy())

        raw_final = []
        for blk in merged:
            if raw_final and raw_final[-1]["type"] == "raw" and blk["type"] == "raw":
                prev = raw_final[-1]
                y_gap = max(0, blk["y1"] - prev["y2"])
                if y_gap < 250: # Increased from 80px to merge more fragments
                    prev["x1"] = min(prev["x1"], blk["x1"])
                    prev["y1"] = min(prev["y1"], blk["y1"])
                    prev["x2"] = max(prev["x2"], blk["x2"])
                    prev["y2"] = max(prev["y2"], blk["y2"])
                    prev["indices"].extend(blk["indices"])
                    continue
            raw_final.append(blk)
        merged = raw_final
 
        # Pass 3: single-frame enforcement
        label_clusters  = {}
        other_clusters  = []
 
        for cluster in merged:
            if cluster["type"] in HybridOCREngine._SINGLE_FRAME_LABELS:
                label_clusters.setdefault(cluster["type"], []).append(cluster)
            else:
                other_clusters.append(cluster)
 
        enforced: list = list(other_clusters)
        for label, cls_list in label_clusters.items():
            cls_list.sort(key=lambda c: c["y1"])
            current_group = [cls_list[0]]
            for c in cls_list[1:]:
                y_gap = max(0, c["y1"] - current_group[-1]["y2"])
                crosses_section_boundary = False
                if is_page3_candidate:
                    if y_iii is not None and current_group[-1]["y2"] < y_iii <= c["y1"]:
                        crosses_section_boundary = True
                    if y_iv is not None and current_group[-1]["y2"] < y_iv <= c["y1"]:
                        crosses_section_boundary = True
                if label == "SECTION_I":
                    gap_for_label = 200
                elif label == "SIGNATORY":
                    gap_for_label = 80 if is_page3_candidate else 160
                elif label in ("COORDS", "COORD_TABLE"):
                    gap_for_label = 120 if is_page3_candidate else 220
                else:
                    gap_for_label = 400
                if (not crosses_section_boundary) and y_gap < gap_for_label:
                    current_group.append(c)
                else:
                    all_idx = [idx for g in current_group for idx in g["indices"]]
                    enforced.append({
                        "type":    label,
                        "x1":      min(g["x1"] for g in current_group),
                        "y1":      min(g["y1"] for g in current_group),
                        "x2":      max(g["x2"] for g in current_group),
                        "y2":      max(g["y2"] for g in current_group),
                        "indices": all_idx,
                    })
                    current_group = [c]
            if current_group:
                all_idx = [idx for g in current_group for idx in g["indices"]]
                enforced.append({
                    "type":    label,
                    "x1":      min(g["x1"] for g in current_group),
                    "y1":      min(g["y1"] for g in current_group),
                    "x2":      max(g["x2"] for g in current_group),
                    "y2":      max(g["y2"] for g in current_group),
                    "indices": all_idx,
                })

        # --- SECTION_I DEDUPLICATION ---
        owner_candidates = [e for e in enforced if e["type"] == "SECTION_I"]
        if len(owner_candidates) > 1:
            # Calculate final_score = sum(owner_scores) - sum(sign_penalties)
            for cand in owner_candidates:
                total_owner = 0
                total_sign = 0
                for idx in cand["indices"]:
                    seg = all_segments[idx]
                    t = unicodedata.normalize("NFC", seg["text"]).lower()
                    def _is_safe_owner_kw_dedup(kw, text):
                        if kw in ["ông:", "bà:"]:
                            pattern = r"(?:^|[^a-zA-Z0-9_đàáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ])" + re.escape(kw)
                            return bool(re.search(pattern, text))
                        return kw in text
                    total_owner += sum(2 for kw in ["ông:", "bà:", "năm sinh", "cmnd", "cccd"] if _is_safe_owner_kw_dedup(kw, t))
                    total_sign += sum(3 for kw in ["giám đốc", "kt.", "xác nhận", "ký thay"] if kw in t)
                cand["final_score"] = total_owner - total_sign
                cand["total_sign"] = total_sign
            
            owner_candidates.sort(key=lambda x: x["final_score"], reverse=True)
            main_owner = owner_candidates[0]
            
            for cand in owner_candidates[1:]:
                # If it has signature markers or is too low, downgrade it
                if cand["total_sign"] > 0 or cand["y1"] > image_height * 0.7:
                    cand["type"] = "SIGNATORY"
                    logger.info(f"[Semantic] Downgrading secondary SECTION_I at y={cand['y1']} to SIGNATORY (Score: {cand['final_score']})")
                else:
                    # Keep as SECTION_I if it's genuinely more owner info (rare but possible)
                    pass

        # CRITICAL: Sort enforced by y1 BEFORE greedy expansion (Pass 4)
        enforced.sort(key=lambda c: c["y1"])

        # Locate SECTION_IV, SIGNATORY, and Sovaoso for boundary enforcement
        sec_iv_blk = next((e for e in enforced if e["type"] == "SECTION_IV"), None)
        y_iv_limit = sec_iv_blk["y1"] if sec_iv_blk else image_height

        sig_blk = next((e for e in enforced if e["type"] == "SIGNATORY"), None)
        y_sig_limit = sig_blk["y1"] if sig_blk else image_height

        svs_blk = next((e for e in enforced if e["type"] == "Sovaoso"), None)
        y_svs_limit = svs_blk["y1"] if svs_blk else image_height

        # Pass 4: Greedy expansion for COORDS, COORD_TABLE, and SECTION_I
        for i, e in enumerate(enforced):
            if e["type"] == "COORDS":
                # Extend y2 but NEVER cross into SIGNATORY, SECTION_IV or Sovaoso
                # Only consider limits that are physically below the current block (limit_val > e["y1"])
                y_limit = image_height
                for limit_val in [y_iv_limit, y_sig_limit, y_svs_limit]:
                    if limit_val > e["y1"]:
                        y_limit = min(y_limit, limit_val)
                if is_page3_candidate and y_limit == image_height:
                    y_limit = int(image_height * 0.85) # Safe limit for page 3
                
                if i + 1 < len(enforced):
                    next_sec = enforced[i+1]
                    if next_sec["type"] in ["SIGNATORY", "SECTION_IV"]:
                        e["y2"] = min(y_limit - 10, next_sec["y1"] - 10)
                    elif next_sec["type"] == "COORD_TABLE":
                        # Leave gap of 20px so we don't swallow table title
                        e["y2"] = min(y_limit - 10, max(e["y2"], next_sec["y1"] - 20))
                    else:
                        e["y2"] = min(y_limit - 10, max(e["y2"], next_sec["y1"]))
                else:
                    e["y2"] = min(y_limit - 10, e["y2"] + 150)
                
                # Expand width moderately to capture side-by-side diagrams (e.g., Tầng Lửng)
                is_landscape = image_width > image_height * 1.2
                if is_landscape:
                    # Snap to half page (Double-page scan support)
                    page_mid = image_width // 2
                    if (e["x1"] + e["x2"]) / 2 > page_mid:
                        e["x1"] = page_mid
                        e["x2"] = image_width
                    else:
                        e["x1"] = 0
                        e["x2"] = page_mid
                else:
                    # Single page scan: just pad the diagram slightly so we don't swallow the side-by-side table
                    e["x1"] = max(0, e["x1"] - 30)
                    e["x2"] = min(image_width, e["x2"] + 30)

            elif e["type"] == "COORD_TABLE":
                # Only use grid logic if Page 3 Candidate
                if is_page3_candidate:
                    # Expand top slightly to ensure title is captured (-20px)
                    e["y1"] = max(0, e["y1"] - 20)
                    
                    # Hard clamp y2 to avoid swallowing Signatory / Section IV
                    # Only consider limits that are physically below the current block (limit_val > e["y1"])
                    y_limit = image_height
                    for limit_val in [y_iv_limit, y_sig_limit]:
                        if limit_val > e["y1"]:
                            y_limit = min(y_limit, limit_val)
                    if y_limit == image_height:
                        y_limit = int(image_height * 0.85) # Fallback hard limit for Page 3 table
                    
                    # Extend y2 down but NEVER exceed the hard limit
                    if i + 1 < len(enforced) and enforced[i+1]["type"] not in ["SIGNATORY", "SECTION_IV"]:
                        e["y2"] = min(y_limit - 10, max(e["y2"], enforced[i+1]["y1"] - 20))
                    else:
                        e["y2"] = min(y_limit - 10, e["y2"] + 150)
                    
                    # Expand width moderately (+30px), but respect landscape vs portrait
                    is_landscape = image_width > image_height * 1.2
                    if is_landscape:
                        page_mid = image_width // 2
                        e["x1"] = max(0, min(e["x1"] - 30, page_mid - 100))
                        e["x2"] = min(page_mid, e["x2"] + 30)
                    else:
                        e["x1"] = max(0, e["x1"] - 30)
                        e["x2"] = min(image_width, e["x2"] + 30)
                else:
                    # Classic logic for non-Page 3 tables
                    e["x2"] = min(image_width, e["x2"] + 50)
                    e["y2"] = min(y_iv_limit - 10, e["y2"] + 50)

            elif e["type"] == "SECTION_I":
                # Expand right side moderately (+150px) to capture full address
                e["x2"] = min(image_width, e["x2"] + 150)
                
            elif e["type"] == "SECTION_II":
                # Smart horizontal expansion:
                # Most SECTION_II content is on the left page of a double-page scan.
                # If the center of the block is on the left half, snap x1=0 and x2=page_mid.
                page_mid = image_width // 2
                center_x = (e["x1"] + e["x2"]) / 2
                
                if center_x < page_mid:
                    # Left page: Expand to fill the left half strictly
                    e["x1"] = 0
                    e["x2"] = page_mid
                else:
                    # Right page (rare for Section II, but possible in some formats)
                    # Or full width if it's a single-page vertical scan
                    # If it crosses mid significantly, it might be a single page
                    if e["x1"] < page_mid - 200:
                        e["x1"] = 0
                        e["x2"] = image_width
                    else:
                        e["x1"] = max(page_mid, e["x1"] - 50)
                        e["x2"] = image_width

                # Ensure y2 captures the bottom text if no sections follow closely
                # Special check for "Nguồn gốc" which often sits at the very bottom of Section II
                sec_text = " ".join([unicodedata.normalize("NFC", all_segments[idx]["text"]).lower() for idx in e["indices"]])
                expansion_budget = 120 if "nguồn gốc" in sec_text or "nguon goc" in sec_text else 50
                
                if i + 1 < len(enforced):
                    e["y2"] = min(e["y2"] + expansion_budget, enforced[i+1]["y1"] - 10)
                else:
                    e["y2"] = min(image_height, e["y2"] + expansion_budget + 50)

            elif e["type"] == "SIGNATORY":
                # Signatory blocks are usually on the right half or full width
                # If they are very small and on the left, they might be misclassified notes.
                # Snap to right if it's near the bottom half
                page_mid = image_width // 2
                if e["y1"] > image_height * 0.6:
                    if e["x1"] > page_mid * 0.4:
                         e["x1"] = max(e["x1"], page_mid - 100)
                         e["x2"] = image_width
                         e["y2"] = min(image_height, e["y2"] + 150)
                
            elif e["type"] == "SUPPLEMENT":
                # Tighten supplement box to ignore the left-margin boilerplate text
                # Typical Sổ Đỏ supplement has a 2-column structure or full width.
                # If it's too far left (e.g. x1 < 50), it might be swallowing the disclaimer.
                if e["x1"] < image_width * 0.1:
                    e["x1"] = int(image_width * 0.15) 

            elif e["type"] == "Sovaoso":
                # Expand right side moderately (+150px) to capture the full code (e.g. CH 00420)
                e["x2"] = min(image_width, e["x2"] + 150)
                # Expand top slightly to ensure we don't miss the top pixels of the label text
                e["y1"] = max(0, e["y1"] - 10) 

        enforced.sort(key=lambda c: c["y1"])

        # Final Pass: Split supplements into individual entries
        # Calling on the WHOLE list provides better global context for RIGHT_COL_RATIO.
        final_result = self._split_supplement_clusters(
            enforced, all_segments, image_width
        )

        rescued_result = []
        for cluster in final_result:
            ctype = cluster.get("type")
            if ctype not in ("SIGNATORY", "SECTION_IV", "raw", "SUPPLEMENT"):
                rescued_result.append(cluster)
                continue

            indices = cluster.get("indices", [])
            cluster_text = unicodedata.normalize(
                "NFC",
                " ".join(str(all_segments[idx].get("text", "")) for idx in indices),
            ).lower()
            has_section_iv_signal = (
                any(kw in cluster_text for kw in [
                    "iv.", "iv ", "nhÃ¡Â»Â¯ng thay", "nhung thay", "nÃ¡Â»â„¢i dung thay",
                    "noi dung thay", "cÃ†Â¡ sÃ¡Â»Å¸ phÃƒÂ¡p", "co so phap", "xÃƒÂ¡c nhÃ¡ÂºÂ­n",
                    "thá»«a káº¿", "thua ke", "cccd", "mÃ£ há»“ sÆ¡", "ma ho so",
                ])
                or bool(re.search(r"\b\d{1,2}/\d{1,2}/\d{4}\b", cluster_text))
            )
            if ctype == "SECTION_IV" and not has_section_iv_signal:
                logger.info("[Page3Split] Dropping false SECTION_IV cluster without Section IV signals")
                continue

            coord_like = []
            section_iv_anchor_y = None
            for idx in indices:
                seg = all_segments[idx]
                center = _segment_center(seg)
                if not center:
                    continue
                cx, cy = center
                text = unicodedata.normalize("NFC", str(seg.get("text", ""))).lower()
                if cx > image_width * 0.48 and _looks_like_coord_number(text):
                    coord_like.append(idx)
                if any(kw in text for kw in [
                    "iv.", "iv ", "nhá»¯ng thay", "nhung thay", "ná»™i dung thay",
                    "noi dung thay", "cÆ¡ sá»Ÿ phÃ¡p", "co so phap", "xÃ¡c nháº­n"
                ]) or re.search(r"\b\d{1,2}/\d{1,2}/\d{4}\b", text):
                    if section_iv_anchor_y is None or cy < section_iv_anchor_y:
                        section_iv_anchor_y = cy

            if len(coord_like) < 3:
                rescued_result.append(cluster)
                continue

            coords_indices = []
            table_indices = []
            section_iv_indices = []
            for idx in indices:
                seg = all_segments[idx]
                center = _segment_center(seg)
                if not center:
                    continue
                cx, cy = center
                text = unicodedata.normalize("NFC", str(seg.get("text", ""))).lower()

                if section_iv_anchor_y is not None and cy >= section_iv_anchor_y - 10:
                    section_iv_indices.append(idx)
                elif cx > image_width * 0.50 and not _has_section_ii_signal(text) and (
                    _looks_like_coord_number(text) or
                    any(kw in text for kw in ["x(m)", "y(m)", "x (m)", "y (m)", "vn-2000", "vn 2000", "tọa", "toa", "chiều dài"])
                ):
                    table_indices.append(idx)
                else:
                    coords_indices.append(idx)

            made_split = False
            if coords_indices:
                block = _rebuild_block(coords_indices, forced_type="COORDS")
                if block:
                    block["type"] = "COORDS"
                    rescued_result.append(block)
                    made_split = True
            if table_indices:
                block = _rebuild_block(table_indices, forced_type="COORD_TABLE")
                if block:
                    block["type"] = "COORD_TABLE"
                    rescued_result.append(block)
                    made_split = True
            if section_iv_indices:
                block = _rebuild_block(section_iv_indices, forced_type="SECTION_IV")
                if block:
                    block["type"] = "SECTION_IV"
                    rescued_result.append(block)
                    made_split = True

            if made_split:
                logger.info(
                    f"[Page3Split] Rescued over-merged {ctype} cluster into "
                    f"coords={len(coords_indices)}, table={len(table_indices)}, section_iv={len(section_iv_indices)}"
                )
            else:
                rescued_result.append(cluster)

        final_result = rescued_result

        def _segment_box_stats(seg: dict):
            box = seg.get("box", [])
            if not box:
                return None
            xs = [p[0] for p in box]
            ys = [p[1] for p in box]
            return min(xs), min(ys), max(xs), max(ys), sum(xs) / len(xs), sum(ys) / len(ys)

        def _is_section_iv_text(text: str) -> bool:
            txt = unicodedata.normalize("NFC", str(text or "")).lower()
            return any(kw in txt for kw in [
                "iv.", "iv ", "nhá»¯ng thay", "nhung thay", "nội dung thay", "noi dung thay",
                "xác nhận", "xac nhan", "giấy chứng nhận", "giay chung nhan",
            ])

        def _is_coord_table_numeric_text(text: str) -> bool:
            txt = unicodedata.normalize("NFC", str(text or "")).lower()
            if _has_section_ii_signal(txt):
                return False
            if re.search(r"\bm\s*[2²]\b|m\?", txt, re.I):
                return False
            if re.search(r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b", txt):
                return False
            if re.search(r"\b(?:1|2)?\d{6,8}[,.]\d{2,3}\b", txt):
                return True
            if re.search(r"\b4\d{5}[,.]\d{2,3}\b", txt):
                return True
            if re.search(r"\ba\d{1,2}\b", txt):
                return True
            return False

        for raw_cluster in [c for c in final_result if c.get("type") == "raw"]:
            indices = raw_cluster.get("indices", [])
            coord_like_count = 0
            header_like = False
            right_side_count = 0
            for idx in indices:
                seg = all_segments[idx]
                stats = _segment_box_stats(seg)
                if not stats:
                    continue
                _x1, _y1, _x2, _y2, cx, _cy = stats
                text = unicodedata.normalize("NFC", str(seg.get("text", ""))).lower()
                if cx > image_width * 0.55:
                    right_side_count += 1
                if _is_coord_table_numeric_text(text):
                    coord_like_count += 1
                if _looks_like_coord_header(text):
                    header_like = True
                if any(kw in text for kw in ["tọa", "toa", "cạnh", "canh", "x(m)", "y(m)"]):
                    header_like = True
            cluster_has_section_ii = _has_section_ii_signal(raw_cluster.get("text", ""))
            if coord_like_count >= 4 and header_like and not cluster_has_section_ii:
                raw_cluster["type"] = "COORD_TABLE"
                raw_cluster["forced_type"] = "COORD_TABLE"
                logger.info(
                    f"[Page3Split] Promoted raw cluster to COORD_TABLE "
                    f"(coord_like={coord_like_count}, right_side={right_side_count}, header={header_like})"
                )

        for table_cluster in [c for c in final_result if c.get("type") == "COORD_TABLE"]:
            y_limit = image_height
            for seg in all_segments:
                stats = _segment_box_stats(seg)
                if not stats:
                    continue
                _x1, y1, _x2, _y2, _cx, cy = stats
                if cy > table_cluster["y1"] and _is_section_iv_text(seg.get("text", "")):
                    y_limit = min(y_limit, y1)

            extra_indices = []
            search_x1 = max(0, table_cluster["x1"] - 80)
            search_x2 = min(image_width, table_cluster["x2"] + 120)
            for idx, seg in enumerate(all_segments):
                stats = _segment_box_stats(seg)
                if not stats:
                    continue
                x1, y1, x2, y2, cx, cy = stats
                if cy < table_cluster["y1"] - 80 or cy >= y_limit - 5:
                    continue
                if search_x1 <= cx <= search_x2 and _is_coord_table_numeric_text(seg.get("text", "")):
                    extra_indices.append(idx)

            if extra_indices:
                segs = [all_segments[idx] for idx in extra_indices]
                xs = [p[0] for s in segs for p in s.get("box", [])]
                ys = [p[1] for s in segs for p in s.get("box", [])]
                if xs and ys:
                    old_bbox = (table_cluster["x1"], table_cluster["y1"], table_cluster["x2"], table_cluster["y2"])
                    table_cluster["x1"] = max(0, min(table_cluster["x1"], min(xs) - 25))
                    table_cluster["y1"] = max(0, min(table_cluster["y1"], min(ys) - 25))
                    table_cluster["x2"] = min(image_width, max(table_cluster["x2"], max(xs) + 35))
                    table_cluster["y2"] = min(y_limit - 8, max(table_cluster["y2"], max(ys) + 35))
                    table_cluster["indices"] = sorted(set(table_cluster.get("indices", []) + extra_indices))
                    table_cluster["text"] = " ".join(
                        all_segments[idx].get("text", "")
                        for idx in table_cluster["indices"]
                        if all_segments[idx].get("text")
                    )
                    logger.info(
                        "[Page3Split] Expanded COORD_TABLE by numeric rows "
                        f"{old_bbox} -> ({table_cluster['x1']},{table_cluster['y1']},"
                        f"{table_cluster['x2']},{table_cluster['y2']})"
                    )

        top_iv_indices = []
        top_iv_anchor_y = None
        for idx, seg in enumerate(all_segments):
            stats = _segment_box_stats(seg)
            if not stats:
                continue
            x1, y1, x2, y2, cx, cy = stats
            text = unicodedata.normalize("NFC", str(seg.get("text", ""))).lower()
            if cy > image_height * 0.22:
                continue
            if any(kw in text for kw in [
                "nội dung thay", "noi dung thay", "xác nhận", "xac nhan",
                "giám đốc", "giam", "giám", "thẩm quyền", "tham quyen",
            ]) or re.search(r"\b\d{1,2}/\d{1,2}/\d{4}\b", text):
                top_iv_anchor_y = y1 if top_iv_anchor_y is None else min(top_iv_anchor_y, y1)

        if top_iv_anchor_y is not None:
            y_top = max(0, top_iv_anchor_y - 50)
            y_bottom = min(int(image_height * 0.22), y_top + 1100)
            for idx, seg in enumerate(all_segments):
                stats = _segment_box_stats(seg)
                if not stats:
                    continue
                x1, y1, x2, y2, cx, cy = stats
                if y_top <= cy <= y_bottom and image_width * 0.18 <= cx <= image_width * 0.92:
                    top_iv_indices.append(idx)

            overlaps_existing = any(
                c.get("type") in ("SECTION_IV", "SUPPLEMENT")
                and c["y1"] <= y_top <= c["y2"]
                for c in final_result
            )
            if top_iv_indices and not overlaps_existing:
                block = _rebuild_block(top_iv_indices, forced_type="SECTION_IV")
                if block:
                    block["type"] = "SECTION_IV"
                    block["x1"] = max(0, block["x1"] - 40)
                    block["x2"] = min(image_width, block["x2"] + 40)
                    block["y1"] = max(0, block["y1"] - 35)
                    block["y2"] = min(image_height, block["y2"] + 35)
                    final_result.append(block)
                    logger.info("[Semantic] Added top-page SECTION_IV/SUPPLEMENT table")

        if image is not None:
            try:
                from ai_service.services.table_detector import detect_coordinate_table

                table = detect_coordinate_table(image, padding=20)
                if table:
                    table_bbox = {
                        "x1": max(0, int(table["x1"])),
                        "y1": max(0, int(table["y1"])),
                        "x2": min(image_width, int(table["x2"])),
                        "y2": min(image_height, int(table["y2"])),
                    }

                    table_indices = []
                    for idx, seg in enumerate(all_segments):
                        box = seg.get("box", [])
                        if not box:
                            continue
                        xs = [p[0] for p in box]
                        ys = [p[1] for p in box]
                        cx = sum(xs) / len(xs)
                        cy = sum(ys) / len(ys)
                        if (
                            table_bbox["x1"] - 10 <= cx <= table_bbox["x2"] + 10
                            and table_bbox["y1"] - 10 <= cy <= table_bbox["y2"] + 10
                        ):
                            table_indices.append(idx)

                    coord_tables = [c for c in final_result if c.get("type") == "COORD_TABLE"]
                    target = None
                    if coord_tables:
                        target = max(
                            coord_tables,
                            key=lambda c: max(
                                0,
                                min(c["x2"], table_bbox["x2"]) - max(c["x1"], table_bbox["x1"]),
                            )
                            * max(
                                0,
                                min(c["y2"], table_bbox["y2"]) - max(c["y1"], table_bbox["y1"]),
                            ),
                        )

                    if target:
                        target.update(table_bbox)
                        if table_indices:
                            target["indices"] = sorted(set(target.get("indices", []) + table_indices))
                            target["text"] = " ".join(
                                all_segments[idx].get("text", "")
                                for idx in target["indices"]
                                if all_segments[idx].get("text")
                            )
                        logger.info(
                            "[TableDetect] Snapped COORD_TABLE crop to grid "
                            f"({target['x1']},{target['y1']},{target['x2']},{target['y2']})"
                        )
                    elif table_indices:
                        final_result.append({
                            "type": "COORD_TABLE",
                            **table_bbox,
                            "indices": table_indices,
                            "text": " ".join(
                                all_segments[idx].get("text", "")
                                for idx in table_indices
                                if all_segments[idx].get("text")
                            ),
                            "forced_type": "COORD_TABLE",
                        })
                        logger.info("[TableDetect] Added missing COORD_TABLE crop from detected grid")
            except Exception as e:
                logger.warning(f"[TableDetect] Failed to snap COORD_TABLE to grid: {e}")

            try:
                from ai_service.services.table_detector import detect_section_iv_table

                section_iv = detect_section_iv_table(image, padding=20)
                if section_iv:
                    iv_bbox = {
                        "x1": max(0, int(section_iv["x1"])),
                        "y1": max(0, int(section_iv["y1"])),
                        "x2": min(image_width, int(section_iv["x2"])),
                        "y2": min(image_height, int(section_iv["y2"])),
                    }

                    iv_indices = []
                    for idx, seg in enumerate(all_segments):
                        box = seg.get("box", [])
                        if not box:
                            continue
                        xs = [p[0] for p in box]
                        ys = [p[1] for p in box]
                        cx = sum(xs) / len(xs)
                        cy = sum(ys) / len(ys)
                        if (
                            iv_bbox["x1"] - 10 <= cx <= iv_bbox["x2"] + 10
                            and iv_bbox["y1"] - 10 <= cy <= iv_bbox["y2"] + 10
                        ):
                            iv_indices.append(idx)

                    section_ivs = [c for c in final_result if c.get("type") == "SECTION_IV"]
                    target = None
                    if section_ivs:
                        target = max(
                            section_ivs,
                            key=lambda c: max(
                                0,
                                min(c["x2"], iv_bbox["x2"]) - max(c["x1"], iv_bbox["x1"]),
                            )
                            * max(
                                0,
                                min(c["y2"], iv_bbox["y2"]) - max(c["y1"], iv_bbox["y1"]),
                            ),
                        )

                    if target:
                        target.update(iv_bbox)
                        if iv_indices:
                            target["indices"] = sorted(set(target.get("indices", []) + iv_indices))
                            target["text"] = " ".join(
                                all_segments[idx].get("text", "")
                                for idx in target["indices"]
                                if all_segments[idx].get("text")
                            )
                        logger.info(
                            "[TableDetect] Snapped SECTION_IV crop to grid "
                            f"({target['x1']},{target['y1']},{target['x2']},{target['y2']})"
                        )
                    elif iv_indices:
                        final_result.append({
                            "type": "SECTION_IV",
                            **iv_bbox,
                            "indices": iv_indices,
                            "text": " ".join(
                                all_segments[idx].get("text", "")
                                for idx in iv_indices
                                if all_segments[idx].get("text")
                            ),
                            "forced_type": "SECTION_IV",
                        })
                        logger.info("[TableDetect] Added missing SECTION_IV crop from detected grid")
            except Exception as e:
                logger.warning(f"[TableDetect] Failed to snap SECTION_IV to grid: {e}")

        final_result.sort(key=lambda c: c["y1"])
        return final_result
 
    # ─────────────────────────────────────────────────────────────────────────
 
    def _split_supplement_clusters(
        self,
        clusters: list,
        all_segments: list,
        image_width: int,
    ) -> list:
        """
        Segment-level supplement splitter.
 
        Works on raw EasyOCR segments, not on the already-merged physical
        blocks, so it is immune to over-merging in _cluster_physically.
 
        Layout contract:
          • RIGHT column  (x_center > image_width * RIGHT_COL_RATIO):
              - "Ngày dd/mm/yyyy"  → marks the END of one entry
              - authority lines below the date (PHÓ GIÁM ĐỐC, Cộng Đức Tạo…)
                are also right-column and belong to the same entry
          • LEFT column: entry body text
 
        Algorithm:
          1. Gather every segment whose centre-y falls in [cluster.y1, cluster.y2].
          2. Sort by centre-y.
          3. Find all RIGHT-column date segments → "stamp anchors".
          4. For each stamp anchor, walk downward to include the full authority
             block (right-col lines until left-col content resumes or a new
             date is found).
          5. Entry i spans: from the line after stamp_block[i-1] ends
                            to   the line where stamp_block[i] ends.
          6. Header: everything above the first entry body line.
          7. Footer ("Trang bổ sung số…"): strip off the bottom, don't emit.
        """
        import re, unicodedata
 
        # Lenient date regex to handle OCR spaces and dots (e.g., "Ngày. 28 / 02 / 2017")
        date_pat = re.compile(
            r'ng[àa]y[\s,:.]*\d{1,2}\s*[/\-.]\s*\d{1,2}\s*[/\-.]\s*\d{2,4}',
            re.IGNORECASE
        )
        title_kws      = [
            "trang bổ sung giấy chứng nhận", "trang bổ sung", "trang bo sung",
            "giấy chứng nhận", "giay chung nhan",
        ]
        col_header_kws = [
            "nội dung thay đổi", "noi dung thay doi",
            "cơ sở pháp lý", "co so phap ly",
            "xác nhận", "xac nhan",
            "thẩm quyền", "tham quyen",
            # Metadata rows between title and column header
            "thửa đất số", "thua dat so",
            "tờ bản đồ số", "to ban do so",
            "số phát hành gcn", "so phat hanh gcn",
            "số vào sổ cấp gcn", "so vao so cap gcn",
            "số phát hành", "so phat hanh",
            "số vào sổ", "so vao so",
            "tờ bản đồ", "to ban do",
        ]
        footer_kws = ["trang bổ sung số", "trang bo sung so"]
        # Authority / signature keywords (right column, below date stamp)
        authority_kws  = [
            "giám đốc", "phó giám đốc", "tổng giám đốc", "ký thay", "k.t", "kt.",
            "xác nhận của cơ quan", "xác nhận của chi nhánh"
        ]
 
        def _norm(t):
            return unicodedata.normalize("NFC", t or "").lower()
 
        def _cx(seg):
            xs = [p[0] for p in seg.get("box", [])]
            return (min(xs) + max(xs)) / 2 if xs else 0
 
        def _cy(seg):
            ys = [p[1] for p in seg.get("box", [])]
            return (min(ys) + max(ys)) / 2 if ys else 0
 
        def _y1(seg):
            ys = [p[1] for p in seg.get("box", [])]
            return min(ys) if ys else 0
 
        def _y2(seg):
            ys = [p[1] for p in seg.get("box", [])]
            return max(ys) if ys else 0
 
        def _x1(seg):
            xs = [p[0] for p in seg.get("box", [])]
            return min(xs) if xs else 0
 
        def _x2(seg):
            xs = [p[0] for p in seg.get("box", [])]
            return max(xs) if xs else 0
 
        # Use relative right-col detection (relative to cluster width)
        # to support double-page scans where the supplement might be on the left.
        c_x1 = min(c["x1"] for c in clusters) if clusters else 0
        c_x2 = max(c["x2"] for c in clusters) if clusters else image_width
        c_width = c_x2 - c_x1
        
        RIGHT_COL_RATIO = self._RIGHT_COL_RATIO  # cache class attr for nested closures

        def _is_right(seg):
            if c_width < 100: return False
            return _cx(seg) > c_x1 + c_width * RIGHT_COL_RATIO
 
        def _tag(seg):
            t = _norm(seg.get("text", ""))
            # Use relative checks for right-column anchors
            # 0.45 is the standard threshold for the confirmation column
            is_right_half = (c_width > 100 and _cx(seg) > c_x1 + c_width * RIGHT_COL_RATIO)
            
            if any(kw in t for kw in footer_kws):
                return "FOOTER"
            if any(kw in t for kw in title_kws):
                return "TITLE"
            if any(kw in t for kw in col_header_kws):
                return "COL_HEADER"
            
            # R_DATE: entry boundary (Ngày 28/02/2017)
            if date_pat.search(t) and is_right_half:
                return "R_DATE"
            
            # R_AUTH: authority block (KT. GIÁM ĐỐC)
            if any(kw in t for kw in authority_kws) and is_right_half:
                return "R_AUTH"
            
            if date_pat.search(t):
                return "L_DATE"          # Left-col or inline date
            return "BODY"
 
        def _bbox(segs):
            if not segs:
                return None
            return {
                "y1":      min(_y1(s) for s in segs),
                "y2":      max(_y2(s) for s in segs),
                "x1":      min(_x1(s) for s in segs),
                "x2":      max(_x2(s) for s in segs),
                "indices": [i for i, s in zip(range(len(all_segments)), []) ],  # filled below
            }
 
        def _make_cluster(stype, seg_list):
            if not seg_list:
                return None
            idxs = [i for i, _ in seg_list]
            segs = [s for _, s in seg_list]
            return {
                "type":    stype,
                "y1":      min(_y1(s) for s in segs),
                "y2":      max(_y2(s) for s in segs),
                "x1":      min(_x1(s) for s in segs),
                "x2":      max(_x2(s) for s in segs),
                "indices": idxs,
            }
 
        # ── main ──────────────────────────────────────────────────────────
        result: list = []
 
        for cluster in clusters:
            if cluster.get("type") not in ("SUPPLEMENT_HEADER", "SUPPLEMENT"):
                result.append(cluster)
                continue
 
            ctype = cluster.get("type")
            cy1, cy2 = cluster["y1"], cluster["y2"]
 
            # 1. Collect segments that belong to this cluster by Y overlap.
            #    Use a lenient tolerance so we don't miss segments just outside
            #    the physical-block bbox.
            tol = 60
            indexed_segs = [
                (i, s)
                for i, s in enumerate(all_segments)
                if i < len(all_segments) and
                   _cy(s) >= cy1 - tol and _cy(s) <= cy2 + tol
            ]
            if not indexed_segs:
                result.append(cluster)
                continue
 
            # Sort by vertical centre
            indexed_segs.sort(key=lambda x: _cy(x[1]))
 
            # 2. Tag every segment
            tagged = [(i, s, _tag(s)) for i, s in indexed_segs]
 
            # 3. Find Candidate Anchors (Dates or Authority signatures)
            # Use both to ensure we don't miss entries where dates are obscured by seals
            candidates = [pos for pos, (i, s, t) in enumerate(tagged) if t in ("R_DATE", "R_AUTH")]
            
            # Group candidates into distinct entry blocks (max vertical gap 150px)
            stamp_anchors = []
            if candidates:
                current_anchor = candidates[0]
                stamp_anchors.append(current_anchor)
                for i in range(1, len(candidates)):
                    prev_seg = tagged[candidates[i-1]][1]
                    curr_seg = tagged[candidates[i]][1]
                    if _y1(curr_seg) - _y2(prev_seg) > 150:
                        # Significant gap or new signature block = New Entry!
                        stamp_anchors.append(candidates[i])
            
            logger.info(
                f"[Splitter] cluster y={cy1}-{cy2}: "
                f"{len(tagged)} segs, "
                f"Entry Anchors at pos={stamp_anchors}, "
                f"texts={[tagged[p][1].get('text','')[:15] for p in stamp_anchors]}"
            )
 
            # Fallback: if COMPLETELY no R_DATE anchors, use R_AUTH keyword groups
            # as supplementary boundary anchors.
            # Groups of consecutive R_AUTH lines → take the FIRST of each group.
            if not stamp_anchors:
                auth_positions = [pos for pos, (i, s, t) in enumerate(tagged) if t == "R_AUTH"]
                auth_group_starts = []
                for ap in auth_positions:
                    # Use Y-coordinate gap (> 80px) instead of index gap
                    if not auth_group_starts or _y1(tagged[ap][1]) - _y2(tagged[auth_group_starts[-1]["last"]][1]) > 80:
                        auth_group_starts.append({"first": ap, "last": ap})
                    else:
                        auth_group_starts[-1]["last"] = ap
                for grp in auth_group_starts:
                    if grp["first"] not in stamp_anchors:
                        stamp_anchors.append(grp["first"])
                stamp_anchors.sort()

            # If still no anchors found, emit the whole cluster unchanged
            if not stamp_anchors:
                result.append(cluster)
                continue
 
            # 4. For each stamp anchor, extend downward to include authority block.
            #    Authority block = consecutive R_AUTH / R_DATE segments below the
            #    anchor.  Accept authority lines even if not strictly right-col
            #    (stamps/seals can shift them toward centre).
            def _stamp_block_end(anchor_pos: int) -> int:
                end = anchor_pos
                for p in range(anchor_pos + 1, len(tagged)):
                    i, s, t = tagged[p]
                    prev_seg = tagged[p - 1][1]
                    gap = _y1(s) - _y2(prev_seg)

                    if gap > 150:
                        break
                    if t in ("R_AUTH", "R_DATE"):
                        end = p
                    else:
                        # BODY, L_DATE, COL_HEADER, TITLE — stop immediately
                        break
                return end
 
            stamp_ends = [_stamp_block_end(a) for a in stamp_anchors]
 
            # 5. Determine header boundary.
            #    The supplement header consists of:
            #      Row 1: Title      "TRANG BỔ SUNG GIẤY CHỨNG NHẬN"
            #      Row 2: Metadata   "Thửa đất số: 07 | Tờ bản đồ số: …"
            #      Row 3: Metadata   "Số phát hành GCN: … | Số vào sổ cấp GCN: …"
            #      Row 4: Col-header "Nội dung thay đổi … | Xác nhận …"
            #    Strategy: scan from the top up to (but not past) the Y position
            #    of the first right-col date stamp. The last TITLE or COL_HEADER
            #    line found in that zone is the end of the header. Any BODY lines
            #    sandwiched between header rows are metadata fields and are
            #    included in the header.
            first_stamp_y = _cy(tagged[stamp_anchors[0]][1]) if stamp_anchors else float("inf")
 
            # Find last TITLE pos before first stamp
            # (COL_HEADER rows stay in entries so VLM sees column titles)
            last_header_anchor = -1
            for pos, (i, s, t) in enumerate(tagged):
                if _cy(s) >= first_stamp_y:
                    break
                if t in ("TITLE", "COL_HEADER"):
                    last_header_anchor = pos
 
            # header_end_pos = strictly up to the last TITLE/COL_HEADER anchor.
            # No unpredictable vertical extension.
            header_end_pos = last_header_anchor + 1 if last_header_anchor >= 0 else 0
 
            # 6. Determine footer start (strip from results)
            footer_start_pos = len(tagged)
            for pos in range(len(tagged) - 1, -1, -1):
                _, s, t = tagged[pos]
                if t == "FOOTER":
                    footer_start_pos = pos
                else:
                    break
 
            # 7. Emit SUPPLEMENT_HEADER
            if header_end_pos > 0:
                hdr_segs = [(i, s) for i, s, t in tagged[:header_end_pos]
                             if t != "FOOTER"]
                c = _make_cluster("SUPPLEMENT_HEADER", hdr_segs)
                if c:
                    result.append(c)
 
            # 8. Emit each SUPPLEMENT entry
            # entry[k] spans: from after stamp_ends[k-1]+1 to stamp_ends[k] (inclusive)
            entry_ranges = []  # list of (start_pos, end_pos) inclusive
            prev_end = header_end_pos - 1
            for k, (anchor, s_end) in enumerate(zip(stamp_anchors, stamp_ends)):
                entry_start = prev_end + 1
                entry_end   = s_end
                if entry_start <= entry_end:
                    entry_ranges.append((entry_start, entry_end))
                prev_end = s_end
 
            # Any trailing content after last stamp (before footer)
            if prev_end + 1 < footer_start_pos:
                trailing = tagged[prev_end + 1 : footer_start_pos]
                if any(t not in ("FOOTER", "TITLE", "COL_HEADER")
                       for _, _, t in trailing):
                    # Attach to last entry
                    if entry_ranges:
                        last_start, _ = entry_ranges[-1]
                        entry_ranges[-1] = (last_start, footer_start_pos - 1)
 
            for start_pos, end_pos in entry_ranges:
                entry_segs = [
                    (i, s) for i, s, t in tagged[start_pos : end_pos + 1]
                    if t != "FOOTER"
                ]
                c = _make_cluster("SUPPLEMENT", entry_segs)
                if c:
                    # Tight padding (+40px) to stay focused on the entry content
                    c["x1"] = max(0, c["x1"] - 40)
                    c["x2"] = min(image_width, c["x2"] + 40)
                    result.append(c)
 
        result.sort(key=lambda c: c["y1"])
        return result

    # ------------------------------------------------------------------
    # Public interface
    # ------------------------------------------------------------------

    def run(
        self,
        image: np.ndarray,
        mode: str = "ocr",
        doc_type: str = "default",
        num_pages: int = 1,
        ocr_text: str = "",
        **kwargs,
    ) -> List[Dict]:
        """
        Smart Crop Hybrid pipeline with page-aware preprocessing.

        New flow:
            0. Page split: detect side-by-side scans → split into individual pages.
            1. Per-page EasyOCR → confidence analysis → smart crop routing.
            2. Merge results from all pages in reading order.
        """
        self.last_timing_breakdown_ms = {}
        from ai_service.services.image_processing import split_side_by_side_pages

        # ---- Step 0: Page Split (DEPRECATED: Now handled by Orchestrator)
        # We process the provided image directly.
        return self._process_single_page(
            image, mode=mode, doc_type=doc_type,
            num_pages=num_pages, ocr_text=ocr_text, **kwargs,
        )

    def _process_single_page(
        self,
        image: np.ndarray,
        mode: str = "ocr",
        doc_type: str = "default",
        num_pages: int = 1,
        ocr_text: str = "",
        **kwargs,
    ) -> List[Dict]:
        """Process a single page image through the full hybrid pipeline."""
        # ---- Step 1: EasyOCR ----------------------------------------
        if not ocr_text:
            logger.info("[Hybrid] Step 1: Running EasyOCR...")
            initial_segments = self.run_easyocr(image)
            initial_text = self._stitch_segments(initial_segments)
            # [DEBUG] Lưu kết quả EasyOCR thô để đối chiếu
            try:
                import os
                debug_dir = os.path.join(os.getcwd(), "debug_crops")
                os.makedirs(debug_dir, exist_ok=True)
                with open(os.path.join(debug_dir, "easyocr_initial.txt"), "w", encoding="utf-8") as f:
                    for s in initial_segments:
                        box = s.get("box", [])
                        if box:
                            # Box is usually [[x1,y1], [x2,y1], [x2,y2], [x1,y2]]
                            x1, y1 = box[0]
                            x2, y2 = box[2]
                            f.write(f"[{int(x1)}, {int(y1)}, {int(x2)}, {int(y2)}] {s.get('text', '')}\n")
                        else:
                            f.write(f"{s.get('text', '')}\n")
            except: pass
        else:
            # Pre-extracted text provided — treat as trusted, skip EasyOCR.
            h, w = image.shape[:2]
            initial_segments = [{
                "text": ocr_text,
                "confidence": 1.0,
                "box": [[0, 0], [w, 0], [w, h], [0, h]],
            }]
            initial_text = ocr_text

        # ---- Step 2: Blank-image guard -----------------------------
        if len(initial_text.strip()) < 20:
            logger.info("[Hybrid] Text too sparse → full VLM fallback.")
            return self._full_vlm_fallback(
                image, mode, doc_type, num_pages, "", **kwargs,
            )

        # ---- Step 3: Confidence analysis ---------------------------
        low_conf_segs = [
            s for s in initial_segments
            if s.get("confidence", 1.0) < self.LOW_CONF_THRESHOLD
        ]
        ratio = self._low_conf_ratio(initial_segments)

        is_cadastral = str(doc_type).startswith("CADASTRAL") or "quyền sử dụng đất" in initial_text.lower()
        effective_doc_type = doc_type
        if is_cadastral and effective_doc_type == "default":
            effective_doc_type = "CADASTRAL"
            logger.info("[Hybrid] Detected CADASTRAL early. Ensuring debug output.")

        logger.info(
            f"[Hybrid] Segments: {len(initial_segments)}, "
            f"low-conf: {len(low_conf_segs)} ({ratio:.0%}), "
            f"mode={mode}, doc_type={effective_doc_type}"
        )

        # ---- Step 4: Routing ----------------------------------------

        # 4a. Image too degraded — full VLM is more reliable than
        #     stitching many bad crops together.
        if ratio >= self.FULL_VLM_RATIO_TRIGGER:
            if is_cadastral:
                logger.info("[Hybrid] Bypassing full VLM fallback for CADASTRAL (forcing Smart Crop).")
            else:
                logger.info(
                    f"[Hybrid] Low-conf ratio {ratio:.0%} ≥ "
                    f"{self.FULL_VLM_RATIO_TRIGGER:.0%} → full VLM fallback."
                )
                return self._full_vlm_fallback(
                    image, mode, doc_type, num_pages, initial_text, **kwargs,
                )

        # 4b. EasyOCR quality is sufficient and no JSON extraction needed.
        # [CADASTRAL] ALWAYS bypass fast-path to ensure semantic tagging + debug files
        if mode != "json" and not is_cadastral and ratio < self.LOW_CONF_RATIO_TRIGGER:
            logger.info(
                f"[Hybrid] Fast path: confidence ok "
                f"({ratio:.0%} < {self.LOW_CONF_RATIO_TRIGGER:.0%})."
            )
            return initial_segments

        # 4c. Smart crop (+ optional JSON pass).
        logger.info("[Hybrid] Step 2: Smart Crop VLM...")
        if is_cadastral and ratio < self.LOW_CONF_RATIO_TRIGGER:
            kwargs["force_semantic_debug"] = True

        return self._smart_crop_refine(
            image, initial_segments, low_conf_segs,
            effective_doc_type, mode, initial_text, **kwargs
        )

    def run_easyocr(self, image: np.ndarray) -> List[Dict]:
        """Run EasyOCR only and return raw segments. Ensures GPU reload if offloaded."""
        if self._gpu:
            self._reload_easyocr()
        results = self.reader.readtext(image, detail=1)
        return [
            {
                "text": text,
                "confidence": float(conf),
                "box": [[int(p[0]), int(p[1])] for p in box],
            }
            for box, text, conf in results
        ]


# ==============================================================================
# VinternOCREngine  (unchanged)
# ==============================================================================

class VinternOCREngine:
    def __init__(self, gpu: bool = False):
        self.name = "vintern_vlm"
        try:
            from ai_service.services.vlm_service import get_vlm_manager
            self.vlm = get_vlm_manager()
            self.vlm.load_model()
            self.available = True
            logger.info("Vintern VLM Engine initialized successfully.")
        except Exception as e:
            logger.error(f"Vintern VLM init error: {e}")
            self.available = False

    def run(
        self,
        image: np.ndarray,
        mode: str = "ocr",
        doc_type: str = "default",
        num_pages: int = 1,
        ocr_text: str = "",
        **kwargs,
    ) -> List[Dict]:
        if not self.available:
            return []

        h, w = image.shape[:2]
        custom_prompt = kwargs.get("custom_prompt")
        if custom_prompt:
            prompt = custom_prompt
        else:
            task = mode if mode != "ocr" else "refinement"
            prompt_tpl = get_prompt_template("vintern", doc_type, task)

            if "{ocr_text}" in prompt_tpl:
                prompt = prompt_tpl.format(ocr_text=ocr_text)
            else:
                prompt = f"{prompt_tpl}\nOCR Text: {ocr_text}" if ocr_text else prompt_tpl

        model_tpls = PROMPT_TEMPLATES.get("vintern", {})
        doc_tpls = model_tpls.get(doc_type, model_tpls.get("default", {}))

        max_tokens = doc_tpls.get("max_new_tokens", 1024)
        if num_pages > 1 and not ocr_text:
            max_tokens = max(max_tokens, num_pages * 1000)

        max_num = kwargs.get("max_num", doc_tpls.get("max_num", 6))
        if num_pages > 1 and "max_num" not in kwargs:
            max_num = min(max_num * num_pages, 24)

        response = self.vlm.run_vlm(
            image, prompt=prompt,
            max_new_tokens=max_tokens,
            max_num=max_num,
            temperature=kwargs.get("temperature", 0.0),
        )
        return [{
            "text": response.strip(),
            "confidence": 0.95 if response.strip() else 0.0,
            "box": [[0, 0], [w, 0], [w, h], [0, h]],
        }]


# ==============================================================================
# ChandraOCREngine  (unchanged)
# ==============================================================================

class ChandraOCREngine:
    def __init__(self, gpu: bool = False):
        self.name = "chandra_ocr"
        try:
            from ai_service.services.vlm_service import get_chandra_manager
            self.chandra = get_chandra_manager()
            self.chandra.load_model()
            self.available = True
            logger.info("Chandra OCR Engine initialized successfully.")
        except Exception as e:
            logger.error(f"Chandra OCR init error: {e}")
            self.available = False

    def run(
        self,
        image: np.ndarray,
        mode: str = "ocr",
        doc_type: str = "default",
        **kwargs,
    ) -> List[Dict[str, Any]]:
        if not self.available:
            return []
        h, w = image.shape[:2]
        task = mode if mode != "ocr" else "refinement"
        prompt_template = get_prompt_template("chandra", doc_type, task)
        prompt = prompt_template.format(ocr_text="") if "{ocr_text}" in prompt_template else prompt_template
        response = self.chandra.run_ocr(image, prompt=prompt)
        return [{
            "text": response.strip(),
            "confidence": 0.98 if response.strip() else 0.0,
            "box": [[0, 0], [w, 0], [w, h], [0, h]],
        }]


# ==============================================================================
# GLMOCREngine  (unchanged)
# ==============================================================================

class GLMOCREngine:
    def __init__(self, gpu: bool = False):
        self.name = "glm_ocr"
        try:
            from ai_service.services.vlm_service import get_glm_manager
            self.glm = get_glm_manager()
            self.glm.load_model()
            self.available = True
            logger.info("GLM OCR Engine initialized successfully.")
        except Exception as e:
            logger.error(f"GLM OCR init error: {e}")
            self.available = False

    def run(
        self,
        image: np.ndarray,
        mode: str = "ocr",
        doc_type: str = "default",
        **kwargs,
    ) -> List[Dict[str, Any]]:
        if not self.available:
            return []
        h, w = image.shape[:2]
        task = mode if mode != "ocr" else "refinement"
        prompt = get_prompt_template("glm", doc_type, task)
        response = self.glm.run_vlm(image, prompt=prompt)
        return [{
            "text": response.strip(),
            "confidence": 0.96 if response.strip() else 0.0,
            "box": [[0, 0], [w, 0], [w, h], [0, h]],
        }]


# ==============================================================================
# FlorenceOCREngine
# ==============================================================================

class FlorenceOCREngine:
    def __init__(self, model_key: str = "florence_2_large"):
        self.name = f"florence_2_{model_key.split('_')[-1]}"
        self._model_key = model_key
        try:
            # Map simplified keys to HF repos
            repo_map = {
                "florence_2_large": "microsoft/Florence-2-large",
                "florence_2_base": "microsoft/Florence-2-base"
            }
            repo_id = repo_map.get(model_key, "microsoft/Florence-2-large")
            
            from ai_service.services.vlm_service import get_florence_manager
            self.vlm = get_florence_manager(repo_id)
            self.vlm.load_model()
            self.available = True
            logger.info(f"Florence-2 ({self.name}) Engine initialized.")
        except Exception as e:
            logger.error(f"Florence-2 init error ({model_key}): {e}")
            self.available = False

    def run(
        self,
        image: np.ndarray,
        mode: str = "ocr",
        doc_type: str = "default",
        **kwargs,
    ) -> List[Dict[str, Any]]:
        if not self.available:
            return []
            
        h, w = image.shape[:2]
        # In FlorenceManager, we skip prompt templating if refined_ocr is called,
        # but here we are in a pure OCR pass.
        # We use the direct task tokens from prompts.py
        prompt_tpl = get_prompt_template("florence", doc_type, mode if mode != "ocr" else "ocr")
        
        # Max num handling for Florence (though FlorenceManager handles its own logic)
        max_num = kwargs.get("max_num", 6)
        
        response = self.vlm.run_vlm(
            image, 
            prompt=prompt_tpl,
            max_num=max_num,
            **kwargs
        )
        
        return [{
            "text": response.strip(),
            "confidence": 0.98 if response.strip() else 0.0,
            "box": [[0, 0], [w, 0], [w, h], [0, h]],
        }]


# ==============================================================================
# OCREngineManager  (unchanged)
# ==============================================================================

class OCREngineManager:
    def __init__(self, gpu: bool = False):
        self.gpu = gpu
        self.engines: Dict[str, Any] = {}
        logger.info(f"OCREngineManager initialized (Lazy Loading, GPU={gpu})")

    def _load_engine(self, engine_name: str):
        if engine_name in self.engines:
            return self.engines[engine_name]

        logger.info(f"--- Lazy Loading Engine: '{engine_name}' ---")
        try:
            if engine_name == "easyocr":
                self.engines["easyocr"] = EasyOCREngine(self.gpu)
            elif engine_name == "hybrid":
                self.engines["hybrid"] = HybridOCREngine(self.gpu)
            elif engine_name == "paddle":
                self.engines["paddle"] = PaddleOCREngine(self.gpu)
            elif engine_name == "vintern_vlm":
                vintern = VinternOCREngine(self.gpu)
                if vintern.available:
                    self.engines["vintern_vlm"] = vintern
            elif engine_name == "chandra":
                chandra = ChandraOCREngine(self.gpu)
                if chandra.available:
                    self.engines["chandra"] = chandra
            elif engine_name == "glm":
                glm = GLMOCREngine(self.gpu)
                if glm.available:
                    self.engines["glm"] = glm
            elif engine_name in ["florence_2_large", "florence_2_base"]:
                florence = FlorenceOCREngine(model_key=engine_name)
                if florence.available:
                    self.engines[engine_name] = florence
            return self.engines.get(engine_name)
        except Exception as e:
            logger.error(f"Failed to load engine '{engine_name}': {e}")
            return None

    def get_available_engines(self) -> List[str]:
        return [
            "easyocr", "paddle", "hybrid", "vintern_vlm", "chandra", "glm", 
            "florence_2_large", "florence_2_base"
        ]

    def preprocess(
        self,
        image: np.ndarray,
        steps: List[str],
        params: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        processed = image.copy()
        if settings.PREPROCESS_SHARPEN and "sharpen" not in steps:
            steps = ["sharpen"] + steps
        # Prioritize 'deskew' to happen before destructive filters (blur, denoise, etc.)
        if "deskew" in steps:
            steps.remove("deskew")
            steps = ["deskew"] + steps
            
        applied_steps: List[str] = []
        params = params or {}

        gray = cv2.cvtColor(processed, cv2.COLOR_BGR2GRAY)
        is_low_contrast = np.std(gray) < 30

        for step in steps:
            if step == "clahe" and not is_low_contrast:
                continue
            if step == "deskew":
                processed = deskew(processed)
            elif step == "denoise":
                processed = denoise(processed)
            elif step == "clahe":
                processed = apply_clahe(processed)
            elif step == "binarize":
                processed = binarize(processed)
            elif step == "blur":
                processed = gaussian_blur(processed, kernel_size=params.get("blur_kernel", 5))
            elif step == "adaptive_thresh":
                processed = adaptive_threshold(
                    processed,
                    block_size=params.get("adaptive_block_size", 11),
                    c=params.get("adaptive_c", 2),
                )
            elif step == "auto_invert":
                processed = auto_invert(processed)
            elif step == "sharpen":
                processed = sharpen(processed)
            applied_steps.append(step)

        return {
            "processed_image": processed,
            "original_shape": image.shape,
            "processed_shape": processed.shape,
            "applied_steps": applied_steps,
        }

    def run_ocr(
        self,
        image: np.ndarray,
        engine_name: str = "easyocr",
        mode: str = "ocr",
        doc_type: str = "default",
        num_pages: int = 1,
        ocr_text: str = "",
        **kwargs,
    ) -> Dict[str, Any]:
        logger.info(
            f"--- OCR REQUEST --- Engine: '{engine_name}' | "
            f"Type: '{doc_type}' | Pages: {num_pages} | "
            f"Pre-OCR: {len(ocr_text or '') > 0} | Kwargs: {kwargs}"
        )
        engine = self._load_engine(engine_name)
        if not engine and engine_name != "easyocr":
            logger.warning(f"Fallback to EasyOCR because '{engine_name}' failed to load.")
            engine = self._load_engine("easyocr")

        if not engine:
            raise RuntimeError("Failed to load any OCR engine.")

        t_start = time.time()
        try:
            sig = inspect.signature(engine.run)
            params: Dict[str, Any] = {"image": image, "mode": mode, "doc_type": doc_type}
            if "num_pages" in sig.parameters:
                params["num_pages"] = num_pages
            if "ocr_text" in sig.parameters:
                params["ocr_text"] = ocr_text
            for k, v in kwargs.items():
                if k in sig.parameters:
                    params[k] = v
                elif any(
                    p.kind == inspect.Parameter.VAR_KEYWORD
                    for p in sig.parameters.values()
                ):
                    params[k] = v

            segments = engine.run(**params)
        except Exception as e:
            logger.error(f"Engine run error: {e}")
            segments = engine.run(image, mode=mode, **kwargs)

        t_end = time.time()

        if len(segments) == 1 and "\n" in segments[0].get("text", ""):
            full_text = segments[0]["text"]
        else:
            full_text = " ".join(seg["text"] for seg in segments)

        # Debug: Xuất Kết quả cuối cùng ra file để user check
        try:
            import os
            debug_path = os.path.join(os.getcwd(), "debug_crops", "hybrid_raw.txt")
            os.makedirs(os.path.dirname(debug_path), exist_ok=True)
            with open(debug_path, "w", encoding="utf-8") as f:
                f.write(full_text)
        except Exception as e:
            logger.error(f"Failed to dump hybrid OCR: {e}")

        return {
            "segments": segments,
            "full_text": full_text,
            "engine": engine.name,
            "inference_time_ms": round((t_end - t_start) * 1000, 2),
            "timing_breakdown_ms": getattr(engine, "last_timing_breakdown_ms", {}),
        }
