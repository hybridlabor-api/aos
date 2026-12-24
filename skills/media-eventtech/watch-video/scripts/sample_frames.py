#!/usr/bin/env python3
"""Create timestamped frame contact sheets for coarse-to-fine video review."""

from __future__ import annotations

import argparse
import importlib
import json
import math
import re
import shutil
import subprocess
import sys
from fractions import Fraction
from pathlib import Path
from typing import Any

Image: Any
ImageDraw: Any
ImageFont: Any
ImageOps: Any


def load_pillow() -> None:
    """Load Pillow and provide a recovery instruction for broken installs."""
    global Image, ImageDraw, ImageFont, ImageOps
    try:
        Image = importlib.import_module("PIL.Image")
        ImageDraw = importlib.import_module("PIL.ImageDraw")
        ImageFont = importlib.import_module("PIL.ImageFont")
        ImageOps = importlib.import_module("PIL.ImageOps")
    except (ImportError, OSError):
        sys.exit(
            "Pillow could not be imported. From the watch-video skill directory, run: "
            "python3 scripts/setup_runtime.py --recreate"
        )


SHOWINFO_TIME_RE = re.compile(r"pts_time:([0-9]+(?:\.[0-9]+)?)")


def require_tool(name: str) -> None:
    if shutil.which(name) is None:
        sys.exit(f"missing required tool: {name}")


def probe(video: Path) -> tuple[float, float, dict[str, Any]]:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(video)],
        check=True,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    payload = json.loads(result.stdout)
    duration = float(payload.get("format", {}).get("duration") or 0)
    video_stream = next((stream for stream in payload.get("streams", []) if stream.get("codec_type") == "video"), None)
    if video_stream is None:
        sys.exit("no video stream found")
    if duration <= 0:
        duration = float(video_stream.get("duration") or 0)
    rate_raw = video_stream.get("avg_frame_rate") or video_stream.get("r_frame_rate") or "0/1"
    try:
        frame_rate = float(Fraction(rate_raw))
    except (ValueError, ZeroDivisionError):
        frame_rate = 0.0
    return duration, frame_rate, payload


def choose_rate(mode: str, span: float, source_fps: float, requested_fps: float | None, interval: float | None) -> float:
    if interval is not None:
        if interval <= 0:
            sys.exit("--interval must be greater than zero")
        return 1.0 / interval
    if requested_fps is not None:
        if requested_fps <= 0:
            sys.exit("--fps must be greater than zero")
        return requested_fps
    if mode == "overview":
        return min(source_fps or 30.0, max(1.0 / max(span, 0.001), 48.0 / max(span, 0.001)))
    if mode == "detailed":
        target = min(240, max(48, math.ceil(span)))
        return min(source_fps or 30.0, target / max(span, 0.001))
    if mode == "dense":
        return min(source_fps or 4.0, 4.0)
    if mode == "every-frame":
        if source_fps <= 0:
            sys.exit("could not determine the source frame rate; pass --fps explicitly")
        return source_fps
    raise ValueError(mode)


def reset_directory(path: Path) -> None:
    if path.exists():
        shutil.rmtree(path)
    path.mkdir(parents=True, exist_ok=True)


def extract_uniform(
    video: Path,
    output_dir: Path,
    start: float,
    span: float,
    fps: float,
    width: int,
    max_frames: int,
) -> list[dict[str, Any]]:
    uniform_dir = output_dir / "uniform"
    reset_directory(uniform_dir)
    expected = max(1, math.ceil(span * fps))
    if expected > max_frames:
        sys.exit(
            f"sampling would create about {expected} frames, above the cap of {max_frames}. "
            "Use a narrower --start/--end window, lower --fps, or raise --max-frames explicitly."
        )
    command = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-ss",
        f"{start:.6f}",
        "-i",
        str(video),
        "-t",
        f"{span:.6f}",
        "-vf",
        f"fps={fps:.12f},scale={width}:-2",
        "-frames:v",
        str(max_frames),
        "-q:v",
        "3",
        str(uniform_dir / "frame_%06d.jpg"),
    ]
    subprocess.run(command, check=True)
    images = sorted(uniform_dir.glob("frame_*.jpg"))
    return [
        {
            "timestamp": min(start + index / fps, start + span),
            "kind": "uniform",
            "path": str(image.relative_to(output_dir)),
        }
        for index, image in enumerate(images)
    ]


