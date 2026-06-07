from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional, List, Dict, Any
from ai_service.services.address_service import get_address_service, AddressService

router = APIRouter()

class AddressConvertRequest(BaseModel):
    address: str
    doc_type: str = "OTHER"
    ai_refine: bool = False

class AddressConvertResponse(BaseModel):
    status: str
    original_address: str
    converted_address: Optional[str] = None
    is_consolidated: Optional[bool] = False
    raw_api_response: Optional[Dict[str, Any]] = None
    error: Optional[str] = None

@router.post("/convert", response_model=AddressConvertResponse)
async def convert_address_api(
    request: AddressConvertRequest,
    service: AddressService = Depends(get_address_service)
):
    """
    Convert a historical Vietnamese address to its modern counterpart using external API.
    """
    if not request.address:
        raise HTTPException(status_code=400, detail="Address is required")
        
    result = await service.normalize_address(request.address, doc_type=request.doc_type)
    
    if result.get("status") == "error":
        # We don't necessarily raise 400 if it's a backend/API error, just return the status
        pass
        
    return result
