import logging
import cv2
import numpy as np
import json
import io

logger = logging.getLogger(__name__)
from PIL import Image
from typing import Optional, List, Annotated
from fastapi import APIRouter, File, UploadFile, Form, HTTPException, Depends
from fastapi.concurrency import run_in_threadpool

from ai_service.core.dependencies import get_vlm, get_audit_service, get_vector_db
from ai_service.core.image_utils import decode_image_from_bytes, extract_pdf_data, extract_docx_data
from ai_service.services.vector_db_service import VectorDBService

router = APIRouter()

@router.post("/chat")
async def vlm_chat_api(
    file: Annotated[UploadFile | None, File()] = None,
    doc_name: Annotated[str | None, Form()] = None,
    prompt: str = Form("Hãy trích xuất tất cả thông tin quan trọng từ hình ảnh này."),
    history: str = Form("[]"), # JSON string of history tuples
    temperature: float = Form(0.7),
    top_p: float = Form(0.9),
    top_k: int = Form(50),
    max_new_tokens: int = Form(2048),
    repetition_penalty: float = Form(1.1),
    engine: str = Form("vintern_vlm"),
    point_id: Annotated[str | None, Form()] = None,
    vdb: VectorDBService = Depends(get_vector_db)
):
    # 1. Resolve Document Content (File or RAG)
    image = None
    context_data = None
    current_doc_name = doc_name or (file.filename if file else "unknown_document")
    
    try:
        if file:
            file_bytes = await file.read()
            content_type = file.content_type
            
            input_images = []
            if content_type in ["image/jpeg", "image/png", "image/jpg"]:
                image_np = await run_in_threadpool(decode_image_from_bytes, file_bytes)
                if image_np is not None: input_images = [image_np]
            elif content_type == "application/pdf":
                pdf_data = await run_in_threadpool(extract_pdf_data, file_bytes)
                input_images = pdf_data.get("images", [])
            elif "officedocument.wordprocessingml.document" in str(content_type) or "msword" in str(content_type):
                docx_data = await run_in_threadpool(extract_docx_data, file_bytes)
                input_images = docx_data.get("images", [])
            else:
                # Fallback by extension
                ext = file.filename.split(".")[-1].lower()
                if ext in ["jpg", "jpeg", "png"]:
                    image_np = await run_in_threadpool(decode_image_from_bytes, file_bytes)
                    if image_np is not None: input_images = [image_np]
                elif ext == "pdf":
                    pdf_data = await run_in_threadpool(extract_pdf_data, file_bytes)
                    input_images = pdf_data.get("images", [])

            if input_images:
                if len(input_images) > 6: input_images = input_images[:6]
                if len(input_images) > 1:
                    target_w = input_images[0].shape[1]
                    for i in range(1, len(input_images)):
                        if input_images[i].shape[1] != target_w:
                            input_images[i] = cv2.resize(input_images[i], (target_w, input_images[i].shape[0]))
                    image = np.vstack(input_images)
                else:
                    image = input_images[0]
            
            # Enrich with RAG if possible
            context_data = vdb.get_document_by_name(file.filename)
        elif doc_name:
            # File-less chat using Qdrant Context
            context_data = vdb.get_document_by_name(doc_name)
            
            # --- PERSISTENT IMAGE RETRIEVAL ---
            import cv2
            import os
            import glob
            cache_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "data", "image_cache")
            
            # Strategy 1: Exact match
            cache_path = os.path.join(cache_dir, f"{doc_name}.png")
            if os.path.exists(cache_path):
                image = cv2.imread(cache_path)
                logger.info(f"[Visual RAG] Loaded cached image (exact match) for {doc_name}")
            else:
                # Strategy 2: Smart base-name match (handles timestamps like _1777...)
                base_name = doc_name.split('_')[0].split('.')[0]
                pattern = os.path.join(cache_dir, f"{base_name}*.png")
                matches = glob.glob(pattern)
                if matches:
                    # Sort by modification time to get the latest one
                    latest_match = max(matches, key=os.path.getmtime)
                    image = cv2.imread(latest_match)
                    logger.info(f"[Visual RAG] Loaded cached image (base-name match: {os.path.basename(latest_match)}) for {doc_name}")
                else:
                    logger.error(f"[Visual RAG] CRITICAL: No image found for {doc_name} in {cache_dir}")
                    raise HTTPException(status_code=404, detail=f"Không tìm thấy ảnh của tài liệu '{doc_name}'. Vui lòng trích xuất lại tài liệu.")
            
            if image is None:
                raise HTTPException(status_code=500, detail=f"Không thể đọc file ảnh của tài liệu '{doc_name}'.")

        if image is None and not context_data:
            raise HTTPException(status_code=400, detail="Either file or valid doc_name must be provided for chat context.")

        # --- OPTIMIZATION: Deep Visual RAG (Deep Semantic Smart Crop) ---
        if image is not None:
            try:
                # 1. Search for the most relevant segment using the new 2-Layer Semantic Mapping
                # Use point_id as parent_id if provided to restrict search scope
                semantic_highlights = await run_in_threadpool(
                    vdb.query_semantic_context, 
                    prompt, 
                    parent_id=point_id
                )
                
                if semantic_highlights:
                    # Pick the best segment match
                    best_match = semantic_highlights[0]
                    
                    # Threshold: Only crop if it's a strong match and it's a granular segment
                    # IMPORTANT: Skip 'unknown' labels to avoid weird crops on random text blocks
                    if (best_match["score"] > 0.6 and 
                        best_match["is_segment"] and 
                        best_match["box"] and 
                        best_match["label"] not in ["unknown", "main"]):
                        
                        box = best_match["box"]
                        h, w = image.shape[:2]
                        
                        # Extract coordinates robustly
                        try:
                            if isinstance(box[0], (list, tuple)):
                                # Format: [[x, y], [x, y], ...]
                                xs = [p[0] for p in box]
                                ys = [p[1] for p in box]
                                x1, y1, x2, y2 = min(xs), min(ys), max(xs), max(ys)
                            else:
                                # Format: [x1, y1, x2, y2]
                                x1, y1, x2, y2 = box
                            
                            # Apply crop with safety margins
                            padding = 20
                            x1, y1 = max(0, int(x1) - padding), max(0, int(y1) - padding)
                            x2, y2 = min(w, int(x2) + padding), min(h, int(y2) + padding)
                            
                            if (x2 - x1) > 50 and (y2 - y1) > 50:
                                cropped_image = image[y1:y2, x1:x2]
                                logger.info(f"[Visual RAG] Auto-focused on segment: {best_match['label']} (Score: {best_match['score']:.2f})")
                                image = cropped_image
                                # Add specific context to prompt
                                prompt = f"[Focus: {best_match['label']}] {prompt}"
                        except Exception as box_err:
                            logger.error(f"[Visual RAG] Coordinate parsing failed for box {box}: {box_err}")
            except Exception as se:
                logger.error(f"[Visual RAG] Semantic crop failed: {se}")

        audit_service = get_audit_service()
        audit_service.log(action="API_VLM_QUERY", doc_name=current_doc_name, details={"prompt": prompt})

        # 2. Construct Augmented Prompt
        final_prompt = prompt
        if context_data:
            # Format context for Vintern
            ext_json = {}
            raw_text = ""
            if isinstance(context_data, list):
                # Search results from Qdrant
                ext_json = context_data[0].payload.get("extracted_data", {}) if context_data else {}
                raw_text = "\n".join([p.payload.get("text", "") for p in context_data])
            elif isinstance(context_data, dict):
                ext_json = context_data.get("extracted_data", {})
                raw_text = context_data.get("raw_text", "")
            
            context_str = f"\n\n[CONTEXT FROM QDRANT DATABASE]\n"
            if ext_json:
                context_str += f"Extracted Data (JSON): {json.dumps(ext_json, ensure_ascii=False)}\n"
            if raw_text:
                context_str += f"OCR Full Text: {raw_text[:3000]}...\n"
            
            final_prompt = f"Dựa trên nội dung tài liệu sau:\n{context_str}\n\nCâu hỏi: {prompt}"

        parsed_history = json.loads(history)
        if not parsed_history:
            parsed_history = None
            
        vlm_manager = get_vlm(engine)
        response = await run_in_threadpool(
            vlm_manager.run_vlm,
            image, 
            prompt=final_prompt, 
            history=parsed_history, 
            return_history=False,
            temperature=temperature,
            top_p=top_p,
            top_k=top_k,
            max_new_tokens=max_new_tokens,
            repetition_penalty=repetition_penalty
        )
        return {"status": "success", "response": response, "doc_name": current_doc_name}

    except Exception as e:
        import traceback
        error_msg = f"VLM Chat Failed: {e}\n{traceback.format_exc()}"
        print(f"[ERROR] VLM CHAT: {error_msg}")
        raise HTTPException(status_code=500, detail=error_msg)

