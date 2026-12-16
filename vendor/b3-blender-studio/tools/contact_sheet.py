#!/usr/bin/env python3
"""Generate 1-fps contact sheets and targeted frame-jump previews via FFmpeg."""
from __future__ import annotations
import argparse
import json
import subprocess
import sys
from pathlib import Path


def run(cmd: list[str]) -> None:
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg failed: {' '.join(cmd)}\n{proc.stderr}")


def make_contact_sheet(video: Path, out_image: Path, fps: float, cols: int, rows: int, tile_w: int) -> None:
    vf = f"fps={fps},scale={tile_w}:-1,tile={cols}x{rows}"
    run(["ffmpeg", "-y", "-i", str(video), "-vf", vf, "-frames:v", "1", str(out_image)])


def extract_frames_and_preview(
    video: Path,
    out_dir: Path,
    frames: list[int],
    preview_range: tuple[int, int] | None,
    src_fps: int,
) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    exported = {"stills": [], "preview": None}

    for f in frames:
        still_path = out_dir / f"frame_{f:05d}.png"
        run([
            "ffmpeg", "-y", "-i", str(video),
            "-vf", f"select=eq(n\\,{f})",
            "-vframes", "1", str(still_path),
        ])
        exported["stills"].append(str(still_path))

    if preview_range:
        start_f, end_f = preview_range
        start_s = start_f / src_fps
        dur_s = (end_f - start_f) / src_fps
        preview_path = out_dir / f"preview_{start_f}_{end_f}.mp4"
        run([
            "ffmpeg", "-y", "-ss", f"{start_s:.4f}", "-i", str(video),
            "-t", f"{dur_s:.4f}", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
            str(preview_path),
        ])
        exported["preview"] = str(preview_path)

    return exported


def main() -> None:
    parser = argparse.ArgumentParser(description="Contact sheet & jump-check generator.")
    parser.add_argument("--video", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--fps", type=float, default=1.0)
    parser.add_argument("--cols", type=int, default=10)
    parser.add_argument("--rows", type=int, default=7)
    parser.add_argument("--tile-width", type=int, default=216)
    parser.add_argument("--check-frames", type=int, nargs="*", default=[])
    parser.add_argument("--preview-range", type=int, nargs=2, metavar=("START", "END"), default=None)
    parser.add_argument("--src-fps", type=int, default=30)
    args = parser.parse_args()

    args.out.parent.mkdir(parents=True, exist_ok=True)
    make_contact_sheet(args.video, args.out, args.fps, args.cols, args.rows, args.tile_width)

    extra = {}
    if args.check_frames or args.preview_range:
        extra = extract_frames_and_preview(
            args.video,
            args.out.parent / "jump_check",
            args.check_frames,
            tuple(args.preview_range) if args.preview_range else None,
            args.src_fps,
        )

    print(json.dumps({"ok": True, "contact_sheet": str(args.out), **extra}, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}), file=sys.stderr)
        sys.exit(1)
