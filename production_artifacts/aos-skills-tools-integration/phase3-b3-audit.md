# AOS Phase 3 — b3-blender-studio audit (evidence only, no integration)

Audit source (read-only): `~/dev/bdb-dev/b3-blender-studio`
Worktree reference (read-only): `~/dev/bdb-dev/aos-wt-phase3-blender`
Method: static reading only. `install.py`, `install.sh`, `bootstrap_upstreams.*`
and `tests/smoke_test.py` were **not** executed this round. Line refs are
`path:line` relative to the b3 tree unless prefixed `AOS:`.
Global checks: a case-insensitive scan for `TODO|FIXME|XXX|NotImplementedError|
coming soon|placeholder|stub` across `.md/.py/.sh/.json/.mjs` (excluding `.git`,
`__pycache__`) found **no TODO/FIXME/XXX/coming-soon markers and no
pass-only function bodies**. The only hits are exception handlers at
`install.py:64-65` (`except (OSError, NotImplementedError): pass` around
`os.symlink`) and `install.py:143-144` (`except OSError: pass` around `chmod`).
Untracked local junk (`__pycache__/`, `.DS_Store`) exists in the checkout but
nothing of it is tracked (`git ls-files` clean for those names; `.gitignore:1-2`,
`package.json:43-45` exclude them from packs).

## Classification definitions

- **working** — complete implementation/content; in-repo references resolve,
  or a documented external binary (`blender`, `ffmpeg`/`ffprobe`, `git`,
  `python3`) is required and its absence is handled.
- **stub** — real but thin: a short prompt/declaration that mostly delegates
  to systems not bound in this repo, or a manifest no code consumes.
- **placeholder** — template/example content meant to be replaced, or a
  docstring-only package marker.
- **unused** — complete on disk but no in-repo code path loads/calls it.
- **broken-reference** — references a file/skill/tool that does not exist in
  the repo (and is not gracefully optional), so following it as written fails.

Headline counts (55 rows in §1): **working 35 · stub 6 · placeholder 5 ·
unused 4 · broken-reference 5**.

Top 5 gaps:

1. The `vendor/` tree does not exist. All 46 upstream clones in
   `upstreams.json` are absent pre-bootstrap, yet most skill workflows name
   them as required steps (Tripo SDK, `rembg`, WhisperX, Kokoro, AudioCraft,
   earshot, HyperFrames, EL4CTEO skills, geometry-script, Wiggle 2, Expy Kit).
2. MCP is declared `required: true` (`plugin.json:6-12`) but b3 never names a
   tool, port, or client configuration. AOS already ships the same upstream
   under a different server name (`bdb_blender_mcp`), so the binding is
   undefined on both sides.
3. Blender-side code is unexecuted by the smoke test: `tests/smoke_test.py:186-191`
   only greps `tools/blender_lib/` source strings; `schemas/` has no consumer
   and `tools/blender_lib/svg_cutout_rig.py` has no Python caller in the repo.
4. `install.py` is destructive and network-heavy by default: it clones 25
   repos, executes a cloned upstream's `install.sh`, and `rmtree`s existing
   skill directories at the link target (`install.py:41-52`, `:114-123`).
5. AOS packaging is absent: all 6 skills lack the required `category`
   frontmatter key, and there is no `vendor/<pkg>/skills/` + `installer.js`
   wiring of the kind StyleSeed uses — agents/commands/hooks/tools/schemas
   would not be installed by that mechanism at all.

## 1. Component table

Line counts are physical lines in the checkout at audit time.

