#!/usr/bin/env python3
"""Stitch cached shot PNG sequences + mixed audio into final MP4 and run pre_final_mux.py."""
from __future__ import annotations
import argparse
import json
import subprocess
import sys
from pathlib import Path

PLUGIN_ROOT = Path(__file__).resolve().parent.parent


def run(cmd: list[str]) -> None:
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"Command failed: {' '.join(cmd)}\n{proc.stderr}")


def find_latest_shot_dir(renders_dir: Path, shot_id: str) -> Path:
    candidates = sorted(
        [d for d in renders_dir.glob(f"{shot_id}_*") if (d / "done.json").exists()],
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    if not candidates:
        raise FileNotFoundError(f"No completed render cache found for shot '{shot_id}' in {renders_dir}")
    return candidates[0]


def verify_shot_frames(shot_dir: Path, start_frame: int, end_frame: int) -> int:
    expected = max(end_frame - start_frame + 1, 1)
    first_frame = shot_dir / f"frame_{start_frame:04d}.png"
    last_frame = shot_dir / f"frame_{end_frame:04d}.png"
    if not first_frame.exists() or not last_frame.exists():
        raise FileNotFoundError(
            f"Expected frame range {first_frame.name}..{last_frame.name} missing in {shot_dir}"
        )
    return expected


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--episode-dir", required=True, type=Path)
    parser.add_argument("--audio", required=True, type=Path, help="Final earshot-verified stereo mix (wav/mp3)")
    parser.add_argument("--out", required=True, type=Path, help="Output MP4 path")
    parser.add_argument("--skip-gate", action="store_true", help="Skip pre_final_mux gate (for draft previews only)")
    args = parser.parse_args()

    timeline = json.loads((args.episode_dir / "timeline.json").read_text(encoding="utf-8"))
    fps = int(timeline["format"]["fps"])
    renders_dir = args.episode_dir / "renders"
    tmp_dir = args.episode_dir / "renders" / "_stitch_tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    concat_entries = []
    for shot in timeline["shots"]:
        shot_dir = find_latest_shot_dir(renders_dir, shot["shot_id"])
        frame_count = verify_shot_frames(shot_dir, int(shot["start_frame"]), int(shot["end_frame"]))
        clip_path = tmp_dir / f"{shot['shot_id']}.mp4"
        run([
            "ffmpeg", "-y",
            "-framerate", str(fps),
            "-start_number", str(shot["start_frame"]),
            "-i", str(shot_dir / "frame_%04d.png"),
            "-frames:v", str(frame_count),
            "-c:v", "libx264", "-crf", "17", "-pix_fmt", "yuv420p",
            str(clip_path),
        ])
        concat_entries.append(f"file '{clip_path.resolve()}'")

    concat_file = tmp_dir / "concat.txt"
    concat_file.write_text("\n".join(concat_entries) + "\n", encoding="utf-8")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    run([
        "ffmpeg", "-y",
        "-f", "concat", "-safe", "0", "-i", str(concat_file),
        "-i", str(args.audio),
        "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
        str(args.out),
    ])

    if not args.skip_gate:
        gate = subprocess.run(
            [
                sys.executable,
                str(PLUGIN_ROOT / "hooks" / "pre_final_mux.py"),
                "--episode-dir", str(args.episode_dir),
                "--video", str(args.out),
            ],
            capture_output=True,
            text=True,
        )
        print(gate.stdout)
        sys.exit(gate.returncode)

    print(json.dumps({"ok": True, "output": str(args.out), "shots_stitched": len(concat_entries)}))


if __name__ == "__main__":
    main()
