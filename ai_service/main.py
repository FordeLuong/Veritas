from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import traceback
import logging
import warnings
import os
import torch

from ai_service.core.config import settings
from ai_service.core.dependencies import init_services
from ai_service.api.routers import document, vlm, compare, metrics, config, address, image, field_eval

# Setup logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Suppress library noise
warnings.filterwarnings("ignore", category=UserWarning)
warnings.filterwarnings("ignore", message="`torch_dtype` is deprecated")
warnings.filterwarnings("ignore", message="The tied weights mapping")
os.environ["TRANSFORMERS_VERBOSITY"] = "error"
os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"
# Disable PIL debug logs
logging.getLogger("PIL").setLevel(logging.WARNING)
logging.getLogger("urllib3").setLevel(logging.WARNING)
logging.getLogger("huggingface_hub").setLevel(logging.ERROR)
logging.getLogger("transformers").setLevel(logging.ERROR)
logging.getLogger("pymongo").setLevel(logging.WARNING)
logging.getLogger("qdrant_client").setLevel(logging.WARNING)
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("uvicorn.access").setLevel(logging.WARNING)

def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.PROJECT_NAME,
        version=settings.VERSION,
        description="Enterprise-grade AI Document Intelligence Microservice"
    )

    # Enable CORS
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def log_requests(request: Request, call_next):
        logger.debug(f"Request: {request.method} {request.url}")
        response = await call_next(request)
        logger.debug(f"Response: {response.status_code}")
        return response

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception):
        # Log full traceback server-side for debugging
        error_msg = str(exc)
        logger.error(f"{request.method} {request.url}: {traceback.format_exc()}")
        
        # Determine if we should show detail (only in non-prod or for specific errors)
        # For now, following the 'Standardize' instruction to match Node.js backend
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "error": {
                    "message": "Internal Server Error",
                    "code": "INTERNAL_SERVER_ERROR",
                    "details": [{"message": error_msg}]
                }
            }
        )

    @app.on_event("startup")
    async def startup_event():
        init_services()

    @app.get("/")
    def health_check():
        return {"status": "ok", "message": f"{settings.PROJECT_NAME} is running."}

    # Include Routers
    app.include_router(document.router, prefix=f"{settings.API_V1_STR}/document", tags=["Document Processing"])
    app.include_router(vlm.router, prefix=f"{settings.API_V1_STR}/vlm", tags=["VLM Chat"])
    app.include_router(compare.router, prefix=f"{settings.API_V1_STR}/document", tags=["Document Comparison"])
    app.include_router(metrics.router, prefix=f"{settings.API_V1_STR}", tags=["System Metrics"])
    app.include_router(field_eval.router, prefix=f"{settings.API_V1_STR}/field-eval", tags=["Field Evaluation"])
    app.include_router(config.router, prefix=f"{settings.API_V1_STR}", tags=["System Config"])
    app.include_router(address.router, prefix=f"{settings.API_V1_STR}/address", tags=["Address Normalization"])
    app.include_router(image.router, prefix=f"{settings.API_V1_STR}/image", tags=["Image Preprocessing"])

    return app

app = create_app()

