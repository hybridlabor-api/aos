---
description: "Full 3D scene & character studio: build 1080x1920 30fps 55-70s animated shorts in Blender with rigged characters, textured sets and audio QA."
---

Follow the skill `skills/farm-3d-studio/SKILL.md` exactly, step by step, with the user's request as input: $ARGUMENTS

Quality gates (non-negotiable):
1. Honor every mandatory STOP & WAIT approval gate in the skill; never skip one.
2. Every on-screen number or claim needs an openable URL in `sources.md`; no invented claims.
3. Voice-first timing: word timestamps -> `tools/timeline_compiler.py` -> `timeline.json`; frame boundaries come only from `timeline.json`, never guessed.
4. Output exactly 1080x1920, 30 fps, 55-70 s; render at target size, never crop or upscale.
5. Rigs: align rest poses before retargeting; max 4 weights per vertex; zero cloth weights on arms/legs; grip held props from finger bones; render close-up stills of hands and feet before full renders.
6. 3-Pass set discipline BLOCK -> LIGHT -> DRESS with a look sheet after each pass; run QA (no banned patterns) and audio/caption checks before final mux.
