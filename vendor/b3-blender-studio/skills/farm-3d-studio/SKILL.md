---
name: farm-3d-studio
description: Build full-3D animated shorts in Blender using geometry-script, Tripo SDK, MPFB2/FreeMoCap, Expy Kit, Wiggle 2, Scenario textures, and earshot audio QA. Invoke via /scene-studio.
category: media-eventtech
---

# Mode B — Full 3D Scene & Character Studio

## Stack Routing
- **Blockout & Scene Assembly**: `blender-mcp` + `EL4CTEO/blender-skills` + `assembly_guard.py`.
- **Organic Assets / Characters**: Always call `hooks/pre_asset_route.py` first (blocks `Hunyuan3D-2` in EU/UK/KR; uses `Tripo-Python-SDK` with `texture_quality=extreme, geometry=detailed` + `rembg` or `MPFB2`).
- **Procedural Scatter (Grass, Wool, Foliage, Crowds)**: Write Python Geometry Nodes with `geometry-script`.
- **Textures & Lookdev**: `Ucupaint`, `Material Maker`, `Scenario for Blender`, `LeoMoon LightStudio`.
- **Rigging & Motion**:
  - Humanoid rigs: `Rigify` flattened via `Expy Kit`, retargeted via `Mixamo` or `FreeMoCap`.
  - Secondary cloth/hair/tails: `Wiggle 2` (preferred over Spring Bones for collision & baking).
  - Camera: `Camera Shakify` only when handheld motion is motivated.
- **Mandatory Pre-Render Pro Checks**:
  1. Align rest poses before retargeting.
  2. Grip held props from finger bones.
  3. Render close-up stills of hands and feet before full render.
  4. Verify max 4 weights/vertex and zero cloth weights on limbs via `hooks/post_blender_audit.py`.
