import argparse
import csv
import json
import os
import re
import sys
from collections import Counter
from copy import deepcopy
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ai_service.services.field_eval_service import evaluate_field_mapping, summarize_batch_evaluations


DEFAULT_SOURCE_DIR = Path("ai_service/data/chuan")
DEFAULT_OUTPUT_DIR = Path("ai_service/data/ground_truth/redbook")
DEFAULT_SEED_JSON = Path("ai_service/debug_logs/ai_service_output.json")
DEFAULT_CANDIDATE_DIR = Path("ai_service/data/ground_truth/redbook/candidates")
DEFAULT_RAW_CANDIDATE_DIR = Path("ai_service/data/ground_truth/redbook/candidates_raw")

DROP_KEYS = {
    "debug_field_trace",
    "consultation_summary",
    "wgs84_pos",
    "wgs84",
    "wgs84_center",
    "he_toa_do_wgs84",
    "diem_chi_tiet_wgs84",
    "google_maps_url",
    "confidence",
    "source",
    "raw",
    "trace",
}


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8-sig") as f:
        return json.load(f)


def write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")


def slugify_sample_id(path: Path) -> str:
    stem = path.name
    stem = re.sub(r"\.pdf$", "", stem, flags=re.IGNORECASE)
    stem = re.sub(r"\.png$", "", stem, flags=re.IGNORECASE)
    stem = re.sub(r"[^A-Za-z0-9]+", "_", stem).strip("_")
    return stem or path.stem


def unwrap_value_node(value: Any) -> Any:
    if isinstance(value, dict) and set(value.keys()) >= {"value"}:
        extra_keys = set(value.keys()) - {"value", "confidence", "source"}
        if not extra_keys:
            return unwrap_value_node(value["value"])
    if isinstance(value, dict):
        return {k: unwrap_value_node(v) for k, v in value.items()}
    if isinstance(value, list):
        return [unwrap_value_node(item) for item in value]
    return value


def strip_runtime_fields(value: Any) -> Any:
    if isinstance(value, dict):
        cleaned: Dict[str, Any] = {}
        for key, child in value.items():
            if key in DROP_KEYS:
                continue
            cleaned[key] = strip_runtime_fields(child)
        return cleaned
    if isinstance(value, list):
        return [strip_runtime_fields(item) for item in value]
    return value


def extract_candidate_payload(payload: Any) -> Dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("JSON payload must be an object")

    for key in ("ground_truth", "extracted_data", "extractedData", "data"):
        value = payload.get(key)
        if isinstance(value, dict):
            if key == "data":
                nested = value.get("extractedData") or value.get("extracted_data") or value.get("ground_truth")
                if isinstance(nested, dict):
                    return nested
            else:
                return value

    return payload


def canonicalize_payload(payload: Any, blank: bool = False) -> Dict[str, Any]:
    candidate = extract_candidate_payload(payload)
    candidate = unwrap_value_node(candidate)
    candidate = strip_runtime_fields(candidate)

    canonical = {
        "thong_tin_gcn": {
            "so_phat_hanh": None,
            "so_vao_so_cap": None,
            "ngay_ky_cap": None,
            "co_quan_cap": None,
        },
        "chu_so_huu": [
            {
                "ho_ten": None,
                "nam_sinh": None,
                "cmnd_so": None,
                "dia_chi_thuong_tru": None,
            }
        ],
        "thua_dat": {
            "thua_dat_so": None,
            "to_ban_do_so": None,
            "dia_chi": None,
            "dien_tich_phap_ly": None,
            "dien_tich_do_dac_moi": None,
            "hinh_thuc_su_dung": None,
            "chi_tiet_su_dung": [
                {
                    "muc_dich": None,
                    "dien_tich": None,
                    "thoi_han": None,
                }
            ],
            "nguon_goc": None,
        },
        "nha_o": {
            "loai_nha": None,
            "dia_chi": None,
            "dien_tich_xay_dung_cu": None,
            "dien_tich_san_cu": None,
            "dien_tich_xay_dung_moi": None,
            "dien_tich_san_moi": None,
            "cap_hang": None,
            "hinh_thuc_so_huu": None,
        },
        "bang_toa_do_goc_ranh": {
            "he_toa_do": "VN-2000",
            "diem_chi_tiet": [
                {
                    "diem": None,
                    "x": None,
                    "y": None,
                    "canh": None,
                }
            ],
        },
        "lich_su_bien_dong": [
            {
                "ngay_ky": None,
                "noi_dung": None,
            }
        ],
        "mortgage_status": None,
    }

    if blank:
        return canonical

    return deep_merge(canonical, candidate)


def deep_merge(base: Any, override: Any) -> Any:
    if isinstance(base, dict) and isinstance(override, dict):
        out = deepcopy(base)
        for key, value in override.items():
            if key in DROP_KEYS:
                continue
            out[key] = deep_merge(out[key], value) if key in out else deepcopy(value)
        return out
    if isinstance(base, list) and isinstance(override, list):
        return deepcopy(override) if override else deepcopy(base)
    return deepcopy(override)


def build_label_file(sample_id: str, source_file: str, ground_truth: Dict[str, Any], label_status: str) -> Dict[str, Any]:
    return {
        "sample_id": sample_id,
        "source_file": source_file,
        "document_type": "CADASTRAL",
        "label_status": label_status,
        "label_source": "ai_assisted_candidate",
        "quality_tags": [],
        "ground_truth": ground_truth,
        "_review": {
            "required": label_status != "verified",
            "notes": "AI-assisted label. Review legal identifiers, names, areas, dates, and coordinate rows before thesis-grade evaluation.",
            "fields": {},
        },
    }


def iter_source_files(source_dir: Path) -> List[Path]:
    patterns = ("*.pdf", "*.png", "*.jpg", "*.jpeg", "*.webp", "*.tif", "*.tiff")
    files: List[Path] = []
    for pattern in patterns:
        files.extend(source_dir.glob(pattern))
    return sorted(files, key=lambda p: p.name.lower())


