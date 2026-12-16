#!/usr/bin/env python3
"""ECC Post-Hook: Validates Blender scene audit JSON against geometric and render gates."""
from __future__ import annotations
import argparse
import json
import sys
from pathlib import Path


def validate_audit(report: dict, mode: str) -> list[str]:
    errors: list[str] = []

    res = report.get("render", {})
    if mode in {"2d5-cartoon", "3d-scene-studio"}:
        if res.get("width") != 1080 or res.get("height") != 1920:
            errors.append(
                f"Invalid render resolution {res.get('width')}x{res.get('height')}; expected 1080x1920."
            )
        if res.get("fps") != 30:
            errors.append(f"Invalid FPS {res.get('fps')}; expected 30.")

    for item in report.get("floating_objects", []):
        errors.append(f"Floating object detected: {item['name']} (min_z={item['min_z']:.4f}m).")

    for pair in report.get("unexpected_overlaps", []):
        errors.append(f"Unexpected mesh overlap: {pair['a']} <-> {pair['b']}.")

    for rig in report.get("rig_audits", []):
        if rig.get("max_weights_per_vertex", 0) > 4:
            errors.append(
                f"Rig {rig['name']} exceeds 4 weights/vertex (found {rig['max_weights_per_vertex']})."
            )
        if rig.get("cloth_weights_on_limbs", 0) > 0:
            errors.append(f"Rig {rig['name']} leaks cloth weights onto arms/legs.")

    return errors


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--audit-json", required=True, type=Path)
    parser.add_argument("--mode", default="2d5-cartoon")
    args = parser.parse_args()

    if not args.audit_json.exists():
        print(json.dumps({"ok": False, "errors": [f"Missing audit report: {args.audit_json}"]}))
        sys.exit(2)

    report = json.loads(args.audit_json.read_text(encoding="utf-8"))
    errors = validate_audit(report, args.mode)
    print(json.dumps({"ok": len(errors) == 0, "errors": errors, "metrics": report.get("metrics", {})}, indent=2))
    sys.exit(0 if not errors else 2)


if __name__ == "__main__":
    main()
