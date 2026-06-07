from fastapi import APIRouter, Body
from ai_service.core.config import settings
from ai_service.core.model_registry import registry
import json
import ai_service.services.vlm_service as vlm_service

router = APIRouter()

@router.get("/settings")
async def get_settings_api():
    """
    Returns all system configurations, defaults, and parameter ranges 
    to be used by frontend clients (Streamlit, React, etc.)
    """
    return {
        "status": "success",
        "ocr_engines": [
            {"id": "vintern_vlm", "label": "Vintern VLM (Full)"},
            {"id": "hybrid", "label": "EasyOCR + VinternOCR (Hybrid)"},
            {"id": "easyocr", "label": "EasyOCR (Pure)"}
        ],
        "preprocessing_defaults": {
            "enable_preprocess": True,
            "use_blur": False,
            "blur_kernel": 5,
            "blur_kernel_options": [3, 5, 7, 9],
            "use_adaptive": False,
            "adaptive_block_size": 11,
            "adaptive_block_range": [3, 51],
            "adaptive_c": 2,
            "adaptive_c_range": [-5, 15],
            "use_invert": False
        },
        "vlm_defaults": {
            "enable_refine": True,
            "refine_prompt": "Correct the spelling of this OCR text based on the image.\nOCR: {raw_ocr_text}\nFixed Text:",
            "fallback_prompt": "Trích xuất JSON cho các trường: {fields_str}\nDựa trên OCR: {raw_text}\nChỉ trả về JSON thuần túy, không định dạng markdown, không giải thích thêm",
            "generation_params": {
                "max_new_tokens": 2048,
                "temperature": 0.7,
                "top_p": 0.9,
                "top_k": 50,
                "repetition_penalty": 1.5  # Settlement based on stability fixes
            }
        },
        "validation_defaults": {
            "min_confidence": settings.DEFAULT_MIN_CONFIDENCE,
            "vat_rate": settings.DEFAULT_VAT_RATE,
            "tolerance_percent": settings.DEFAULT_TOLERANCE_PERCENT
        },
        "version_info": {
            "project_name": settings.PROJECT_NAME,
            "version": settings.VERSION
        }
    }

@router.post("/settings/models/sync")
async def sync_models(models: list[dict] = Body(...)):
    """
    Receives model definitions from Node.js MongoDB to keep local registry in sync.
    Restarts the local VLM pipeline to adopt the newly activated model.
    """
    try:
        # Write to local models_registry.json
        with open(registry.file_path, "w", encoding="utf-8") as f:
            json.dump({m.get("id", m.get("_id")): m for m in models}, f, indent=4)
            
        # Reload Pydantic mappings in memory
        registry.load_registry()
        
        # Unset singleton so it reloads the new active model on the next prediction
        vlm_service._vlm_manager_instance = None
        
        return {"status": "success", "message": "Model registry synchronized and pipeline reset."}
    except Exception as e:
        return {"status": "error", "message": str(e)}

