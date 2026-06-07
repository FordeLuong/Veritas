# Implementation Plan - AI Service Refactoring

## Proposed Changes

### [Component] AI Service Architecture Refactoring

#### [MODIFY] [document.py](file:///d:/DoAnTotNghiep/Veritas/ai_service/api/routers/document.py)
- Remove `process_extract_sync`, `_smart_crop`, and `_parse_form_bool`.
- Update endpoints to call the new `DocumentOrchestrator`.

#### [NEW] [orchestrator.py](file:///d:/DoAnTotNghiep/Veritas/ai_service/services/orchestrator.py)
- [NEW] Implement `DocumentOrchestrator` class.
- Move `process_extract_sync` and `_smart_crop` here.
- Add an `asyncio.Semaphore` to throttle VLM calls.

#### [MODIFY] [extraction_service.py](file:///d:/DoAnTotNghiep/Veritas/ai_service/services/extraction_service.py)
- Consolidate common keywords and helper functions.

#### [MODIFY] [image_utils.py](file:///d:/DoAnTotNghiep/Veritas/ai_service/core/image_utils.py)
- Add standard base64/image conversion utilities used across routers.

## Verification Plan

### Automated Tests
- Run `pytest ai_service/test` (if exists) to ensure no regressions in extraction logic.
- Run `python ai_service/test_chandra_standalone.py` to verify model loading still works after change.

### Manual Verification
- Test `/document/extract` endpoint using Postman/Curl with an image.
- Verify that `latency_breakdown_ms` is still accurately reported in the response.
- Stress test with 2 concurrent requests to verify the VRAM semaphore works (second request should wait for the first to finish VLM part).