def init_ground_truth(args: argparse.Namespace) -> None:
    source_dir = Path(args.source_dir)
    output_dir = Path(args.output_dir)
    seed_path = Path(args.seed_json)
    source_files = iter_source_files(source_dir)
    if not source_files:
        raise FileNotFoundError(f"No source documents found in {source_dir}")

    seed_payload = read_json(seed_path) if seed_path.exists() else {}
    schema = canonicalize_payload(seed_payload, blank=True)
    seed_candidate = canonicalize_payload(seed_payload, blank=False) if seed_payload else schema
    write_json(output_dir / "schema.json", schema)

    entries = []
    for source_file in source_files:
        sample_id = slugify_sample_id(source_file)
        label_path = output_dir / f"{sample_id}.json"
        if label_path.exists() and not args.force:
            entries.append(index_entry(sample_id, source_file, label_path, "existing"))
            continue

        ground_truth = deepcopy(schema)
        status = "draft"
        if args.seed_sample_id and sample_id == args.seed_sample_id:
            ground_truth = seed_candidate
            status = "candidate"

        payload = build_label_file(sample_id, source_file.name, ground_truth, status)
        write_json(label_path, payload)
        entries.append(index_entry(sample_id, source_file, label_path, status))

    index = {
        "dataset": "redbook",
        "source_dir": str(source_dir.as_posix()),
        "schema_file": "schema.json",
        "sample_count": len(entries),
        "samples": entries,
    }
    write_json(output_dir / "index.json", index)
    print(f"Created/updated {len(entries)} label files in {output_dir}")


def index_entry(sample_id: str, source_file: Path, label_path: Path, status: str) -> Dict[str, Any]:
    return {
        "sample_id": sample_id,
        "source_file": source_file.name,
        "ground_truth_file": label_path.name,
        "label_status": status,
    }


def find_json_for_sample(directory: Path, sample_id: str, source_file: Optional[str] = None) -> Optional[Path]:
    candidates = [
        directory / f"{sample_id}.json",
        directory / f"{sample_id}.output.json",
        directory / f"{sample_id}.predicted.json",
    ]
    if source_file:
        candidates.append(directory / f"{source_file}.json")
    for candidate in candidates:
        if candidate.exists():
            return candidate
    matches = sorted(directory.glob(f"*{sample_id}*.json"))
    return matches[0] if matches else None


def find_error_for_sample(directory: Path, sample_id: str) -> Optional[Path]:
    direct = directory / f"{sample_id}.error.txt"
    if direct.exists():
        return direct
    matches = sorted(directory.glob(f"*{sample_id}*.error.txt"))
    return matches[0] if matches else None


def load_index_entries(output_dir: Path) -> List[Dict[str, Any]]:
    index_path = output_dir / "index.json"
    if index_path.exists():
        index = read_json(index_path)
        samples = index.get("samples", [])
        if isinstance(samples, list):
            return [item for item in samples if isinstance(item, dict) and item.get("sample_id")]

    entries = []
    for label_path in sorted(output_dir.glob("CN_*.json"), key=lambda p: p.name):
        label = read_json(label_path)
        sample_id = label.get("sample_id") or label_path.stem
        entries.append(
            {
                "sample_id": sample_id,
                "source_file": label.get("source_file"),
                "ground_truth_file": label_path.name,
                "label_status": label.get("label_status", "manual_checked_draft"),
            }
        )
    return entries


def iter_source_entries(source_dir: Optional[Path]) -> List[Dict[str, Any]]:
    if not source_dir or not source_dir.exists():
        return []
    return [
        {
            "sample_id": slugify_sample_id(path),
            "source_file": path.name,
            "source_path": str(path),
        }
        for path in iter_source_files(source_dir)
    ]


def merge_candidates(args: argparse.Namespace) -> None:
    output_dir = Path(args.output_dir)
    candidate_dir = Path(args.candidate_dir)
    index = read_json(output_dir / "index.json")
    merged = 0

    for entry in index.get("samples", []):
        sample_id = entry["sample_id"]
        candidate_path = find_json_for_sample(candidate_dir, sample_id, entry.get("source_file"))
        if not candidate_path:
            continue

        label_path = output_dir / entry["ground_truth_file"]
        label = read_json(label_path)
        candidate = canonicalize_payload(read_json(candidate_path), blank=False)
        label["ground_truth"] = candidate
        label["label_status"] = "candidate"
        label["label_source"] = str(candidate_path.as_posix())
        label["_review"]["required"] = True
        label["_review"]["notes"] = "Merged from candidate extraction output. Manual review is still required."
        write_json(label_path, label)
        entry["label_status"] = "candidate"
        merged += 1

    write_json(output_dir / "index.json", index)
    print(f"Merged candidate values into {merged} label files")


def evaluate_dataset(args: argparse.Namespace) -> None:
    output_dir = Path(args.output_dir)
    predicted_dir = Path(args.predicted_dir)
    source_dir = Path(args.source_dir) if getattr(args, "source_dir", None) else None
    entries = load_index_entries(output_dir)
    source_entries = iter_source_entries(source_dir)
    gt_by_sample = {str(entry["sample_id"]): entry for entry in entries}
    evaluations = []
    table_rows: List[Dict[str, Any]] = []

    for entry in entries:
        sample_id = str(entry["sample_id"])
        predicted_path = find_json_for_sample(predicted_dir, sample_id, entry.get("source_file"))
        error_path = find_error_for_sample(predicted_dir, sample_id)
        label_path = output_dir / str(entry["ground_truth_file"])

        if error_path and not predicted_path:
            table_rows.append(
                build_status_row(
                    sample_id=sample_id,
                    source_file=entry.get("source_file"),
                    predicted_file=None,
                    ground_truth_file=entry.get("ground_truth_file"),
                    status="extract_error",
                    error=str(error_path),
                )
            )
            continue

        if not predicted_path:
            table_rows.append(
                build_status_row(
                    sample_id=sample_id,
                    source_file=entry.get("source_file"),
                    ground_truth_file=entry.get("ground_truth_file"),
                    status="missing_prediction",
                )
            )
            continue

        if not label_path.exists():
            table_rows.append(
                build_status_row(
                    sample_id=sample_id,
                    source_file=entry.get("source_file"),
                    predicted_file=predicted_path.name,
                    ground_truth_file=entry.get("ground_truth_file"),
                    status="missing_ground_truth",
                )
            )
            continue

        label = read_json(label_path)
        predicted = canonicalize_payload(read_json(predicted_path), blank=False)
        result = evaluate_field_mapping(predicted, label["ground_truth"], root_key=None, profile="redbook_soft")
        result["sample_id"] = sample_id
        result["source_file"] = entry.get("source_file")
        result["predicted_file"] = predicted_path.name
        result["ground_truth_file"] = entry["ground_truth_file"]
        evaluations.append(result)
        table_rows.append(build_eval_table_row(result))

    for source_entry in source_entries:
        sample_id = str(source_entry["sample_id"])
        if sample_id in gt_by_sample:
            continue
        predicted_path = find_json_for_sample(predicted_dir, sample_id, source_entry.get("source_file"))
        error_path = find_error_for_sample(predicted_dir, sample_id)
        table_rows.append(
            build_status_row(
                sample_id=sample_id,
                source_file=source_entry.get("source_file"),
                predicted_file=predicted_path.name if predicted_path else None,
                ground_truth_file=None,
                status="missing_ground_truth",
                error=str(error_path) if error_path else None,
            )
        )

    summary = summarize_batch_evaluations(evaluations)
    report = {"summary": summary, "table": table_rows, "samples": evaluations}
    report_dir = Path(getattr(args, "report_dir", output_dir / "eval_reports"))
    report_dir.mkdir(parents=True, exist_ok=True)
    report_path = report_dir / "eval_summary.json"
    table_path = report_dir / "eval_table.csv"
    failures_path = report_dir / "eval_failures.csv"
    write_json(report_path, report)
    write_eval_table_csv(table_path, table_rows, summary)
    write_eval_failures_csv(failures_path, evaluations)
    print(f"Evaluated {len(evaluations)} samples")
    print(f"Precision: {summary['precision']:.4f}")
    print(f"Recall   : {summary['recall']:.4f}")
    print(f"F1       : {summary['f1']:.4f}")
    print(f"CER      : {float(summary.get('cer') or 0.0):.4f}")
    print(f"CAR      : {float(summary.get('car') or 0.0):.4f}")
    print(f"WER      : {float(summary.get('wer') or 0.0):.4f}")
    print(f"Report   : {report_path}")
    print(f"CSV      : {table_path}")
    print(f"Failures : {failures_path}")
    if getattr(args, "with_report", False):
        generate_report(
            argparse.Namespace(
                report_dir=report_dir,
                candidate_dir=predicted_dir,
                source_dir=source_dir,
            )
        )


