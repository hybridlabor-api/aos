# b3-blender-studio — AOS vendor package

Opt-in vendor package for AOS. It is **not** installed by default and nothing
in AOS depends on it until a user selects it.

- Install: `-y --modules=b3-blender-studio`, or `aos package install b3-blender-studio`
- Upstream: local project `~/dev/bdb-dev/b3-blender-studio` (see `plugin.json`
  in this directory), Apache-2.0. `LICENSE` and `NOTICE` are vendored here.
- What the installer syncs: the skills under `skills/` (via the same
  `installVendorSkills` mechanism as StyleSeed). The rest of this tree
  (`tools/`, `hooks/`, `commands/`, `agents/`, `scripts/`, `bin/`) ships in
  the repo as reference/runtime material next to the skills; the AOS module
  installer does not copy it into skill destinations.

## What this package is

An ECC-style Blender workflow plugin: 2.5D/3D motion-studio skills, commands,
hooks, and headless Python tools for building and QA-ing animated shorts —
set building (`tools/blender_lib/`), timeline compilation, style tokens,
contact sheets, episode stitching, and pre-render / pre-mux gates.

Only the audited-working parts were vendored (audit:
`production_artifacts/aos-skills-tools-integration/phase3-b3-audit.md`):

- Included: `skills/blender-2d5-set-builder` (working);
  `skills/cartoon-studio`, `skills/farm-3d-studio`,
  `skills/code-motion-hybrid` (stub — see inventory below);
  `agents/visual-qa-critic` (working); all three `commands/` (working);
  all three `hooks/` (working); `tools/*.py` and `tools/blender_lib/`
  except `svg_cutout_rig.py` (working); `scripts/`, `bin/` (working);
  `plugin.json`, `package.json`, `upstreams.json`, `LICENSE`, `NOTICE`,
  `README.md`.
- Excluded — broken-reference (audit): `skills/blender-tripo-character`,
  `skills/video-audio-post`, `agents/set-and-anim-builder`,
  `agents/audio-caption-mixer`. Their execution steps need upstream clones
  that are not vendored here, so shipping them would ship instructions that
  fail as written.
- Excluded — unused (audit): `schemas/timeline.schema.json`,
  `schemas/shot_metrics.schema.json` (no consumer in the upstream code),
  `tools/blender_lib/svg_cutout_rig.py` (no Python caller upstream; two
  vendored skills still mention it by name — see gaps in the Phase 3 report).
- Excluded — stub with no working-component reference (audit):
  `agents/motion-studio-director`, `agents/asset-rig-pipeline`.
- Excluded — placeholder / noise: `episodes/_template/` text templates,
  `BUILD_PROMPT_FOR_AGENT.md`, `__pycache__/`, `.DS_Store`, `.git/`.
- Not vendored (outside the instructed copy set): `tests/smoke_test.py`,
  `episodes/_template/scripts/01_smoke_test_set.py`, `.claude-plugin/`,
  `AGENTS.md`, `CHANGELOG.md`, `.forgejo/workflows/release.yml`, and the
  upstream installer scripts (see warning below). Because of this,
  `package.json`'s `files` allowlist and `plugin.json` still name paths that
  do not exist in this trimmed copy (`install.py`, `tests/`,
  `.claude-plugin/`, the excluded skills/agents/schemas above). Both files
  are kept verbatim from upstream — AOS does not consume them as registries —
  and `scripts/check-manifests.mjs` / `scripts/check-pack.mjs` therefore do
  not pass against this trimmed tree alone.

## MCP contract (boundary decision)

Reuse the existing AOS registration. Do not register a second Blender MCP
server for this package.

- Server: `bdb_blender_mcp` — the bundled ahujasid/blender-mcp ("MCP for
  Blender") at `mcps/blender-mcp/` in this repo. On Blender >= 5.1 the
  existing exclusive pick to the official Blender Lab server
  (`bdb_blender_official_mcp` in `mcp_picks.json`) still applies unchanged.
- Dormant: `mcps/blender-mcp-server/` (djeada/blender-mcp-server) stays
  unregistered and package-excluded, exactly as the installer already treats
  it. It is not a live fallback.
- Lanes: headless `blender -b` (via `tools/run_blender_headless.py`) is the
  production lane and needs no MCP server at all. The MCP session is the
  exploratory lane only — inspecting or trying a look in an open Blender
  window — and anything learned there must be carried back into the
  episode scripts / shot specs.
- b3 names no MCP tool functions; it works through scripts. Consume the MCP
  server by its `bdb_blender_mcp` key and its runtime `tools/list`, never by
  cloning ahujasid/blender-mcp into a `vendor/` tree inside an AOS checkout.

## Prerequisites NOT vendored

- Blender itself (4.5+ per upstream; `tools/blender_locate.py` /
  `bin/b3-blender-studio.mjs doctor` probe for it). Also `ffmpeg`/`ffprobe`
  and `python3` for the post tools.
- The 46 upstream clones listed in `upstreams.json` (Tripo SDK, rembg,
  WhisperX, Kokoro, AudioCraft, earshot, EL4CTEO skills, Expy Kit, Wiggle 2,
  `vendor/mcp/blender-mcp`, …) are **absent** and stay external/manual. They
  keep their own licences; only 1 of 46 upstream entries carries a licence
  field upstream, none pin a commit, and pinned SHAs plus per-upstream
  licence records are future work before any of them is cloned by default.

## Warning: upstream `install.py` is NOT used by AOS

The upstream `install.py` / `install.sh` / `bootstrap_upstreams.*` are
deliberately **not** vendored and must not be run as the AOS mechanism.
Upstream `install.py` clones 25 repos by default, executes a freshly cloned
upstream's `install.sh`, and `rmtree`s existing skill directories under
`~/.claude/skills` and `~/.agents/skills` before symlinking. AOS replaces
that with its own installer sync (`installVendorSkills` /
`syncSkillEntry`, backup- and manifest-aware). Likewise,
`bin/b3-blender-studio.mjs` is vendored as-is; its `install` subcommand
delegates to the absent upstream `install.py` — do not use it inside AOS.

## Stub / placeholder inventory (from the audit)

Included stubs/placeholders, and the working component that references them:

| Component | Class | Referenced by |
|---|---|---|
| `skills/cartoon-studio/SKILL.md` | stub | `commands/motion-studio.md` (working), upstream `README.md` (working) |
| `skills/farm-3d-studio/SKILL.md` | stub | `commands/scene-studio.md` (working) |
| `skills/code-motion-hybrid/SKILL.md` | stub | `commands/hybrid-motion.md` (working) |
| `plugin.json` | stub | `scripts/check-manifests.mjs` (working); kept verbatim, still lists excluded paths (see above) |
| `tools/blender_lib/__init__.py` | placeholder | package marker for the working `tools/blender_lib/` modules |

Each stub skill delegates several steps to the absent upstream clones listed
in `upstreams.json`; those steps fail until the prerequisites above are
provided manually. The deterministic core (headless runner, `blender_lib`
set builders, hooks, timeline/style/contact-sheet/stitch tools) works
without them.

## Shot specs

`references/shot-specs.md` adapts the declarative JSON shot-spec method
(validate before you render) for use alongside this package's script-based
builders. Attribution: digitalsamba/agent-video-toolkit `docs/blender.md`
(MIT), summarised in own words.
