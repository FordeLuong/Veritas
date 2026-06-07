from ai_service.services.ocr_service import OCREngineManager
from ai_service.services.vlm_service import get_vlm_manager
from ai_service.services.audit_service import AuditService

# Global Singleton Instances
_ocr_manager = None
_vlm_manager = None
_audit_service = AuditService()
_orchestrator = None
_vector_db = None

def init_services():
    """Load heavy ML models into memory at startup"""
    global _ocr_manager, _vlm_manager, _orchestrator
    import torch
    gpu = torch.cuda.is_available()
    print(f"Loading OCR Engines (GPU={gpu})...")
    _ocr_manager = OCREngineManager(gpu=gpu)
    # VLM is already loaded by VinternOCREngine via get_vlm_manager() singleton
    _vlm_manager = get_vlm_manager()
    from ai_service.services.orchestrator import DocumentOrchestrator
    _orchestrator = DocumentOrchestrator()

def get_ocr_manager() -> OCREngineManager:
    global _ocr_manager
    if _ocr_manager is None:
        import torch
        gpu = torch.cuda.is_available()
        _ocr_manager = OCREngineManager(gpu=gpu)
    return _ocr_manager

def get_vlm(engine_name: str = "vintern_vlm") -> any:
    if engine_name == "glm":
        from ai_service.services.vlm_service import get_glm_manager
        return get_glm_manager()
    elif engine_name == "chandra":
        from ai_service.services.vlm_service import get_chandra_manager
        return get_chandra_manager()
    else:
        global _vlm_manager
        if _vlm_manager is None:
            _vlm_manager = get_vlm_manager()
        return _vlm_manager

def get_audit_service() -> AuditService:
    return _audit_service

def get_orchestrator():
    global _orchestrator
    if _orchestrator is None:
        from ai_service.services.orchestrator import DocumentOrchestrator
        _orchestrator = DocumentOrchestrator()
    return _orchestrator

def get_vector_db():
    global _vector_db
    if _vector_db is None:
        from ai_service.services.vector_db_service import get_vector_db as _get_vdb
        _vector_db = _get_vdb()
    return _vector_db

