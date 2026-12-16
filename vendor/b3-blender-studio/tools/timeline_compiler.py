#!/usr/bin/env python3
"""Compile WhisperX word timestamps + shotlist draft into timeline.json and REFERENCE.md."""
from __future__ import annotations
import argparse
import json
from pathlib import Path


def compile_timeline(draft: dict, whisper_json: dict) -> dict:
    fps = int(draft["format"]["fps"])
    words = []
    for seg in whisper_json.get("segments", []):
        for w in seg.get("words", []):
            if "start" in w and "end" in w:
                words.append(w)

    cursor = 0
    compiled_shots = []
    for shot in draft["shots"]:
        seg_words = shot["script_segment"].split()
        count = max(len(seg_words), 1)
        slice_words = words[cursor : cursor + count]
        cursor += count

        if slice_words:
            start_s = float(slice_words[0]["start"])
            end_s = float(slice_words[-1]["end"])
        else:
            start_s = float(shot.get("start_sec", 0.0))
            end_s = float(shot.get("end_sec", start_s + 2.0))

        start_f = int(round(start_s * fps))
        end_f = max(start_f + 1, int(round(end_s * fps)))
        compiled_shots.append({
            **shot,
            "start_sec": round(start_s, 3),
            "end_sec": round(end_s, 3),
            "start_frame": start_f,
            "end_frame": end_f,
        })

    # Close the pauses between sentences: each shot runs until the next one starts, the first starts at 0,
    # so the video keeps the length of the voice track.
    if words and compiled_shots:
        compiled_shots[0]["start_frame"], compiled_shots[0]["start_sec"] = 0, 0.0
        for cur, nxt in zip(compiled_shots, compiled_shots[1:]):
            if nxt["start_frame"] > cur["end_frame"] + 1:
                cur["end_frame"] = nxt["start_frame"] - 1
                cur["end_sec"] = nxt["start_sec"]

    compiled = {**draft, "shots": compiled_shots}
    return compiled


def write_reference_md(timeline: dict, out_path: Path) -> None:
    lines = [
        f"# REFERENCE — {timeline['episode_slug']}",
        "",
        f"- **Mode**: `{timeline['mode']}`",
        f"- **Format**: `{timeline['format']['width']}x{timeline['format']['height']} @ {timeline['format']['fps']} fps`",
        f"- **Caption Style**: {timeline.get('caption_style', 'clean-high-contrast')}",
        f"- **Hook Line**: {timeline['hook_line']}",
        f"- **Twist Frame**: `{timeline['twist_frame']}`",
        "",
        "## Shot Cut Table",
        "| Shot | Time (s) | Frames | Set | 2D / 3D | Camera Move | Emotion |",
        "| :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
    ]
    for s in timeline["shots"]:
        lines.append(
            f"| {s['shot_id']} | {s['start_sec']:.2f}-{s['end_sec']:.2f} | "
            f"{s['start_frame']}-{s['end_frame']} | {s['set_id']} | "
            f"{s['dimension_mix']} | {s['camera_move']} | {s.get('character_emotion', '-')} |"
        )
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--draft", required=True, type=Path)
    parser.add_argument("--whisper", required=True, type=Path)
    parser.add_argument("--out-dir", required=True, type=Path)
    args = parser.parse_args()

    draft = json.loads(args.draft.read_text(encoding="utf-8"))
    whisper = json.loads(args.whisper.read_text(encoding="utf-8"))
    timeline = compile_timeline(draft, whisper)

    args.out_dir.mkdir(parents=True, exist_ok=True)
    (args.out_dir / "timeline.json").write_text(json.dumps(timeline, indent=2) + "\n", encoding="utf-8")
    write_reference_md(timeline, args.out_dir / "REFERENCE.md")
    print(json.dumps({"ok": True, "shots": len(timeline["shots"])}))


if __name__ == "__main__":
    main()
