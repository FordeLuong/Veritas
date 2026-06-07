import time
import re
import json
import logging
import asyncio
import cv2
import os
import shutil
import numpy as np
from typing import Dict, Any, List, Optional
from fastapi.concurrency import run_in_threadpool

from ai_service.core.constants import FIELD_KEYWORDS
from ai_service.core.image_utils import encode_image_to_base64
from ai_service.services.extraction_service import classify_document, extract_fields, refine_ocr_with_vlm
from ai_service.services.address_service import get_address_service
from ai_service.core.config import settings

logger = logging.getLogger(__name__)


def _address_normalization_is_safe(original: str, converted: str) -> bool:
    if not original or not converted:
        return False

    import unicodedata

    def _fold(value: str) -> str:
        text = unicodedata.normalize("NFD", value)
        text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
        text = text.replace("đ", "d").replace("Đ", "D").lower()
        return re.sub(r"\s+", " ", text)

    original_f = _fold(original)
    converted_f = _fold(converted)
    for admin_name in re.findall(r"\b(?:xa|phuong|thi tran|huyen|quan|thi xa|thanh pho)\s+([a-z0-9 ]+?)(?=,|\.|;|$)", original_f):
        token = admin_name.strip()
        if len(token) >= 3 and token not in converted_f:
            return False

    original_levels = sum(1 for level in [" xa ", " phuong ", " thi tran ", " huyen ", " quan ", " tinh "] if level in f" {original_f} ")
    converted_levels = sum(1 for level in [" xa ", " phuong ", " thi tran ", " huyen ", " quan ", " tinh "] if level in f" {converted_f} ")
    return converted_levels >= original_levels