def build_eval_table_row(item: Dict[str, Any]) -> Dict[str, Any]:
    item_summary = item.get("summary", {})
    failed_paths = (
        list(item_summary.get("incorrect_paths", []))
        + list(item_summary.get("missing_paths", []))
        + list(item_summary.get("unexpected_paths", []))
    )
    return {
        "sample_id": item.get("sample_id"),
        "source_file": item.get("source_file"),
        "predicted_file": item.get("predicted_file"),
        "ground_truth_file": item.get("ground_truth_file"),
        "status": "evaluated",
        "target_fields": item_summary.get("target_fields") or item_summary.get("expected_non_empty_fields"),
        "predicted_filled": item_summary.get("predicted_non_empty_fields"),
        "correct": item_summary.get("correct_fields"),
        "incorrect": item_summary.get("incorrect_shared_fields"),
        "missing": item_summary.get("missing_fields"),
        "unexpected": item_summary.get("unexpected_fields"),
        "coverage": float(item_summary.get("coverage", 0.0)),
        "precision": float(item_summary.get("precision", 0.0)),
        "recall": float(item_summary.get("recall", 0.0)),
        "f1": float(item_summary.get("f1", 0.0)),
        "cer": item_summary.get("cer"),
        "car": item_summary.get("car"),
        "wer": item_summary.get("wer"),
        "failed_count": len(failed_paths),
        "failed_paths": failed_paths,
        "error": None,
    }


def build_status_row(
    sample_id: str,
    status: str,
    source_file: Optional[str] = None,
    predicted_file: Optional[str] = None,
    ground_truth_file: Optional[str] = None,
    error: Optional[str] = None,
) -> Dict[str, Any]:
    return {
        "sample_id": sample_id,
        "source_file": source_file,
        "predicted_file": predicted_file,
        "ground_truth_file": ground_truth_file,
        "status": status,
        "target_fields": None,
        "predicted_filled": None,
        "correct": None,
        "incorrect": None,
        "missing": None,
        "unexpected": None,
        "coverage": None,
        "precision": None,
        "recall": None,
        "f1": None,
        "cer": None,
        "car": None,
        "wer": None,
        "failed_count": None,
        "failed_paths": [],
        "error": error,
    }


def format_metric(value: Any) -> str:
    if value is None or value == "":
        return ""
    try:
        return f"{float(value):.4f}"
    except (TypeError, ValueError):
        return str(value)


def write_eval_table_csv(path: Path, rows: List[Dict[str, Any]], summary: Dict[str, Any]) -> None:
    fieldnames = [
        "sample_id",
        "source_file",
        "predicted_file",
        "ground_truth_file",
        "status",
        "target_fields",
        "predicted_filled",
        "correct",
        "incorrect",
        "missing",
        "unexpected",
        "coverage",
        "precision",
        "recall",
        "f1",
        "cer",
        "car",
        "wer",
        "failed_count",
        "error",
    ]
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow(
                {
                    "sample_id": row.get("sample_id"),
                    "source_file": row.get("source_file"),
                    "predicted_file": row.get("predicted_file"),
                    "ground_truth_file": row.get("ground_truth_file"),
                    "status": row.get("status"),
                    "target_fields": row.get("target_fields"),
                    "predicted_filled": row.get("predicted_filled"),
                    "correct": row.get("correct"),
                    "incorrect": row.get("incorrect"),
                    "missing": row.get("missing"),
                    "unexpected": row.get("unexpected"),
                    "coverage": format_metric(row.get("coverage")),
                    "precision": format_metric(row.get("precision")),
                    "recall": format_metric(row.get("recall")),
                    "f1": format_metric(row.get("f1")),
                    "cer": format_metric(row.get("cer")),
                    "car": format_metric(row.get("car")),
                    "wer": format_metric(row.get("wer")),
                    "failed_count": row.get("failed_count"),
                    "error": row.get("error"),
                }
            )

        writer.writerow(
            {
                "sample_id": "__TOTAL__",
                "status": "evaluated_total",
                "target_fields": summary.get("expected_non_empty_fields"),
                "predicted_filled": summary.get("predicted_non_empty_fields"),
                "correct": summary.get("correct_fields"),
                "incorrect": summary.get("incorrect_shared_fields"),
                "missing": summary.get("missing_fields"),
                "unexpected": summary.get("unexpected_fields"),
                "precision": f"{float(summary.get('precision', 0.0)):.4f}",
                "recall": f"{float(summary.get('recall', 0.0)):.4f}",
                "f1": f"{float(summary.get('f1', 0.0)):.4f}",
                "cer": format_metric(summary.get("cer")),
                "car": format_metric(summary.get("car")),
                "wer": format_metric(summary.get("wer")),
            }
        )


def write_eval_failures_csv(path: Path, evaluations: List[Dict[str, Any]]) -> None:
    fieldnames = ["sample_id", "path", "status", "expected", "predicted", "match_reason", "similarity", "cer", "car", "wer"]
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for item in evaluations:
            sample_id = item.get("sample_id")
            for row in item.get("fields", []):
                status = row.get("status")
                if status == "correct":
                    continue
                writer.writerow(
                    {
                        "sample_id": sample_id,
                        "path": row.get("path"),
                        "status": status,
                        "expected": json.dumps(row.get("expected"), ensure_ascii=False)
                        if isinstance(row.get("expected"), (dict, list))
                        else row.get("expected"),
                        "predicted": json.dumps(row.get("predicted"), ensure_ascii=False)
                        if isinstance(row.get("predicted"), (dict, list))
                        else row.get("predicted"),
                        "match_reason": row.get("match_reason"),
                        "similarity": format_metric(row.get("similarity")),
                        "cer": format_metric(row.get("cer")),
                        "car": format_metric(row.get("car")),
                        "wer": format_metric(row.get("wer")),
                    }
                )


