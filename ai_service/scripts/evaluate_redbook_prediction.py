import argparse
import csv
import json
import sys
from pathlib import Path
from typing import Any, Dict, Optional

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai_service.services.field_eval_service import evaluate_field_mapping


DEFAULT_GT_DIR = Path("ai_service/data/ground_truth/redbook")
DEFAULT_REPORT_DIR = Path("ai_service/data/ground_truth/redbook/eval_reports")

RUNTIME_KEYS = {
    "confidence",
    "debug_field_trace",
    "google_maps_url",
    "raw",
    "source",
    "trace",
    "wgs84",
    "wgs84_center",
    "wgs84_pos",
}


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8-sig") as f:
        return json.load(f)


def write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")


def strip_runtime(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: strip_runtime(v) for k, v in value.items() if k not in RUNTIME_KEYS}
    if isinstance(value, list):
        return [strip_runtime(item) for item in value]
    return value


def unwrap_value_nodes(value: Any) -> Any:
    if isinstance(value, dict) and set(value.keys()) <= {"value", "confidence", "source"} and "value" in value:
        return unwrap_value_nodes(value["value"])
    if isinstance(value, dict):
        return {k: unwrap_value_nodes(v) for k, v in value.items()}
    if isinstance(value, list):
        return [unwrap_value_nodes(item) for item in value]
    return value


def find_extracted_payload(payload: Any) -> Dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("Predicted JSON root must be an object")

    direct_keys = ("ground_truth", "extracted_data", "extractedData")
    for key in direct_keys:
        value = payload.get(key)
        if isinstance(value, dict):
            return value

    data = payload.get("data")
    if isinstance(data, dict):
        for key in direct_keys:
            value = data.get(key)
            if isinstance(value, dict):
                return value
        predictions = data.get("predictions")
        if isinstance(predictions, list) and predictions:
            return find_extracted_payload(predictions[0])

    predictions = payload.get("predictions")
    if isinstance(predictions, list) and predictions:
        return find_extracted_payload(predictions[0])

    result = payload.get("result")
    if isinstance(result, dict):
        return find_extracted_payload(result)

    return payload


def canonicalize_prediction(payload: Any) -> Dict[str, Any]:
    extracted = find_extracted_payload(payload)
    return strip_runtime(unwrap_value_nodes(extracted))


def load_ground_truth(gt_dir: Path, sample_id: str) -> Dict[str, Any]:
    path = gt_dir / f"{sample_id}.json"
    if not path.exists():
        raise FileNotFoundError(f"Ground truth not found: {path}")
    label = read_json(path)
    if not isinstance(label, dict) or not isinstance(label.get("ground_truth"), dict):
        raise ValueError(f"Invalid ground-truth label: {path}")
    return label


def write_csv_report(path: Path, rows: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["status", "path", "expected", "predicted"],
            extrasaction="ignore",
        )
        writer.writeheader()
        for row in rows:
            writer.writerow(
                {
                    "status": row.get("status"),
                    "path": row.get("path"),
                    "expected": json.dumps(row.get("expected"), ensure_ascii=False)
                    if isinstance(row.get("expected"), (dict, list))
                    else row.get("expected"),
                    "predicted": json.dumps(row.get("predicted"), ensure_ascii=False)
                    if isinstance(row.get("predicted"), (dict, list))
                    else row.get("predicted"),
                }
            )


def sync_index(gt_dir: Path) -> Dict[str, Any]:
    entries = []
    for path in sorted(gt_dir.glob("CN_*.json"), key=lambda p: p.name):
        label = read_json(path)
        sample_id = label.get("sample_id") or path.stem
        entries.append(
            {
                "sample_id": sample_id,
                "source_file": label.get("source_file"),
                "ground_truth_file": path.name,
                "label_status": label.get("label_status", "manual_checked_draft"),
            }
        )
    index = {
        "dataset": "redbook",
        "source_dir": "ai_service/data/chuan",
        "schema_file": "schema.json",
        "sample_count": len(entries),
        "samples": entries,
    }
    write_json(gt_dir / "index.json", index)
    return index


def print_summary(sample_id: str, summary: Dict[str, Any], report_path: Path, csv_path: Path) -> None:
    print(f"Sample: {sample_id}")
    print(f"Expected non-empty : {summary['expected_non_empty_fields']}")
    print(f"Predicted non-empty: {summary['predicted_non_empty_fields']}")
    print(f"Correct            : {summary['correct_fields']}")
    print(f"Incorrect          : {summary['incorrect_shared_fields']}")
    print(f"Missing            : {summary['missing_fields']}")
    print(f"Unexpected         : {summary['unexpected_fields']}")
    print(f"Precision          : {summary['precision']:.4f}")
    print(f"Recall             : {summary['recall']:.4f}")
    print(f"F1                 : {summary['f1']:.4f}")
    print(f"JSON report        : {report_path}")
    print(f"CSV report         : {csv_path}")


def evaluate_one(
    predicted_path: Path,
    sample_id: str,
    gt_dir: Path,
    report_dir: Path,
    root_key: Optional[str],
    profile: str,
) -> None:
    label = load_ground_truth(gt_dir, sample_id)
    predicted = canonicalize_prediction(read_json(predicted_path))
    result = evaluate_field_mapping(predicted, label["ground_truth"], root_key=root_key, profile=profile)
    result["sample_id"] = sample_id
    result["predicted_file"] = str(predicted_path)
    result["ground_truth_file"] = str(gt_dir / f"{sample_id}.json")

    report_path = report_dir / f"{sample_id}_eval.json"
    csv_path = report_dir / f"{sample_id}_fields.csv"
    write_json(report_path, result)
    write_csv_report(csv_path, result["fields"])
    print_summary(sample_id, result["summary"], report_path, csv_path)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Evaluate one redbook extraction JSON against a redbook ground-truth JSON."
    )
    parser.add_argument("--predicted", help="Path to pipeline output JSON.")
    parser.add_argument("--sample-id", help="Ground-truth sample id, e.g. CN_737_CD.")
    parser.add_argument("--gt-dir", default=str(DEFAULT_GT_DIR))
    parser.add_argument("--report-dir", default=str(DEFAULT_REPORT_DIR))
    parser.add_argument("--root-key", default=None, help="Optional dot path inside predicted/expected payload.")
    parser.add_argument(
        "--profile",
        default="redbook_soft",
        choices=["redbook_soft", "all_exact"],
        help="Evaluation profile. redbook_soft uses the agreed target field set with fuzzy matching.",
    )
    parser.add_argument(
        "--sync-index",
        action="store_true",
        help="Refresh index.json from all CN_*.json labels before evaluation.",
    )
    return parser


def main() -> None:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    args = build_parser().parse_args()
    gt_dir = Path(args.gt_dir)
    if args.sync_index:
        index = sync_index(gt_dir)
        print(f"Synced index.json with {index['sample_count']} samples")

    if not args.predicted and not args.sample_id:
        return
    if not args.predicted or not args.sample_id:
        raise SystemExit("--predicted and --sample-id must be provided together")

    evaluate_one(
        predicted_path=Path(args.predicted),
        sample_id=args.sample_id,
        gt_dir=gt_dir,
        report_dir=Path(args.report_dir),
        root_key=args.root_key,
        profile=args.profile,
    )


if __name__ == "__main__":
    main()
