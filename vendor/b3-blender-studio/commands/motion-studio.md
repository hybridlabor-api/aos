---
description: "2.5D cartoon motion studio: build a 1080x1920 30fps 55-70s flat-2D-SVG + 3D animated short about a true story."
---

Follow the skill `skills/cartoon-studio/SKILL.md` exactly, step by step, with the user's request as input: $ARGUMENTS

Quality gates (non-negotiable):
1. Honor every mandatory STOP & WAIT approval gate in the skill (pitch, script & facts, later checkpoints); never skip one.
2. Every on-screen number or claim needs an openable URL in `sources.md`; script is 150-170 words, first line hook, last line payoff.
3. Voice-first timing: word timestamps -> `tools/timeline_compiler.py` -> `timeline.json`; frame boundaries come only from `timeline.json`, never guessed.
4. Output exactly 1080x1920, 30 fps, 55-70 s; render at target size, never crop or upscale.
5. Flat 2D SVG characters get flat color + thick dark outline + floor contact shadow at Z = 0.001; no realistic lighting on 2D layers.
6. 3-Pass set discipline BLOCK -> LIGHT -> DRESS with a look sheet after each pass; run QA (no banned patterns) before final mux.
