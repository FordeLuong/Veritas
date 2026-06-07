# AI Service Clean Architecture and Optimization Audit

## 🏗️ Architecture Analysis

### Current State: **Clean (Grade: B+)**
The service follows a healthy N-tier architecture pattern:
- **API Layer (`api/routers/`)**: Handles HTTP requests, parameter parsing, and response formatting.
- **Service Layer (`services/`)**: Contains the core business logic, OCR engine management, and VLM orchestration.
- **Core Layer (`core/`)**: Manages configuration, dependencies (singletons), and shared utilities.
- **Model Registry**: Uses Pydantic and JSON for metadata management of AI models.

### Strengths
- **Manager Pattern**: `OCREngineManager` and `VLMManager` effectively encapsulate model-specific complexities.
- **Singleton Pattern**: Ensures heavy models are loaded only once.
- **Concurrency**: Correct usage of `run_in_threadpool` for synchronous AI/CV tasks within FastAPI's async environment.
- **Lazy Loading**: Models are only loaded into VRAM when first requested, saving resources for multi-model deployments.

### Areas for Improvement
- **Logic in Routers**: Significant orchestration logic (e.g., `process_extract_sync`, `_smart_crop`) is trapped in `api/routers/document.py`. This makes testing and reuse difficult.
- **Coupling**: High coupling between the document router and the extraction service due to shared keyword constants.
- **Regex Fragility**: Heavy reliance on regex for field extraction. While fast, it's brittle for varied document layouts (addressed partially by VLM fallback).

---

## ⚡ Optimization Analysis

### Current State: **Highly Optimized (Grade: A-)**
The service implements several state-of-the-art techniques for running LLMs/VLMs on edge/limited hardware.

### Key Techniques Implemented
- **4-bit Quantization**: Uses `bitsandbytes` (NF4/Double Quant) to fit 1B-3B models into <4GB VRAM.
- **VRAM Management**: Explicitly calls `torch.cuda.empty_cache()` and `gc.collect()` after inference to prevent memory accumulation.
- **Smart Cropping**: Dynamically crops document regions for missing fields, reducing VLM context and improving accuracy/speed.
- **VLM Consolidation**: Combines OCR refinement and field extraction into a single VLM pass when possible.
- **Flash Attention 2**: Integrated support for hardware-accelerated attention.
- **Cloud Fallback**: Implements API fallback for the Chandra model to handle cold-starts or low-resource environments.

### Opportunities for Further Optimization
- **Request Batching**: If many requests arrive simultaneously, they are processed sequentially by the threadpool. Implementing a worker queue could better manage GPU saturation.
- **Async I/O**: Some parts of the pipeline (like base64 encoding/decoding) could be further optimized with async variants.
- **Reduced Preprocessing**: Preprocessing (CLAHE, Denoise) is skipped for VLMs (correctly), but more fine-grained control for EasyOCR could save milliseconds.

---

## 🛠️ Recommended Improvements

1. **Refactor Orchestration**: Move `process_extract_sync` and `_smart_crop` to a dedicated `ExtractionOrchestrator` service.
2. **Decouple Constants**: Move `FIELD_KEYWORDS` and classification sets to a `core/constants.py` or within the relevant service classes.
3. **VRAM Safety Valve**: Implement a simple semaphore (`asyncio.Semaphore(1)`) for heavy VLM calls to prevent simultaneous VRAM spikes that could lead to OOM.
4. **Standardize Utilities**: Relocate logic for base64 conversions and image resizing from routers to `core/image_utils.py`.