| # | Component | Class | Evidence |
|---|---|---|---|
| 1 | `skills/cartoon-studio/SKILL.md` (17) | stub | Complete 8-step prompt (`skills/cartoon-studio/SKILL.md:8-16`), but steps 3, 6, 7 delegate to `kokoro`, `whisperX`, `lemo-opuscar`, `ClaudeAnimationBase`, `audiocraft`, `earshot`, `HyperFrames` — all absent `vendor/` clones (`upstreams.json:33-55`, `:237-253`). Core `blender_lib` refs resolve. |
| 2 | `skills/farm-3d-studio/SKILL.md` (21) | stub | 21-line routing prompt; stack (`skills/farm-3d-studio/SKILL.md:9-18`) is `blender-mcp` + EL4CTEO + Tripo SDK + MPFB2/FreeMoCap + Expy Kit + Wiggle 2 + Scenario — every named system is an absent upstream clone. Only `assembly_guard.py` and `hooks/pre_asset_route.py` exist in-repo. |
| 3 | `skills/code-motion-hybrid/SKILL.md` (12) | stub | Shortest skill; 4-step workflow (`skills/code-motion-hybrid/SKILL.md:8-12`) names Remotion/Motion Canvas/Manim (absent clones, `upstreams.json:261-277`) and WhisperX/earshot. No executable content beyond `timeline.json` hand-off to present tools. |
| 4 | `skills/blender-2d5-set-builder/SKILL.md` (15) | working | Prompt-only by design, but every module it names exists in-repo: `assembly_guard.py`, `scene_preset.py` (`skills/blender-2d5-set-builder/SKILL.md:9-11`), `svg_cutout_rig.py` (`:14`). |
| 5 | `skills/blender-tripo-character/SKILL.md` (17) | broken-reference | Every execution step needs an absent upstream: `rembg`, `Tripo-Python-SDK`, `meshoptimizer`/`AutoRemesher`, `xatlas`/`Ucupaint`, Expy Kit, Wiggle 2 (`skills/blender-tripo-character/SKILL.md:12-17`; targets `upstreams.json:65-81`, `:163-203`). `hooks/pre_asset_route.py:42` only names them as strings. |
| 6 | `skills/video-audio-post/SKILL.md` (12) | broken-reference | Steps 1–4 require `kokoro`, `whisperX`, `audiocraft`, `earshot` (`skills/video-audio-post/SKILL.md:8-11`); none present, no fallback. Only final `tools/stitch_episode.py` + `hooks/pre_final_mux.py` exist. |
| 7 | `agents/motion-studio-director.md` (13) | stub | Orchestrator prompt; its `tools:` list (`agents/motion-studio-director.md:4`) names invented tool ids (`timeline_compiler`, `style_adapter`, `delegate`, `web_search`) that are scripts/delegation, not callable tools in any harness config in-repo. |
| 8 | `agents/set-and-anim-builder.md` (12) | broken-reference | `skills: [blender-2d5-set-builder, motion-design-skill]` (`agents/set-and-anim-builder.md:5`): `motion-design-skill` exists neither in b3 nor in AOS `skills/`/`vendor/` (only as uncloned target `upstreams.json:27-30`). `tools: [blender-mcp, ...]` (`:4`) uses a server name as a tool. |
| 9 | `agents/asset-rig-pipeline.md` (11) | stub | 11-line prompt; `tools: [pre_asset_route, run_blender_headless, read, write]` (`agents/asset-rig-pipeline.md:4`) are script names, body delegates to absent Expy Kit/Wiggle 2/Tripo SDK. Referenced b3 skills do exist (`:5`). |
| 10 | `agents/audio-caption-mixer.md` (11) | broken-reference | Mandates `earshot` output `audio/earshot_report.json` (`agents/audio-caption-mixer.md:10`) and Kokoro/AudioCraft/HyperFrames (`:3`) — all absent clones; no in-repo alternative produces that report. |
| 11 | `agents/visual-qa-critic.md` (12) | working | Prompt whose named tools exist: `tools/contact_sheet.py` (`agents/visual-qa-critic.md:9`), `tools/run_blender_headless.py`, plus frame-jump procedure (`:10-11`). |
| 12 | `commands/motion-studio.md` (13) | working | Delegates to present `skills/cartoon-studio/SKILL.md`; gates at `commands/motion-studio.md:6-11` are self-contained text. |
| 13 | `commands/scene-studio.md` (13) | working | Delegates to present `skills/farm-3d-studio/SKILL.md`; rig/QA gates (`commands/scene-studio.md:10-11`) reference in-repo hooks/tools. |
| 14 | `commands/hybrid-motion.md` (13) | working | Delegates to present `skills/code-motion-hybrid/SKILL.md`; headless invocation (`commands/hybrid-motion.md:12`) points at present `tools/run_blender_headless.py`. |
| 15 | `hooks/pre_asset_route.py` (71) | working | Stdlib router with EU/UK/KR guard (`hooks/pre_asset_route.py:8`, `:47-52`), 3 routes; exercised by smoke (`tests/smoke_test.py:61-75`). Routes name absent tools as strings only — the gate itself works. |
| 16 | `hooks/post_blender_audit.py` (56) | working | Pure-JSON validator (resolution/FPS/floating/overlap/rig gates, `hooks/post_blender_audit.py:12-36`); tested clean+bad paths in smoke (`tests/smoke_test.py:81-104`). |
| 17 | `hooks/pre_final_mux.py` (106) | working | Real `ffprobe` probe (`hooks/pre_final_mux.py:12-41`) + artifact/source/earshot/duration gates (`:44-89`); mock-probe and real-ffmpeg paths in smoke (`tests/smoke_test.py:142-207`). |
| 18 | `schemas/timeline.schema.json` (209) | unused | Valid JSON Schema (draft 2020-12, required keys at `schemas/timeline.schema.json:5-15`) but the only references in the repo are `plugin.json:49` and the `files` list `package.json:27`. `tools/timeline_compiler.py` never loads or validates against it. |
| 19 | `schemas/shot_metrics.schema.json` (59) | unused | Same pattern: valid schema (`schemas/shot_metrics.schema.json:5-11`), referenced only at `plugin.json:50` / `package.json:27`; `hooks/post_blender_audit.py` hand-codes its checks instead of using the schema. |
| 20 | `scripts/check-manifests.mjs` (114) | working | Zero-dep consistency check: versions across 4 manifests (`scripts/check-manifests.mjs:28-47`), license, listed-path existence (`:63-73`), skill frontmatter name/description presence (`:75-92`), forbidden-text scan (`:94-107`). Wired as `npm run check` (`package.json:49`). |
| 21 | `scripts/check-pack.mjs` (32) | working | Packs with npm, untars to a temp dir, runs `tests/smoke_test.py` from the packed copy (`scripts/check-pack.mjs:17-32`) — catches missing `files` entries. Part of `npm test` (`package.json:48`). Writes only under the OS temp dir. |
| 22 | `tools/blender_locate.py` (36) | working | `BLENDER_BIN` → PATH → macOS app → Windows Program Files (newest first) → Linux paths (`tools/blender_locate.py:19-36`). Used by `install.py:36` and `tools/run_blender_headless.py:18`. |
| 23 | `tools/run_blender_headless.py` (82) | working | Builds `blender -b [--blend] --python-exit-code 1 --python-expr <sys.path bootstrap> --python <script>` (`tools/run_blender_headless.py:37-47`), forces `LANG=en_US.UTF-8` (`:50`), optional post-audit (`:55-70`), JSON report with tail output. Raises a clear `FileNotFoundError` when no binary (`:22-24`). Not run this round (needs Blender). |
| 24 | `tools/timeline_compiler.py` (96) | working | Whisper-word slicing into shots (`tools/timeline_compiler.py:11-50`), pause-closing fix (`:52-58`), writes `timeline.json` + `REFERENCE.md` (`:85-92`). Fully exercised by smoke (`tests/smoke_test.py:106-131`, `:166-171`). |
| 25 | `tools/style_adapter.py` (51) | working | Parses hex palette + lens/f-stop from a `STYLE.md` via regex, emits Blender/HyperFrames tokens with fallbacks (`tools/style_adapter.py:11-35`). Tested at `tests/smoke_test.py:133-140`. |
| 26 | `tools/contact_sheet.py` (90) | working | FFmpeg `fps/scale/tile` sheet (`tools/contact_sheet.py:19-21`) plus optional frame-still/preview extraction (`:24-55`). Real-ffmpeg path tested in smoke conditional block. |
| 27 | `tools/stitch_episode.py` (101) | working | Cache-dir resolution + frame-range check (`tools/stitch_episode.py:19-38`), per-shot PNG→MP4, concat + audio mux (`:55-85`), then runs `pre_final_mux` gate unless `--skip-gate` (`:87-98`). Smoke tests the pure helpers only (`tests/smoke_test.py:174-184`). |
| 28 | `tools/blender_lib/__init__.py` (2) | placeholder | Docstring + `__future__` import only (`tools/blender_lib/__init__.py:1-2`); no exports. Works as a package marker, nothing more. |
| 29 | `tools/blender_lib/assembly_guard.py` (163) | working | Full bpy implementation: AABB overlap test (`tools/blender_lib/assembly_guard.py:49-58`), unexpected-overlap finder (`:69-87`), rig-weight audit (`:90-112`), `audit_all` exporter (`:115-163`). Imports `bpy`/`bmesh`/`mathutils` (`:6-8`) — only runnable inside Blender; smoke only greps it (§3). |
| 30 | `tools/blender_lib/incremental_render.py` (57) | working | SHA-256 shot cache (`tools/blender_lib/incremental_render.py:10-17`), dirty-shot render with scene-state restore (`:20-44`), look-sheet still (`:47-57`). Caller: template episode script. |
| 31 | `tools/blender_lib/motion_easing.py` (62) | working | Push-in + anticipation/overshoot keyframing with 4.5/5.2 action-layer compatibility shim (`tools/blender_lib/motion_easing.py:47-62`). Only in-repo caller is the template script. |
| 32 | `tools/blender_lib/scene_preset.py` (86) | working | Render config (EEVEE/Cycles, AgX), motivated key+practical lighting, DOF camera (`tools/blender_lib/scene_preset.py:10-86`). Caller: template script. |
| 33 | `tools/blender_lib/svg_cutout_rig.py` (175) | unused | Complete implementation (flat unlit material `:13-24`, outline via `curve.data.offset` `:145`, contact shadow `:160-175`) but **no Python file in the repo imports it**. Only mentions: two skills, a string in `hooks/pre_asset_route.py:51`, and a source-grep assertion (`tests/smoke_test.py:189-190`). The template Blender script imports the other four `blender_lib` modules but not this one. |
| 34 | `bin/b3-blender-studio.mjs` (170) | working | Zero-dep CLI: `doctor` (blender/python/ffmpeg/ffprobe presence + Blender ≥4.5 warn, `bin/b3-blender-studio.mjs:48`, `:110-128`), `install` delegating to `install.py` (`:130-143`), `path`/`--version`/`--help`. Registered as package bin (`package.json:6-8`). |
| 35 | `episodes/_template/script.md` (5) | placeholder | 3-line example script skeleton (`episodes/_template/script.md:1-5`); obviously template content. |
| 36 | `episodes/_template/sources.md` (4) | placeholder | Two `example.org` placeholder sources (`episodes/_template/sources.md:3-4`). |
| 37 | `episodes/_template/shotlist_draft.json` (48) | placeholder | Functional template input (smoke feeds it to the compiler), but `style_ref` (`episodes/_template/shotlist_draft.json:10`) and `blend_file` (`:24`) point at files that do not exist in the repo. |
| 38 | `episodes/_template/scripts/01_smoke_test_set.py` (37) | working | Real headless Blender script: builds floor/prop/strut, lighting, camera, push-in, look sheet, audit export (`episodes/_template/scripts/01_smoke_test_set.py:15-37`); imports resolve to present `blender_lib` modules. Output dir `qa/` is created by the lib functions. Not run this round. |
| 39 | `install.py` (152) | working | Complete cross-platform installer — see §2 for why "working" still needs a gate before any real-HOME run. |
| 40 | `install.sh` (3) | working | Thin wrapper: `exec python3 "$(dirname)/install.py" "$@"` (`install.sh:3`). Diverges from `bin/` only in hardcoding `python3` (no `python`/`py -3` fallback). |
| 41 | `bootstrap_upstreams.py` (86) | working | Manifest-driven `git clone --depth 1` with region guard, exists-skip, dry-run, failure-tolerant summary (`bootstrap_upstreams.py:40-82`). See §2. |
| 42 | `bootstrap_upstreams.sh` (3) | working | Thin wrapper, same `python3` hardcoding (`bootstrap_upstreams.sh:3`). |
| 43 | `upstreams.json` (304) | working | Well-formed manifest: 46 entries in 6 tiers (`upstreams.json:5-302`); consumer exists (`bootstrap_upstreams.py:28`). Caveats in §5: only 1/46 entries carry a `license` field, none pin a commit/branch, all `target`s are absent pre-bootstrap. |
| 44 | `plugin.json` (74) | stub | Declarative manifest (modes `:14-42`, hooks/schemas/skills/agents/tools `:43-73` — all listed paths exist). But: the `mcp_dependencies` key (`:6-12`) is a non-standard extension no code in-repo reads (only version/license/path checks in `scripts/check-manifests.mjs`), `tools` omits `blender_locate.py`/`blender_lib/`, and nothing executes it. |
| 45 | `package.json` (51) | working | npm manifest for `@hybridlabor-api/aos-blender-studio`, `files` allowlist with pycache exclusions (`package.json:19-46`), `test` = smoke + both check scripts (`:48`). Note `publishConfig.access: public` (`:9-11`). |
| 46 | `.claude-plugin/plugin.json` (39) + `marketplace.json` (18) | working | Claude-plugin packaging: skills/agents/commands listed with `./` prefixes, marketplace `source: "./"`; versions agree at 1.1.2 across all four manifests (checked by `scripts/check-manifests.mjs:28-47`). |
| 47 | `tests/smoke_test.py` (238) | working | See §3. Complete, mostly temp-dir-isolated; the only in-tree writes are `__pycache__` from `py_compile`. |
| 48 | `README.md` (39) | working | Quick start matches the scripts (`README.md:10-29`); MCP add-on install is a manual in-Blender step (`:17-18`). |
| 49 | `AGENTS.md` (29) | working | Execution contract + production rules (`AGENTS.md:4-29`); everything it mandates maps to present tools/hooks. |
| 50 | `BUILD_PROMPT_FOR_AGENT.md` (19) | placeholder | Handoff checklist for a future integration (`BUILD_PROMPT_FOR_AGENT.md:5-19`); its expected outputs (`qa/look_set_a_block.png`, `qa/audit_smoke.json`, `:17`) do not exist yet and one step wires `plugin.json` into an AOS registry that does not read it (`:13`). |
| 51 | `CHANGELOG.md` (36) | working | Accurate 1.1.0–1.1.2 history of packaging and fixes. |
| 52 | `LICENSE` (201) + `NOTICE` (4) | working | Apache-2.0 text; `NOTICE:3-4` correctly states upstreams keep their own licenses — but see §5 on missing per-upstream licence data. |
| 53 | `.forgejo/workflows/release.yml` (61) | working | Complete tag-triggered npm publish workflow with dry-run default (`:5-12`), version/tag match gate (`:41-45`), `npm test` (`:48`). Runner label `netcup-build` and token secret are unverifiable from static reading. |
| 54 | `vendor/` (absent) | broken-reference | All 46 `upstreams.json` targets (`vendor/skills/...`, `vendor/mcp/blender-mcp`, `vendor/addons/...`, `vendor/sdks/...`, `vendor/audio/...`, `vendor/video/...`) are missing. `install.py:115` expects `vendor/skills/el4cteo-blender-skills/install.sh`; 5 of 6 skills and 3 of 5 agents reference content under it. |
| 55 | `__pycache__/`, `.DS_Store` (untracked) | unused | Present in the checkout working tree, untracked in git, excluded by `.gitignore:1-2` and `package.json:43-45`. Noise only — but a naive copy of the tree would ship them. |

