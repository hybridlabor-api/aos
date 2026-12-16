---
name: code-motion-hybrid
description: Combine headless Blender 3D render passes (alpha/depth/lighting) with Remotion, Motion Canvas, or Manim for technical explainers and kinetic data shorts. Invoke via /hybrid-motion.
category: media-eventtech
---

# Mode C — Blender + Code-Motion Hybrid

## Workflow
1. Compile `timeline.json` from `whisperX` timestamps so Blender frame numbers match `Remotion` / `Motion Canvas` / `Manim` frame indices 1:1.
2. Render clean 3D hero plates or transparent PNG sequences (`film_transparent = True`) from headless Blender.
3. Composite kinetic typography, diagrams, and synchronized data overlays in `Remotion` (React), `Motion Canvas` (TypeScript), or `Manim` (Python).
4. Run `earshot` on the audio mix and `hooks/pre_final_mux.py` + `tools/contact_sheet.py` before delivery.
