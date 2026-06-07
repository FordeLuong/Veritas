import re
import cv2
import gc
import inspect
import logging
import time
from typing import Any, Dict, List, Optional

import numpy as np
import torch

import re, unicodedata, os, glob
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
# HybridOCREngine  â€”  Smart Crop edition
# ==============================================================================

class HybridOCREngine:
    """
    Smart Crop Hybrid Engine.

    Decision routing (in order):
      1. EasyOCR on full image â†’ per-segment confidence scores.
      2. Text too sparse (< 20 chars)?
             â†’ full-image VLM fallback (old behaviour).
      3. Low-conf ratio > FULL_VLM_RATIO_TRIGGER (65 %)?
             â†’ full-image VLM fallback (too degraded for smart crop).
      4. mode != "json"  AND  low-conf ratio < LOW_CONF_RATIO_TRIGGER (25 %)?
             â†’ return EasyOCR result (fast path, no VLM).
      5. Otherwise â†’ Smart Crop:
           a. Cluster low-conf segments into â‰¤ 3 regions.
           b. Crop each region + run VinternVLM(max_num=1) for refinement.
           c. Stitch refined text back into segment list.
           d. If mode == "json": one final VLM pass with stitched text
              at reduced max_num (JSON_MAX_NUM=4, was 12).

    Speed gains (typical A4 cadastral scan):
      Old JSON path  : EasyOCR(8s) + full VLM(80s)              â‰ˆ 88 s
      New JSON path  : EasyOCR(8s) + 3Ã—crop(15s) + JSON(25s)   â‰ˆ 48 s
      New OCR (good) : EasyOCR(8s)                               â‰ˆ  8 s
    """

    # ---- Routing thresholds -----------------------------------------------
    LOW_CONF_THRESHOLD = 0.60       # per-segment: below this â†’ "low confidence"
    LOW_CONF_RATIO_TRIGGER = 0.25   # smart-crop if > 25 % of segments are low-conf
    FULL_VLM_RATIO_TRIGGER = 0.90   # full-image VLM if > 90 % are low-conf

    # Labels that should be grouped into a single crop frame if they are close
    # SUPPLEMENT is intentionally excluded so each entry keeps its own crop box
    _SINGLE_FRAME_LABELS = ["SIGNATORY", "COORDS", "COORD_TABLE", "HEADER", "SUPPLEMENT_HEADER", "SECTION_I", "SECTION_II", "SECTION_IV"]

    # ---- VLM tile budget ---------------------------------------------------
    CROP_MAX_NUM = 1                # single tile per crop  â†’ fast (~5 s/crop)
    JSON_MAX_NUM = 4                # final JSON pass       â†’ was 12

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
                self.reader.detector.to("cpu")
                self.reader.recognizer.to("cpu")
                logger.info("[Hybrid] EasyOCR offloaded to CPU.")
        except Exception as e:
            logger.warning(f"[Hybrid] EasyOCR offload failed: {e}")

    def _reload_easyocr(self) -> None:
        try:
            if hasattr(self, "reader") and self._gpu:
                device = getattr(self.reader, "device", "cuda")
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

    @staticmethod
    def _strip_accents(s: str) -> str:
        s = unicodedata.normalize("NFD", s or "")
        return "".join(ch for ch in s if unicodedata.category(ch) != "Mn").lower()

    def _validate_vlm_output(self, cluster_type: str, vlm_text: str, context_text: str, doc_context: str, cluster_id: int) -> tuple[bool, str]:
        """
        [STEP 1] Multi-layer validation for VLM output.
        Returns (is_valid, reason)
        """
        # 1. Basic Junk Check (Image descriptions)
        junk_keywords = ["bá»©c áº£nh", "vÄƒn báº£n bao gá»“m", "tÃ i liá»‡u nÃ y", "áº£nh nÃ y cÃ³", "hÃ¬nh áº£nh cho tháº¥y", "Ä‘Ã¢y lÃ  má»™t trang"]
        if any(kw in vlm_text.lower()[:150] for kw in junk_keywords):
            return False, "image_description_hallucination"

        # 2. SUPPLEMENT Specific Validation
        if cluster_type == "SUPPLEMENT":
            # A. Year Anchor Validation (Â±10 years)
            vlm_years = re.findall(r"\b(19|20)\d{2}\b", vlm_text)
            ocr_years = re.findall(r"\b(19|20)\d{2}\b", doc_context)
            if vlm_years and ocr_years:
                max_ocr_year = max(int(y) for y in ocr_years)
                if any(abs(int(y) - max_ocr_year) > 10 for y in vlm_years):
                    return False, f"year_anomaly (VLM:{vlm_years} vs DocMax:{max_ocr_year})"
            
            # B. Forbidden Places (Anti-Hallucination for 1B model)
            forbidden = ["ÄÃ  Náºµng", "BÃ¬nh TrÆ°ng", "Há»“ ChÃ­ Minh", "HÃ  Ná»™i", "LÃ½ á»¨ng Thanh", "LÆ°Æ¡ng Ngá»c ThÃ nh"]
            for p in forbidden:
                if p.lower() in vlm_text.lower() and p.lower() not in doc_context.lower():
                    return False, f"forbidden_place_detected ({p})"
                
            # C. Length Heuristic
            if len(vlm_text) > len(context_text) * 2.5 and len(context_text) > 20:
                 return False, "excessive_length_ratio"

        return True, ""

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
        Phase 1 â€” per-region VLM refinement (max_num=1, one call per crop).
        Phase 2 â€” optional JSON extraction pass (max_num=4, one call total).
        """
        from ai_service.services.image_processing import (
            cluster_segments, crop_with_padding
        )

        refined_segments = list(all_segments)
        stitched_text = initial_text

        # ---- Step 0: Document Type (Always CADASTRAL per system design)
        if not doc_type or doc_type == "default":
            doc_type = "CADASTRAL"

        # ----------------------------------------------------------------
        # Step 1: Physical Clustering â†’ Semantic Tagging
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
            clusters = self._tag_semantically(physical_blocks, doc_type, all_segments, w, h)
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
                }

                for ci, cluster in enumerate(clusters):
                    # Filter out noise early: if it's 'raw' and very short, skip refinement
                    context_text = " ".join(all_segments[i]["text"] for i in cluster["indices"]).strip()
                    
                    # [USER REQUEST] For CADASTRAL, we want VLM to read ALL segments to ensure max accuracy
                    # even if OCR thought it was high confidence.
                    if doc_type == "CADASTRAL":
                         # We only skip truly empty blocks
                         if not context_text.strip():
                             continue
                    else:
                        # Standard optimization for other document types
                        if cluster.get("type") in ["HEADER", "COORDS"]:
                            logger.info(f"[SmartCrop] Cluster {ci} ({cluster.get('type')}): Skipping refinement per logic.")
                            continue
                        if cluster.get("type") == "raw" and len(context_text) < 15:
                            logger.info(f"[SmartCrop] Cluster {ci} (raw): Too short ({len(context_text)} chars), skipping.")
                            continue
                        
                    from ai_service.services.image_processing import crop_with_padding
                    crop_img, _ = crop_with_padding(
                        image, (cluster["x1"], cluster["y1"], cluster["x2"], cluster["y2"]),
                        padding=40,  # tight blocks from physical clustering
                    )
                    if crop_img is None or crop_img.size == 0: continue
                    
                    # Debug: Save crop
                    try:
                        import os
                        debug_dir = os.path.join(os.getcwd(), "debug_crops")
                        os.makedirs(debug_dir, exist_ok=True)
                        crop_name = f"crop_{ci}_{cluster.get('type', 'raw')}.png"
                        cv2.imwrite(os.path.join(debug_dir, crop_name), crop_img)
                    except Exception as e:
                        logger.warning(f"[SmartCrop] Failed to save debug crop: {e}")
                    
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
                        crop_result = vlm.run(
                            crop_img, mode=task_key, doc_type=doc_type,
                            ocr_text=context_text, max_num=crop_max_num
                        )
                        if not crop_result: continue

                        refined_text = crop_result[0].get("text", "").strip()
                        if not refined_text: continue

                        # [STEP 3] Validator
                        is_valid, reason = self._validate_vlm_output(cluster.get("type"), refined_text, context_text, initial_text, ci)
                        if not is_valid:
                            logger.warning(f"[SmartCrop] Cluster {ci} ({cluster.get('type')}) rejected: {reason}. Using original OCR.")
                            continue

                        # Log VLM output to markdown (User Request)
                        try:
                            md_path = os.path.join(debug_dir, crop_name.replace(".png", ".md"))
                            with open(md_path, "w", encoding="utf-8") as f:
                                f.write(refined_text)
                        except Exception as e:
                            logger.warning(f"[SmartCrop] Failed to save debug log: {e}")
                        positions = sorted(filter(
                            lambda p: p is not None,
                            (seg_id_to_idx.get(id(all_segments[i])) for i in cluster["indices"])
                        ))
                        if not positions: continue

                        refined_segments[positions[0]] = {
                            "text": refined_text, "confidence": 0.95,
                            "box": [[cluster["x1"], cluster["y1"]], [cluster["x2"], cluster["y1"]],
                                    [cluster["x2"], cluster["y2"]], [cluster["x1"], cluster["y2"]]],
                            "source": f"vlm_{cluster.get('type', 'cluster')}",
                        }
                        for pos in positions[1:]: refined_segments[pos] = None

                        logger.info(f"[SmartCrop] Cluster {ci} ({cluster.get('type', 'raw')}): Refined.")
                    except Exception as e:
                        logger.error(f"[SmartCrop] Cluster {ci} failed: {e}")

                refined_segments = [s for s in refined_segments if s is not None]
                
                # If Cadastral, stitch with explicit section markers for the extractor
                if doc_type == "CADASTRAL":
                    sections_dict = {}
                    for s in refined_segments:
                        src = s.get("source", "raw").replace("vlm_", "").upper()
                        if src not in sections_dict: sections_dict[src] = []
                        sections_dict[src].append(s["text"])
                    
                    ordered_sections = ["SUPPLEMENT_HEADER", "HEADER", "SECTION_I", "SECTION_II", "COORDS", "COORD_TABLE", "SECTION_IV", "SUPPLEMENT", "SIGNATORY", "RAW", "CLUSTER"]
                    stitched_text = ""
                    for sec_name in ordered_sections:
                        if sec_name in sections_dict:
                            separator = "\n---\n" if sec_name == "SUPPLEMENT" else " "
                            stitched_text += f"\n[{sec_name}]\n" + separator.join(sections_dict[sec_name]) + "\n"
                    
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
                    json_result = vlm.run(
                        image,
                        mode="json",
                        doc_type=doc_type,
                        ocr_text=stitched_text,
                        max_num=self.JSON_MAX_NUM,
                    )
                    # If we got a JSON result, wrap it as a special segment
                    # instead of replacing the entire refined_segments list.
                    if json_result and len(json_result) > 0:
                        vlm_json_segment = {
                            "text": json_result[0]["text"],
                            "confidence": 0.99,
                            "source": "vlm_json_pass",
                            "box": [[0,0], [10,0], [10,10], [0,10]] # meta box
                        }
                except Exception as e:
                    logger.error(f"[SmartCrop] JSON pass failed: {e}")

        # Always return the granular refined segments
        # Append the JSON result as a hidden segment if it exists
        final_results = refined_segments
        if vlm_json_segment:
            final_results.append(vlm_json_segment)
            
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
    ) -> list:
        if not blocks or doc_type != "CADASTRAL":
            for blk in blocks:
                blk["type"] = "raw"
            return blocks

        

        _date_pat = re.compile(
            r'ng[Ã a]y[\s,:]*\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}',
            re.IGNORECASE,
        )

        sec_markers = [
            ("SECTION_IV", [
                "iv. nhá»¯ng thay Ä‘á»•i", "nhá»¯ng thay Ä‘á»•i sau khi", "nhung thay doi", "iv. nhung thay doi",
                "nhung thay Ä‘á»—i sau khi", "iv nhung thay", "nhÅ©ng thay Ä‘á»•i", "nhá»­ng thay Ä‘á»•i",
                "nhá»¯ng thay Ä‘Ã´i sau khi cáº¥p", "nhá»¯ng thay dá»•i", "thay Ä‘á»•i sau khi cáº¥p", "thay Ä‘Ã´i sau khi",
            ]),
            ("SUPPLEMENT_HEADER", [
                "trang bá»• sung giáº¥y chá»©ng nháº­n", "trang bá»• sung", "trang bo sung",
                "trang bÃ´ sung", "trang bá»“ sung", "trang b6 sung",
                "trang bá»• sung sá»‘", "trang bo sung so",
            ]),
            ("SECTION_I", [
                "i. ngÆ°á»i sá»­", "chá»§ sá»Ÿ há»¯u nhÃ ", "Ä‘á»‹a chá»‰ thÆ°á»ng trÃº", "cmnd sá»‘",
                "cÄƒn cÆ°á»›c cÃ´ng dÃ¢n", "nguoi su dung dat", "chu so há»¯u nha",
                "ngÆ°á»i sá»­ dung Ä‘áº¥t", "nguá»i sá»­ dá»¥ng", "ngÆ°á»i sá»­ dá»¥ng Ä‘áº¥t, chá»§ sá»Ÿ há»¯u",
                "nguoi su dung", "nguá»i su dung", "chá»§ sá»Ÿ há»¯u nhÃ  á»Ÿ vÃ  tÃ i sáº£n",
                "chu sá»Ÿ há»¯u nhÃ ", "bÃ :", "Ã´ng:", "bÃ  :", "Ã´ng :",
                "bÃ  vÅ©", "bÃ  nguyá»…n", "bÃ  tráº§n", "bÃ  lÃª", "bÃ  pháº¡m",
                "Ã´ng nguyá»…n", "Ã´ng tráº§n", "Ã´ng lÃª", "Ã´ng pháº¡m",
                "nÄƒm sinh:", "nam sinh:", "nÄƒm sinh", "nam sinh",
                "cccd sá»‘", "cccd s8", "cccd so", "cmnd s9", "cmnd so", "cmnd s0",
                "cmnd sá»‘:", "cccd sá»‘:", "giáº¥y cmnd", "giay cmnd",
                "Ä‘ja chi thuá»ng", "dia chi thuong tru", "Ä‘á»‹a chá»‰ thÆ°á»ng trÃº:",
                "Ä‘á»‹a chi thÆ°á»ng", "Ä‘ia chá»‰ thÆ°á»ng", "Ä‘/c thÆ°á»ng trÃº",
                "há»™ gia Ä‘Ã¬nh", "ho gia dinh", "há»™ Ã´ng", "há»™ bÃ ",
            ]),
            ("SECTION_II", [
                "ii. thá»­a Ä‘áº¥t", "1. thá»­a Ä‘áº¥t", "2. nhÃ  á»Ÿ", "thá»­a Ä‘áº¥t sá»‘", "diá»‡n tÃ­ch",
                "hinh thuc su dung", "muc dich su dung", "thua dat so", "dien tich",
                "il. thá»­a Ä‘áº¥t", "1l. thá»­a Ä‘áº¥t", "thá»­a Ä‘áº¥t, nhÃ  á»Ÿ vÃ  tÃ i sáº£n",
                "thá»­a Ä‘áº¥t, nhÃ  á»Ÿ váº± tÃ á»‰", "thá»­a dit sÃ³", "thá»©a Ä‘áº¥t", "thá»§a Ä‘áº¥t",
                "thua dat", "thua Ä‘at", "1 thá»©a Ä‘áº¥t", "1. thá»©a Ä‘áº¥t:",
                "tá» báº£n Ä‘á»“ sá»‘", "tá» bÃ¡n Ä‘Ã² sá»‘", "tá» ban Ä‘á»“", "to ban do so",
                "tá» báº£n dá»“ sÃ´", "diá»‡n tÃ­ch:", "dien tich:", "diÃªn tÃ­ch", "diin tch",
                "c) dien tich", "c) diá»‡n tÃ­ch", "hÃ¬nh thá»©c sá»­ dá»¥ng", "hinh tá»©c sá»­ dung",
                "hÃ¬nh thá»©c sá»­ dung", "hinh thuc su dung", "má»¥c Ä‘Ã­ch sá»­ dá»¥ng",
                "mpc dá»‰ch sá»­ Ä‘ung", "má»¥c dÃ­ch sá»­ dung", "muc dich su dung",
                "thá»i háº¡n sá»­ dá»¥ng", "thá»i han sá»­ dung", "thoi han su dung",
                "nguá»“n gá»‘c sá»­ dá»¥ng", "nguon goc su dung", "nguon gdc sÃ¹ dung",
                "nhÃ  á»Ÿ:", "nha o:", "loáº¡i nhÃ  á»Ÿ", "loai nhÃ  á»Ÿ", "loai nha o",
                "loáº¡i nhÃ  @", "loai nhd @", "nhÃ  á»Ÿ liÃªn kÃª", "nhÃ  á»Ÿ liÃ©n ke",
                "nhÃ  á»Ÿ riÃªng", "nha o rieng", "diá»‡n tÃ­ch xÃ¢y dá»±ng", "dien tich xay dung",
                "diá»‡n tÃ­ch xÃ¡y dumg", "diá»‡n tÃ­ch sÃ n", "dien tich san", "diin tch san",
                "hÃ¬nh thá»©c sá»Ÿ há»¯u", "hinh thuc so huu", "sá»Ÿ há»¯u riÃªng", "so huu rieng",
                "sá» hju ricng", "cáº¥p (háº¡ng)", "cap (hang)", "cÃ´ng trÃ¬nh xÃ¢y dá»±ng khÃ¡c",
                "rá»«ng sáº£n xuáº¥t", "rung san xuat", "cÃ¢y lÃ¢u nÄƒm", "cay lau nam",
            ]),
            ("HEADER", [
                "cá»™ng hÃ²a xÃ£ há»™i", "giáº¥y chá»©ng nháº­n quyá»n", "quyá»n sá»Ÿ há»¯u nhÃ ",
                "cong hoa xa hoi", "giay chung nhan", "doc lap - tu do", "cong hoa",
                "cá»™ng hÃ²a xÃ£ há»™i chá»§ nghÄ©a", "cong moa xÃ£ há»i", "cá»™ng hoÃ  xÃ£ há»™i",
                "giÃ¡y chá»©ng nháº­n", "giáº¥y chá»©ng nháº­n", "giay chung nhan quyen",
                "Ä‘á»™c láº­p", "dÃ´c lÃ¢p", "Ä‘Ã´c lÃ¢p", "doc lap", "tá»± do - háº¡nh phÃºc",
                "tá»± do", "hanh phuc", "quyá»n sá»­ dung Ä‘Ã¡t", "quyá»n sá»­ dá»¥ng Ä‘áº¥t",
                "quyá»n sá» há»¯u nháº£", "quyá»n sá»Ÿ há»¯u nhÃ  á»Ÿ vÃ  tÃ i sáº£n", "quyen so huu nha",
                "tÃ i sáº£n khÃ¡c gÃ¡n liá»n", "tai san khac gan lien",
            ]),
            ("SUPPLEMENT", [
                "tháº¿ cháº¥p báº±ng", "the chap bang", "bá»• sung nghÄ©a vá»¥", "bo sung nghia vu",
                "Ä‘Ã£ xÃ³a Ä‘Äƒng kÃ½", "da xoa dang ky", "xÃ³a Ä‘Äƒng kÃ½", "ná»™i dung Ä‘Ã£ Ä‘Äƒng kÃ½",
                "noi dung da dang ky", "trang bá»• sung sá»‘", "trang bo sung so",
                "ná»™i dung thay Ä‘á»•i", "noi dung thay doi", "cÆ¡ sá»Ÿ phÃ¡p lÃ½", "co so phap ly",
                "tháº¿ cháº¥p báº±ng quyá»n", "tháº¿ chÃ¢p ngÃ y", "the chap ngay", "xÃ³a dÄƒng kÃ½",
                "xoa dang ky", "ná»™i dung thay dá»•i", "ná»™i dung thay Ä‘Ã´i", "ngÃ¢n hÃ ng tmcp",
                "há»£p Ä‘á»“ng cÃ´ng chá»©ng", "hop dong cong chung", "phÃ²ng cÃ´ng chá»©ng",
                "chuyá»ƒn nhÆ°á»£ng cho", "chuyen nhuong cho", "chuyÃªn nhÆ°á»£ng cho",
                "chuyen nhuá»£ng cho",
            ]),
            ("COORD_TABLE", [
                "báº£ng liá»‡t kÃª tá»a Ä‘á»™", "tá»a Ä‘á»™ gÃ³c ranh", "há»‡ tá»a Ä‘á»™", "vn-2000",
                "vn 2000", "toa do goc ranh", "he toa do", "bang liet ke toa do",
                "Ä‘iá»ƒm", "x (m)", "y (m)", "cáº¡nh (m)", "báº£ng liá»‡t kÃª", "liet ke toa do",
                "toa do", "ranh", "Ä‘Ã´cÃ³c ranh", "tá»a Ä‘Ã´ gÃ³c", "tá»a dá»™ gÃ³c",
                "bang liet ke", "báº£ng liÃªt kÃª", "hÃª tá»a Ä‘á»™", "há»‡ toáº¡ Ä‘á»™", "vn 2000",
                "vn2000", "lx", "ly", "2357", "4716", "2358", "4717",
                "Ä‘á»‰nh", "tá»a Ä‘á»™", "x (m)", "y (m)", "cáº¡nh (m)"
            ]),
            ("COORDS", [
                "iii. sÆ¡ Ä‘á»“", "so do", "iii. so do", "iil. so do", "báº£n Ä‘á»“", "sÆ¡ Ä‘á»“",
                "táº§ng 1", "táº§ng lá»­ng", "táº§ng 2", "thá»• cÆ°", "sÃ¢n", "tÆ°á»ng gáº¡ch",
                "mÃ¡i tÃ´n", "sÆ¡ Ä‘á»“ thá»­a Ä‘áº¥t", "so do thua dat", "sÆ¡ Ä‘á»“ thá»­a",
                "so do thua", "iil. sÆ¡ Ä‘á»“", "111. sÆ¡ Ä‘á»“", "iil sÆ¡ Ä‘á»“ thá»­a Ä‘áº¥t",
                "tÃ¢ng 1", "tÃ¢ng lá»­ng", "tÃ¢ng 2", "táº§ng lÅ©ng", "táº©nglá»­ng",
                "sÆ¡ Ä‘á»“ thá»­a Ä‘áº¥t, nhÃ  á»Ÿ", "iii.", "iil.", "111.", "iii "
            ]),
            ("SIGNATORY", [
                "sá»Ÿ tÃ i nguyÃªn", "á»§y ban nhÃ¢n dÃ¢n", "vÄƒn phÃ²ng Ä‘Äƒng kÃ½",
                "sá»‘ vÃ o sá»• cáº¥p", "kt. giÃ¡m Ä‘á»‘c", "phÃ³ giÃ¡m Ä‘á»‘c", "giÃ¡m Ä‘á»‘c",
                "so vao so cap", "sá»Ÿtáº£i nguyÃªn", "sá»ŸtÃ i nguyÃªn", "sá»Ÿ táº£i nguyÃªn",
                "sá»Ÿ tai nguyÃªn", "so tai nguyen", "sá»Ÿ tÃ i nguyÃªn vÃ  mÃ´i trÆ°á»ng",
                "s8 vÃ o sÃ³ cáº¯p", "s8 vÃ o sá»• cáº¥p", "sá»‘ vÃ o so cáº¥p", "sá»‘ vÃ o sá»• cáº¥p gcn",
                "so vao so cap gcn", "tuq giÃ¡m Ä‘á»‘c", "tuq. giÃ¡m Ä‘á»‘c", "phÃ³ glÃ¡m Ä‘Ã³c",
                "pho giam doc", "phÃ³ giÃ¡m Ä‘á»‘cr", "giÃ¡m Ä‘á»‘c", "giam doc", "glÃ¡m Ä‘Ã³c",
                "rhÃ³ guÃ¡m poc", "kt giÃ¡m Ä‘á»‘c", "kt. giÃ¡m Ä‘á»‘c", "kt giam doc",
                "vÄƒn phÃ²ng Ä‘Ã¡ng kÃ½", "van phong dang kÃ½", "Ä‘áº¥t Ä‘ai tá»‰nh", "dat dai tinh",
                "tá»‰nh bÃ¬nh dÆ°Æ¡ng", "tinh binh duong", "tp há»“ chÃ­ minh", "tphá»“ chÃ­ minh",
                "thÃ nh phá»‘ há»“ chÃ­ minh",
            ]),
        ]

        # Branch gate: only enable aggressive Trang-3 COORD_TABLE priority
        # when we detect page-3 signals (III title + VN-2000-like numbers).
        _re_iii_gate = re.compile(r"\b(iii|iil|111)\b", re.I)
        _re_coord_gate = re.compile(r"\b(23[4-8]\d{4,6}|4[6-9]\d{4,6})([.,]\d+)?\b")
        has_iii_signal = any(
            _re_iii_gate.search(unicodedata.normalize("NFC", s.get("text", "")).lower()) or
            ("sơ đồ" in unicodedata.normalize("NFC", s.get("text", "")).lower())
            for s in all_segments
        )
        coord_seed_count = sum(
            1 for s in all_segments
            if _re_coord_gate.search(unicodedata.normalize("NFC", s.get("text", "")).lower())
        )
        is_page3_candidate = has_iii_signal and coord_seed_count >= 3

        for i, blk in enumerate(blocks):
            text_lower = unicodedata.normalize("NFC", blk["text"]).lower()
            detected   = None
            
            # [PRIORITY 1] COORD_TABLE: Detect keywords + High numeric density (Heatmap logic)
            if is_page3_candidate:
                coord_kws = ["Ä‘á»‰nh", "tá»a Ä‘á»™", "x (m)", "y (m)", "cáº¡nh (m)", "lx", "ly", "tá»a Ä‘á»™ Ä‘iá»ƒm", "báº£ng liá»‡t kÃª"]
                num_coord_style = len(re.findall(r"\d{6,8}", text_lower))
                if any(kw in text_lower for kw in coord_kws) or num_coord_style >= 2:
                    # If it has 6-8 digit numbers OR at least 2 long numbers (4+)
                    if num_coord_style >= 1 or len(re.findall(r"\d{4,}", text_lower)) >= 2:
                        detected = "COORD_TABLE"

            # [PRIORITY 2] Other markers
            if detected is None:
                for s_type, keywords in sec_markers:
                    if any(kw in text_lower for kw in keywords):
                        # Special check: SECTION_IV title shouldn't have too many numbers 
                        # (to avoid mislabeling tables as section titles)
                        if s_type == "SECTION_IV" and len(re.findall(r"\d{4,}", text_lower)) > 3:
                            continue
                            
                        if s_type == "HEADER":
                            owner_kws = ["Ã´ng:", "bÃ :", "Ã´ng :", "bÃ  :", "nÄƒm sinh", "cmnd", "cccd"]
                            parcel_kws = ["thá»­a Ä‘áº¥t sá»‘", "tá» báº£n Ä‘á»“", "thá»­a sá»‘", "tá» sá»‘", "diá»‡n tÃ­ch:"]
                            if any(okw in text_lower for okw in owner_kws) or any(pkw in text_lower for pkw in parcel_kws):
                                continue
                        detected = s_type
                        break

            # [PRIORITY 3] Date-based supplements
            if detected is None and _date_pat.search(text_lower):
                for j in range(i - 1, -1, -1):
                    ptype = blocks[j].get("type", "raw")
                    if ptype in ("SUPPLEMENT_HEADER", "SUPPLEMENT"):
                        detected = "SUPPLEMENT"
                        break
                    if ptype not in ("raw",): break

            if detected:
                blk["type"] = detected
            else:
                # [PRIORITY 4] Inheritance (Downward only)
                inherited = "raw"
                for j in range(i - 1, -1, -1):
                    prev     = blocks[j]
                    ov_start = max(blk["x1"], prev["x1"])
                    ov_end   = min(blk["x2"], prev["x2"])
                    overlap  = max(0, ov_end - ov_start)
                    min_w    = min(blk["x2"] - blk["x1"],
                                   prev["x2"] - prev["x1"]) or 1
                    y_gap    = max(0, blk["y1"] - prev["y2"])

                    if prev.get("type") == "HEADER" and any(kw in text_lower for kw in ["ngÆ°á»i sá»­ dá»¥ng", "chá»§ sá»Ÿ há»¯u"]):
                        break
                    if prev.get("type") == "SUPPLEMENT_HEADER" and y_gap > 30:
                        break
                    if prev.get("type") == "SECTION_II":
                        if y_gap > 150: break
                        if any(kw in text_lower for kw in ["nhá»¯ng thay Ä‘á»•i", "trang bá»• sung", "tháº¿ cháº¥p", "xÃ³a Ä‘Äƒng kÃ½"]):
                            break
                    
                    if prev.get("type") == "SECTION_IV":
                        # Safety: don't inherit SECTION_IV if this block looks like a diagram or table
                        if y_gap > 100: break
                        if any(kw in text_lower for kw in ["Ä‘á»‰nh", "tá»a Ä‘á»™", "sÆ¡ Ä‘á»“", "iii."]):
                            break

                blk["type"] = inherited

        # [REFINED] Phase 2.5: 'Seed-based Expansion' Grid for Trang 3
        y_iii = None   # Diagram Title (III)
        y_iv = None    # Changes Title (IV)
        
        re_iii = re.compile(r"^(iii|iil|1ii|lll|ll|ii)\b", re.I)
        re_iv  = re.compile(r"^(iv|lv|1v|v)\b", re.I)
        # VN-2000 specific: X approx 23xxxxxx, Y approx 4xxxxxxx
        re_coord = re.compile(r"\b(23[4-8]\d{4,6}|4[6-9]\d{4,6})([.,]\d+)?\b")

        # 1. Identify anchors first with strict rules
        for blk in blocks:
            txt = unicodedata.normalize("NFC", blk["text"]).lower()
            if (re_iii.search(txt) or "sÆ¡ Ä‘á»“" in txt) and y_iii is None:
                y_iii = blk["y1"]
            
            # Strict IV: Must not look like a table header
            if (re_iv.search(txt) or "nhá»¯ng thay Ä‘á»•i" in txt) and y_iv is None:
                if not any(kw in txt for kw in ["tá»a Ä‘á»™", "cáº¡nh (m)", "Ä‘á»‰nh", "x (m)", "y (m)", "vn-2000"]):
                    if len(re.findall(r"\d{4,}", txt)) < 3: # Section IV title shouldn't have many numbers
                        y_iv = blk["y1"]
        
        # Fallback for OCR-noisy "IV" title detection.
        if y_iv is None:
            for blk in sorted(blocks, key=lambda b: b["y1"]):
                txt = unicodedata.normalize("NFC", blk["text"]).lower()
                if any(kw in txt for kw in ["nhá»¯ng thay Ä‘á»•i", "nhung thay doi", "sau khi cáº¥p giáº¥y chá»©ng nháº­n"]):
                    if not any(kw in txt for kw in ["tá»a Ä‘á»™", "cáº¡nh (m)", "Ä‘á»‰nh", "x (m)", "y (m)", "vn-2000"]):
                        y_iv = blk["y1"]
                        logger.info(f"[GRID] Fallback IV anchor detected at y={int(y_iv)} from text='{blk['text'][:40]}'")
        # Hard fallback from all_segments (accent-insensitive), more robust than block OCR text.
        if y_iv is None:
            for seg in all_segments:
                txt_raw = seg.get("text", "")
                txt = self._strip_accents(txt_raw)
                if any(kw in txt for kw in ["nhung thay doi", "sau khi cap giay chung nhan"]):
                    if not any(kw in txt for kw in ["toa do", "canh (m)", "dinh", "x (m)", "y (m)", "vn-2000", "vn 2000"]):
                        y_iv = seg["box"][0][1]
                        logger.info(f"[GRID] Segment IV anchor detected at y={int(y_iv)} from text='{txt_raw[:40]}'")
                        break

                        break

        # 2. Identify coordinate seeds from ALL segments (more granular)
        table_seeds = []
        for seg in all_segments:
            txt = unicodedata.normalize("NFC", seg["text"]).lower()
            if re_coord.search(txt):
                seg_y = seg["box"][0][1]
                # PHáº¢I náº±m giá»¯a Section III vÃ  Section IV (an toÃ n sau tiÃªu Ä‘á» III +50px)
                if (y_iii is None or seg_y > y_iii + 50) and (y_iv is None or seg_y < y_iv - 10):
                    table_seeds.append(seg)
        
        # Only apply Trang-3 grid refinement when we really have Trang-3 anchors.
        # This keeps HEADER/SECTION_I/SECTION_II tagging intact on other pages.
        use_page3_grid = (y_iii is not None) and (len(table_seeds) > 0 or y_iv is not None)
        if use_page3_grid:
            actual_y_iii = y_iii if y_iii is not None else 0
            actual_y_iv  = y_iv if y_iv is not None else image_height
            
            # 3. Define Hot Zone from granular seeds
            table_zone = None
            if table_seeds:
                tx1 = min(s["box"][0][0] for s in table_seeds)
                ty1 = min(s["box"][0][1] for s in table_seeds)
                tx2 = max(s["box"][2][0] for s in table_seeds)
                ty2 = max(s["box"][2][1] for s in table_seeds)
                # Expand Zone to catch headers and labels
                table_zone = {"x1": tx1 - 80, "y1": ty1 - 150, "x2": tx2 + 50, "y2": ty2 + 30}
                # Try heatmap-driven connected component around seed centers.
                try:
                    debug_dir = os.path.join(os.getcwd(), "debug_crops")
                    hm_files = sorted(glob.glob(os.path.join(debug_dir, "heatmap_*.png")), key=os.path.getmtime, reverse=True)
                    if hm_files:
                        hm = cv2.imread(hm_files[0], cv2.IMREAD_COLOR)
                        if hm is not None:
                            hmh, hmw = hm.shape[:2]
                            hm_img = cv2.resize(hm, (image_width, image_height), interpolation=cv2.INTER_NEAREST) if (hmw != image_width or hmh != image_height) else hm
                            b, g, r = cv2.split(hm_img)
                            hot = ((r > 120) & (b < 100)).astype(np.uint8) * 255
                            hot = cv2.morphologyEx(hot, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8), iterations=1)
                            n_lbl, labels, stats, _ = cv2.connectedComponentsWithStats(hot, connectivity=8)
                            seed_centers = [((s["box"][0][0] + s["box"][2][0]) // 2, (s["box"][0][1] + s["box"][2][1]) // 2) for s in table_seeds]
                            picked = []
                            for cx, cy in seed_centers:
                                if 0 <= cx < image_width and 0 <= cy < image_height:
                                    lid = int(labels[cy, cx])
                                    if lid > 0:
                                        picked.append(lid)
                            if picked:
                                xs1, ys1, xs2, ys2 = [], [], [], []
                                for lid in sorted(set(picked)):
                                    x, y, w, h, area = stats[lid]
                                    if area < 50:
                                        continue
                                    xs1.append(x); ys1.append(y); xs2.append(x + w); ys2.append(y + h)
                                if xs1:
                                    table_zone = {"x1": min(xs1) - 20, "y1": min(ys1) - 40, "x2": max(xs2) + 20, "y2": max(ys2) + 20}
                                    logger.info(f"[GRID] Heatmap component zone from seeds: {table_zone} using {len(set(picked))} blobs")
                except Exception as e:
                    logger.warning(f"[GRID] Heatmap-seed zone failed, fallback rectangle used: {e}")
                logger.info(f"[GRID] Image Width: {image_width}. Found {len(table_seeds)} granular seeds. Zone: {table_zone}")
                for s in table_seeds[:10]: logger.info(f"  [SEED] '{s['text']}' at {s['box'][0][1]}")
            
            for blk in blocks:
                # A. Everything below IV title is SECTION_IV
                if y_iv is not None and blk["y1"] >= y_iv - 20:
                    blk["type"] = "SECTION_IV"
                # B. Area between III and IV
                elif blk["y1"] >= actual_y_iii - 50 and blk["y1"] < actual_y_iv:
                    # [BUG 3 Fix] Always protect the III title itself
                    txt_norm = unicodedata.normalize("NFC", blk["text"]).lower()
                    if re_iii.search(txt_norm) or "sÆ¡ Ä‘á»“" in txt_norm:
                        blk["type"] = "COORDS"
                    # If inside the expanded Hot Zone -> COORD_TABLE
                    elif table_zone and (blk["x2"] > table_zone["x1"] and blk["x1"] < table_zone["x2"] and 
                                     blk["y2"] > table_zone["y1"] and blk["y1"] < table_zone["y2"]):
                        # Inside zone is not enough; must look like coordinate/table content.
                        txt_num = unicodedata.normalize("NFC", blk["text"]).lower()
                        has_coord_like = bool(re_coord.search(txt_num))
                        has_table_kw = any(kw in txt_num for kw in ["tọa độ", "đỉnh", "cạnh (m)", "x (m)", "y (m)", "vn-2000", "bảng liệt kê"])
                        has_dense_long_num = len(re.findall(r"\d{6,8}(?:[.,]\d+)?", txt_num)) >= 1
                        blk["type"] = "COORD_TABLE" if (has_coord_like or has_table_kw or has_dense_long_num) else "COORDS"
                    else:
                        # No hot-zone hit -> keep as COORDS (avoid swallowing SECTION_IV).
                        blk["type"] = "COORDS"
                
                if blk["y1"] >= actual_y_iii - 100 and blk["y1"] < actual_y_iv + 100:
                    logger.info(f"  [TAG] '{blk['text'][:30]}' (x={int(blk['x1'])}, y={int(blk['y1'])}) -> {blk['type']}")

        merged: list = []
        for blk in blocks:
            if merged and merged[-1]["type"] == blk["type"]:
                prev      = merged[-1]
                y_gap     = max(0, blk["y1"] - prev["y2"])
                gap_limit = 300 if blk["type"] in ("SUPPLEMENT", "COORDS", "COORD_TABLE", "SECTION_II") else 120
                if y_gap <= gap_limit:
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
                gap_for_label = 200 if label == "SECTION_I" else 400
                if y_gap < gap_for_label:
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

        # Force-create SECTION_IV region if IV anchor exists but no SECTION_IV cluster survived merge.
        if y_iv is not None and not any(c.get("type") == "SECTION_IV" for c in enforced):
            iv_indices = [
                idx for idx, seg in enumerate(all_segments)
                if min(p[1] for p in seg["box"]) >= y_iv - 20
            ]
            if iv_indices:
                enforced.append({
                    "type": "SECTION_IV",
                    "x1": min(min(p[0] for p in all_segments[idx]["box"]) for idx in iv_indices),
                    "y1": y_iv - 20,
                    "x2": max(max(p[0] for p in all_segments[idx]["box"]) for idx in iv_indices),
                    "y2": max(max(p[1] for p in all_segments[idx]["box"]) for idx in iv_indices),
                    "indices": iv_indices,
                })
                logger.info(f"[GRID] Injected SECTION_IV cluster from y_iv={int(y_iv)} with {len(iv_indices)} segments.")
  
        # CRITICAL: Sort enforced by y1 BEFORE greedy expansion (Pass 4)
        enforced.sort(key=lambda c: c["y1"])

        # Pass 4: Greedy expansion for COORDS, COORD_TABLE, and SECTION_I
        for i, e in enumerate(enforced):
            if e["type"] == "COORDS":
                # Extend y2 to the next section's y1 to capture diagrams
                if i + 1 < len(enforced):
                    next_sec = enforced[i+1]
                    if next_sec["type"] == "COORD_TABLE":
                        # Leave gap of 20px so we don't swallow table title
                        e["y2"] = max(e["y2"], next_sec["y1"] - 20)
                    else:
                        e["y2"] = max(e["y2"], next_sec["y1"])
                
                # Expand width moderately to capture side-by-side diagrams (e.g., Táº§ng Lá»­ng)
                # Snap to half page (Double-page scan support)
                page_mid = image_width // 2
                if (e["x1"] + e["x2"]) / 2 > page_mid:
                    # Snapping to right-hand page
                    e["x1"] = page_mid
                    e["x2"] = image_width
                else:
                    # Snapping to left-hand page (or full width if appropriate)
                    e["x1"] = 0
                    e["x2"] = page_mid

            elif e["type"] == "COORD_TABLE":
                # Expand top slightly to ensure title is captured (-20px)
                e["y1"] = max(0, e["y1"] - 20)
                # Extend y2 to the next section's y1 to capture the full table
                if i + 1 < len(enforced):
                    # Leave gap so we don't swallow the next section (like SUPPLEMENT_HEADER or SECTION_IV)
                    e["y2"] = max(e["y2"], enforced[i+1]["y1"] - 20)
                else:
                    e["y2"] = min(image_height, e["y2"] + 200)
                
                # Expand width moderately (+30px), but constrain to HALF page
                # Coordinate tables in Sá»• Äá» are almost always on the left half
                page_mid = image_width // 2
                e["x1"] = max(0, min(e["x1"] - 30, page_mid - 100)) # Ensure it doesn't cross mid too much
                e["x2"] = min(page_mid, e["x2"] + 30)
                if e["x1"] >= e["x2"]: # Safety: if it somehow was on the right
                    e["x1"] = max(0, e["x1"] - 30)
                    e["x2"] = min(image_width, e["x2"] + 30)
                if y_iv is not None:
                    # Never let coordinate table cross Section IV title.
                    e["y2"] = min(e["y2"], y_iv - 20)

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
                # Special check for "Nguá»“n gá»‘c" which often sits at the very bottom of Section II
                sec_text = " ".join([unicodedata.normalize("NFC", all_segments[idx]["text"]).lower() for idx in e["indices"]])
                expansion_budget = 120 if "nguá»“n gá»‘c" in sec_text or "nguon goc" in sec_text else 50
                
                if i + 1 < len(enforced):
                    e["y2"] = min(e["y2"] + expansion_budget, enforced[i+1]["y1"] - 10)
                else:
                    e["y2"] = min(image_height, e["y2"] + expansion_budget + 50)

            elif e["type"] == "SECTION_IV":
                # [STRICT ANCHOR] Ensure Section IV never expands above its title
                # Find the segment that actually contains the "IV." or "Nhá»¯ng thay Ä‘á»•i" title
                anchor_y1 = None
                for idx in e["indices"]:
                    txt = unicodedata.normalize("NFC", all_segments[idx]["text"]).lower()
                    if any(kw in txt for kw in ["iv.", "nhá»¯ng thay Ä‘á»•i", "nhung thay doi"]):
                        seg_y1 = min(p[1] for p in all_segments[idx]["box"])
                        if anchor_y1 is None or seg_y1 < anchor_y1:
                            anchor_y1 = seg_y1
                
                if anchor_y1 is not None:
                    # Force the top of the box to be just above the title
                    e["y1"] = max(e["y1"], anchor_y1 - 15)
                    # [EVICITION] Remove any segments that are physically ABOVE the title
                    e["indices"] = [
                        idx for idx in e["indices"] 
                        if min(p[1] for p in all_segments[idx]["box"]) >= anchor_y1 - 20
                    ]

                # Standard downward expansion
                if i + 1 < len(enforced):
                    e["y2"] = min(e["y2"] + 100, enforced[i+1]["y1"] - 10)
                else:
                    e["y2"] = min(image_height, e["y2"] + 300)

            elif e["type"] == "SIGNATORY":
                # Signatory blocks are usually on the right half or full width
                # If they are very small and on the left, they might be misclassified notes.
                # Snap to right if it's near the bottom half
                page_mid = image_width // 2
                if e["y1"] > image_height * 0.6:
                    if e["x1"] > page_mid * 0.4:
                         e["x1"] = max(e["x1"], page_mid - 100)
                         e["x2"] = image_width
                
            elif e["type"] == "SUPPLEMENT":
                # Tighten supplement box to ignore the left-margin boilerplate text
                # Typical Sá»• Äá» supplement has a 2-column structure or full width.
                # If it's too far left (e.g. x1 < 50), it might be swallowing the disclaimer.
                if e["x1"] < image_width * 0.1:
                    e["x1"] = int(image_width * 0.15) 

        enforced.sort(key=lambda c: c["y1"])

        # Final Pass: Split supplements into individual entries
        # Calling on the WHOLE list provides better global context for RIGHT_COL_RATIO.
        final_result = self._split_supplement_clusters(
            enforced, all_segments, image_width
        )

        final_result.sort(key=lambda c: c["y1"])
        return final_result
 
    # â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
 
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
          â€¢ RIGHT column  (x_center > image_width * RIGHT_COL_RATIO):
              - "NgÃ y dd/mm/yyyy"  â†’ marks the END of one entry
              - authority lines below the date (PHÃ“ GIÃM Äá»C, Cá»™ng Äá»©c Táº¡oâ€¦)
                are also right-column and belong to the same entry
          â€¢ LEFT column: entry body text
 
        Algorithm:
          1. Gather every segment whose centre-y falls in [cluster.y1, cluster.y2].
          2. Sort by centre-y.
          3. Find all RIGHT-column date segments â†’ "stamp anchors".
          4. For each stamp anchor, walk downward to include the full authority
             block (right-col lines until left-col content resumes or a new
             date is found).
          5. Entry i spans: from the line after stamp_block[i-1] ends
                            to   the line where stamp_block[i] ends.
          6. Header: everything above the first entry body line.
          7. Footer ("Trang bá»• sung sá»‘â€¦"): strip off the bottom, don't emit.
        """
        import re, unicodedata, os, glob
 
        # Lenient date regex to handle OCR spaces and dots (e.g., "NgÃ y. 28 / 02 / 2017")
        date_pat = re.compile(
            r'ng[Ã a]y[\s,:.]*\d{1,2}\s*[/\-.]\s*\d{1,2}\s*[/\-.]\s*\d{2,4}',
            re.IGNORECASE
        )
        title_kws      = [
            "trang bá»• sung giáº¥y chá»©ng nháº­n", "trang bá»• sung", "trang bo sung",
            "giáº¥y chá»©ng nháº­n", "giay chung nhan",
        ]
        col_header_kws = [
            "ná»™i dung thay Ä‘á»•i", "noi dung thay doi",
            "cÆ¡ sá»Ÿ phÃ¡p lÃ½", "co so phap ly",
            "xÃ¡c nháº­n", "xac nhan",
            "tháº©m quyá»n", "tham quyen",
            # Metadata rows between title and column header
            "thá»­a Ä‘áº¥t sá»‘", "thua dat so",
            "tá» báº£n Ä‘á»“ sá»‘", "to ban do so",
            "sá»‘ phÃ¡t hÃ nh gcn", "so phat hanh gcn",
            "sá»‘ vÃ o sá»• cáº¥p gcn", "so vao so cap gcn",
            "sá»‘ phÃ¡t hÃ nh", "so phat hanh",
            "sá»‘ vÃ o sá»•", "so vao so",
            "tá» báº£n Ä‘á»“", "to ban do",
        ]
        footer_kws = ["trang bá»• sung sá»‘", "trang bo sung so"]
        # Authority / signature keywords (right column, below date stamp)
        authority_kws  = [
            "giÃ¡m Ä‘á»‘c", "phÃ³ giÃ¡m Ä‘á»‘c", "tá»•ng giÃ¡m Ä‘á»‘c", "kÃ½ thay", "k.t", "kt.",
            "xÃ¡c nháº­n cá»§a cÆ¡ quan", "xÃ¡c nháº­n cá»§a chi nhÃ¡nh"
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
            
            # R_DATE: entry boundary (NgÃ y 28/02/2017)
            if date_pat.search(t) and is_right_half:
                return "R_DATE"
            
            # R_AUTH: authority block (KT. GIÃM Äá»C)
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
 
        # â”€â”€ main â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
            # Groups of consecutive R_AUTH lines â†’ take the FIRST of each group.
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
                        # BODY, L_DATE, COL_HEADER, TITLE â€” stop immediately
                        break
                return end
 
            stamp_ends = [_stamp_block_end(a) for a in stamp_anchors]
 
            # 5. Determine header boundary.
            #    The supplement header consists of:
            #      Row 1: Title      "TRANG Bá»” SUNG GIáº¤Y CHá»¨NG NHáº¬N"
            #      Row 2: Metadata   "Thá»­a Ä‘áº¥t sá»‘: 07 | Tá» báº£n Ä‘á»“ sá»‘: â€¦"
            #      Row 3: Metadata   "Sá»‘ phÃ¡t hÃ nh GCN: â€¦ | Sá»‘ vÃ o sá»• cáº¥p GCN: â€¦"
            #      Row 4: Col-header "Ná»™i dung thay Ä‘á»•i â€¦ | XÃ¡c nháº­n â€¦"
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
            0. Page split: detect side-by-side scans â†’ split into individual pages.
            1. Per-page EasyOCR â†’ confidence analysis â†’ smart crop routing.
            2. Merge results from all pages in reading order.
        """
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
            # [DEBUG] LÆ°u káº¿t quáº£ EasyOCR thÃ´ Ä‘á»ƒ Ä‘á»‘i chiáº¿u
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
            # Pre-extracted text provided â€” treat as trusted, skip EasyOCR.
            h, w = image.shape[:2]
            initial_segments = [{
                "text": ocr_text,
                "confidence": 1.0,
                "box": [[0, 0], [w, 0], [w, h], [0, h]],
            }]
            initial_text = ocr_text

        # ---- Step 2: Blank-image guard -----------------------------
        if len(initial_text.strip()) < 20:
            logger.info("[Hybrid] Text too sparse â†’ full VLM fallback.")
            return self._full_vlm_fallback(
                image, mode, doc_type, num_pages, "", **kwargs,
            )

        # ---- Step 3: Confidence analysis ---------------------------
        low_conf_segs = [
            s for s in initial_segments
            if s.get("confidence", 1.0) < self.LOW_CONF_THRESHOLD
        ]
        ratio = self._low_conf_ratio(initial_segments)

        is_cadastral = str(doc_type).startswith("CADASTRAL") or "quyá»n sá»­ dá»¥ng Ä‘áº¥t" in initial_text.lower()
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

        # 4a. Image too degraded â€” full VLM is more reliable than
        #     stitching many bad crops together.
        if ratio >= self.FULL_VLM_RATIO_TRIGGER:
            if is_cadastral:
                logger.info("[Hybrid] Bypassing full VLM fallback for CADASTRAL (forcing Smart Crop).")
            else:
                logger.info(
                    f"[Hybrid] Low-conf ratio {ratio:.0%} â‰¥ "
                    f"{self.FULL_VLM_RATIO_TRIGGER:.0%} â†’ full VLM fallback."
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

        # Debug: Xuáº¥t Káº¿t quáº£ cuá»‘i cÃ¹ng ra file Ä‘á»ƒ user check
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
        }


