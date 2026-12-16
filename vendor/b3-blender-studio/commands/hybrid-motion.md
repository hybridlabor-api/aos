---
description: "Blender + code-motion hybrid: combine headless Blender render passes (alpha/depth/lighting) with Remotion, Motion Canvas or Manim for technical explainers and kinetic data shorts."
---

Follow the skill `skills/code-motion-hybrid/SKILL.md` exactly, step by step, with the user's request as input: $ARGUMENTS

Quality gates (non-negotiable):
1. Honor every mandatory STOP & WAIT approval gate in the skill; never skip one.
2. Every on-screen number or claim needs an openable URL in `sources.md`; no invented claims.
3. Voice-first timing: word timestamps -> `tools/timeline_compiler.py` -> `timeline.json`; frame boundaries come only from `timeline.json`, never guessed.
4. Output at the target resolution for the chosen mode (vertical 1080x1920 default; hybrid 1920x1080 per the skill), 30 fps; render at target size, never crop or upscale.
5. Headless passes run via `python3 tools/run_blender_headless.py --blend <file.blend> --script <step.py>`; every pipeline step saved as an independent rerunnable `.py` under `episodes/<slug>/scripts/`.
6. Reuse `tools/blender_lib/`; Blender runs in English (`en_US`); no banned visual/audio patterns; run QA before final mux.
