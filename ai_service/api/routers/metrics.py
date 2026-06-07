from fastapi import APIRouter
from ai_service.core.dependencies import get_audit_service

router = APIRouter()

@router.get("/metrics")
async def get_metrics_api():
    audit_service = get_audit_service()
    metrics = audit_service.get_metrics()
    logs = audit_service.get_logs()
    
    return {
        "status": "success",
        "metrics": metrics,
        "logs": logs[-100:] # Last 100 logs
    }