def pct(value: Any) -> str:
    try:
        return f"{float(value) * 100:.2f}%"
    except (TypeError, ValueError):
        return "n/a"


def load_candidate_latency(candidate_dir: Path, sample_id: str) -> Optional[float]:
    candidate_path = candidate_dir / f"{sample_id}.json"
    if not candidate_path.exists():
        return None
    try:
        payload = read_json(candidate_path)
    except Exception:
        return None
    meta = payload.get("_meta", {}) if isinstance(payload, dict) else {}
    value = meta.get("processing_time")
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def save_bar_chart(
    path: Path,
    labels: List[str],
    values: List[float],
    title: str,
    ylabel: str,
    color: str = "#2563eb",
    rotation: int = 0,
) -> None:
    if not labels or not values:
        return
    mpl_cache_dir = Path(os.environ.get("MPLCONFIGDIR", "C:/tmp/veritas_matplotlib_cache"))
    mpl_cache_dir.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("MPLCONFIGDIR", str(mpl_cache_dir))
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    path.parent.mkdir(parents=True, exist_ok=True)
    width = max(7.0, min(18.0, len(labels) * 0.45))
    fig, ax = plt.subplots(figsize=(width, 4.8))
    ax.bar(labels, values, color=color)
    ax.set_title(title)
    ax.set_ylabel(ylabel)
    ax.grid(axis="y", alpha=0.25)
    if rotation:
        ax.tick_params(axis="x", labelrotation=rotation)
        for label in ax.get_xticklabels():
            label.set_horizontalalignment("right")
    fig.tight_layout()
    fig.savefig(path, dpi=160)
    plt.close(fig)


def generate_eval_figures(report: Dict[str, Any], report_dir: Path, candidate_dir: Optional[Path] = None) -> List[str]:
    figures_dir = report_dir / "figures"
    notes: List[str] = []
    summary = report.get("summary", {})
    table = [row for row in report.get("table", []) if isinstance(row, dict)]
    evaluated_rows = [row for row in table if row.get("status") == "evaluated"]

    try:
        save_bar_chart(
            figures_dir / "overall_metrics.png",
            ["Precision", "Recall", "F1"],
            [
                float(summary.get("precision", 0.0)),
                float(summary.get("recall", 0.0)),
                float(summary.get("f1", 0.0)),
            ],
            "Overall Metrics",
            "Score",
            color="#0f766e",
        )
    except Exception as exc:
        notes.append(f"overall_metrics.png skipped: {exc}")

    sample_scores = [
        (str(row.get("sample_id")), float(row.get("f1", 0.0)))
        for row in evaluated_rows
        if row.get("sample_id") and row.get("f1") is not None
    ]
    if sample_scores:
        sample_scores.sort(key=lambda item: item[1])
        try:
            save_bar_chart(
                figures_dir / "sample_f1_sorted.png",
                [item[0] for item in sample_scores],
                [item[1] for item in sample_scores],
                "F1 By Sample",
                "F1",
                color="#7c3aed",
                rotation=70,
            )
        except Exception as exc:
            notes.append(f"sample_f1_sorted.png skipped: {exc}")
    else:
        notes.append("sample_f1_sorted.png skipped: no evaluated samples")

    per_field = [
        item for item in summary.get("per_field", []) if item.get("accuracy") is not None
    ]
    if per_field:
        per_field.sort(key=lambda item: (float(item.get("accuracy", 0.0)), str(item.get("path"))))
        worst_fields = per_field[:15]
        try:
            save_bar_chart(
                figures_dir / "field_accuracy_top.png",
                [str(item.get("path")) for item in worst_fields],
                [float(item.get("accuracy", 0.0)) for item in worst_fields],
                "Lowest Field Accuracy",
                "Accuracy",
                color="#dc2626",
                rotation=70,
            )
        except Exception as exc:
            notes.append(f"field_accuracy_top.png skipped: {exc}")
    else:
        notes.append("field_accuracy_top.png skipped: no per-field accuracy")

    breakdown = {
        "correct": int(summary.get("correct_fields", 0)),
        "incorrect": int(summary.get("incorrect_shared_fields", 0)),
        "missing": int(summary.get("missing_fields", 0)),
        "unexpected": int(summary.get("unexpected_fields", 0)),
    }
    try:
        save_bar_chart(
            figures_dir / "error_breakdown.png",
            list(breakdown.keys()),
            [float(value) for value in breakdown.values()],
            "Field Status Breakdown",
            "Count",
            color="#ea580c",
        )
    except Exception as exc:
        notes.append(f"error_breakdown.png skipped: {exc}")

    if candidate_dir:
        latency_rows = []
        for row in evaluated_rows:
            sample_id = row.get("sample_id")
            if not sample_id:
                continue
            latency = load_candidate_latency(candidate_dir, str(sample_id))
            if latency is not None:
                latency_rows.append((str(sample_id), latency))
        if latency_rows:
            latency_rows.sort(key=lambda item: item[1], reverse=True)
            try:
                save_bar_chart(
                    figures_dir / "latency_by_sample.png",
                    [item[0] for item in latency_rows],
                    [item[1] for item in latency_rows],
                    "Processing Time By Sample",
                    "Seconds",
                    color="#0891b2",
                    rotation=70,
                )
            except Exception as exc:
                notes.append(f"latency_by_sample.png skipped: {exc}")
        else:
            notes.append("latency_by_sample.png skipped: no candidate processing_time values")
    else:
        notes.append("latency_by_sample.png skipped: candidate_dir not provided")

    return notes


def markdown_table(headers: List[str], rows: List[List[Any]]) -> List[str]:
    out = ["| " + " | ".join(headers) + " |", "| " + " | ".join(["---"] * len(headers)) + " |"]
    for row in rows:
        out.append("| " + " | ".join(str(cell) for cell in row) + " |")
    return out


