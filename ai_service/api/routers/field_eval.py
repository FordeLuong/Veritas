import json
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ai_service.services.field_eval_service import evaluate_field_mapping

router = APIRouter()
AI_SERVICE_ROOT = Path(__file__).resolve().parents[2]
GROUND_TRUTH_DIR = AI_SERVICE_ROOT / "data" / "ground_truth" / "redbook"
SAMPLE_OUTPUT_CANDIDATES = [
    AI_SERVICE_ROOT / "debug_logs" / "backend_output.json",
    AI_SERVICE_ROOT / "debug_logs" / "ai_service_output.json",
]


class FieldEvalRequest(BaseModel):
    predicted: Any
    expected: Optional[Any] = None
    root_key: Optional[str] = None
    profile: Optional[str] = "redbook_soft"


def _read_json_file(path: Path) -> Any:
    with path.open("r", encoding="utf-8-sig") as f:
        return json.load(f)


def _ground_truth_samples() -> list[dict[str, Any]]:
    index_path = GROUND_TRUTH_DIR / "index.json"
    if index_path.exists():
        index_data = _read_json_file(index_path)
        samples = index_data.get("samples", [])
        if isinstance(samples, list):
            return samples

    samples = []
    for path in sorted(GROUND_TRUTH_DIR.glob("CN_*.json")):
        samples.append(
            {
                "sample_id": path.stem,
                "source_file": None,
                "ground_truth_file": path.name,
                "label_status": "manual_checked_draft",
            }
        )
    return samples


@router.post("/evaluate")
async def evaluate_fields_api(payload: FieldEvalRequest):
    try:
        result = evaluate_field_mapping(
            predicted=payload.predicted,
            expected=payload.expected,
            root_key=payload.root_key,
            profile=payload.profile or "redbook_soft",
        )
        return {"success": True, **result}
    except KeyError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Field evaluation failed: {exc}")


@router.get("/sample")
async def get_field_eval_sample(root_key: Optional[str] = None):
    candidate = next((path for path in SAMPLE_OUTPUT_CANDIDATES if path.exists()), SAMPLE_OUTPUT_CANDIDATES[0])
    if not candidate.exists():
        raise HTTPException(status_code=404, detail="Sample file debug_logs/backend_output.json not found")

    try:
        with candidate.open("r", encoding="utf-8-sig") as f:
            data = json.load(f)
        result = evaluate_field_mapping(predicted=data, expected=None, root_key=root_key)
        return {
            "success": True,
            "sample": data,
            "summary": result["summary"],
            "fields": result["fields"],
        }
    except KeyError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not load sample file: {exc}")


@router.get("/ground-truth")
async def list_redbook_ground_truth():
    try:
        samples = _ground_truth_samples()
        return {
            "success": True,
            "dataset": "redbook",
            "sample_count": len(samples),
            "samples": samples,
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not list ground truth files: {exc}")


@router.get("/ground-truth/{sample_id}")
async def get_redbook_ground_truth(sample_id: str):
    sample = next((item for item in _ground_truth_samples() if item.get("sample_id") == sample_id), None)
    if not sample:
        raise HTTPException(status_code=404, detail=f"Ground truth sample {sample_id} not found")

    gt_filename = str(sample.get("ground_truth_file") or f"{sample_id}.json")
    gt_path = (GROUND_TRUTH_DIR / gt_filename).resolve()
    gt_root = GROUND_TRUTH_DIR.resolve()

    if gt_root not in gt_path.parents or gt_path.suffix.lower() != ".json":
        raise HTTPException(status_code=400, detail="Invalid ground truth path")
    if not gt_path.exists():
        raise HTTPException(status_code=404, detail=f"Ground truth file {gt_filename} not found")

    try:
        return {
            "success": True,
            "sample_id": sample_id,
            "source_file": sample.get("source_file"),
            "label": sample,
            "ground_truth": _read_json_file(gt_path),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not load ground truth file: {exc}")
