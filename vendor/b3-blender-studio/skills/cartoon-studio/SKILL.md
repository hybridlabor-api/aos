---
name: cartoon-studio
description: Build a 1080x1920 30fps 55-70s 2.5D animated short (flat 2D SVG characters in lit 3D Blender sets) about a true story. Invoke via /motion-studio.
category: media-eventtech
---

# Mode A — 2.5D Cartoon Motion Studio

## Pipeline & Mandatory Approval Gates
1. **Pitch (STOP & WAIT)**: Pitch 5 true stories using `Superpowers` brainstorming:
   > Find 5 true stories from history or science that fit this title pattern: 'The [object] That [did something surprising]' or 'Why [thing] Always [does X]'. For each: one line on the story, why a 12-year-old and a 50-year-old would both repeat it, and 2 sources I can open.
2. **Script & Facts (STOP & WAIT)**: Write `script.md` (150-170 words; first line = hook, last line = payoff) and `sources.md`.
3. **Voice-First Timing**: Record or synthesize voice (`kokoro`) -> extract word timestamps (`whisperX`) -> run `tools/timeline_compiler.py` to generate `timeline.json` and `REFERENCE.md` (~1 shot per idea / every 2s across 3-5 sets).
4. **Style Locking**: Parse chosen `lemo-opuscar` `STYLE.md` via `tools/style_adapter.py` -> `style_tokens.json`.
5. **3D Sets (`BLOCK -> LIGHT -> DRESS`)**: Build with `blender_lib/scene_preset.py` + `assembly_guard.py`. Export look sheet after each pass via `incremental_render.py`. Run `hooks/post_blender_audit.py`.
6. **2D Characters & 3D Hero Props**: Import SVG parts via `blender_lib/svg_cutout_rig.py` (flat unlit shader, thick dark outline, floor contact shadow). Animate with `blender_lib/motion_easing.py` + `ClaudeAnimationBase` emotions.
7. **Incremental Render & Audio Post**: Render dirty shots via `incremental_render.py`. Build SFX/score (`audiocraft`), verify mix with `earshot` (`audio/earshot_report.json`), composite captions + final cut via `HyperFrames` or `tools/stitch_episode.py`.
8. **QA Gate & Critic Loop**: Run `hooks/pre_final_mux.py` + `tools/contact_sheet.py` (1 fps) + phone-screen test. List every timestamped flaw, fix the **3 worst**, re-render only dirty shots, repeat until clean.