def write_markdown_report(
    report: Dict[str, Any],
    report_dir: Path,
    figure_notes: List[str],
    source_dir: Optional[Path] = None,
) -> Path:
    summary = report.get("summary", {})
    table = [row for row in report.get("table", []) if isinstance(row, dict)]
    status_counts = Counter(str(row.get("status")) for row in table)
    evaluated_rows = [row for row in table if row.get("status") == "evaluated"]
    error_rows = [row for row in table if row.get("status") == "extract_error"]
    missing_rows = [row for row in table if row.get("status") == "missing_prediction"]
    source_count = len(iter_source_files(source_dir)) if source_dir and source_dir.exists() else len(table)

    lines = [
        "# Redbook Hybrid Extraction Evaluation Report",
        "",
        "## Summary",
        "",
        f"- Source files: {source_count}",
        f"- Evaluated samples: {len(evaluated_rows)}",
        f"- Extract errors: {len(error_rows)}",
        f"- Missing predictions: {len(missing_rows)}",
        f"- Precision: {pct(summary.get('precision'))}",
        f"- Recall: {pct(summary.get('recall'))}",
        f"- F1: {pct(summary.get('f1'))}",
        f"- CER: {pct(summary.get('cer'))}",
        f"- CAR: {pct(summary.get('car'))}",
        f"- WER: {pct(summary.get('wer'))}",
        "",
        "F1 formula: `TP=correct`, `FP=incorrect+unexpected`, `FN=incorrect+missing`; fields where both GT and prediction are null are ignored.",
        "CER/CAR/WER are computed over target fields with non-empty ground truth after text normalization for whitespace/mojibake only.",
        "",
        "## Figures",
        "",
    ]
    for figure in [
        "overall_metrics.png",
        "sample_f1_sorted.png",
        "field_accuracy_top.png",
        "error_breakdown.png",
        "latency_by_sample.png",
    ]:
        figure_path = report_dir / "figures" / figure
        if figure_path.exists():
            lines.append(f"- ![{figure}](figures/{figure})")
    if figure_notes:
        lines.extend(["", "Figure notes:"])
        lines.extend(f"- {note}" for note in figure_notes)

    lines.extend(["", "## Status Breakdown", ""])
    lines.extend(markdown_table(["Status", "Count"], [[k, v] for k, v in sorted(status_counts.items())]))

    worst_samples = sorted(
        evaluated_rows,
        key=lambda row: (float(row.get("f1", 0.0)), str(row.get("sample_id"))),
    )[:10]
    lines.extend(["", "## Lowest F1 Samples", ""])
    lines.extend(
        markdown_table(
            ["Sample", "Source", "Precision", "Recall", "F1", "Failed"],
            [
                [
                    row.get("sample_id", ""),
                    row.get("source_file", ""),
                    format_metric(row.get("precision")),
                    format_metric(row.get("recall")),
                    format_metric(row.get("f1")),
                    row.get("failed_count", ""),
                ]
                for row in worst_samples
            ],
        )
    )

    per_field = [item for item in summary.get("per_field", []) if item.get("accuracy") is not None]
    per_field.sort(key=lambda item: (float(item.get("accuracy", 0.0)), str(item.get("path"))))
    lines.extend(["", "## Lowest Accuracy Fields", ""])
    lines.extend(
        markdown_table(
            ["Path", "Accuracy", "Correct", "Incorrect", "Missing", "Unexpected"],
            [
                [
                    item.get("path", ""),
                    format_metric(item.get("accuracy")),
                    item.get("correct", 0),
                    item.get("incorrect", 0),
                    item.get("missing", 0),
                    item.get("unexpected", 0),
                ]
                for item in per_field[:15]
            ],
        )
    )

    field_error_counts: Counter[str] = Counter()
    for sample in report.get("samples", []):
        for row in sample.get("fields", []):
            if row.get("status") in {"incorrect", "missing", "unexpected"}:
                field_error_counts[str(row.get("path"))] += 1
    lines.extend(["", "## Top Error Fields", ""])
    lines.extend(markdown_table(["Path", "Errors"], field_error_counts.most_common(15)))

    if error_rows:
        lines.extend(["", "## Extract Errors", ""])
        lines.extend(
            markdown_table(
                ["Sample", "Source", "Error"],
                [[row.get("sample_id", ""), row.get("source_file", ""), row.get("error", "")] for row in error_rows],
            )
        )

    report_path = report_dir / "eval_report.md"
    report_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return report_path


def generate_report(args: argparse.Namespace) -> None:
    report_dir = Path(args.report_dir)
    report_path = report_dir / "eval_summary.json"
    if not report_path.exists():
        raise FileNotFoundError(f"Missing eval summary: {report_path}")
    report = read_json(report_path)
    candidate_dir = Path(args.candidate_dir) if getattr(args, "candidate_dir", None) else None
    source_dir = Path(args.source_dir) if getattr(args, "source_dir", None) else None
    figure_notes = generate_eval_figures(report, report_dir, candidate_dir)
    markdown_path = write_markdown_report(report, report_dir, figure_notes, source_dir)
    print(f"Markdown report: {markdown_path}")
    print(f"Figures        : {report_dir / 'figures'}")


def batch_extract_and_evaluate(args: argparse.Namespace) -> None:
    extract_candidates(args)
    eval_args = argparse.Namespace(
        predicted_dir=args.candidate_dir,
        output_dir=args.output_dir,
        report_dir=args.report_dir,
        source_dir=args.source_dir,
    )
    evaluate_dataset(eval_args)
    if getattr(args, "with_report", False):
        generate_report(
            argparse.Namespace(
                report_dir=args.report_dir,
                candidate_dir=args.candidate_dir,
                source_dir=args.source_dir,
            )
        )


