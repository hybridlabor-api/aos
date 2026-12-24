#!/usr/bin/env python3
"""Normalize VTT, SRT, YouTube JSON3, or word-timestamp JSON captions.

Writes transcript.json and transcript.md with ordered, time-bounded segments.
Uses the Python standard library only.
"""

from __future__ import annotations

import argparse
import html
import json
import re
import sys
from pathlib import Path
from typing import Any


TIMING_RE = re.compile(
    r"(?P<start>(?:\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{3})\s*-->\s*"
    r"(?P<end>(?:\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{3})"
)
TAG_RE = re.compile(r"<[^>]+>")
SPACE_RE = re.compile(r"\s+")


def parse_timestamp(raw: str) -> float:
    parts = raw.replace(",", ".").split(":")
    if len(parts) == 3:
        hours, minutes, seconds = parts
    elif len(parts) == 2:
        hours = "0"
        minutes, seconds = parts
    else:
        raise ValueError(f"invalid timestamp: {raw}")
    return int(hours) * 3600 + int(minutes) * 60 + float(seconds)


def format_timestamp(seconds: float) -> str:
    seconds = max(0.0, seconds)
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    remainder = seconds % 60
    return f"{hours:02d}:{minutes:02d}:{remainder:06.3f}"


def clean_caption_text(raw: str) -> str:
    text = html.unescape(raw)
    text = TAG_RE.sub("", text)
    text = text.replace("\u200b", "").replace("\ufeff", "")
    return SPACE_RE.sub(" ", text).strip()


def parse_block_captions(path: Path) -> list[dict[str, Any]]:
    content = path.read_text(encoding="utf-8-sig", errors="replace")
    blocks = re.split(r"\r?\n\s*\r?\n", content)
    segments: list[dict[str, Any]] = []
    for block in blocks:
        lines = [line.strip() for line in block.splitlines() if line.strip()]
        timing_index = next((i for i, line in enumerate(lines) if "-->" in line), None)
        if timing_index is None:
            continue
        match = TIMING_RE.search(lines[timing_index])
        if not match:
            continue
        text = clean_caption_text(" ".join(lines[timing_index + 1 :]))
        if not text:
            continue
        segments.append(
            {
                "start": parse_timestamp(match.group("start")),
                "end": parse_timestamp(match.group("end")),
                "text": text,
            }
        )
    return segments


def parse_json_captions(path: Path) -> list[dict[str, Any]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, dict) and isinstance(data.get("events"), list):
        segments: list[dict[str, Any]] = []
        for event in data["events"]:
            start = float(event.get("tStartMs", 0)) / 1000
            duration = float(event.get("dDurationMs", 0)) / 1000
            text = clean_caption_text("".join(seg.get("utf8", "") for seg in event.get("segs", [])))
            if text:
                segments.append({"start": start, "end": start + duration, "text": text})
        return segments

    if isinstance(data, dict) and isinstance(data.get("segments"), list):
        return [
            {
                "start": float(segment["start"]),
                "end": float(segment["end"]),
                "text": clean_caption_text(str(segment["text"])),
            }
            for segment in data["segments"]
            if all(key in segment for key in ("start", "end", "text"))
        ]

    if isinstance(data, dict) and isinstance(data.get("words"), list):
        return group_word_timestamps(data["words"])

    raise ValueError("unsupported JSON caption structure")


def group_word_timestamps(words: list[dict[str, Any]], gap: float = 0.8) -> list[dict[str, Any]]:
    segments: list[dict[str, Any]] = []
    current: list[dict[str, Any]] = []
    last_end: float | None = None
    last_speaker: Any = None

    def flush() -> None:
        nonlocal current
        if not current:
            return
        text = clean_caption_text(" ".join(str(word.get("text", "")) for word in current))
        if text:
            segments.append(
                {
                    "start": float(current[0]["start"]),
                    "end": float(current[-1].get("end", current[-1]["start"])),
                    "text": text,
                    "speaker": current[0].get("speaker_id"),
                }
            )
        current = []

    for word in words:
        if word.get("type", "word") == "spacing" or word.get("start") is None:
            continue
        start = float(word["start"])
        speaker = word.get("speaker_id")
        if current and ((last_end is not None and start - last_end >= gap) or speaker != last_speaker):
            flush()
        current.append(word)
        last_end = float(word.get("end", start))
        last_speaker = speaker
    flush()
    return segments


def token_key(token: str) -> str:
    return re.sub(r"[^\w]+", "", token, flags=re.UNICODE).casefold()


def deduplicate_rolling_captions(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Remove repeated prefixes produced by rolling automatic captions."""
    output: list[dict[str, Any]] = []
    emitted: list[str] = []
    previous_full = ""
    for segment in sorted(segments, key=lambda item: (item["start"], item["end"])):
        text = clean_caption_text(segment["text"])
        if not text or text.casefold() == previous_full.casefold():
            continue
        words = text.split()
        max_overlap = min(len(words), len(emitted), 40)
        overlap = 0
        for size in range(max_overlap, 1, -1):
            left = [token_key(token) for token in emitted[-size:]]
            right = [token_key(token) for token in words[:size]]
            if left == right and any(left):
                overlap = size
                break
        novel = words[overlap:]
        if not novel:
            previous_full = text
            continue
        normalized = dict(segment)
        normalized["text"] = " ".join(novel)
        if normalized["end"] < normalized["start"]:
            normalized["end"] = normalized["start"]
        output.append(normalized)
        emitted.extend(novel)
        emitted = emitted[-80:]
        previous_full = text
    return output


def parse_transcript(path: Path) -> list[dict[str, Any]]:
    suffix = path.suffix.lower()
    if suffix in {".vtt", ".srt"}:
        segments = parse_block_captions(path)
    elif suffix in {".json", ".json3"}:
        segments = parse_json_captions(path)
    else:
        raise ValueError(f"unsupported transcript format: {suffix}")
    return deduplicate_rolling_captions(segments)


def write_outputs(source: Path, output_dir: Path, segments: list[dict[str, Any]]) -> tuple[Path, Path]:
    output_dir.mkdir(parents=True, exist_ok=True)
    payload = {
        "schema_version": 1,
        "source": str(source.resolve()),
        "segment_count": len(segments),
        "segments": segments,
    }
    json_path = output_dir / "transcript.json"
    markdown_path = output_dir / "transcript.md"
    json_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    lines = ["# Transcript", "", f"Source: `{source.name}`", ""]
    for segment in segments:
        speaker = f" {segment['speaker']}" if segment.get("speaker") is not None else ""
        lines.append(
            f"[{format_timestamp(segment['start'])}–{format_timestamp(segment['end'])}]{speaker} "
            f"{segment['text']}"
        )
    markdown_path.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")
    return json_path, markdown_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Normalize platform captions into timestamped JSON and Markdown")
    parser.add_argument("transcript", type=Path)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()

    source = args.transcript.expanduser().resolve()
    if not source.is_file():
        sys.exit(f"transcript not found: {source}")
    try:
        segments = parse_transcript(source)
    except (ValueError, json.JSONDecodeError) as exc:
        sys.exit(str(exc))
    if not segments:
        sys.exit("no caption segments found")
    json_path, markdown_path = write_outputs(source, args.output_dir.resolve(), segments)
    print(f"normalized {len(segments)} segments")
    print(json_path)
    print(markdown_path)


if __name__ == "__main__":
    main()
