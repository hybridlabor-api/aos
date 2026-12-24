#!/usr/bin/env python3
"""Resolve a local video or public platform URL and retrieve platform captions.

For URLs, yt-dlp supplies metadata, captions, and the analysis copy of the video.
Manual platform captions take precedence over automatic captions. The URL path
does not use browser cookies, sign-in, paid ASR, or access-control workarounds.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from normalize_transcript import parse_transcript, write_outputs


VIDEO_SUFFIXES = {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi", ".mts", ".m2ts"}
CAPTION_SUFFIXES = {".vtt", ".srt", ".json", ".json3"}


def is_url(value: str) -> bool:
    parsed = urlparse(value)
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def resolve_tool(name: str) -> str | None:
    discovered = shutil.which(name)
    if discovered:
        return discovered
    executable_name = f"{name}.exe" if sys.platform == "win32" else name
    sibling = Path(sys.executable).resolve().parent / executable_name
    return str(sibling) if sibling.is_file() else None


def require_tool(name: str) -> str:
    resolved = resolve_tool(name)
    if resolved is None:
        sys.exit(f"missing required tool: {name}")
    return resolved


def run(command: list[str], capture: bool = False) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        command,
        check=True,
        text=True,
        stdout=subprocess.PIPE if capture else None,
        stderr=subprocess.PIPE if capture else None,
    )


def probe_video(video: Path) -> dict[str, Any]:
    result = run(
        [
            require_tool("ffprobe"),
            "-v",
            "error",
            "-show_format",
            "-show_streams",
            "-of",
            "json",
            str(video),
        ],
        capture=True,
    )
    return json.loads(result.stdout)


def matching_languages(available: list[str], target: str | None) -> list[str]:
    if not target:
        return []
    exact = [key for key in available if key.casefold() == target.casefold()]
    target_base = target.casefold().split("-")[0]
    base = [key for key in available if key.casefold().split("-")[0] == target_base and key not in exact]
    return exact + base


def language_candidates(available: list[str], source_language: str | None) -> list[str]:
    ordered = matching_languages(available, source_language)
    for preferred in ("en", "en-US", "en-GB", "en-orig"):
        for key in matching_languages(available, preferred):
            if key not in ordered:
                ordered.append(key)
    for key in sorted(available):
        if key not in ordered and not key.startswith("live_chat"):
            ordered.append(key)
    return ordered


def choose_caption_track(metadata: dict[str, Any], requested: str | None) -> tuple[str, str] | None:
    source_language = metadata.get("language")
    manual = metadata.get("subtitles") or {}
    automatic = metadata.get("automatic_captions") or {}
    if requested:
        for kind, tracks in (("manual", manual), ("automatic", automatic)):
            requested_matches = matching_languages(list(tracks.keys()), requested)
            if requested_matches:
                return kind, requested_matches[0]
    for kind, tracks in (("manual", manual), ("automatic", automatic)):
        candidates = language_candidates(list(tracks.keys()), source_language)
        if candidates:
            return kind, candidates[0]
    return None


def find_caption(output_dir: Path) -> Path | None:
    candidates = [
        path
        for path in output_dir.glob("source.*")
        if path.is_file() and path.suffix.lower() in CAPTION_SUFFIXES
    ]
    return sorted(candidates, key=lambda path: (path.suffix.lower() != ".vtt", path.name))[0] if candidates else None


def find_video(output_dir: Path) -> Path | None:
    candidates = [
        path
        for path in output_dir.glob("source.*")
        if path.is_file() and path.suffix.lower() in VIDEO_SUFFIXES
    ]
    return max(candidates, key=lambda path: path.stat().st_size) if candidates else None


def normalize_caption(caption: Path, output_dir: Path) -> tuple[Path, Path, int]:
    segments = parse_transcript(caption)
    if not segments:
        raise ValueError(f"no caption segments found in {caption.name}")
    transcript_json, transcript_md = write_outputs(caption, output_dir, segments)
    return transcript_json, transcript_md, len(segments)


def local_sidecar(video: Path, language: str | None) -> Path | None:
    candidates = [
        path
        for path in video.parent.glob(f"{video.stem}.*")
        if path != video and path.suffix.lower() in CAPTION_SUFFIXES
    ]
    if language:
        lang_matches = [path for path in candidates if f".{language.casefold()}." in path.name.casefold()]
        if lang_matches:
            candidates = lang_matches
    return sorted(candidates)[0] if candidates else None


def acquire_local(source: str, output_dir: Path, language: str | None) -> dict[str, Any]:
    video = Path(source).expanduser().resolve()
    if not video.is_file():
        sys.exit(f"video not found: {video}")
    caption = local_sidecar(video, language)
    transcript: dict[str, Any] = {"status": "unavailable", "kind": None, "language": language}
    if caption:
        try:
            transcript_json, transcript_md, count = normalize_caption(caption, output_dir)
            transcript = {
                "status": "available",
                "kind": "sidecar",
                "language": language,
                "source_path": str(caption),
                "json_path": str(transcript_json),
                "markdown_path": str(transcript_md),
                "segment_count": count,
            }
        except ValueError as exc:
            transcript = {"status": "invalid", "kind": "sidecar", "error": str(exc)}
    return {
        "schema_version": 1,
        "input_type": "local",
        "input": str(video),
        "video_path": str(video),
        "probe": probe_video(video),
        "transcript": transcript,
    }


def acquire_url(
    source: str,
    output_dir: Path,
    language: str | None,
    no_download: bool,
) -> dict[str, Any]:
    yt_dlp = require_tool("yt-dlp")
    if not no_download:
        require_tool("ffprobe")
    base = [yt_dlp, "--ignore-config", "--no-playlist"]
    try:
        metadata_result = run([*base, "--dump-single-json", "--skip-download", source], capture=True)
    except subprocess.CalledProcessError as exc:
        detail = (exc.stderr or "").strip()[-1200:]
        sys.exit(
            "This URL is not directly accessible as public media. watch-video does not use sign-in, "
            "cookies, paywalls, DRM bypass, or browser automation. Provide an authorized local copy instead."
            + (f"\n\nyt-dlp detail:\n{detail}" if detail else "")
        )
    metadata = json.loads(metadata_result.stdout)
    selected = choose_caption_track(metadata, language)

    transcript: dict[str, Any] = {
        "status": "unavailable",
        "kind": None,
        "language": None,
        "manual_languages": sorted((metadata.get("subtitles") or {}).keys()),
        "automatic_languages": sorted((metadata.get("automatic_captions") or {}).keys()),
    }
    if selected:
        kind, selected_language = selected
        caption_flag = "--write-subs" if kind == "manual" else "--write-auto-subs"
        command = [
            *base,
            "--skip-download",
            caption_flag,
            "--sub-langs",
            selected_language,
            "--sub-format",
            "vtt/best",
            "--convert-subs",
            "vtt",
            "-o",
            str(output_dir / "source.%(ext)s"),
            source,
        ]
        try:
            run(command)
            caption = find_caption(output_dir)
            if caption:
                transcript_json, transcript_md, count = normalize_caption(caption, output_dir)
                transcript.update(
                    {
                        "status": "available",
                        "kind": kind,
                        "language": selected_language,
                        "source_path": str(caption),
                        "json_path": str(transcript_json),
                        "markdown_path": str(transcript_md),
                        "segment_count": count,
                    }
                )
            else:
                transcript.update({"status": "download_failed", "kind": kind, "language": selected_language})
        except (subprocess.CalledProcessError, ValueError) as exc:
            transcript.update({"status": "download_failed", "kind": kind, "language": selected_language, "error": str(exc)})

    video: Path | None = None
    if not no_download:
        command = [
            *base,
            "-f",
            "bestvideo[height<=1080]+bestaudio/best[height<=1080]/best",
            "--merge-output-format",
            "mp4",
            "-o",
            str(output_dir / "source.%(ext)s"),
            source,
        ]
        try:
            run(command)
        except subprocess.CalledProcessError:
            try:
                run([*base, "-f", "best", "-o", str(output_dir / "source.%(ext)s"), source])
            except subprocess.CalledProcessError:
                sys.exit(
                    "The public URL was recognized, but its media could not be downloaded directly. "
                    "Provide an authorized local copy; watch-video will not use authenticated access."
                )
        video = find_video(output_dir)
        if video is None:
            sys.exit("video download finished but no supported media file was found")

    platform = {
        "extractor": metadata.get("extractor_key") or metadata.get("extractor"),
        "id": metadata.get("id"),
        "title": metadata.get("title"),
        "description": metadata.get("description"),
        "uploader": metadata.get("uploader") or metadata.get("channel"),
        "upload_date": metadata.get("upload_date"),
        "duration": metadata.get("duration"),
        "webpage_url": metadata.get("webpage_url") or source,
        "language": metadata.get("language"),
    }
    return {
        "schema_version": 1,
        "input_type": "url",
        "input": source,
        "video_path": str(video) if video else None,
        "platform": platform,
        "probe": probe_video(video) if video else None,
        "transcript": transcript,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Acquire a video and any platform-provided captions")
    parser.add_argument("source", help="Local video path or public platform URL")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--language", help="Preferred caption language, such as en or he")
    parser.add_argument("--no-download", action="store_true", help="For URLs, retrieve metadata and captions only")
    args = parser.parse_args()

    output_dir = args.output_dir.expanduser().resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    try:
        if is_url(args.source):
            payload = acquire_url(
                args.source,
                output_dir,
                args.language,
                args.no_download,
            )
        else:
            payload = acquire_local(args.source, output_dir, args.language)
    except json.JSONDecodeError as exc:
        sys.exit(f"invalid metadata or caption JSON: {exc}")

    source_json = output_dir / "source.json"
    source_json.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(source_json)
    print(f"video: {payload.get('video_path') or 'not downloaded'}")
    print(f"transcript: {payload['transcript']['status']}")
    if payload["transcript"].get("kind"):
        print(f"caption kind: {payload['transcript']['kind']}")
    if payload["transcript"].get("language"):
        print(f"caption language: {payload['transcript']['language']}")


if __name__ == "__main__":
    main()