def normalize_area(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    text = value.replace("?", "2").replace("²", "2")
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*m", text, re.I)
    if not m:
        return None
    return f"{m.group(1).replace('.', ',')} m2"


def parse_date_from_text(text: str) -> Optional[str]:
    m = re.search(r"ng[aà]y\s*\.?\s*(\d{1,2})\s*\.?\s*th[aá]ng\s*\.?\s*(\d{1,2})\s*\.?\s*n[ăa]m\s*(\d{4})", text, re.I)
    if not m:
        m = re.search(r"ng[aà]y\s*\.?\s*(\d{1,2})\s*\.?\s*(?:/|&|Q|O|0)?\s*\.?\s*(\d{1,2})\s*\.?\s*n[ăa]m\s*(\d{4})", text, re.I)
    if not m:
        return None
    return f"{m.group(1).zfill(2)}/{m.group(2).zfill(2)}/{m.group(3)}"


def parse_redbook_text(text: str) -> Dict[str, Any]:
    page3_match = re.search(r"\[PAGE 3\]([\s\S]*?)(?=\[PAGE 4\]|$)", text)
    page4_match = re.search(r"\[PAGE 4\]([\s\S]*)", text)
    main_text = page3_match.group(1) if page3_match else text
    tail_text = page4_match.group(1) if page4_match else ""
    lines = [line.strip() for line in main_text.splitlines() if line.strip()]
    joined = "\n".join(lines)
    compact = re.sub(r"\s+", " ", joined)
    all_text = f"{main_text}\n{tail_text}"

    owner = {
        "ho_ten": None,
        "nam_sinh": None,
        "cmnd_so": None,
        "dia_chi_thuong_tru": None,
    }
    owners = []
    for line_index, line in enumerate(lines):
        id_match = re.search(r"(?:CCCD|CMND|CMTND)\s*[:\-]?\s*([0-9]{8,12})", line, re.I)
        if not id_match:
            continue
        name_part = line[: id_match.start()]
        name_part = re.sub(r"(?i)^(?:B[aà]|Ông|Ong|Và vợ|Vợ|Chồng|Hộ\s+(?:ông|bà))\s*[:\-]?", "", name_part)
        name_part = re.sub(r"[;,:\-]+$", "", name_part).strip()
        if not name_part and line_index > 0:
            name_part = lines[line_index - 1]
            name_part = re.sub(r"(?i)^(?:B[aà]|Ông|Ong|Và vợ|Vợ|Chồng|Hộ\s+(?:ông|bà))\s*[:\-]?", "", name_part)
            name_part = re.sub(r"[;,:\-]+$", "", name_part).strip()
        if name_part:
            owners.append(
                {
                    "ho_ten": re.sub(r"\s+", " ", name_part).strip(" ,;:").upper(),
                    "nam_sinh": None,
                    "cmnd_so": id_match.group(1),
                    "dia_chi_thuong_tru": None,
                }
            )

    owner_match = None if owners else re.search(
        r"(?:B[aà]|Ông|Ong|Hộ\s+(?:ông|bà))\s*[:\-]?\s*([^,\n]+?)(?:,\s*(?:CCCD|CMND|CMTND)\s*[:\-]?\s*([0-9]{8,12}))?(?=\n|,|$)",
        joined,
        re.I,
    )
    if owner_match:
        owner["ho_ten"] = re.sub(r"\s+", " ", owner_match.group(1)).strip().upper()
        if owner_match.group(2):
            owner["cmnd_so"] = owner_match.group(2)
    if not owner["cmnd_so"]:
        id_match = re.search(r"(?:CCCD|CMND|CMTND)\s*[:\-]?\s*([0-9]{8,12})", compact, re.I)
        if id_match:
            owner["cmnd_so"] = id_match.group(1)
    birth_match = re.search(r"(?:Năm sinh|Sinh năm)\s*[:\-]?\s*(\d{4})", compact, re.I)
    if birth_match:
        owner["nam_sinh"] = int(birth_match.group(1))

    owner_addr_match = re.search(
        r"Địa chỉ thường trú\s*[:\-]?\s*(.+?)(?=\n|2\.\s*Thông tin|Thông tin thửa đất|$)",
        joined,
        re.I | re.S,
    )
    if owner_addr_match:
        owner["dia_chi_thuong_tru"] = re.sub(r"\s+", " ", owner_addr_match.group(1)).strip(" .,:;")

    serial = None
    serial_matches = re.findall(r"\b([A-Z]{2})\s*([0-9]{6,8})\b", main_text)
    if serial_matches:
        serial = f"{serial_matches[-1][0]} {serial_matches[-1][1]}"

    entry = None
    entry_match = re.search(r"S[ốo]\s+v[aà]o\s+s[ổo].*?\b([A-Z]{1,3})\s*[-\.]?\s*([0-9]{2,8})", tail_text, re.I | re.S)
    if entry_match:
        entry = f"{entry_match.group(1).upper()} {entry_match.group(2)}"

    parcel_no = None
    parcel_match = re.search(r"Thửa đất số\s*[:\-]?\s*(\d+)", compact, re.I)
    if not parcel_match:
        parcel_match = re.search(r"Thửa đất số\s*[:\-]?\s*(\d+)", joined, re.I)
    if parcel_match:
        parcel_no = parcel_match.group(1)

    map_no = None
    map_match = re.search(r"tờ bản đồ số\s*[:\-]?\s*(\d+)", compact, re.I)
    if map_match:
        map_no = map_match.group(1)

    area = None
    area_match = re.search(r"Diện tích\s*[:;\-]?\s*([0-9][0-9.,\s]*m[2²?]?)", compact, re.I)
    if area_match:
        area = normalize_area(area_match.group(1))

    purpose = None
    purpose_match = re.search(r"(?:Loại đất|Loai đất|Mục đích sử dụng đất)\s*[:\-]?\s*(.+?)(?=\s+d\.\s*Thời hạn|\s+Thời hạn|\s+đ\.\s*H[ìiIlnh]|\n|$)", compact, re.I)
    if purpose_match:
        purpose = re.sub(r"\s+", " ", purpose_match.group(1)).strip(" .,:;")

    term = None
    term_match = re.search(r"Thời hạn(?:\s+sử\s+dụng\s+đất)?\s*[:\-]?\s*(.+?)(?=\s+đ\.\s*H[ìiIlnh]|\s+H[ìiIlnh]\s+thức|\s+Địa chỉ|\n|$)", compact, re.I)
    if term_match:
        term = re.sub(r"\s+", " ", term_match.group(1)).strip(" .,:;")
        term = re.sub(r"(?i)^sử\s+đất\s*:\s*", "", term).strip()

    use_form = None
    form_match = re.search(r"H[ìiIlnh]\s+thức\s+sử\s+d[ụu]ng\s*[:\-]?\s*(.+?)(?=\s+Địa chỉ|\s+e\.\s*Địa chỉ|\s+tin tài sản|\n|$)", compact, re.I)
    if form_match:
        use_form = re.sub(r"\s+", " ", form_match.group(1)).strip(" .,:;")

    land_addr = None
    addr_match = re.search(r"Địa chỉ\s*[:\-]?\s*(.+?)(?=\s+3\.\s*Thông tin|\s+Thông tin tài sản|\s+Tiên Yên|\n|$)", compact, re.I)
    if addr_match:
        land_addr = re.sub(r"\s+", " ", addr_match.group(1)).strip(" .,:;")

    authority = None
    auth_match = re.search(
        r"(CHI NHÁNH VĂN PHÒNG ĐĂNG KÝ ĐẤT ĐAI SỐ\s*\d+|ỦY BAN NHÂN DÂN[^\n]+|UBND[^\n]+|SỞ TÀI NGUYÊN VÀ MÔI TRƯỜNG[^\n]+)",
        joined,
        re.I,
    )
    if auth_match:
        authority = re.sub(r"\s+", " ", auth_match.group(1)).upper()

    details = []
    if purpose or area or term:
        details.append({"muc_dich": purpose, "dien_tich": area, "thoi_han": term})

    return {
        "thong_tin_gcn": {
            "so_phat_hanh": serial,
            "so_vao_so_cap": entry,
            "ngay_ky_cap": parse_date_from_text(compact),
            "co_quan_cap": authority,
        },
        "chu_so_huu": owners or [owner],
        "thua_dat": {
            "thua_dat_so": parcel_no,
            "to_ban_do_so": map_no,
            "dia_chi": land_addr,
            "dien_tich_phap_ly": area,
            "dien_tich_do_dac_moi": None,
            "hinh_thuc_su_dung": use_form,
            "chi_tiet_su_dung": details,
            "nguon_goc": None,
        },
        "nha_o": {
            "loai_nha": "-/-" if "-/-" in compact else None,
            "dia_chi": None,
            "dien_tich_xay_dung_cu": None,
            "dien_tich_san_cu": None,
            "dien_tich_xay_dung_moi": None,
            "dien_tich_san_moi": None,
            "cap_hang": None,
            "hinh_thuc_so_huu": None,
        },
        "bang_toa_do_goc_ranh": {
            "he_toa_do": "VN-2000",
            "diem_chi_tiet": [],
        },
        "lich_su_bien_dong": [],
        "mortgage_status": None,
    }


def ocr_fill_ground_truth(args: argparse.Namespace) -> None:
    try:
        import easyocr
        import fitz
        import numpy as np
    except ImportError as exc:
        raise RuntimeError("easyocr and fitz are required for OCR fill") from exc

    source_dir = Path(args.source_dir)
    output_dir = Path(args.output_dir)
    text_dir = output_dir / "ocr_text"
    text_dir.mkdir(parents=True, exist_ok=True)
    index = read_json(output_dir / "index.json")
    reader = easyocr.Reader(["vi", "en"], gpu=args.gpu, verbose=False)

    page_indexes = [max(0, page - 1) for page in args.pages]
    filled = 0
    for entry in index.get("samples", []):
        sample_id = entry["sample_id"]
        source_path = source_dir / entry["source_file"]
        label_path = output_dir / entry["ground_truth_file"]
        if not source_path.exists():
            print(f"[missing] {source_path}")
            continue

        print(f"[ocr-fill] {sample_id}: pages {','.join(str(p + 1) for p in page_indexes)}")
        doc = fitz.open(source_path)
        texts: List[str] = []
        for page_index in page_indexes:
            if page_index >= doc.page_count:
                continue
            pix = doc[page_index].get_pixmap(dpi=args.dpi)
            channels = pix.n
            image = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.h, pix.w, channels)
            if channels == 4:
                image = image[:, :, :3]
            page_text = reader.readtext(image, detail=0, paragraph=False)
            texts.append(f"[PAGE {page_index + 1}]\n" + "\n".join(page_text))
        doc.close()

        ocr_text = "\n\n".join(texts)
        (text_dir / f"{sample_id}.txt").write_text(ocr_text, encoding="utf-8")
        parsed = parse_redbook_text(ocr_text)
        if not parsed["thong_tin_gcn"].get("so_vao_so_cap"):
            id_match = re.search(r"CN[_\- ]*(\d+)", sample_id, re.I)
            if id_match:
                parsed["thong_tin_gcn"]["so_vao_so_cap"] = f"CN {id_match.group(1)}"

        label = read_json(label_path)
        label["ground_truth"] = deep_merge(canonicalize_payload(label, blank=True), parsed)
        label["label_status"] = "ai_filled_draft"
        label["label_source"] = f"easyocr_pages_{'_'.join(str(p + 1) for p in page_indexes)}"
        label["_review"]["required"] = True
        label["_review"]["notes"] = (
            "Auto-filled from PDF OCR. Review against the source PDF before using as final ground truth."
        )
        write_json(label_path, label)
        entry["label_status"] = "ai_filled_draft"
        filled += 1

    write_json(output_dir / "index.json", index)
    print(f"OCR-filled {filled} label files")


