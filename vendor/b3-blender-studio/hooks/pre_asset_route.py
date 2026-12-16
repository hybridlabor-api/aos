#!/usr/bin/env python3
"""ECC Pre-Hook: Deterministic 3D asset router with EU/UK/KR Hunyuan3D-2 license guard."""
from __future__ import annotations
import argparse
import json
import os
import sys

EXCLUDED_HUNYUAN_REGIONS = {"EU", "DE", "FR", "UK", "GB", "KR"}


def route_asset(category: str, prefer_local: bool, region: str) -> dict:
    region_upper = region.upper()

    if category in {"prop_hard_surface", "building", "vehicle", "stage_structure", "furniture"}:
        return {
            "approved": True,
            "route": "python_cad",
            "tools": ["bpy", "build123d", "building_tools", "geometry-script"],
            "reason": "Exact real-world dimensions, clean topology, low triangle count.",
        }

    if category in {"character_organic", "creature", "sculpt_prop"}:
        if prefer_local and region_upper not in EXCLUDED_HUNYUAN_REGIONS:
            return {
                "approved": True,
                "route": "hunyuan3d_local",
                "tools": ["Hunyuan3D-2"],
                "constraints": {"max_faces": 40000, "vram_gb": "8-16"},
                "reason": "Local GPU generation permitted in region.",
            }

        has_tripo_key = bool(os.environ.get("TRIPO_API_KEY"))
        blocked_note = (
            f"Hunyuan3D-2 blocked for region={region_upper} (license excludes EU/UK/South Korea)."
            if prefer_local and region_upper in EXCLUDED_HUNYUAN_REGIONS
            else "Organic asset routed to Tripo Multiview."
        )
        return {
            "approved": has_tripo_key,
            "route": "tripo_multiview",
            "tools": ["rembg", "Tripo-Python-SDK", "AutoRemesher", "PyMeshLab"],
            "params": {"texture_quality": "extreme", "geometry": "detailed"},
            "reason": blocked_note if has_tripo_key else f"{blocked_note} Missing TRIPO_API_KEY env var.",
        }

    if category == "character_2d_cutout":
        return {
            "approved": True,
            "route": "svg_cutout_planes",
            "tools": ["ClaudeAnimationBase", "svg_cutout_rig.py"],
            "reason": "Flat 2D SVG parts on layered planes with thick dark outline and contact shadow.",
        }

    return {"approved": False, "reason": f"Unknown asset category: {category}"}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--category", required=True)
    parser.add_argument("--prefer-local", action="store_true")
    parser.add_argument("--region", default=os.environ.get("B3_REGION", "EU"))
    args = parser.parse_args()

    decision = route_asset(args.category, args.prefer_local, args.region)
    print(json.dumps(decision, indent=2))
    sys.exit(0 if decision["approved"] else 2)


if __name__ == "__main__":
    main()
