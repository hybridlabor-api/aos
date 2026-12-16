#!/usr/bin/env python3
"""Parse a STYLE.md film preset (e.g., lemo-opuscar) into Blender & HyperFrames tokens."""
from __future__ import annotations
import argparse
import hashlib
import json
import re
from pathlib import Path


def extract_hex_colors(text: str) -> list[str]:
    return list(dict.fromkeys(re.findall(r"#[0-9A-Fa-f]{6}", text)))


def parse_style_md(path: Path) -> dict:
    raw = path.read_text(encoding="utf-8")
    colors = extract_hex_colors(raw)
    lens_match = re.search(r"(\d{2,3})\s*mm", raw, re.IGNORECASE)
    fstop_match = re.search(r"f/?(\d(?:\.\d)?)", raw, re.IGNORECASE)

    return {
        "source_style": str(path),
        "style_hash": hashlib.sha256(raw.encode("utf-8")).hexdigest()[:10],
        "palette_hex": colors[:6] or ["#1A1A1D", "#F4E8C1", "#D96B27", "#2E4057"],
        "blender": {
            "lens_mm": int(lens_match.group(1)) if lens_match else 50,
            "fstop": float(fstop_match.group(1)) if fstop_match else 2.8,
            "view_transform": "AgX",
        },
        "captions_css": {
            "primary_color": colors[1] if len(colors) > 1 else "#FFFFFF",
            "accent_color": colors[2] if len(colors) > 2 else "#FFD166",
            "outline_color": "#0A0A0A",
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--style-md", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()

    tokens = parse_style_md(args.style_md)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(tokens, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"ok": True, "style_hash": tokens["style_hash"]}))


if __name__ == "__main__":
    main()
