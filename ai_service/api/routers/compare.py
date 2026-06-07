import cv2
import numpy as np
from fastapi import APIRouter, File, UploadFile, Form, HTTPException
from fastapi.concurrency import run_in_threadpool

from ai_service.core.dependencies import get_ocr_manager
from ai_service.core.image_utils import decode_image_from_bytes
from ai_service.services.comparator_service import read_docx, generate_side_by_side_diff

router = APIRouter()

def get_text_sync(filename, file_bytes, ocr_engine, ocr_manager):
    ext = filename.split('.')[-1].lower()
    if ext in ['png', 'jpg', 'jpeg']:
        img = decode_image_from_bytes(file_bytes)

        if ocr_engine == "vintern_vlm":
            res = ocr_manager.run_ocr(img, engine_name=ocr_engine)
        else:
            prep = ocr_manager.preprocess(img, steps=['denoise', 'clahe'])
            res = ocr_manager.run_ocr(prep['processed_image'], engine_name=ocr_engine)
        return res['full_text'], "Image (OCR)"
    elif ext == 'docx':
        from io import BytesIO
        text = read_docx(BytesIO(file_bytes))
        return text, "DOCX"
    else:
        raise ValueError(f"Unsupported extension: {ext}")

@router.post("/compare")
async def compare_documents_api(
    file_a: UploadFile = File(...),
    file_b: UploadFile = File(...),
    ocr_engine: str = Form("easyocr")
):
    try:
        a_bytes = await file_a.read()
        b_bytes = await file_b.read()
        
        ocr_manager = get_ocr_manager()
        
        text_a, type_a = await run_in_threadpool(get_text_sync, file_a.filename, a_bytes, ocr_engine, ocr_manager)
        text_b, type_b = await run_in_threadpool(get_text_sync, file_b.filename, b_bytes, ocr_engine, ocr_manager)
        
        html_diff = await run_in_threadpool(generate_side_by_side_diff, text_a, text_b)
        
        return {
            "status": "success",
            "source_a": {"type": type_a, "raw_text": text_a},
            "source_b": {"type": type_b, "raw_text": text_b},
            "diff_html": html_diff
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Comparison failed: {e}")