## 2. install.py side effects (and the shell wrappers)

`install.py` (152 lines, stdlib only) — every write/network/exec, in run order:

| Step | Side effect | Evidence |
|---|---|---|
| Binary gate | Reads PATH only; **returns 1 without changing anything** if `git`/`python3`/`ffmpeg`/`ffprobe` missing (non-dry-run). | `install.py:22`, `:90-98` |
| Blender probe | Imports `tools/blender_locate.py` (inserts `tools/` into `sys.path`); prints the found binary, warns if none. Installs nothing; Blender absence is non-fatal. | `install.py:34-38`, `:100-108` |
| Upstream clone (default ON) | Unless `--skip-clone`: runs `bootstrap_upstreams.py --tiers core_skills blender_addons_and_libs` as a subprocess with `check=True`. That performs `git -c core.longpaths=true clone --depth 1 <repo> <target>` for each of 8 + 17 = **25 repos**, creating `PLUGIN_DIR/vendor/...` trees (`bootstrap_upstreams.py:54-68`). Targets that already exist are skipped (`:55-58`); per-repo failures are collected and install continues (`:70-74`). **Network: 25 HTTPS git clones.** EU/UK/KR guard applies to the `region_restricted_optional` tier only (not in the default tiers — Hunyuan3D-2 is not cloned by default). | `install.py:24`, `:76-80`, `:110-112`; `bootstrap_upstreams.py:61` |
| EL4CTEO installer (conditional) | If `vendor/skills/el4cteo-blender-skills/install.sh` exists after cloning, executes it with `bash`, `check=True`. **This runs arbitrary freshly-cloned upstream code** — its contents are not in this repo and cannot be audited here. | `install.py:114-123` |
| Skill linking (the main HOME writes) | For each of the 6 skills: `link_dir(PLUGIN_DIR/skills/<s>, ~/.claude/skills/<s>)` and `link_dir(..., ~/.agents/skills/<s>)` (`install.py:86-88`, `:125-129`). `link_dir` (`:55-73`): creates parent dirs (`mkdir -p`), then **`_remove_existing` deletes whatever is at the destination first** — symlink `unlink`, junction `rmdir`, or full **`shutil.rmtree` of an existing directory** (`:41-52`) — then symlinks (fallback: Windows `mklink /J`, then `shutil.copytree`). A pre-existing real skill directory at either target is destroyed without backup or prompt. | `install.py:41-73`, `:125-129` |
| chmod | On non-Windows, adds execute bits (`\| 0o111`) to `hooks/*.py`, top-level `tools/*.py` (not `tools/blender_lib/*.py`), and all `*.sh`/`*.py` in the plugin root. Errors swallowed. | `install.py:138-144` |
| Smoke test | Runs `tests/smoke_test.py` as a subprocess with `check=True` (inherits the real environment/HOME — but the smoke test's own install checks use `--dry-run` under a temp HOME, §3). | `install.py:146` |

Explicitly **absent** from `install.py`/`bootstrap_upstreams.py`: no `pip`/`npm`/
package-manager installs, no writes outside (a) `~/.claude/skills`, (b)
`~/.agents/skills`, (c) `<plugin-dir>/vendor/...`, (d) chmod in the plugin dir.
`--dry-run` (`install.py:30`, `:57-58`, `:78-79`, `:132-136`) prints the plan and
changes nothing — verified consistent with the smoke test's assertion at
`tests/smoke_test.py:231`.

`install.sh` (3 lines) and `bootstrap_upstreams.sh` (3 lines) add nothing:
`exec python3 "<sibling>.py" "$@"`. One divergence from `bin/b3-blender-studio.mjs`
(which tries `python3`, `python`, `py -3` — `bin/b3-blender-studio.mjs:95-104`):
the shell wrappers assume `python3` on PATH, so they fail on a Windows setup
without it. `bin/... install` (`:130-143`) just forwards to `install.py` with
cwd = package root.

## 3. Smoke test assessment (`tests/smoke_test.py`, 238 lines)

What it actually checks (12 numbered blocks; `checks_passed` ends at 13 because
block 4 increments twice and the ffmpeg block increments even when skipped):

1. **Manifests/JSON** — every non-vendor JSON parses; the 4 installer scripts exist (`tests/smoke_test.py:35-42`).
2. **Syntax** — `py_compile` on every own `.py`; `bash -n` on root `*.sh` if a working bash is found, else SKIP (`:44-58`).
3. **Route guard** — `pre_asset_route.py` subprocess: hard-surface→CAD, character+`--prefer-local`+EU+fake `TRIPO_API_KEY`→Tripo with "Hunyuan3D-2 blocked", 2D→SVG planes (`:60-75`).
4. **Audit hook** — clean report passes, bad report (floating + overlap + 2 rig violations) exits 2 with exactly 4 errors (`:80-104`).
5. **Timeline compiler** — template draft + mock Whisper JSON → `timeline.json`/`REFERENCE.md` in a temp dir; asserts frames 0–57 (`:106-131`).
6. **Style adapter** — temp `STYLE.md` → tokens with lens 35 / f-stop 2.0 (`:133-140`).
7. **Pre-mux gate** — in-process `validate_episode` with a lambda probe: missing artifacts (2 errors), earshot-fail, pass, duration-range, audio/video-skew cases; plus a timeline gap-closing assertion (`:142-172`).
8. **Stitch helpers** — cache resolution and frame-range verification against temp fake PNGs, no actual stitching (`:174-184`).
9. **blender_lib wiring (string grep only)** — asserts substrings `find_unexpected_overlaps(`, `verify_overlap(`, `make_flat_unlit_material(`, `outline_curve.data.offset` exist in source (`:186-191`). The bpy modules are **never imported or executed**.
10. **FFmpeg E2E (conditional)** — if `ffmpeg`+`ffprobe` exist: generates a 56 s black 1080×1920 clip into the temp dir, runs `contact_sheet.py` and the `pre_final_mux.py` CLI for real (`:193-207`). If absent, silently skipped but still counted as passed.
11. **Installer compile** — `py_compile` on `install.py` + `bootstrap_upstreams.py` (`:209-212`).
12. **Installer dry-runs under a fake HOME** — `TemporaryDirectory` set as `HOME`/`USERPROFILE` in the subprocess env; runs `bootstrap_upstreams.py --dry-run` and `install.py --dry-run --skip-clone`, asserts exit 0 and that no `.agents`/`.claude` appeared (`:214-232`).

What it writes/executes:

- **Writes**: all functional outputs go to `tempfile.TemporaryDirectory` (`:77`, `:214`) and vanish. The one in-tree side effect is `py_compile` (`:46`, `:210-211`), which drops `__pycache__/*.pyc` next to sources — this is exactly the untracked `__pycache__` litter present in the checkout.
- **Executes**: hook/tool CLIs via `sys.executable` (`:17-21`), `bash -n`, and (conditionally) `ffmpeg`. No network calls.
- **Blender/MCP needed? No.** Neither `bpy` nor any MCP server is touched; the Blender template script (`episodes/_template/scripts/01_smoke_test_set.py`) is not invoked. The docstring says so (`tests/smoke_test.py:2`).
- **Safe under a dedicated test HOME later? Yes, with one caveat.** The installer section already demonstrates the safe pattern (inline temp `HOME`/`USERPROFILE`, dry-run flags, no-leak assertion at `:231`). Running the whole file under a dedicated test HOME set inline in the same command would be safe for HOME purposes; the residual write is `__pycache__` in the (copied/worktree) source tree, so run it from a disposable copy. Not run this round, per instructions.

## 4. MCP dependency

Declaration: `plugin.json:6-12` — `mcp_dependencies: [{name: "blender-mcp",
repo: "https://github.com/ahujasid/blender-mcp", required: true}]`. The same repo
is also a default-tier upstream clone target `vendor/mcp/blender-mcp` with role
"reference only if already installed" (`upstreams.json:59-63`).

What b3 assumes:

- **Server name**: only the literal `blender-mcp` — `AGENTS.md:4` ("use the active
  `blender-mcp` bridge"), `skills/farm-3d-studio/SKILL.md:9`, and as a pseudo-tool
  in `agents/set-and-anim-builder.md:4`. No other server identity is named.
- **Tool names**: none. A full-text scan finds no MCP tool identifiers (no
  `execute_python`, no scene-query calls) anywhere in b3 skills/agents/commands/
  tools. The Python in `tools/` contains **no MCP client code at all** — every
  tool shells out to the `blender` binary or `ffmpeg` instead.
- **Ports/hosts**: none mentioned anywhere in b3 (no `9876`, no `localhost`).
- **Human setup**: `README.md:17-18` — install the add-on in Blender via
  Edit → Preferences → Add-ons → Install from Disk (explicitly *not* copying
  into `scripts/addons` while Blender runs), enable it, then
  N-panel → BlenderMCP → Connect. `BUILD_PROMPT_FOR_AGENT.md:13` says "verify
  existing ahujasid/blender-mcp connectivity" — i.e. pre-installed, not installed
  by b3.

What breaks without it:

- The **interactive** path only: MCP-driven blocking/inspection
  (`AGENTS.md:4`), farm-studio blockout (`skills/farm-3d-studio/SKILL.md:9`),
  and the set-and-anim-builder agent's Blender work. There is no documented
  fallback or degradation note in any skill.
- Everything deterministic keeps working: headless rendering
  (`tools/run_blender_headless.py`), all hooks except audit-data production,
  timeline/style/contact-sheet/stitch tools, the smoke test, and both check
  scripts. The audit JSON that `hooks/post_blender_audit.py` consumes is
  produced by `blender_lib` inside Blender, not by MCP.
- In AOS terms: the worktree already bundles this exact upstream at
  `AOS:mcps/blender-mcp/` (see `AOS:mcps/blender-mcp/UPSTREAM:1`, MIT) and
  registers it as **`bdb_blender_mcp`** (`AOS:mcp_config.json:76-78`, command
  `uv --directory __MCPS_DIR__/blender-mcp run mcp-for-blender`, env
  `BLENDER_HOST=127.0.0.1`; upstream default port 9876 at
  `AOS:mcps/blender-mcp/src/blender_mcp/server.py:57-58`). So an integration
  must (a) reuse that copy instead of cloning a second one into
  `vendor/mcp/blender-mcp`, and (b) resolve the name mismatch
  (`blender-mcp` in b3 text vs `bdb_blender_mcp` in AOS config) plus the
  unspecified tool surface. Cloning per `upstreams.json` would also float on
  unpinned HEAD.

## 5. AOS packaging gaps

### 5.1 The 6 b3 skills vs the AOS validator contract

Validator rules (`AOS:scripts/validate-skills.mjs`): frontmatter must carry
`name`, `description`, `category` (`:18`, enforced `:401-405`, error `E-FM02`);
`name` must be spec-valid (lowercase/hyphen, ≤64) (`:25-31`) and equal its
directory (`:417-422`, `E-FM04`); `description` budget is 250 chars, overage is a
warning `W-DESC01` (`:33`, `:430-434`); `category` must be one of
`design-ui-ux | engineering-method | media-eventtech | bdb-core | saas-ops |
library | engineering-hardware | business-ops` (`:14-17`, `E-FM03` at `:447-452`).

Measured against b3 (`skills/<name>/SKILL.md:2-3` in each):

| Skill | name == dir | spec-valid name | description chars (≤250) | category |
|---|---|---|---|---|
| blender-2d5-set-builder | pass | pass | 132 pass | **missing** |
| blender-tripo-character | pass | pass | 153 pass | **missing** |
| cartoon-studio | pass | pass | 145 pass | **missing** |
| code-motion-hybrid | pass | pass | 180 pass | **missing** |
| farm-3d-studio | pass | pass | 178 pass | **missing** |
| video-audio-post | pass | pass | 131 pass | **missing** |

No description contains a plain-scalar `": "` (the `E-YAML04` shape,
`AOS:scripts/validate-skills.mjs:137-143`), so no quoting repair is needed
beyond adding the key. Under the AOS routing table (`AOS:AGENTS.md`, "Show
control, media, 3D → `media-eventtech`"), `category: media-eventtech` is the
narrowest fit for all six; whether to split any of them is an open question
below. Note the validator only scans the main `skills/` tree
(`AOS:scripts/validate-skills.mjs:12`, `:187-189`); vendor skills are merely
added to the known-name set (`:366-379`) — but both existing vendor packages
carry `category` anyway, so conforming is the established pattern regardless.

Also missing vs AOS attribution rules: b3 skills carry no `source:` field, and
`upstreams.json` records a licence for only 1 of 46 entries
(`el4cteo-blender-skills`, MIT, `upstreams.json:10`) — the rest would each need
a `THIRD_PARTY_NOTICES.md` entry with the upstream's real licence before any
clone is shipped or installed by default.

### 5.2 How an existing opt-in vendor package is wired (StyleSeed)

- Payload: `AOS:vendor/styleseed/package.json:1` — a 1-line private marker
  (`@hybridlabor-api/aos-styleseed`, `private: true`, MIT, listing its 8 skills);
  skills live at `AOS:vendor/styleseed/skills/<name>/SKILL.md` (plus `examples/`
  assets), each with `name`/`description`/`category: design-ui-ux` frontmatter.
- Installer: `AOS:installer.js:2700-2725` `installVendorSkills(pkg, label)`
  copies every `vendor/<pkg>/skills/*` leaf (dirs containing `SKILL.md`) to
  `~/.agents/skills` and every detected harness destination via
  `syncSkillEntry`; dry-run prints the plan instead (`:2707-2710`).
- Module registration: `AOS:installer.js:2740-2742` `installStyleseed()` wrapper;
  menu entry `{id: 'styleseed', ...}` at `AOS:installer.js:7886`; exported for
  tests at `AOS:installer.js:9506-9507` (`installStyleseed`, `styleseedSourceDir`).
- Notice: `AOS:THIRD_PARTY_NOTICES.md:273` records the upstream, licence, and
  the opt-in install path. The Rust+Tauri package (`AOS:installer.js:2727-2737`)
  shows the fuller pattern when a package also needs side effects: vendor
  skills **plus** a CLI install and MCP registration.

### 5.3 What an opt-in b3 vendor package would need

1. **Skill payload**: `vendor/b3-blender-studio/skills/<6>/SKILL.md` with
   `category: media-eventtech` (assumed) added; names/descriptions already pass.
   No name collisions exist in the worktree `skills/` or `vendor/*/skills/`.
2. **Package marker**: `vendor/b3-blender-studio/package.json` mirroring
   StyleSeed's (private, Apache-2.0, skill list in the description).
3. **Installer wiring**: an `installB3BlenderStudio()` calling
   `installVendorSkills('b3-blender-studio', 'B3 Blender Studio')`, a menu entry
   in `promptOptionalModules` next to `styleseed` (`AOS:installer.js:7886`), and
   exports beside `AOS:installer.js:9506-9507`. Deciding whether to record
   uninstall copies like `rustauri` does (`AOS:installer.js:2717`) is open.
4. **Beyond-skills payload (the structural gap)**: `installVendorSkills` copies
   *only* skills. b3's value also lives in `agents/` (5), `commands/` (3),
   `hooks/` (3), `tools/` + `blender_lib/`, `schemas/`, `bin/`, `scripts/`,
   `episodes/_template/`, and the check scripts — none of which that mechanism
   installs. Options: extend the module function (as `installRustauri` extends
   it with CLI+MCP steps) to place tools/hooks where skills can reference them,
   or vendor the whole plugin tree and point skills at it. `install.py`'s
   current approach (symlink skills into `~/.claude/skills` + `~/.agents/skills`
   only, `install.py:87-88`) also misses the other harness destinations the AOS
   installer syncs to.
5. **MCP**: declare the dependency against the already-bundled
   `AOS:mcps/blender-mcp/` / `bdb_blender_mcp` registration (§4) — gate or warn
   when absent, à la `registerTauriPilotMcp` — rather than cloning a second
   copy. Resolve the `blender-mcp` vs `bdb_blender_mcp` naming and document the
   actual tool surface the skills assume.
6. **Upstreams**: do not clone the 46-repo manifest by default. If offered, it
   needs its own explicit opt-in: region guard (`B3_REGION`), per-repo licence
   fields + `THIRD_PARTY_NOTICES.md` entries, pinned commits (currently
   floating HEAD URLs), and a decision on the EL4CTEO `install.sh` execution
   (`install.py:121`) — running freshly cloned code should never be a syllabus
   default.
7. **Agents/commands cleanup**: fix `agents/set-and-anim-builder.md:5`
   (`motion-design-skill` does not exist) and the invented `tools:` ids in
   agent frontmatter before registering agents; commands (3) are register-ready.
8. **Tests**: the smoke test assumes the full plugin layout (hooks/tools/
   episodes/installers all present), so it only works if the whole tree is
   vendored, not skills-only. `scripts/check-manifests.mjs` likewise expects
   `.claude-plugin/` + root `plugin.json`. Decide whether the Claude-plugin/
   npm packaging stays as a standalone distribution or is dropped inside AOS
   to avoid two registries claiming the same skills.

## Open questions

1. Category: is `media-eventtech` right for all six skills, or should e.g.
   `code-motion-hybrid` / `video-audio-post` split toward another category?
2. Scope of the vendor package: skills only (StyleSeed parity), or the full
   plugin (tools/hooks/agents/commands/schemas)? Who owns placing `tools/` and
   `hooks/` on disk and on `sys.path` for episode scripts?
3. MCP binding: reuse `bdb_blender_mcp` as-is and rewrite b3 text to that name,
   or register an alias `blender-mcp`? Which concrete MCP tools do the skills
   actually require (none are named today)?
4. Defaults: should the 25 default-tier clones (and the EL4CTEO `install.sh`
   execution) be in scope for an AOS opt-in module at all, or replaced by
   "clone on first use" documentation? Pin SHAs before any clone-by-default.
5. `install.py` behaviour: is the `rmtree`-on-overwrite linking
   (`install.py:49-52`) acceptable under AOS installer conventions (backup/
   manifest/retire machinery), or must linking go through `syncSkillEntry`?
6. Packaging identity: keep the standalone npm/Claude-plugin distribution
   (`plugin.json`, `.claude-plugin/`, `package.json` bin) alongside the AOS
   vendor copy, or is AOS the single home going forward?
7. Schemas: wire `schemas/` into `timeline_compiler.py`/
   `post_blender_audit.py` validation, or delete the duplicate hand-coded
   checks? Same question for giving `svg_cutout_rig.py` a real caller (extend
   the template Blender script) vs documenting it as public API.
