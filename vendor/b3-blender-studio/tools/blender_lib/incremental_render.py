"""Incremental SHA256 shot cache renderer and BLOCK/LIGHT/DRESS look-sheet exporter."""
from __future__ import annotations
import hashlib
import json
from pathlib import Path
import bpy


def shot_content_hash(shot_spec: dict, script_path: Path, style_hash: str) -> str:
    payload = {
        "shot": shot_spec,
        "script_text": script_path.read_text(encoding="utf-8") if script_path.exists() else "",
        "style_hash": style_hash,
    }
    raw = json.dumps(payload, sort_keys=True).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:12]


def render_shot_if_dirty(shot_spec: dict, script_path: Path, style_hash: str, out_dir: Path) -> dict:
    h = shot_content_hash(shot_spec, script_path, style_hash)
    shot_dir = out_dir / f"{shot_spec['shot_id']}_{h}"
    manifest = shot_dir / "done.json"

    if manifest.exists():
        return {"shot_id": shot_spec["shot_id"], "cached": True, "dir": str(shot_dir), "hash": h}

    shot_dir.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    old = (scene.frame_start, scene.frame_end, scene.render.filepath)
    scene.frame_start = shot_spec["start_frame"]
    scene.frame_end = shot_spec["end_frame"]
    scene.render.filepath = str(shot_dir / "frame_")
    try:
        bpy.ops.render.render(animation=True)
    finally:
        # Restore so a later audit sees the scene range, not the last shot's.
        scene.frame_start, scene.frame_end, scene.render.filepath = old

    meta = {
        "shot_id": shot_spec["shot_id"],
        "cached": False,
        "hash": h,
        "dir": str(shot_dir),
        "frames": [shot_spec["start_frame"], shot_spec["end_frame"]],
    }
    manifest.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    return meta


def render_look_sheet_still(set_id: str, pass_name: str, out_dir: Path, frame: int = 1) -> str:
    out_dir.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.frame_set(frame)
    out_file = out_dir / f"look_{set_id}_{pass_name.lower()}.png"
    scene.render.filepath = str(out_file)
    bpy.ops.render.render(write_still=True)
    return str(out_file)