def content_type_for(path: Path) -> str:
    ext = path.suffix.lower()
    if ext == ".pdf":
        return "application/pdf"
    if ext in {".jpg", ".jpeg"}:
        return "image/jpeg"
    if ext == ".png":
        return "image/png"
    return "application/octet-stream"


def build_prediction_candidate(
    sample_id: str,
    source_file: Path,
    api_payload: Dict[str, Any],
    raw_output_path: Path,
    candidate_dir: Path,
    engine: str,
) -> Dict[str, Any]:
    raw_rel_path = raw_output_path
    try:
        raw_rel_path = raw_output_path.relative_to(candidate_dir)
    except ValueError:
        try:
            raw_rel_path = raw_output_path.relative_to(candidate_dir.parent)
        except ValueError:
            pass

    return {
        "sample_id": sample_id,
        "source_file": source_file.name,
        "document_type": api_payload.get("document_type", "CADASTRAL"),
        "prediction_source": "hybrid_api" if engine == "hybrid" else "api",
        "engine": engine,
        "extracted_data": canonicalize_payload(api_payload, blank=False),
        "_meta": {
            "status": api_payload.get("status", "success"),
            "api_status": api_payload.get("status"),
            "vector_point_ids": api_payload.get("vector_point_ids")
            or api_payload.get("vectorPointIds")
            or api_payload.get("vector_point_id")
            or [],
            "processing_time": api_payload.get("processing_time"),
            "latency_breakdown_ms": api_payload.get("latency_breakdown_ms", {}),
            "raw_response_file": raw_rel_path.as_posix(),
        },
    }


