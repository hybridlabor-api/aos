# b3-blender-studio (AOS Plugin)

ECC-style Blender 2.5D/3D Motion Studio & Video Generation plugin built on top of `ahujasid/blender-mcp`.

## Quick Start
```bash
unzip b3-blender-studio-plugin.zip
cd b3-blender-studio

# Default install (clones core_skills + blender_addons_and_libs, respects B3_REGION=EU)
B3_REGION=EU python3 install.py
# Windows: py install.py   (or: python install.py; set B3_REGION with `set B3_REGION=EU`)

# Optional: clone additional tiers (modeling_pipeline_sdks, video_audio_and_motion)
B3_REGION=EU python3 bootstrap_upstreams.py --tiers core_skills blender_addons_and_libs video_audio_and_motion

# Blender MCP add-on (Blender 4.5): in Blender use Edit > Preferences > Add-ons > Install from Disk
# (copying into scripts/addons while Blender runs fails to import), enable it, then N-panel > BlenderMCP > Connect.
# Point at a non-PATH Blender binary (also honored by tools/run_blender_headless.py)
export BLENDER_BIN=/path/to/blender            # Windows: set BLENDER_BIN=C:\Blender\blender.exe

# Verify hooks, schemas, timeline compiler, and style adapter without Blender
python3 tests/smoke_test.py

# Run headless Blender smoke test (requires Blender 4.5 LTS or 5.2+)
python3 tools/run_blender_headless.py \
  --script episodes/_template/scripts/01_smoke_test_set.py \
  --audit-json episodes/_template/qa/audit_smoke.json \
  --mode 2d5-cartoon
```

## Modes
- `/motion-studio` (`skills/cartoon-studio/SKILL.md`): Vertical 2.5D animated shorts (`1080x1920 @ 30fps`).
- `/scene-studio` (`skills/farm-3d-studio/SKILL.md`): Full 3D scene & character shorts (`geometry-script`, `Tripo SDK`, `Expy Kit`, `Wiggle 2`).
- `/hybrid-motion` (`skills/code-motion-hybrid/SKILL.md`): Headless Blender render passes composited in `Remotion`, `Motion Canvas`, or `Manim`.

## License

Apache-2.0, see LICENSE and NOTICE. Upstream repos in upstreams.json are cloned on your machine at install time and keep their own licenses.