@router.post("/extract_json")
async def vlm_extract_json_api(
    file: UploadFile = File(...),
    prompt: str = Form("Hãy trích xuất Mã số thuế, Tên bên A, Tên bên B, Tổng tiền dưới dạng JSON.")
):
    file_bytes = await file.read()
    content_type = file.content_type
    
    image = None
    if content_type in ["image/jpeg", "image/png", "image/jpg"]:
        image = await run_in_threadpool(decode_image_from_bytes, file_bytes)
    elif content_type == "application/pdf":
        pdf_data = await run_in_threadpool(extract_pdf_data, file_bytes)
        if pdf_data.get("images"): image = pdf_data["images"][0]
    else:
        ext = file.filename.split(".")[-1].lower()
        if ext in ["jpg", "jpeg", "png"]:
            image = await run_in_threadpool(decode_image_from_bytes, file_bytes)
        elif ext == "pdf":
            pdf_data = await run_in_threadpool(extract_pdf_data, file_bytes)
            if pdf_data.get("images"): image = pdf_data["images"][0]

    if image is None:
        raise HTTPException(status_code=400, detail="Invalid file type or empty document.")
        
    audit_service = get_audit_service()
    audit_service.log(action="API_VLM_EXTRACT_JSON", doc_name=file.filename, details={"prompt": prompt})

    try:
        vlm_manager = get_vlm()
        response = await run_in_threadpool(
            vlm_manager.run_vlm,
            image, 
            prompt=prompt, 
            temperature=0.1,
            top_p=0.9,
            top_k=50,
            max_new_tokens=2048,
            repetition_penalty=1.1
        )
        
        clean_response = response.strip()
        if clean_response.startswith("```json"): clean_response = clean_response[7:]
        elif clean_response.startswith("```"): clean_response = clean_response[3:]
        if clean_response.endswith("```"): clean_response = clean_response[:-3]
        clean_response = clean_response.strip()
        
        parsed_json = json.loads(clean_response)
        
        import uuid
        import asyncio
        from ai_service.api.routers.document import _qdrant_upsert_background
        
        point_id = str(uuid.uuid4())
        
        try:
            asyncio.create_task(
                _qdrant_upsert_background(
                    file.filename,
                    "vlm_extraction",
                    parsed_json,
                    response,
                    point_id
                )
            )
        except Exception as qe:
            print(f"[Qdrant VLM Background] Error: {qe}")

        return {
            "status": "success", 
            "data": parsed_json, 
            "raw_response": response,
            "vector_point_ids": [point_id]
        }
    except Exception as e:
        import traceback
        error_msg = f"VLM Extraction Failed: {e}\n{traceback.format_exc()}"
        print(f"[ERROR] VLM EXTRACT: {error_msg}")
        raise HTTPException(status_code=500, detail=error_msg)
