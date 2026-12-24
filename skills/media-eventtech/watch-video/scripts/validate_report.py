#!/usr/bin/env python3
"""Validate timestamped video-analysis evidence against a frame manifest."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any


SOURCE_TYPES = {"observed", "spoken", "inferred"}
SUPPORT_STATES = {"supported", "conflicted", "not_found"}
CONFIDENCE_STATES = {"high", "medium", "low"}
REQUIRED_ITEM_FIELDS = {
    "start",
    "end",
    "claim",
    "source_type",
    "visual_evidence",
    "transcript_evidence",
    "support_status",
    "confidence",
    "uncertainty_reason",
}


def load_json(path: Path) -> dict[str, Any]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        sys.exit(f"invalid JSON in {path}: {exc}")
    if not isinstance(payload, dict):
        sys.exit(f"expected a JSON object in {path}")
    return payload


def validate(report_path: Path, manifest_paths: list[Path]) -> list[str]:
    report = load_json(report_path)
    manifests = [(path, load_json(path)) for path in manifest_paths]
    errors: list[str] = []
    durations = [float(manifest.get("duration") or 0) for _, manifest in manifests]
    duration = max(durations, default=0.0)
    if report.get("schema_version") != 1:
        errors.append("report.schema_version must equal 1")
    timeline = report.get("timeline")
    if not isinstance(timeline, list):
        return [*errors, "report.timeline must be an array"]

    known_absolute: set[Path] = set()
    for manifest_path, manifest in manifests:
        for collection in (manifest.get("frames", []), manifest.get("sheets", [])):
            for record in collection:
                if not isinstance(record, dict) or not record.get("path"):
                    continue
                relative = str(record["path"])
                known_absolute.add((manifest_path.parent / relative).resolve())
    previous_start = -1.0

    for index, item in enumerate(timeline):
        prefix = f"timeline[{index}]"
        if not isinstance(item, dict):
            errors.append(f"{prefix} must be an object")
            continue
        missing = sorted(REQUIRED_ITEM_FIELDS - set(item))
        if missing:
            errors.append(f"{prefix} missing fields: {', '.join(missing)}")
            continue
        try:
            start = float(item["start"])
            end = float(item["end"])
        except (TypeError, ValueError):
            errors.append(f"{prefix} start and end must be numbers")
            continue
        if start < 0 or end < start or (duration > 0 and end > duration + 0.05):
            errors.append(f"{prefix} has invalid bounds {start}–{end} for duration {duration}")
        if start < previous_start:
            errors.append(f"{prefix} is out of chronological order")
        previous_start = start

        source_type = item.get("source_type")
        support_status = item.get("support_status")
        confidence = item.get("confidence")
        if source_type not in SOURCE_TYPES:
            errors.append(f"{prefix}.source_type must be one of {sorted(SOURCE_TYPES)}")
        if support_status not in SUPPORT_STATES:
            errors.append(f"{prefix}.support_status must be one of {sorted(SUPPORT_STATES)}")
        if confidence not in CONFIDENCE_STATES:
            errors.append(f"{prefix}.confidence must be one of {sorted(CONFIDENCE_STATES)}")

        visual = item.get("visual_evidence")
        spoken = item.get("transcript_evidence")
        if not isinstance(visual, list) or not isinstance(spoken, list):
            errors.append(f"{prefix} evidence fields must be arrays")
            continue
        if source_type == "observed" and support_status != "not_found" and not visual:
            errors.append(f"{prefix} observed claim needs visual_evidence")
        if source_type == "spoken" and support_status != "not_found" and not spoken:
            errors.append(f"{prefix} spoken claim needs transcript_evidence")
        if source_type == "inferred" and support_status != "not_found" and not (visual or spoken):
            errors.append(f"{prefix} inferred claim needs evidence")
        if confidence == "low" and not str(item.get("uncertainty_reason", "")).strip():
            errors.append(f"{prefix} low-confidence claim needs uncertainty_reason")

        for evidence_path in visual:
            if not isinstance(evidence_path, str):
                errors.append(f"{prefix}.visual_evidence contains a non-string value")
                continue
            candidate = Path(evidence_path)
            resolved = candidate.resolve() if candidate.is_absolute() else (report_path.parent / candidate).resolve()
            if resolved not in known_absolute:
                errors.append(f"{prefix} references missing visual evidence: {evidence_path}")
    return errors


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate a watch-video report against a frame manifest")
    parser.add_argument("report", type=Path)
    parser.add_argument(
        "--manifest",
        type=Path,
        action="append",
        required=True,
        help="Frame manifest used by the report. Repeat for dense-window manifests.",
    )
    args = parser.parse_args()

    report_path = args.report.expanduser().resolve()
    manifest_paths = [path.expanduser().resolve() for path in args.manifest]
    if not report_path.is_file():
        sys.exit(f"report not found: {report_path}")
    missing_manifests = [path for path in manifest_paths if not path.is_file()]
    if missing_manifests:
        sys.exit(f"manifest not found: {missing_manifests[0]}")
    errors = validate(report_path, manifest_paths)
    if errors:
        print("validation failed:")
        for error in errors:
            print(f"- {error}")
        raise SystemExit(1)
    print("report valid")


if __name__ == "__main__":
    main()
