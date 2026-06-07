import asyncio
import logging
from typing import Optional

from fastapi import APIRouter, File, UploadFile, Form, HTTPException, Depends
from fastapi.concurrency import run_in_threadpool

logger = logging.getLogger(__name__)

from ai_service.core.dependencies import get_ocr_manager, get_audit_service, get_orchestrator, get_vector_db
from ai_service.core.image_utils import decode_image_from_bytes, encode_image_to_base64
from ai_service.services.vector_db_service import VectorDBService
from ai_service.services.validation_service import validate_document
from ai_service.core.config import settings
from ai_service.api.schemas.payload import ValidationPayload

router = APIRouter()


async def _qdrant_upsert_background(
    doc_name: str,
    doc_type: str,
    extracted_data: dict,
    raw_text: str,
    segments: list,
    point_id: str
):
    """Background task to persist document to Qdrant without blocking response."""
    try:
        from ai_service.services.vector_db_service import get_vector_db
        vector_db = get_vector_db()
        await asyncio.sleep(0)  # Yield to event loop
        vector_db.upsert_document(
            doc_name=doc_name,
            doc_type=doc_type,
            extracted_data=extracted_data,
            raw_text=raw_text,
            segments=segments,
            point_id=point_id
        )
    except Exception as e:
        logger.error(f"[Qdrant Background] Upsert failed: {e}")

@router.post("/extract")
async def extract_document_api(
    file: UploadFile = File(...),
    engine: str = Form("easyocr"),
    refine: bool = Form(False),
    preprocess: bool = Form(True),
    blur_kernel: int = Form(5),
    adaptive_block_size: int = Form(11),
    adaptive_c: int = Form(2),
    use_blur: bool = Form(False),
    use_adaptive: bool = Form(False),
    use_invert: bool = Form(False),
    custom_refine_prompt: Optional[str] = Form(None),
    custom_fallback_prompt: Optional[str] = Form(None),
    include_images: bool = Form(False)
):
    """Main combined API: Returns both OCR and Extracted JSON."""
    return await _handle_extraction(
        file, engine, refine, preprocess, blur_kernel, adaptive_block_size,
        adaptive_c, use_blur, use_adaptive, use_invert,
        custom_refine_prompt, custom_fallback_prompt,
        return_mode="both", include_images=include_images
    )

@router.post("/extract/ocr")
async def extract_ocr_api(
    file: UploadFile = File(...),
    engine: str = Form("easyocr"),
    refine: bool = Form(False),
    preprocess: bool = Form(True),
    blur_kernel: int = Form(5),
    adaptive_block_size: int = Form(11),
    adaptive_c: int = Form(2),
    use_blur: bool = Form(False),
    use_adaptive: bool = Form(False),
    use_invert: bool = Form(False),
    custom_refine_prompt: Optional[str] = Form(None),
    custom_fallback_prompt: Optional[str] = Form(None),
    include_images: bool = Form(False)
):
    """Fast OCR API: Optimized for returning full text and segments."""
    return await _handle_extraction(
        file, engine, refine, preprocess, blur_kernel, adaptive_block_size,
        adaptive_c, use_blur, use_adaptive, use_invert,
        custom_refine_prompt, custom_fallback_prompt,
        return_mode="ocr", include_images=include_images
    )

@router.post("/extract/json")
async def extract_json_api(
    file: UploadFile = File(...),
    engine: str = Form("easyocr"),
    refine: bool = Form(False),
    preprocess: bool = Form(True),
    blur_kernel: int = Form(5),
    adaptive_block_size: int = Form(11),
    adaptive_c: int = Form(2),
    use_blur: bool = Form(False),
    use_adaptive: bool = Form(False),
    use_invert: bool = Form(False),
    custom_refine_prompt: Optional[str] = Form(None),
    custom_fallback_prompt: Optional[str] = Form(None),
    include_images: bool = Form(False)
):
    """Structured Extraction API: Optimized for returning JSON fields."""
    return await _handle_extraction(
        file, engine, refine, preprocess, blur_kernel, adaptive_block_size,
        adaptive_c, use_blur, use_adaptive, use_invert,
        custom_refine_prompt, custom_fallback_prompt,
        return_mode="json", include_images=include_images
    )

