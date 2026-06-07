import json
import os
from enum import Enum
from typing import Dict, List, Optional
from pydantic import BaseModel, Field

class ModelTaskType(str, Enum):
    DOCUMENT_EXTRACTION = "DOCUMENT_EXTRACTION"
    DOG_BREED_CLASSIFICATION = "DOG_BREED_CLASSIFICATION"
    CAT_BREED_CLASSIFICATION = "CAT_BREED_CLASSIFICATION"
    OBJECT_DETECTION = "OBJECT_DETECTION"

class ModelFormatType(str, Enum):
    ONNX = "ONNX"
    TENSORFLOW_JS = "TENSORFLOW_JS"
    PYTORCH = "PYTORCH"
    GGUF = "GGUF"

class ModelStatusType(str, Enum):
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
    ARCHIVED = "ARCHIVED"

class AIModelConfig(BaseModel):
    name: str = Field(..., description="Display name of the model")
    description: str = Field("", description="Optional description")
    taskType: ModelTaskType
    format: ModelFormatType
    huggingFaceRepo: str = Field(..., description="HuggingFace repository ID")
    fileName: str = Field("", description="Specific file name if applicable")
    path: str = Field("", description="Local file path for weights if not downloading from HF")
    version: str = Field(..., description="Version tag of the model")
    status: ModelStatusType = Field(default=ModelStatusType.INACTIVE)
    tags: List[str] = Field(default_factory=list)

class ModelRegistry:
    def __init__(self, registry_file: str = "models_registry.json"):
        # Resolve to ai_service/core dir
        self.file_path = os.path.join(os.path.dirname(__file__), registry_file)
        self.models: Dict[str, AIModelConfig] = {}
        self.load_registry()

    def load_registry(self):
        """Load JSON into Pydantic models."""
        if not os.path.exists(self.file_path):
            print(f"Registry file not found at {self.file_path}")
            return
            
        with open(self.file_path, "r", encoding="utf-8") as f:
            data = json.load(f)
            for model_id, config in data.items():
                try:
                    self.models[model_id] = AIModelConfig(**config)
                except Exception as e:
                    print(f"Validation error for model '{model_id}': {e}")
                    
    def get_active_model(self, task_type: ModelTaskType) -> Optional[AIModelConfig]:
        """Find the currently active model for a specific task."""
        for config in self.models.values():
            if config.status == ModelStatusType.ACTIVE and config.taskType == task_type:
                return config
        return None

registry = ModelRegistry()