class DocumentOrchestrator:
    _instance = None

    def __new__(cls, *args, **kwargs):
        if not cls._instance:
            cls._instance = super(DocumentOrchestrator, cls).__new__(cls)
            cls._instance._initialized = False
        return cls._instance

    def __init__(self):
        if self._initialized:
            return
        self.vlm_semaphore = asyncio.Semaphore(1)
        self._initialized = True
        logger.info("[Orchestrator] Initialized with VRAM Semaphore(1)")

    def _cleanup_debug_crops(self):
        """Wipe the debug_crops directory to ensure only current file data is present."""
        debug_dir = os.path.join(os.getcwd(), "debug_crops")
        if os.path.exists(debug_dir):
            logger.info(f"[Orchestrator] Cleaning up debug directory: {debug_dir}")
            for filename in os.listdir(debug_dir):
                file_path = os.path.join(debug_dir, filename)
                try:
                    if os.path.isfile(file_path) or os.path.islink(file_path):
                        os.unlink(file_path)
                    elif os.path.isdir(file_path):
                        shutil.rmtree(file_path)
                except Exception as e:
                    logger.error(f"[Orchestrator] Failed to delete {file_path}: {e}")
        else:
            os.makedirs(debug_dir, exist_ok=True)

    def _parse_bool(self, value) -> bool:
        if isinstance(value, bool): return value
        if isinstance(value, str): return value.lower() in ("true", "1", "yes", "on")
        return bool(value)

    def _smart_crop_by_fields(
        self,
        image: np.ndarray,
        segments: List[Dict],
        missing_fields: List[str],
        doc_type: str = "OTHER",
        padding: int = 30,
    ) -> np.ndarray:
        """Crop image around OCR segments matching missing field keywords."""
        h, w = image.shape[:2]
        matched_boxes = []

        for field in missing_fields:
            anchors = FIELD_KEYWORDS.get(field, [])
            for seg in segments:
                seg_text_lower = seg["text"].lower()
                for anchor in anchors:
                    if anchor in seg_text_lower:
                        matched_boxes.append(seg["box"])
                        break

        if matched_boxes:
            all_x = [pt[0] for box in matched_boxes for pt in box]
            all_y = [pt[1] for box in matched_boxes for pt in box]

            x_min, y_min = max(0, min(all_x) - padding), max(0, min(all_y) - padding)
            x_max, y_max = min(w, max(all_x) + padding), min(h, max(all_y) + padding)

            if (x_max - x_min) < 100: x_min, x_max = max(0, x_min - 50), min(w, x_max + 50)
            if (y_max - y_min) < 100: y_min, y_max = max(0, y_min - 50), min(h, y_max + 50)

            return image[y_min:y_max, x_min:x_max]

        # Fallback zones by doc_type
        half_h = h // 2
        if doc_type == "INVOICE":
            if any(f in ["invoice_number", "vendor", "tax_code", "date"] for f in missing_fields):
                return image[:half_h, :]
            return image[half_h:, :]
        elif doc_type == "CONTRACT":
            if any(f in ["contract_number", "party_a", "party_b", "date"] for f in missing_fields):
                return image[:half_h, :]
        return image

    async def process_extraction(
        self,
        image: Any,
        engine: str,
        ocr_manager: Any,
        preprocess: bool = True,
        prep_params: Dict = None,
        mode: str = "both",
        include_images: bool = False,
        **kwargs,
    ):
        t_start_total = time.time()
        
        # CLEANUP: Xóa dữ liệu cũ trong debug_crops trước khi bắt đầu
        self._cleanup_debug_crops()
        
        prep_params = prep_params or {}
        engine = engine or "hybrid"
        is_vlm_engine = engine in ("vintern_vlm", "hybrid", "glm", "chandra")
        doc_type = "CADASTRAL"
        num_pages = 1
        extracted_text = ""

        # 0. Handle Input Types (PDF List or DOCX Dict or raw image)
        from ai_service.services.image_processing import detect_and_fix_orientation, split_side_by_side_pages

        raw_images = []
        if isinstance(image, list) and len(image) > 0:
            raw_images = image
        elif isinstance(image, dict):
            extracted_text = image.get("text", "")
            raw_images = image.get("images", [])
        elif isinstance(image, str):
            extracted_text = image
        elif image is not None:
            raw_images = [image]

        # FIX: defined processed_pages at top-level scope so it's always available
        processed_pages: List[np.ndarray] = []

        if raw_images:
            for img in raw_images:
                img = detect_and_fix_orientation(img)
                pages = split_side_by_side_pages(img)
                processed_pages.extend(pages)
                if len(processed_pages) >= 4:
                    processed_pages = processed_pages[:4]
                    logger.info(f"[Orchestrator] Reached 4-page limit (2 full scans). Stopping further processing.")
                    break

            # Normalize widths for vstack (handles odd-width splits like 1169 vs 1170)
            target_w = processed_pages[0].shape[1]
            for i in range(1, len(processed_pages)):
                if processed_pages[i].shape[1] != target_w:
                    processed_pages[i] = cv2.resize(
                        processed_pages[i], (target_w, processed_pages[i].shape[0])
                    )

            image = np.vstack(processed_pages)
        else:
            image = None

        # 1. Preprocessing
        t_start_prep = time.time()
        processed_img = image
        if preprocess and image is not None:
            steps = ['denoise', 'clahe']
            if self._parse_bool(prep_params.get("use_blur")): steps.insert(0, 'blur')
            if self._parse_bool(prep_params.get("use_adaptive")): steps.append('adaptive_thresh')
            if self._parse_bool(prep_params.get("use_invert")): steps.append('auto_invert')

            prep_result = await run_in_threadpool(
                ocr_manager.preprocess, image, steps=steps, params=prep_params
            )
            processed_img = prep_result["processed_image"]
        prep_time_ms = round((time.time() - t_start_prep) * 1000, 2)

        # 1.5. FAST TEXT PASS (REMOVED - System is 100% CADASTRAL)
        t_start_class = time.time()
        doc_type = "CADASTRAL"
        type_conf = 1.0
        class_time_ms = round((time.time() - t_start_class) * 1000, 2)

        # 2. VLM / Primary OCR Extraction
        t_start_ocr = time.time()

        vlm_max_num = settings.VLM_MAX_NUM

        if engine == "hybrid" and hasattr(self, "pre_ocr_results") and self.pre_ocr_results:
            logger.info("[Orchestrator] Hybrid: Applying Smart ROI Crop & Reducing VLM Slicing to 1 tile.")
            processed_img = self._smart_crop(processed_img, self.pre_ocr_results, [], doc_type)
            vlm_max_num = 1
        else:
            if engine == "hybrid":
                logger.info("[Orchestrator] Hybrid Fallback: No ROI found, using standard slicing.")
            else:
                logger.info(f"[Orchestrator] Pure VLM: Using standard slicing (max_num={vlm_max_num})")

        ocr_result = await run_in_threadpool(
            ocr_manager.run_ocr,
            processed_img,
            engine_name=engine,
            mode=mode,
            doc_type=doc_type,
            num_pages=num_pages,
            ocr_text=extracted_text,
            max_num=vlm_max_num,
            **kwargs
        )
        full_text = ocr_result["full_text"]
        ocr_time_ms = round((time.time() - t_start_ocr) * 1000, 2)

        # 3. Refinement + Field Extraction (VLM)
        t_start_refine = time.time()
        refine_used = False
        vlm_json_data = {}

        if (
            mode != "ocr"
            and engine not in ("vintern_vlm", "hybrid", "glm", "chandra", "paddle")
            and getattr(ocr_manager, "enable_refinement", False)
        ):
            async with self.vlm_semaphore:
                common_fields = ["party_a", "party_b", "invoice_number", "total_amount", "date"]
                vlm_res = await run_in_threadpool(
                    refine_ocr_with_vlm,
                    image, full_text,
                    custom_prompt=prep_params.get("custom_refine_prompt"),
                    extract_fields_list=common_fields,
                    doc_type=doc_type,
                    model_key=engine
                )
                if isinstance(vlm_res, dict):
                    full_text = vlm_res.get("refined_text", full_text)
                    vlm_json_data = vlm_res.get("extracted_json", {})
                    refine_used = True
        refine_time_ms = round((time.time() - t_start_refine) * 1000, 2)

        # 4. Deep field extraction
        t_start_ext = time.time()
        extracted_fields = {}

        if mode != "ocr":
            # 1. Regex/Fuzzy extraction on VLM-refined text
            extracted_fields = await extract_fields(full_text or extracted_text, doc_type, segments=ocr_result.get("segments"))

            # 2. Check for missing/low-confidence critical sections
            critical_sections = ["thong_tin_gcn", "chu_so_huu", "thua_dat"]
            critical_missing = []
            for sect in critical_sections:
                if sect not in extracted_fields:
                    critical_missing.append(sect)
                    continue
                val = extracted_fields[sect]
                # Handle both nested dict and flat value schemas
                if isinstance(val, dict):
                    inner = val.get("value")
                    if not inner or (isinstance(inner, dict) and all(v is None for v in inner.values())):
                        critical_missing.append(sect)
                elif val is None:
                    critical_missing.append(sect)

            # 3. Targeted VLM Refinement (only for non-VLM engines with real gaps)
            if critical_missing and not is_vlm_engine and image is not None:
                logger.info(
                    f"[Orchestrator] Missing sections {critical_missing}. Running Targeted VLM Refinement."
                )
                async with self.vlm_semaphore:
                    cropped = self._smart_crop(
                        image, ocr_result.get("segments", []), critical_missing, doc_type
                    )
                    vlm_res = await run_in_threadpool(
                        refine_ocr_with_vlm,
                        cropped, extracted_text or full_text,
                        extract_fields_list=critical_missing,
                        doc_type=doc_type,
                        model_key="vintern"
                    )
                    if isinstance(vlm_res, dict):
                        vlm_json_data = vlm_res.get("extracted_json", {})
                        for k, v in vlm_json_data.items():
                            if k in extracted_fields and v:
                                extracted_fields[k] = {
                                    "value": v, "confidence": 0.95, "source": "vlm_targeted"
                                }
                refine_used = True

        ext_time_ms = round((time.time() - t_start_ext) * 1000, 2)

        # 4b. Address Normalization (Cadastral only)
        if mode != "ocr" and doc_type == "CADASTRAL":
            address_service = get_address_service()

            owners = extracted_fields.get("chu_so_huu")
            if isinstance(owners, list):
                for owner in owners:
                    if not isinstance(owner, dict):
                        continue
                    addr_val = owner.get("dia_chi_thuong_tru")
                    if not isinstance(addr_val, str) or len(addr_val) <= 5:
                        continue

                    norm_result = await address_service.normalize_address(addr_val, doc_type=doc_type)
                    converted = norm_result.get("converted_address") if isinstance(norm_result, dict) else None
                    if converted:
                        owner["dia_chi_thuong_tru_goc"] = addr_val
                        if _address_normalization_is_safe(addr_val, converted):
                            owner["dia_chi_thuong_tru_moi"] = converted
                            owner["dia_chi_thuong_tru_normalized"] = converted != addr_val
                        else:
                            owner["dia_chi_thuong_tru_moi"] = addr_val
                            owner["dia_chi_thuong_tru_normalized"] = False
                            logger.info(
                                f"[Orchestrator] Address normalization rejected for chu_so_huu.dia_chi_thuong_tru: "
                                f"{addr_val} -> {converted}"
                            )
                            continue
                        logger.info(
                            f"[Orchestrator] Address Normalized for chu_so_huu.dia_chi_thuong_tru: "
                            f"{addr_val} -> {converted}"
                        )

        # 5. Smart AI Fallback (for classic engines only, non-cadastral)
        t_start_fallback = time.time()
        fallback_used = False
        fallback_reason = "all_fields_confident"

        if (
            mode != "ocr"
            and engine not in ("vintern_vlm", "hybrid", "glm", "chandra")
            and doc_type != "CADASTRAL"
        ):
            threshold = 0.85
            missing = [
                k for k, v in extracted_fields.items()
                if not isinstance(v, dict) or v.get("value") is None or v.get("confidence", 0) < threshold
            ]

            if missing and not refine_used:
                fallback_reason = f"missing: {', '.join(missing)}"
                try:
                    from ai_service.core.dependencies import get_vlm
                    vlm_manager = get_vlm()
                    cropped = self._smart_crop(
                        image, ocr_result["segments"], missing, doc_type
                    )

                    async with self.vlm_semaphore:
                        prompt = (
                            prep_params.get("custom_fallback_prompt")
                            or f"Extract JSON for: {', '.join(missing)}\nOCR: {full_text[:500]}"
                        )
                        vlm_resp = await run_in_threadpool(
                            vlm_manager.run_vlm, cropped, prompt=prompt, temperature=0.0
                        )

                        clean_res = vlm_resp.strip()
                        if "```" in clean_res:
                            clean_res = clean_res.split("```")[1].replace("json", "").strip()

                        try:
                            fallback_data = json.loads(clean_res)
                            for k, v in fallback_data.items():
                                if k in extracted_fields and v:
                                    extracted_fields[k] = {
                                        "value": v, "confidence": 0.85, "source": "vintern_fallback"
                                    }
                            fallback_used = True
                        except Exception:
                            pass
                except Exception as e:
                    logger.error(f"[Orchestrator] Fallback failed: {e}")
            elif refine_used:
                fallback_reason = "skipped_after_refinement"

        fallback_time_ms = round((time.time() - t_start_fallback) * 1000, 2)
        total_time_ms = round((time.time() - t_start_total) * 1000, 2)

        # Base64 encodings (only when requested)
        images_data = {}
        if include_images:
            orig_b64 = await run_in_threadpool(encode_image_to_base64, image) if image is not None else None
            proc_b64 = await run_in_threadpool(encode_image_to_base64, processed_img) if processed_img is not None else None
            images_data = {
                "original_b64": orig_b64,
                "processed_b64": proc_b64
            }

        # Final VRAM Cleanup
        from ai_service.core.image_utils import clear_vram
        clear_vram()

        return {
            "status": "success",
            "document_type": doc_type,
            "type_confidence": type_conf,
            "extracted_data": extracted_fields,
            "processed_img": processed_img, # Added for caching
            "ocr": {
                "engine": ocr_result["engine"],
                "segments": ocr_result["segments"],
                "full_text": full_text,
                "inference_time_ms": ocr_result["inference_time_ms"],
                "timing_breakdown_ms": ocr_result.get("timing_breakdown_ms", {}),
                "refine_used": refine_used,
                "fallback_used": fallback_used,
                "fallback_reason": fallback_reason
            },
            "images": images_data,
            "processing_time": total_time_ms / 1000.0,
            "latency_breakdown_ms": {
                "preprocessing": prep_time_ms,
                "classification": class_time_ms,
                "ocr_engine": ocr_time_ms,
                "refinement": refine_time_ms,
                "field_extraction": ext_time_ms,
                "ai_fallback": fallback_time_ms,
                "ocr_detail": ocr_result.get("timing_breakdown_ms", {}),
                "total": total_time_ms
            }
        }

    def _smart_crop(
        self,
        image: np.ndarray,
        segments: List[Dict],
        missing_fields: List[str],
        doc_type: str,
    ) -> np.ndarray:
        """
        Crop the image using OCR bounding boxes to minimize white-space
        and optimize VLM tile count.
        """
        if not segments or image is None:
            return image

        h, w = image.shape[:2]

        # 1. Determine the "Active Content Box" from OCR segments
        min_x, min_y = w, h
        max_x, max_y = 0, 0

        for seg in segments:
            box = seg.get("box", [])
            if not box or len(box) < 4: continue
            xs = [p[0] for p in box]
            ys = [p[1] for p in box]
            min_x, max_x = min(min_x, min(xs)), max(max_x, max(xs))
            min_y, max_y = min(min_y, min(ys)), max(max_y, max(ys))

        # 2. Add padding
        padding = int(min(w, h) * 0.05)
        min_x = max(0, min_x - padding)
        min_y = max(0, min_y - padding)
        max_x = min(w, max_x + padding)
        max_y = min(h, max_y + padding)

        # 3. Dynamic Section Logic (Field Specific)
        is_owner_missing = any(f in missing_fields for f in ["chu_so_huu", "ho_ten", "cmnd_so"])
        is_coord_missing = "coordinates" in missing_fields

        final_min_y, final_max_y = min_y, max_y

        if doc_type == "CADASTRAL":
            if is_owner_missing and not is_coord_missing:
                final_max_y = int(min_y + (max_y - min_y) * 0.7)
            elif is_coord_missing and not is_owner_missing:
                final_min_y = int(min_y + (max_y - min_y) * 0.3)

        # 4. Perform Crop
        cropped = image[int(final_min_y):int(final_max_y), int(min_x):int(max_x)]

        # Safety: avoid empty crops
        if cropped.size == 0:
            return image

        return cropped
