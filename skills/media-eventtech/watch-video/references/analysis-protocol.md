# Video analysis protocol

## Contents

1. Sampling strategy
2. Evidence model
3. Report schema
4. Long videos
5. Failure handling

## Sampling strategy

Use a coarse-to-fine pass. Literal frame-by-frame review produces 18,000 frames for a ten-minute video at 30 fps and should not be the default.

| Mode | Purpose | Default behavior |
|---|---|---|
| `overview` | Understand structure and locate events | About 48 uniform frames plus scene-change frames |
| `detailed` | Inspect a short video or selected chapter | Up to 240 uniform frames plus scene changes |
| `dense` | Resolve motion or timing inside a window | 4 fps unless overridden |
| `every-frame` | Forensic review of a short window | FFmpeg sampling at the reported source rate, capped at 600 frames |

`every-frame` is a density preset, not literal source-frame enumeration. FFmpeg’s `fps` filter can duplicate or drop samples for variable-frame-rate material.

Use `overview` across the whole video. Densify around:

- transcript claims that depend on visible proof;
- product demonstrations and UI actions;
- slides, code, charts, and small text;
- cuts, scene changes, or actions missed between overview frames;
- contradictions, uncertain moments, or user-requested timestamps.

## Evidence model

Keep these categories distinct:

- `observed`: directly visible in one or more indexed frames.
- `spoken`: stated in manual platform captions, automatic captions, or a supplied transcript.
- `inferred`: follows from evidence but is not directly visible or spoken.

Use these support states:

- `supported`: the cited evidence supports the claim.
- `conflicted`: visual and spoken evidence disagree, or two observations conflict.
- `not_found`: the available evidence does not support the claim.

Confidence reflects evidence quality:

- `high`: clear direct evidence at the relevant timestamp.
- `medium`: indirect evidence or incomplete coverage.
- `low`: sparse frames, weak captions, ambiguous visuals, or inference-heavy reasoning.

## Report schema

For detailed analysis, write JSON with this shape:

```json
{
  "schema_version": 1,
  "source": {
    "title": "Example",
    "duration": 123.4,
    "input": "https://example.com/video"
  },
  "summary": "Concise account of the video.",
  "timeline": [
    {
      "start": 12.4,
      "end": 18.0,
      "claim": "The presenter opens the analytics dashboard.",
      "source_type": "observed",
      "visual_evidence": ["visual-overview/uniform/frame_000024.jpg"],
      "transcript_evidence": [],
      "support_status": "supported",
      "confidence": "high",
      "uncertainty_reason": ""
    }
  ],
  "gaps": ["No platform captions were available." ]
}
```

Every timeline item needs a bounded timestamp. Store evidence paths relative to `report.json`, including the scan directory such as `visual-overview/` or `window-12.4/`. Cite at least one visual frame for an `observed` claim and at least one caption excerpt or segment reference for a `spoken` claim. An `inferred` claim should cite the evidence it uses and explain uncertainty.

## Long videos

Split videos longer than 30 minutes into chapters or ten-minute windows. Build one overview across the full runtime, then analyze each relevant window. Keep a running timeline so claims remain ordered. Reuse downloaded media, captions, and extracted frames.

When the user asks several unrelated questions, process each as a focused evidence target. This improves retrieval and makes missing evidence visible.

## Failure handling

- **No platform captions:** continue with visual evidence and say that spoken content remains unavailable. Do not generate a transcript.
- **Automatic captions only:** label them as automatic and verify names, numbers, and technical terms against the screen when possible.
- **Silent or audio-only source:** state which modality is missing. Do not invent the absent channel.
- **Variable frame rate:** trust extracted timestamps from the manifest, not a frame-number calculation.
- **Corrupt or unsupported media:** report the failing command and preserve the source.
- **Authenticated source:** ask the user to provide an authorized local copy. Never load cookies, sign in, automate a browser, or work around access controls.
- **Small text:** rerun the selected window with a larger `--width` and fewer frames per sheet.
- **Conflicting evidence:** inspect a denser window, report both sources, and retain `conflicted` if the discrepancy remains.
