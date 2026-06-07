from pydantic import BaseModel
from typing import Dict, Any, List, Optional

class ValidationFlag(BaseModel):
    rule: str
    severity: str
    message: str
    field: Optional[str] = None

class ValidationResultResponse(BaseModel):
    is_valid: bool
    trust_score: float
    flags: List[ValidationFlag]
    summary: str

class ValidationPayload(BaseModel):
    document_type: str
    extracted_data: Dict[str, Any]
    min_confidence: float = 0.5
    doc_name: str = "Unknown"
    engine: str = "Unknown"
    inference_time: float = 0.0
