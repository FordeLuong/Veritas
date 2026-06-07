from pydantic_settings import BaseSettings
from typing import Optional

class Settings(BaseSettings):
    PROJECT_NAME: str = "AI Document Intelligence Microservice"
    VERSION: str = "1.3.0"
    API_V1_STR: str = "/api/v1"
    
    # Validation Rules
    DEFAULT_MIN_CONFIDENCE: float = 0.5
    DEFAULT_VAT_RATE: float = 0.1
    DEFAULT_TOLERANCE_PERCENT: float = 0.01
    MAX_CONTRACT_AMOUNT: int = 10**10
    MAX_INVOICE_AMOUNT: int = 5 * 10**9
    
    # Qdrant Configuration
    QDRANT_URL: Optional[str] = None
    QDRANT_API_KEY: Optional[str] = None
    QDRANT_COLLECTION_NAME: str = "veritas_documents"
    QDRANT_INFERENCE_MODEL: str = "intfloat/multilingual-e5-small"
    
    # Address Migration API
    ADDRESS_API_URL: str = "https://vn-ward-migration.vercel.app/api"
    ADDRESS_API_KEY: Optional[str] = None
    
    # Model Configuration
    VLM_MODEL_ID: str = "5CD-AI/Vintern-1B-v2"
    QWEN_MODEL_ID: str = "Qwen/Qwen2-VL-2B-Instruct"
    CHANDRA_MODEL_ID: str = "chandra_ocr_2"
    CHANDRA_API_KEY: Optional[str] = None
    HUGGINGFACE_TOKEN: Optional[str] = None
    
    # GGUF / Llama-cpp configuration
    LLAMA_SERVER_EXE: Optional[str] = None 
    CHANDRA_SERVER_PORT: int = 8080
    CHANDRA_CONTEXT_SIZE: int = 4096
    CHANDRA_GGUF_MMPROJ_PATH: str = "models/chandra-ocr-2.mmproj-f16.gguf"
    LLAMA_USE_FLASH_ATTN: bool = True
    
    # VLM Performance/Quality Tuning
    VLM_MAX_NUM: int = 6              # 6 tiles required for accuracy (user tested)
    VLM_REPETITION_PENALTY: float = 1.2
    VLM_MAX_NEW_TOKENS: int = 800     # Sufficient for standard JSON
    VLM_TEMPERATURE: float = 0.0      # Greedy for maximum stability
    VLM_IMAGE_SIZE: int = 448         # Standard for InternVL
    VLM_USE_THUMBNAIL: bool = True
    DEBUG_SAVE_CROPS: bool = True
    CLUSTERING_METHOD: str = "density"  # "greedy" or "density"
    CLUSTERING_REGION_SCORE: float = 0.4   # Min 'heat' to consider a cell active
    CLUSTERING_AFFINITY_SCORE: float = 0.4 # Connection strength (dilation factor)

    # EasyOCR / CRAFT Detection Settings
    EASYOCR_LINK_THRESHOLD: float = 0.4
    EASYOCR_LOW_TEXT: float = 0.4
    EASYOCR_MAG_RATIO: float = 1.5
    EASYOCR_TEXT_THRESHOLD: float = 0.7
    EASYOCR_USE_TPS: bool = True      # Rectification for curved text
    EASYOCR_DECODER: str = "beamsearch"   # "greedy" or "beamsearch"

    # Image Preprocessing Settings
    PREPROCESS_SHARPEN: bool = False   # Disabled by default - harsh kernel damages OCR quality
    PREPROCESS_DENOISE_STRENGTH: int = 6  # Lower = less blur, preserves text edges
    YOLO_SEG_MODEL_PATH: str = "models/yolo11n-seg.pt"  # Pre-trained or custom nano segmentation model
    
    # VLM Advanced
    USE_FLASH_ATTN_2: bool = False    # Set to True only if GPU supports it

    model_config = {
        "env_file": ".env",
        "env_file_encoding": "utf-8",
        "extra": "ignore"
    }

settings = Settings()
