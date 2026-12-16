---
name: blender-2d5-set-builder
description: Build lit 3D Blender sets (BLOCK -> LIGHT -> DRESS) and flat 2D SVG-plane characters with contact shadows for 1080x1920 2.5D shorts.
category: media-eventtech
---

# Blender 2.5D Set & Character Rules

## Pass Order (Never Merge Passes)
1. **BLOCK**: Place walls, floors, furniture, and camera frustums at real-world scale using `assembly_guard.py`. Render greybox look sheet.
2. **LIGHT**: One motivated key light + warm practicals (candles, windows, torches) + shallow Depth of Field via `scene_preset.py`. Render lighting look sheet.
3. **DRESS**: Add worn/varied PBR materials (nothing factory-clean), background props, and atmospheric depth. Render final look sheet.

## 2D Character Integration inside 3D Sets
- Import character parts via `svg_cutout_rig.py` (`0.002m` Z-layer step).
- Flat unlit color + thick dark outline + floor contact shadow at `Z = 0.001`.