def extract_scenes(
    video: Path,
    output_dir: Path,
    start: float,
    span: float,
    threshold: float,
    width: int,
    max_frames: int,
) -> tuple[list[dict[str, Any]], bool]:
    scenes_dir = output_dir / "scenes"
    reset_directory(scenes_dir)
    filter_chain = f"select='gt(scene,{threshold})',scale={width}:-2,showinfo"
    command = [
        "ffmpeg",
        "-hide_banner",
        "-y",
        "-ss",
        f"{start:.6f}",
        "-i",
        str(video),
        "-t",
        f"{span:.6f}",
        "-vf",
        filter_chain,
        "-fps_mode",
        "vfr",
        "-frames:v",
        str(max_frames),
        "-q:v",
        "3",
        str(scenes_dir / "scene_%06d.jpg"),
    ]
    result = subprocess.run(command, text=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if result.returncode != 0:
        return [], False
    images = sorted(scenes_dir.glob("scene_*.jpg"))
    times = [float(value) for value in SHOWINFO_TIME_RE.findall(result.stderr)]
    frames: list[dict[str, Any]] = []
    for index, image in enumerate(images):
        relative_time = times[index] if index < len(times) else (index + 1) * span / max(1, len(images) + 1)
        frames.append(
            {
                "timestamp": min(start + relative_time, start + span),
                "kind": "scene",
                "path": str(image.relative_to(output_dir)),
            }
        )
    return frames, len(images) >= max_frames


def merge_frames(uniform: list[dict[str, Any]], scenes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged = list(uniform)
    for scene in scenes:
        if any(abs(scene["timestamp"] - frame["timestamp"]) < 0.15 for frame in uniform):
            continue
        merged.append(scene)
    merged.sort(key=lambda frame: (frame["timestamp"], frame["kind"] != "scene"))
    return merged


def load_font(size: int) -> ImageFont.ImageFont:
    candidates = [
        "/System/Library/Fonts/SFNSMono.ttf",
        "/System/Library/Fonts/Menlo.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
    ]
    for candidate in candidates:
        if Path(candidate).exists():
            try:
                return ImageFont.truetype(candidate, size)
            except OSError:
                pass
    return ImageFont.load_default()


def format_time(seconds: float) -> str:
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    remainder = seconds % 60
    if hours:
        return f"{hours:02d}:{minutes:02d}:{remainder:05.2f}"
    return f"{minutes:02d}:{remainder:05.2f}"


def make_contact_sheets(
    output_dir: Path,
    frames: list[dict[str, Any]],
    columns: int,
    rows: int,
    cell_width: int,
) -> list[dict[str, Any]]:
    sheets_dir = output_dir / "sheets"
    reset_directory(sheets_dir)
    per_sheet = columns * rows
    cell_height = max(240, int(cell_width * 9 / 16))
    label_height = 34
    header_height = 48
    font = load_font(18)
    header_font = load_font(21)
    sheet_records: list[dict[str, Any]] = []

    for sheet_index, offset in enumerate(range(0, len(frames), per_sheet), start=1):
        chunk = frames[offset : offset + per_sheet]
        canvas = Image.new(
            "RGB",
            (columns * cell_width, header_height + rows * (cell_height + label_height)),
            (17, 18, 22),
        )
        draw = ImageDraw.Draw(canvas)
        start_time = chunk[0]["timestamp"]
        end_time = chunk[-1]["timestamp"]
        draw.text(
            (16, 13),
            f"Sheet {sheet_index:03d}  {format_time(start_time)} to {format_time(end_time)}",
            fill=(240, 240, 244),
            font=header_font,
        )
        for cell_index, frame in enumerate(chunk):
            row, column = divmod(cell_index, columns)
            x = column * cell_width
            y = header_height + row * (cell_height + label_height)
            image_path = output_dir / frame["path"]
            with Image.open(image_path) as source:
                image = ImageOps.contain(source.convert("RGB"), (cell_width, cell_height), Image.Resampling.LANCZOS)
            image_x = x + (cell_width - image.width) // 2
            image_y = y + (cell_height - image.height) // 2
            canvas.paste(image, (image_x, image_y))
            label_y = y + cell_height
            draw.rectangle((x, label_y, x + cell_width, label_y + label_height), fill=(28, 30, 36))
            draw.text(
                (x + 10, label_y + 7),
                f"{format_time(frame['timestamp'])}  {frame['kind']}",
                fill=(235, 235, 238),
                font=font,
            )
            frame["sheet"] = f"sheets/sheet_{sheet_index:03d}.jpg"
            frame["cell"] = cell_index + 1

        sheet_path = sheets_dir / f"sheet_{sheet_index:03d}.jpg"
        canvas.save(sheet_path, quality=90)
        sheet_records.append(
            {
                "path": str(sheet_path.relative_to(output_dir)),
                "start": start_time,
                "end": end_time,
                "frame_count": len(chunk),
            }
        )
    return sheet_records


def write_index(output_dir: Path, video: Path, mode: str, sheets: list[dict[str, Any]]) -> None:
    lines = [f"# Visual index: {video.name}", "", f"Mode: `{mode}`", ""]
    for sheet in sheets:
        lines.append(
            f"- [{sheet['path']}]({sheet['path']})  "
            f"{format_time(sheet['start'])}–{format_time(sheet['end'])}  "
            f"({sheet['frame_count']} frames)"
        )
    (output_dir / "index.md").write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Create timestamped contact sheets for video analysis")
    parser.add_argument("video", type=Path)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--mode", choices=("overview", "detailed", "dense", "every-frame"), default="overview")
    parser.add_argument("--start", type=float, default=0.0)
    parser.add_argument("--end", type=float)
    parser.add_argument("--fps", type=float)
    parser.add_argument("--interval", type=float, help="Seconds between uniform samples")
    parser.add_argument("--scene-threshold", type=float, help="Add scene-change frames; 0.25–0.40 is typical")
    parser.add_argument("--max-frames", type=int, default=600)
    parser.add_argument("--max-scene-frames", type=int, default=120)
    parser.add_argument("--width", type=int, default=480, help="Extracted frame width")
    parser.add_argument("--columns", type=int, default=4)
    parser.add_argument("--rows", type=int, default=3)
    args = parser.parse_args()

    load_pillow()
    require_tool("ffmpeg")
    require_tool("ffprobe")
    video = args.video.expanduser().resolve()
    if not video.is_file():
        sys.exit(f"video not found: {video}")
    output_dir = args.output_dir.expanduser().resolve()
    # The run replaces uniform/, scenes/ and sheets/ inside this folder.
    taken = [n for n in ("uniform", "scenes", "sheets") if (output_dir / n).exists()]
    if taken and not (output_dir / "manifest.json").is_file():
        sys.exit(f"{output_dir} already holds {', '.join(taken)} from something else; choose another --output-dir")
    output_dir.mkdir(parents=True, exist_ok=True)
    duration, source_fps, raw_probe = probe(video)
    start = max(0.0, args.start)
    end = min(duration, args.end if args.end is not None else duration)
    if duration <= 0 or end <= start:
        sys.exit(f"invalid time window: start={start}, end={end}, duration={duration}")
    span = end - start
    sampling_fps = choose_rate(args.mode, span, source_fps, args.fps, args.interval)

    uniform = extract_uniform(video, output_dir, start, span, sampling_fps, args.width, args.max_frames)
    scenes: list[dict[str, Any]] = []
    scenes_truncated = False
    if args.scene_threshold is not None:
        if not 0 < args.scene_threshold < 1:
            sys.exit("--scene-threshold must be between 0 and 1")
        scenes, scenes_truncated = extract_scenes(
            video,
            output_dir,
            start,
            span,
            args.scene_threshold,
            args.width,
            args.max_scene_frames,
        )
    frames = merge_frames(uniform, scenes)
    if not frames:
        sys.exit("ffmpeg did not extract any frames")
    sheets = make_contact_sheets(output_dir, frames, args.columns, args.rows, args.width)
    write_index(output_dir, video, args.mode, sheets)

    manifest = {
        "schema_version": 1,
        "video": str(video),
        "duration": duration,
        "source_frame_rate": source_fps,
        "window": {"start": start, "end": end},
        "mode": args.mode,
        "sampling_fps": sampling_fps,
        "scene_threshold": args.scene_threshold,
        "scene_frames_truncated": scenes_truncated,
        "frame_count": len(frames),
        "frames": frames,
        "sheets": sheets,
        "probe": raw_probe,
    }
    manifest_path = output_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(manifest_path)
    print(output_dir / "index.md")
    print(f"frames: {len(frames)} ({len(uniform)} uniform, {len(scenes)} scene candidates)")
    print(f"sheets: {len(sheets)}")


if __name__ == "__main__":
    main()
