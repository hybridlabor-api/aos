#!/usr/bin/env python3
"""ECC Pre-Export Hook: Blocks delivery unless audio QA, sourcing, and ffprobe specs pass."""
from __future__ import annotations
import argparse
import json
import subprocess
import sys
from pathlib import Path
from typing import Callable


def ffprobe_video(video_path: Path) -> dict:
    cmd = [
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate:format=duration",
        "-of", "json", str(video_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"ffprobe failed: {proc.stderr}")
    data = json.loads(proc.stdout)
    stream = data["streams"][0]
    num, den = map(int, stream["r_frame_rate"].split("/"))
    audio = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=duration",
         "-of", "default=nw=1:nk=1", str(video_path)],
        capture_output=True, text=True,
    )
    try:
        audio_sec = round(float(audio.stdout.strip()), 2)
    except ValueError:
        audio_sec = None
    return {
        "audio_duration_sec": audio_sec,
        "width": int(stream["width"]),
        "height": int(stream["height"]),
        "fps": round(num / den, 2),
        "duration_sec": round(float(data["format"]["duration"]), 2),
    }


def validate_episode(
    episode_dir: Path,
    video_path: Path,
    probe_fn: Callable[[Path], dict] = ffprobe_video,
) -> list[str]:
    errors: list[str] = []
    timeline_path = episode_dir / "timeline.json"
    earshot_path = episode_dir / "audio" / "earshot_report.json"
    sources_md = episode_dir / "sources.md"
    reference_md = episode_dir / "REFERENCE.md"

    for req in (timeline_path, sources_md, reference_md, earshot_path):
        if not req.exists():
            errors.append(f"Missing required artifact: {req}")

    if errors:
        return errors

    timeline = json.loads(timeline_path.read_text(encoding="utf-8"))
    earshot = json.loads(earshot_path.read_text(encoding="utf-8"))

    if not earshot.get("passed", False):
        errors.append(f"Audio mix rejected by earshot: {earshot.get('issues', 'unknown error')}")

    valid_source_ids = {
        s["id"] for s in timeline.get("sources", []) if s.get("url", "").startswith("http")
    }
    for shot in timeline.get("shots", []):
        for sid in shot.get("source_ids", []):
            if sid not in valid_source_ids:
                errors.append(f"Shot {shot['shot_id']} references unsourced claim id '{sid}'.")

    if not video_path.exists():
        errors.append(f"Video file missing: {video_path}")
        return errors

    spec = probe_fn(video_path)
    fmt = timeline["format"]
    if spec["width"] != fmt["width"] or spec["height"] != fmt["height"]:
        errors.append(f"Video size {spec['width']}x{spec['height']} != {fmt['width']}x{fmt['height']}.")
    if abs(spec["fps"] - fmt["fps"]) > 0.05:
        errors.append(f"Video FPS {spec['fps']} != {fmt['fps']}.")
    # Audio cut off or padded: the old stitch used -shortest and silently dropped the last sentences.
    audio_sec = spec.get("audio_duration_sec")
    if audio_sec is not None and abs(audio_sec - spec["duration_sec"]) > 0.5:
        errors.append(f"Audio {audio_sec}s and video {spec['duration_sec']}s differ by more than 0.5s.")
    if timeline["mode"] == "2d5-cartoon" and not (55.0 <= spec["duration_sec"] <= 70.0):
        errors.append(f"2.5D short duration {spec['duration_sec']}s outside 55-70s range.")

    return errors


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--episode-dir", required=True, type=Path)
    parser.add_argument("--video", required=True, type=Path)
    args = parser.parse_args()

    errors = validate_episode(args.episode_dir, args.video)
    print(json.dumps({"ok": len(errors) == 0, "errors": errors}, indent=2))
    sys.exit(0 if not errors else 2)


if __name__ == "__main__":
    main()