async def _handle_extraction(
    file: UploadFile, engine: str, refine: bool, preprocess: bool, blur_kernel: int, adaptive_block_size: int,
    adaptive_c: int, use_blur: bool, use_adaptive: bool, use_invert: bool,
    custom_refine_prompt: Optional[str], custom_fallback_prompt: Optional[str],
    return_mode: str = "both", include_images: bool = False
):
    from ai_service.core.image_utils import extract_pdf_data, extract_docx_data
    
    file_bytes = await file.read()
    content_type = file.content_type
    
    input_data = None # Can be np.ndarray, List[np.ndarray], or Dict
    
    if content_type in ["image/jpeg", "image/png", "image/jpg"]:
        input_data = await run_in_threadpool(decode_image_from_bytes, file_bytes)
    elif content_type == "application/pdf":
        input_data = await run_in_threadpool(extract_pdf_data, file_bytes)
    elif content_type in ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword"]:
        input_data = await run_in_threadpool(extract_docx_data, file_bytes)
    else:
        # Fallback by extension
        ext = file.filename.split(".")[-1].lower()
        if ext in ["jpg", "jpeg", "png"]:
            input_data = await run_in_threadpool(decode_image_from_bytes, file_bytes)
        elif ext == "pdf":
            input_data = await run_in_threadpool(extract_pdf_data, file_bytes)
        elif ext in ["docx", "doc"]:
            input_data = await run_in_threadpool(extract_docx_data, file_bytes)
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported file type: {content_type}")

    if input_data is None:
        raise HTTPException(status_code=400, detail="Cannot process input file.")

    audit_service = get_audit_service()
    ocr_manager = get_ocr_manager()
    orchestrator = get_orchestrator()

    # Set refinement state (orchestrator will check this)
    ocr_manager.enable_refinement = refine

    audit_service.log(action=f"API_EXTRACT_{return_mode.upper()}", doc_name=file.filename, details={"refine": refine})

    prep_params = {
        "blur_kernel": blur_kernel,
        "adaptive_block_size": adaptive_block_size,
        "adaptive_c": adaptive_c,
        "use_blur": use_blur,
        "use_adaptive": use_adaptive,
        "use_invert": use_invert,
        "custom_refine_prompt": custom_refine_prompt,
        "custom_fallback_prompt": custom_fallback_prompt
    }

    try:
        import uuid
        point_id = str(uuid.uuid4())
        
        # Use orchestrator for the heavy lifting
        result = await orchestrator.process_extraction(
            input_data, engine, ocr_manager, preprocess, prep_params, mode=return_mode, include_images=include_images
        )

        # PERSIST TO QDRANT (background task - non-blocking)
        try:
            # Schedule as background task to avoid blocking response
            asyncio.create_task(
                _qdrant_upsert_background(
                    file.filename,
                    result.get("document_type", "unknown"),
                    result.get("extracted_data", {}),
                    result.get("ocr", {}).get("full_text", ""),
                    result.get("ocr", {}).get("segments", []),
                    point_id
                )
            )
        except Exception as qe:
            logger.error(f"[Qdrant] Background task error: {qe}")

        # CACHE IMAGE FOR PERSISTENT CHAT
        try:
            import cv2
            import os
            cache_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "data", "image_cache")
            if not os.path.exists(cache_dir):
                os.makedirs(cache_dir)
            
            p_img = result.get("processed_img")
            if p_img is not None:
                # Save as PNG to preserve quality
                cache_path = os.path.join(cache_dir, f"{file.filename}.png")
                cv2.imwrite(cache_path, p_img)
                logger.info(f"[Cache] Saved processed image to {cache_path}")
        except Exception as ce:
            logger.error(f"[Cache] Failed to save image: {ce}")

        # Remove numpy array from response to avoid JSON serialization errors
        if "processed_img" in result:
            del result["processed_img"]
            
        # Add point_id to result for backend tracking
        result["vector_point_ids"] = [point_id]

        if return_mode == "ocr":
            response = {
                "status": "success",
                "ocr": result["ocr"],
                "vector_point_ids": [point_id],
                "processing_time": result["processing_time"],
                "latency_breakdown_ms": result["latency_breakdown_ms"]
            }
            if include_images:
                response["images"] = result["images"]
            return response
        elif return_mode == "json":
            return {
                "status": "success",
                "document_type": result["document_type"],
                "type_confidence": result["type_confidence"],
                "extracted_data": result["extracted_data"],
                "vector_point_ids": [point_id],
                "processing_time": result["processing_time"],
                "latency_breakdown_ms": result["latency_breakdown_ms"]
            }

        # DEBUG LOGGING: Save original ai_service output to file
        try:
            import json
            import os
            debug_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "debug_logs")
            if not os.path.exists(debug_dir):
                os.makedirs(debug_dir)
            debug_path = os.path.join(debug_dir, "ai_service_output.json")
            with open(debug_path, "w", encoding="utf-8") as f:
                json.dump(result, f, ensure_ascii=False, indent=2)
            logger.info(f"[DEBUG] Saved AI service output to {debug_path}")
        except Exception as de:
            logger.error(f"[DEBUG] Failed to save AI service output: {de}")

        return result
    except Exception as e:
        import traceback
        logger.error(f"Extraction failed: {e}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Extraction failed: {str(e)}")