def extract_candidates(args: argparse.Namespace) -> None:
    try:
        import requests
    except ImportError as exc:
        raise RuntimeError("requests is required for API extraction") from exc

    source_dir = Path(args.source_dir)
    candidate_dir = Path(args.candidate_dir)
    raw_candidate_dir = Path(getattr(args, "raw_candidate_dir", DEFAULT_RAW_CANDIDATE_DIR))
    source_files = iter_source_files(source_dir)
    if not source_files:
        raise FileNotFoundError(f"No source documents found in {source_dir}")
    if getattr(args, "limit", None):
        source_files = source_files[: int(args.limit)]

    candidate_dir.mkdir(parents=True, exist_ok=True)
    raw_candidate_dir.mkdir(parents=True, exist_ok=True)
    extracted = 0
    for source_file in source_files:
        sample_id = slugify_sample_id(source_file)
        output_path = candidate_dir / f"{sample_id}.json"
        raw_output_path = raw_candidate_dir / f"{sample_id}.raw.json"
        if output_path.exists() and not args.force:
            print(f"[skip] {sample_id}: candidate already exists")
            continue

        print(f"[extract] {sample_id}: {source_file.name}")
        error_path = candidate_dir / f"{sample_id}.error.txt"
        try:
            with source_file.open("rb") as f:
                response = requests.post(
                    args.api_url,
                    files={"file": (source_file.name, f, content_type_for(source_file))},
                    data={
                        "engine": args.engine,
                        "refine": str(args.refine).lower(),
                        "preprocess": str(args.preprocess).lower(),
                    },
                    timeout=args.timeout,
                )
        except requests.exceptions.RequestException as exc:
            error_path.write_text(f"AI service unreachable or request failed: {exc}", encoding="utf-8")
            print(f"[error] {sample_id}: AI service unreachable or request failed, saved {error_path}")
            continue

        if response.status_code >= 400:
            error_path.write_text(response.text, encoding="utf-8")
            print(f"[error] {sample_id}: HTTP {response.status_code}, saved {error_path}")
            continue

        api_payload = response.json()
        write_json(raw_output_path, api_payload)
        write_json(
            output_path,
            build_prediction_candidate(
                sample_id=sample_id,
                source_file=source_file,
                api_payload=api_payload,
                raw_output_path=raw_output_path,
                candidate_dir=candidate_dir,
                engine=args.engine,
            ),
        )
        if error_path.exists():
            error_path.unlink()
        extracted += 1
        print(f"[ok] {sample_id}: saved {output_path} and {raw_output_path}")

    print(f"Extracted {extracted} candidate JSON files into {candidate_dir}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Prepare and evaluate redbook ground-truth JSON labels.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    init_parser = subparsers.add_parser("init", help="Create schema, index, and draft ground-truth JSON files.")
    init_parser.add_argument("--source-dir", default=str(DEFAULT_SOURCE_DIR))
    init_parser.add_argument("--output-dir", default=str(DEFAULT_OUTPUT_DIR))
    init_parser.add_argument("--seed-json", default=str(DEFAULT_SEED_JSON))
    init_parser.add_argument("--seed-sample-id", default=None, help="Optional sample_id to fill with seed JSON values.")
    init_parser.add_argument("--force", action="store_true", help="Overwrite existing label files.")
    init_parser.set_defaults(func=init_ground_truth)

    merge_parser = subparsers.add_parser("merge", help="Merge candidate extraction JSON values into label files.")
    merge_parser.add_argument("candidate_dir", help="Directory containing candidate JSON files named by sample_id.")
    merge_parser.add_argument("--output-dir", default=str(DEFAULT_OUTPUT_DIR))
    merge_parser.set_defaults(func=merge_candidates)

    extract_parser = subparsers.add_parser("extract", help="Call the local API and save candidate JSON files.")
    extract_parser.add_argument("--source-dir", default=str(DEFAULT_SOURCE_DIR))
    extract_parser.add_argument("--candidate-dir", default=str(DEFAULT_CANDIDATE_DIR))
    extract_parser.add_argument("--raw-candidate-dir", default=str(DEFAULT_RAW_CANDIDATE_DIR))
    extract_parser.add_argument("--api-url", default="http://localhost:8000/api/v1/document/extract/json")
    extract_parser.add_argument("--engine", default="hybrid")
    extract_parser.add_argument("--refine", action="store_true")
    extract_parser.add_argument("--no-preprocess", dest="preprocess", action="store_false")
    extract_parser.add_argument("--timeout", type=int, default=900)
    extract_parser.add_argument("--limit", type=int, default=None, help="Extract only the first N source files.")
    extract_parser.add_argument("--force", action="store_true", help="Overwrite existing candidate JSON files.")
    extract_parser.set_defaults(func=extract_candidates, preprocess=True)

    ocr_fill_parser = subparsers.add_parser("ocr-fill", help="Render PDF pages, OCR them, and fill draft labels.")
    ocr_fill_parser.add_argument("--source-dir", default=str(DEFAULT_SOURCE_DIR))
    ocr_fill_parser.add_argument("--output-dir", default=str(DEFAULT_OUTPUT_DIR))
    ocr_fill_parser.add_argument("--pages", nargs="+", type=int, default=[3, 4])
    ocr_fill_parser.add_argument("--dpi", type=int, default=120)
    ocr_fill_parser.add_argument("--gpu", action="store_true")
    ocr_fill_parser.set_defaults(func=ocr_fill_ground_truth)

    eval_parser = subparsers.add_parser("eval", help="Evaluate predicted JSON files against ground truth labels.")
    eval_parser.add_argument("predicted_dir", help="Directory containing predicted JSON files named by sample_id.")
    eval_parser.add_argument("--output-dir", default=str(DEFAULT_OUTPUT_DIR))
    eval_parser.add_argument("--source-dir", default=str(DEFAULT_SOURCE_DIR))
    eval_parser.add_argument("--report-dir", default=str(DEFAULT_OUTPUT_DIR / "eval_reports"))
    eval_parser.add_argument("--with-report", action="store_true", help="Generate Markdown report and figures after eval.")
    eval_parser.set_defaults(func=evaluate_dataset)

    report_parser = subparsers.add_parser("report", help="Generate Markdown report and figures from eval_summary.json.")
    report_parser.add_argument("--report-dir", default=str(DEFAULT_OUTPUT_DIR / "eval_reports"))
    report_parser.add_argument("--candidate-dir", default=str(DEFAULT_CANDIDATE_DIR))
    report_parser.add_argument("--source-dir", default=str(DEFAULT_SOURCE_DIR))
    report_parser.set_defaults(func=generate_report)

    batch_parser = subparsers.add_parser("batch-eval", help="Extract source documents and evaluate against ground truth.")
    batch_parser.add_argument("--source-dir", default=str(DEFAULT_SOURCE_DIR))
    batch_parser.add_argument("--output-dir", default=str(DEFAULT_OUTPUT_DIR))
    batch_parser.add_argument("--candidate-dir", default=str(DEFAULT_CANDIDATE_DIR))
    batch_parser.add_argument("--raw-candidate-dir", default=str(DEFAULT_RAW_CANDIDATE_DIR))
    batch_parser.add_argument("--report-dir", default=str(DEFAULT_OUTPUT_DIR / "eval_reports"))
    batch_parser.add_argument("--api-url", default="http://localhost:8000/api/v1/document/extract/json")
    batch_parser.add_argument("--engine", default="hybrid")
    batch_parser.add_argument("--refine", action="store_true")
    batch_parser.add_argument("--no-preprocess", dest="preprocess", action="store_false")
    batch_parser.add_argument("--timeout", type=int, default=900)
    batch_parser.add_argument("--limit", type=int, default=None, help="Extract only the first N source files.")
    batch_parser.add_argument("--force", action="store_true", help="Re-extract even when candidate JSON already exists.")
    batch_parser.add_argument("--with-report", action="store_true", help="Generate Markdown report and figures after eval.")
    batch_parser.set_defaults(func=batch_extract_and_evaluate, preprocess=True)

    return parser


def main() -> None:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    parser = build_parser()
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
