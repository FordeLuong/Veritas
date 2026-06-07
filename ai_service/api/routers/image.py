import logging
from typing import List, Optional, Dict, Any
import json

from fastapi import APIRouter, File, UploadFile, Form, HTTPException, Depends
from fastapi.concurrency import run_in_threadpool
import numpy as np

from ai_service.core.dependencies import get_ocr_manager
from ai_service.core.image_utils import decode_image_from_bytes, encode_image_to_base64
from ai_service.core.config import settings

router = APIRouter()
logger = logging.getLogger(__name__)

@router.post("/preprocess")
async def preprocess_image_api(
    file: UploadFile = File(...),
    steps: str = Form("denoise,clahe"),
    blur_kernel: int = Form(5),
    adaptive_block_size: int = Form(11),
    adaptive_c: int = Form(2),
    use_blur: bool = Form(False),
    use_adaptive: bool = Form(False),
    use_invert: bool = Form(False),
):
    """
    Dedicated API for image preprocessing.
    Returns the processed image as base64 and metadata about applied steps.
    """
    try:
        file_bytes = await file.read()
        image = await run_in_threadpool(decode_image_from_bytes, file_bytes)
        
        if image is None:
            raise HTTPException(status_code=400, detail="Cannot decode image.")

        ocr_manager = get_ocr_manager()
        
        # Parse steps
        step_list = [s.strip() for s in steps.split(",") if s.strip()]
        
        # Additional steps based on boolean flags
        if use_blur: 
            if "blur" not in step_list: step_list.insert(0, "blur")
        if use_adaptive:
            if "adaptive_thresh" not in step_list: step_list.append("adaptive_thresh")
        if use_invert:
            if "auto_invert" not in step_list: step_list.append("auto_invert")

        prep_params = {
            "blur_kernel": blur_kernel,
            "adaptive_block_size": adaptive_block_size,
            "adaptive_c": adaptive_c,
        }

        # Run preprocessing
        prep_result = await run_in_threadpool(
            ocr_manager.preprocess, image, steps=step_list, params=prep_params
        )
        
        processed_img = prep_result["processed_image"]
        
        # Encode to base64
        base64_img = await run_in_threadpool(encode_image_to_base64, processed_img)
        
        return {
            "status": "success",
            "applied_steps": prep_result["applied_steps"],
            "original_shape": prep_result["original_shape"],
            "processed_shape": prep_result["processed_shape"],
            "image_b64": base64_img
        }
        
    except Exception as e:
        logger.error(f"Preprocessing failed: {e}")
        raise HTTPException(status_code=500, detail=f"Preprocessing failed: {str(e)}")