@router.post("/validate")
async def validate_document_api(req: ValidationPayload):
    try:
        val_config = {
            "minConfidence": req.min_confidence, 
            "vatRate": settings.DEFAULT_VAT_RATE, 
            "tolerancePercent": settings.DEFAULT_TOLERANCE_PERCENT, 
            "maxContractAmount": settings.MAX_CONTRACT_AMOUNT, 
            "maxInvoiceAmount": settings.MAX_INVOICE_AMOUNT
        }
        val_result = await run_in_threadpool(validate_document, req.document_type, req.extracted_data, config=val_config)
        
        get_audit_service().log(
            action="API_VALIDATE", 
            doc_name=req.doc_name, 
            status="SUCCESS" if val_result.is_valid else "WARNING",
            details={
                "doc_type": req.document_type,
                "engine": req.engine,
                "inference_time": req.inference_time,
                "validation_score": val_result.trust_score
            }
        )

        return {
            "status": "success",
            "validation": {
                "is_valid": val_result.is_valid,
                "trust_score": val_result.trust_score,
                "flags": [{"rule": f.rule, "severity": f.severity, "message": f.message, "field": f.field} for f in val_result.flags],
                "summary": val_result.summary
            }
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Validation failed: {e}")

@router.get("/point/{point_id}")
async def get_document_by_id_api(point_id: str, vdb = Depends(get_vector_db)):
    """Retrieve document info directly from Qdrant by point_id."""
    try:
        result = await run_in_threadpool(vdb.get_document_by_id, point_id)
        if not result:
            raise HTTPException(status_code=404, detail=f"Point ID {point_id} not found in Qdrant")
        return {
            "status": "success",
            "data": result
        }
    except Exception as e:
        logger.error(f"Failed to fetch point {point_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/history")
async def get_document_history(
    doc_type: Optional[str] = None,
    q: Optional[str] = None,
    limit: int = 50
):
    """Retrieve historical processing records."""
    try:
        from ai_service.services.vector_db_service import get_vector_db
        vdb = get_vector_db()
        history = await run_in_threadpool(vdb.search_history, doc_type, q, limit)
        return {
            "status": "success",
            "count": len(history),
            "data": history
        }
    except Exception as e:
        logger.error(f"Failed to fetch history: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/semantic-query")
async def semantic_query_api(
    query: str,
    point_id: Optional[str] = None,
    limit: int = 3,
    vdb: VectorDBService = Depends(get_vector_db)
):
    """
    Search for relevant text segments in Qdrant. 
    Used by Backend to enrich LLM (Gemini) context.
    """
    try:
        results = await run_in_threadpool(vdb.query_semantic_context, query, point_id, limit)
        return {"status": "success", "data": results}
    except Exception as e:
        logger.error(f"Semantic query failed: {e}")
        return {"status": "error", "message": str(e)}
