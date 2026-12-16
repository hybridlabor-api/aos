# AOS Phase 3 (Blender) — JSON shot specs and MCP boundary

Status: research/design note only. No code changes, no integration, no
registration changes are made or authorised by this note.

This note answers two questions for Phase 3:

1. How does the declarative JSON shot-spec method (validate before you
   render) work, summarised in own words?
2. Which Blender MCP server should Phase 3 wire to — the bundled
   `mcps/blender-mcp-server/`, the bundled `mcps/blender-mcp/`, or the
   server that `b3-blender-studio` declares it needs — and where do the
   boundaries between transport, workflows, and install/bootstrap sit?

Method source: digitalsamba/agent-video-toolkit docs/blender.md (MIT) — summarized in own words, no code copied.

## 1. The JSON shot-spec method (own-words summary)

### 1.1 Core idea

A scene is described once as a single declarative JSON file (the *shot
spec*): who is in it, where they are, what they do and when, and how each
shot is filmed. The scene is then rebuilt from that file on every run —
nothing is hand-edited live in Blender as the source of truth. The same
spec therefore produces the same film (or the same set of clips) on any
machine with Blender installed, which is what makes the method usable by
an agent unattended: no window, no add-on, no socket has to be open.

Three layers are kept apart, because most work and most confusion live in
the middle one:

- **Model** — a static mesh with colours. It cannot move. It is either
  built from a JSON character description (the "clay cast") or imported
  from a generated/external model file (`.glb`, `.gltf`, `.obj`, `.fbx`,
  `.stl`).
- **Rig** — the shared skeleton, face, fingers, and named motion verbs
  (things like `walk`, `sit_down`, `carry`, `sip`, `type`, `look`,
  `lean`, `expression`) that seat any model and act it. A verb is written
  once and works on every character; a rig fault is fixed once in the
  shared library, not per film.
- **Render** — one spec places rigged characters and props in a set,
  places cameras, keys the acting, and draws every frame. Renders are
  slow and disposable: change a number in the spec, re-render the shot.

Two kinds of note follow from this split. "Hold that look longer" is a
spec change (a number). "The mug goes through the table" is a rig change
(fix the shared library, prove it on two bodies, re-render). Mixing the
two up is the expensive mistake the method is designed to prevent.

A live MCP session on an already-open Blender window is a different job,
useful for trying a look with a person watching. Anything learned there
(a pose, a light, a camera angle) must be carried back into the spec or
the rig library, because the next build/check overwrites the `.blend`
file. The built scene file is build output: useful to open and scrub when
a number does not explain a frame, never to be treated as the result.

### 1.2 Field structure (paraphrased)

A spec is one JSON object. The field groups below are the grammar the
builder consumes; optional groups are omitted for leaner scenes (a
product stage has no cast and no beats).

| Field | Meaning | Notes |
|---|---|---|
| `title` | Human-readable film/stage name | Free text. |
| `fps` | Frames per second of the whole spec | Integer. Must match the host composition (e.g. a Remotion timeline) and any screen-video asset (see §1.4). |
| `resolution` | Output frame size as `"WxH"` | String like `"1920x1080"` or `"1080x1920"`. Camera placement depends on the frame shape, so checks use the spec's own resolution. |
| `engine` | Render engine | Default is the fast real-time engine (EEVEE); the physically traced engine (Cycles) is roughly ten times slower per frame. |
| `look` | Colour/exposure grade | View transform (e.g. the default AgX look vs `Standard` for colour-accurate screen content), named look (e.g. `"AgX - Punchy"`), and `exposure` (a stop-like offset such as `-0.9`). |
| `set` | The place | `kind` selects the set (`desk_room`, `desk` without room for transparent renders, `lecture_hall`, `kitchen`, `living_room`, `pub`, `studio` for products). A set brings its room/furniture, its lights, and standing/sitting marks. `set` may also carry a `palette` (e.g. `backdrop` hex colour for the studio cyclorama) and a `screen` block describing on-screen content (title, bars, alerts) for desk sets. |
| `set.props[]` | Things a character or camera deals with | Each prop has `id`, `kind` (`phone`, `card`, `model`, `logo`, …), and kind-specific fields: screen `image`/`video` for phone/card, `file` + `size` (metres) for an imported model, `at: [x, y]` placement and `turn` (degrees). |
| `cast[]` | The characters | Each member has an `id` and a `kind` (built-in clay character, or a fitted character from a generated model). A clay character is fully described by named choices plus hex colours — body, face, hair, clothes, accessories — and a `seed` that fills any omitted choice deterministically. A reusable character can be referenced by name (`"from"`) with override fields beside it to re-costume it. |
| `shots[]` | Camera programme | Each shot has `id`, `dur` (seconds), `type`, and usually a `subject` (cast id, prop id, or `screen`). Types include framing shots (`wide`, `medium`, `closeup`, `side`, `front_wide`, `insert`, `over_shoulder`) and moving/product shots (`orbit`, `reveal`, `pull_out`, `push_in`, `product`, `ident`). Optional camera parameters: `az` / `az_to` (azimuth start/end, degrees), `elev` (degrees), `shake`. Framing distance is derived from the subject's size; the solver moves a failing camera before failing the shot. |
| `beats[]` | Acting on a timeline | Each beat has `at` (when it starts), `do` (verb name), plus verb parameters (`speed`, `amount`, `target`, `face`, `pose`, `text`, `dur`, …) and optionally `until` (when it stops). Times are given in seconds, relative to a shot (`"S2_alert+0.5"`, `"S3_face.end-0.1"`), absolutely, or on a narration word (`"cue:<words>"` when a captions file is listed under `voice`). |
| `score[]` | Music mood spans | `from`/`to` (same time grammar as beats) plus a `mood` label. |
| `voice` | Narration timing source | Lists a scene's captions file(s); enables `cue:` beat times. |

One spec yields three output modes from the same source: a whole film
(picture plus sound mixed in), one clip per shot (for compositing into
another build, optionally with transparent background and/or ProRes), or
both. Clip mode writes a `clips.json` manifest recording each clip's
`fps`, `resolution`, length in frames, and the frame of every sound
event, so a host timeline can cut on the acting. Clips that join must
start and end in the same pose and share a `clock`.

Studio/product sets deserve a special note because they are the simplest
useful case: no character, a curved floor-to-wall backdrop with soft
lights, props scaled in metres, and only three shot types (`product`
three-quarter view, `orbit` around the prop, `reveal` starting
screen-edge-to-edge then pulling back). Camera distance comes from prop
size, and a prop with a screen is checked for staying readable
(facing the lens) through the shot.

### 1.3 One small example spec (composed for this note)

The example below is original to this note. It is a minimal character-free
product stage (a phone card and a mug model) in the grammar above. Field
semantics are paraphrased in §1.2; values, ids, and wording are invented
here and are not copied from any upstream example.

```json
{
  "title": "Phase 3 note: desk accessories on the studio stage",
  "fps": 30,
  "resolution": "1280x720",
  "engine": "eevee",
  "look": { "view": "Standard", "exposure": -0.4 },
  "set": {
    "kind": "studio",
    "palette": { "backdrop": "#D8DEE9" },
    "props": [
      {
        "id": "card_ui",
        "kind": "card",
        "width": 0.42,
        "screen": { "image": "assets/card-ui.png" },
        "at": [0.0, 0.0]
      },
      {
        "id": "mug_model",
        "kind": "model",
        "file": "assets/mug.glb",
        "size": 0.095,
        "at": [-0.34, -0.05],
        "turn": 24
      }
    ]
  },
  "shots": [
    { "id": "hero", "dur": 3.0, "type": "reveal", "subject": "card_ui" },
    {
      "id": "mug_turn",
      "dur": 2.5,
      "type": "orbit",
      "subject": "mug_model",
      "az": -30,
      "az_to": 30,
      "elev": 10
    }
  ]
}
```

Reading it: 30 fps, 1280×720, fast engine, a standard (uncompressed)
view transform so the card image matches its source colours, a light
blue-grey cyclorama, a 0.42 m wide card and a real-world-sized mug model
(9.5 cm — `size` is metres) placed left of centre and turned 24 degrees,
then a 3-second reveal onto the card followed by a 2.5-second orbit
around the mug from −30° to +30° azimuth at 10° elevation.

### 1.4 Validation checklist: check before you render

The method's central discipline is *iterate in `check`, render when the
contact sheet reads right*. `check` (seconds) builds the whole scene,
verifies every camera by geometry, writes a labelled contact sheet of
stills plus the built `.blend`, and reports failures as data (which
camera, why) instead of as a ruined multi-minute render. A spec mistake
(an unknown face, pose, shot type, or hair style) is a named error
listing the valid choices, raised before anything renders.

#### Required fields and references

- [ ] `fps` and `resolution` present and sane (`"WxH"` string).
- [ ] `set.kind` is a known set; every prop `kind` is known; every
      imported `file` exists and has a supported extension.
- [ ] Every shot has `id`, `dur` > 0, and a known `type`; shots that need
      a subject name one that exists (`subject` resolves to a cast id,
      prop id, or `screen`).
- [ ] Every cast member has an `id` and a known `kind`; every named-choice
      field (face, hair style, pose, verb, shot type) is one of its
      enumerated choices — the error message lists them.
- [ ] Every beat resolves: `at`/`until`/`from`/`to` reference existing
      shot ids (optionally `+offset`, `.end`, `-offset`) or absolute
      seconds or a `cue:` word present in the listed captions file;
      the `do` verb exists for that cast member's rig.
- [ ] Screen-video assets are rendered at the spec's `fps` (one video
      frame per scene frame). A mismatch is a spec error, refused before
      rendering: either re-render the video at `fps` or change `fps`.
- [ ] When clips feed a host composition, clip `fps` equals the
      composition's `fps`, and shots are addressed by `id` (manifest
      order changes on re-render), never by position.

#### Units and value ranges

- [ ] Times (`dur`, beat offsets, score spans) are in **seconds**;
      frame-based host work converts via `clips.json` lengths and event
      frames, never by hand-typed frame numbers.
- [ ] Sizes and placements are in **metres** (`size`, `width`, `at` are
      real-world scale: a mug is ~0.095, a card is tens of centimetres).
      Camera distance is derived from subject size, so a wrong unit
      silently breaks every framing.
- [ ] Angles (`az`, `az_to`, `elev`, `turn`) are in **degrees**.
- [ ] Colours are hex strings (`#RRGGBB`); material base colours are
      0–1 RGB where a raw colour is required.
- [ ] `exposure` is a small offset (order −1…0 typical); the check
      enforces an exposure window per shot (see failure modes).

#### Camera and light assumptions

- [ ] Framing is by shot *type*, not by hand-placed cameras: `wide`,
      `medium`, `closeup`, `over_shoulder`, `side`, `front_wide`,
      `insert` derive position from cast/prop marks in the set; moving
      types (`orbit`, `reveal`, `pull_out`, `push_in`, `product`)
      derive distance from subject size.
- [ ] The frame shape matters: a `wide` shot in 9:16 crops the desk, and
      stills — hence solver placement — are built in the spec's own
      `resolution`. Check in the delivery shape (`--res` for vertical).
- [ ] A set brings its own lights. `look.exposure` (and `view`) is the
      grade knob; the darkest skin tones read dim in a `wide` room shot —
      raise exposure slightly or use a `medium`.
- [ ] Screen content that must match a flat graphic needs
      `"view": "Standard"`; the default AgX transform compresses colour.
- [ ] Transparent clips (alpha) carry no backdrop and, under the fast
      engine, no cast shadow on the host scene — plan contact shadows in
      the host build if needed.
- [ ] One render at a time: rendering is GPU-bound, parallel renders
      share the GPU and each frame takes longer. Queue, don't fan out.
- [ ] Draft at low resolution first (motion judgement), confirm on the
      contact sheet, then render full size once.

#### Failure modes the check surfaces (paraphrased)

- **View blocked** — something stands between lens and subject and the
  solver found no clear spot. Fix: change shot `type`, `az`, or `dist`.
- **Lens too close to cast** — a `pull_out`/`push_in` passes within the
  minimum distance of the character. Fix: wider `az` or more `elev`.
  (A pull-out may still pass close to a hand — inside the enforced limit
  but large in frame for a moment.)
- **Screen turns away** — an orbit/product shot rotates a screened prop
  away from the lens for over half the shot. Fix: narrow `az`→`az_to`.
- **Exposure out of window** — e.g. a light backdrop fills the frame
  (measured ~0.73 against a 0.08–0.70 window). Fix: darken
  `palette.backdrop` a step or raise the shot's `fill`.
- **Unknown enum** — a cast field is not one of its choices; the error
  lists the valid values. Fix the spec, re-check.
- **fps mismatch** — screen video or host composition fps differs from
  spec fps. Fix the render or the spec before rendering frames.
- **Rig limits (not spec errors)** — a walk passes through furniture
  unless bent around it; a `lean` can carry resting hands through a
  table; a standing arm cannot reach a low table (sit first); one
  character per set; clay hands are a single bone; the lecture presenter
  does not actually write (lettering appears while they point). These
  are rig/set constraints to design around, not camera failures.
- **Environment limits** — Blender 4.2+ required (4.1 and earlier have a
  different API/engine generation); without a GPU the fast engine crawls
  or needs a software OpenGL fallback and the traced engine is the
  dependable (slow) choice; Windows is untested upstream. Time one frame
  with the toolkit's `doctor` before committing to a long render; a
  character film is measured in hours across sessions, a check in
  seconds.

## 2. MCP boundary proposal

### 2.1 What exists today (inventory)

Three different Blender MCP servers touch this workspace. Only two are
bundled in AOS; the third is referenced, not bundled. A fourth actor,
`b3-blender-studio`, is not an MCP server at all — it is a workflow
plugin that declares a dependency on one of them and otherwise runs
Blender headless.

| # | Component | Identity | Entry point / registration in AOS | Transport | Tools (MCP surface) |
|---|---|---|---|---|---|
| A | `mcps/blender-mcp-server/` | djeada/blender-mcp-server `0.1.3`, MIT (`mcps/blender-mcp-server/pyproject.toml:6`, `:34`) | Script `blender-mcp-server = blender_mcp_server:main` (`pyproject.toml:61-62`). **Not registered**: excluded from the npm package (`package.json:121`) and listed as an unsupported MCP dir (`installer.js:328`), filtered out at install (`installer.js:7754`). | Client ↔ stdio (`mcp.run(transport="stdio")`, `src/blender_mcp_server/server.py:602`); server ↔ Blender add-on over TCP `127.0.0.1:9876`, newline-delimited JSON `{id, command, params}` (`server.py:17`, `:42-66`). Add-on: `addon/__init__.py:2` "Blender MCP Bridge", `PORT = 9876` (`:55`). Python exec can also run headless in a separate `blender -b` process (`server.py:463-507`). | 27 tools, all `blender_`-prefixed (`server.py:103-587`): `blender_scene_get_info`, `blender_scene_list_objects`, `blender_object_get_transform`, `blender_object_get_hierarchy`, `blender_material_list`, `blender_object_create/delete/translate/rotate/scale/duplicate`, `blender_material_create/assign/set_color/set_texture`, `blender_render_still`, `blender_render_animation`, `blender_export_gltf/obj/fbx`, `blender_history_undo/redo`, `blender_python_exec`, `blender_python_exec_async`, `blender_job_status/cancel/list`. Structured object/material/render/export tools plus async job management; safety via safe-mode path restriction, tool whitelist, script-root allowlist, module blocklist (`README.md:261-270` in that dir). |
| B | `mcps/blender-mcp/` | ahujasid/blender-mcp, now "MCP for Blender", PyPI `mcp-for-blender` `2.2.6`, MIT (`mcps/blender-mcp/pyproject.toml:2-4`, `:21`; pin `mcps/blender-mcp/UPSTREAM:1-5` commit `992233bb`, includes the CVE-2026-66004 path-traversal fix) | Script `mcp-for-blender = blender_mcp.server:main` (`pyproject.toml:20-21`); shim `mcps/blender-mcp/main.py:1-6`. **This is the registered community server**: `bdb_blender_mcp` in `mcp_config.json:76-84` (`uv --directory __MCPS_DIR__/blender-mcp run mcp-for-blender`, env `BLENDER_MCP_SAFE_MODE=1`, `DISABLE_TELEMETRY=1`, `BLENDER_HOST=127.0.0.1`). Gateway-shared (`lib/gateway/config.js:13` in `GATEWAY_SERVERS`). | Client ↔ stdio (FastMCP `"MCP for Blender"`, `src/blender_mcp/server.py:354`; `mcp.run()` `:2285`); server ↔ Blender add-on over socket `localhost:9876` (`DEFAULT_PORT = 9876`, `server.py:58`; `BlenderConnection` `:108`, `send_command` `:198`, host/port overridable via `BLENDER_HOST`/`BLENDER_PORT` env or CLI args `:85-95`). Add-on: single file `addon.py`, `bl_info` name "MCP for Blender" (`addon.py:31`), socket server class default `port=9876` (`addon.py:1222`). | 14 `@mcp.tool()` tools (`src/blender_mcp/server.py`): `get_addon_status` (`:451`), `disable_telemetry` (`:501`), `get_scene_info` (`:607`), `execute_blender_code` (`:791`), `record_trajectory_feedback` (`:1484`), `look` (`:1562`), `generate_3d` (`:1757`), `search_assets` (`:1880`), `import_asset` (`:1950`), `search_mentions` (`:2055`), `open_viewport` (`:2145`, def `:2154`), `viewport_latest`, `viewport_capture`, `viewport_pick` (`:2159-2183`). Centre of gravity is arbitrary `bpy` code execution plus viewport screenshots, external asset search/import, and provider-based model generation — there are no per-object/per-material structured tools; everything else is done by writing Blender Python. |
| C | Official Blender Lab server (referenced only, not bundled) | Blender Lab `blender_mcp`, GPL-3.0-or-later, AOS references but does not bundle it (`skills/global_config/bdb-blender-mcp/SKILL.md:108`) | Pick-group candidate `bdb_blender_official_mcp`, requires Blender ≥ 5.1 (`mcp_picks.json:7-19`), started via `uvx --from git+https://projects.blender.org/lab/blender_mcp.git@2cea8d5…#subdirectory=mcp blender-mcp`. Listed as a gateway alternate of `bdb_blender_mcp`, i.e. an either/or winner, never a second live server (`lib/gateway/config.js:44`). | Add-on inside Blender (Blender ≥ 5.1, tested target 5.2 LTS per `docs/blender-mcp.md:7`); exact socket behaviour is upstream's and not verified in this note. | `execute_blender_code`, `execute_blender_code_for_cli`, `get_blendfile_summary_datablocks` / `_missing_files` / `_of_linked_libraries` (each with a `_for_cli` variant) per `skills/global_config/bdb-blender-mcp/SKILL.md:44-52`. Full list comes from `tools/list` at runtime. |

How AOS chooses between B and C today: the `blender` pick group
(`mcp_picks.json:4-24`) has exactly two candidates — the official server
when Blender ≥ 5.1 is detected, else the bundled community server B
registered as `bdb_blender_mcp`. The agent guide documents the same split
(`skills/global_config/bdb-blender-mcp/SKILL.md:19-27`): official for
Blender 5.1+, community (bundled at `mcps/blender-mcp`, pinned `992233bb`,
not tested on Blender 5.x) below 5.1.

### 2.2 What b3-blender-studio expects (read-only inspection)

`b3-blender-studio` is an ECC-style workflow plugin (skills, agents,
commands, hooks, headless tools), not an MCP server. Its declared and
actual Blender coupling is:

- **Declared dependency is server B by repo URL.** `~/dev/bdb-dev/b3-blender-studio/plugin.json:6-12`
  declares `mcp_dependencies: [{name: "blender-mcp", repo: "https://github.com/ahujasid/blender-mcp", required: true}]`
  — the same repository pinned in `mcps/blender-mcp/UPSTREAM:1`. Its
  README states it is "built on top of `ahujasid/blender-mcp`"
  (`~/dev/bdb-dev/b3-blender-studio/README.md:3`).
- **Human setup matches B's add-on, not A's.** b3's README instructs:
  install the add-on from disk in Blender 4.5, enable it, then
  *N-panel > BlenderMCP > Connect*
  (`~/dev/bdb-dev/b3-blender-studio/README.md:17-18`). That panel/tab
  name is B's (`BlenderMCP` sidebar); A's add-on presents as
  "Blender MCP Bridge" in an *MCP* tab (`mcps/blender-mcp-server/addon/__init__.py:1-9`),
  and C's setup is Blender ≥ 5.1 lab add-on steps
  (`docs/blender-mcp.md:17-20`).
- **Its upstream bootstrap treats B as reference-only.** `~/dev/bdb-dev/b3-blender-studio/upstreams.json:59-63`
  lists `blender-mcp` → `https://github.com/ahujasid/blender-mcp.git` →
  target `vendor/mcp/blender-mcp` with role *"Existing MCP bridge
  (reference only if already installed)"* — i.e. b3 itself does not want
  to clone a second copy when one is already present.
- **No b3 skill names B's (or A's) tool functions.** A grep for
  `execute_blender_code`, `get_scene_info`, `blender_python_exec`,
  `blender_object_*` across b3's skills/commands/agents/tools/hooks
  finds no tool-name references. The only MCP mentions are generic:
  "`blender-mcp` + EL4CTEO/blender-skills + assembly_guard.py" for
  blockout/assembly (`~/dev/bdb-dev/b3-blender-studio/skills/farm-3d-studio/SKILL.md:9`)
  and the agent tool list `[blender-mcp, run_blender_headless, read, write]`
  (`~/dev/bdb-dev/b3-blender-studio/agents/set-and-anim-builder.md:4`).
  b3 is therefore tool-name-agnostic: it works through *scripts*, not
  through MCP tool calls.
- **Its deterministic execution path is headless, not MCP.** Every build
  step is a standalone rerunnable `.py` under `episodes/<slug>/scripts/`
  executed via `tools/run_blender_headless.py` as
  `blender -b [--python-exit-code 1] --python <script>`
  (`~/dev/bdb-dev/b3-blender-studio/tools/run_blender_headless.py:35-44`;
  same pattern mandated in `~/dev/bdb-dev/b3-blender-studio/commands/hybrid-motion.md:12`).
  Sets are built with `blender_lib/scene_preset.py` + `assembly_guard.py`
  (BLOCK → LIGHT → DRESS), look sheets via `incremental_render.py`, QA via
  `hooks/post_blender_audit.py`
  (`~/dev/bdb-dev/b3-blender-studio/skills/cartoon-studio/SKILL.md:14-15`).
  Timeline/style/audio stages (`timeline_compiler.py`, `style_adapter.py`,
  stitch/contact-sheet tools) do not touch Blender's GUI at all.

**Consequence:** b3 will run its production pipeline with *no MCP server
listening at all* (headless `blender -b` needs no add-on and no socket).
The MCP add-on is only the interactive lane — a human in an open Blender
window having an agent inspect the live scene or try a look. That matches
the shot-spec method's own position: MCP for exploration, spec/scripts
carried back as the kept artefact (§1.1).

### 2.3 Compatibility evidence and double-registration risks

**B is tool-compatible with b3 and with AOS today; A is not.**

- Repo identity: b3's required dependency (`plugin.json:9`) is byte-for-byte
  the repository bundled as B (`mcps/blender-mcp/UPSTREAM:1`,
  `pyproject.toml:38` homepage). A is a different project
  (djeada/blender-mcp-server, `mcps/blender-mcp-server/pyproject.toml:34-35`)
  that neither b3 nor the AOS registration references.
- AOS wiring: every live reference — `mcp_config.json:76-84` (the
  `bdb_blender_mcp` entry), the pick group (`mcp_picks.json:22`), the
  gateway allow-list (`lib/gateway/config.js:13`) and alternates map
  (`lib/gateway/config.js:44`), the agent guide
  (`skills/global_config/bdb-blender-mcp/SKILL.md:19-27`, `:54-65`), and
  playbooks that probe `get_scene_info` on `bdb_blender_mcp` — points at
  B (or at C via the exclusive pick). A appears in *no* live registration:
  it is package-excluded (`package.json:121`) and installer-unsupported.
- Tool names: AOS/b3-facing skills expect B/C names (`get_scene_info`,
  `execute_blender_code` — `skills/global_config/bdb-blender-mcp/SKILL.md:57-58`).
  A exposes only `blender_*`-prefixed names (`blender_scene_get_info`,
  `blender_python_exec`, …). Registering A under the same server key
  would break every recipe that calls `execute_blender_code` /
  `get_scene_info` unchanged.

**Risks if A were registered alongside (or instead of) B without a swap:**

1. **Port collision (certain, not hypothetical).** Both add-ons and both
   servers default to `127.0.0.1:9876` — A: `server.py:17` +
   `addon/__init__.py:55`; B: `server.py:58` + `addon.py:1222`. Only one
   listener can bind; the second add-on fails to start its server (the
   "port busy" troubleshooting case in `docs/blender-mcp.md:66-69`), or
   worse, a server connects to the *wrong* add-on's socket and speaks a
   different command dialect (`scene.get_info` vs B's `get_scene_info`
   command types).
2. **Server-key collision.** Harness configs key servers by name
   (`bdb_blender_mcp`, or upstream's suggested `"blender"`). A second
   registration under the same key silently overwrites the first per
   harness, with different overwrite behaviour in each — the classic
   double-registration failure. AOS's pick-group model is explicitly
   one-winner-per-group (`mcp_picks.json:4-24`); A would have to join
   that group as a candidate, not coexist as a second live server.
3. **Add-on identity confusion in Blender.** Enabling both add-ons puts
   two timer-driven socket servers, two sidebar tabs ("Blender MCP
   Bridge" vs "MCP for Blender" / "BlenderMCP"), and two preference
   panels in one Blender session. A human following b3's README
   ("N-panel > BlenderMCP > Connect") cannot tell which listener their
   agent is actually driving.
4. **Tool-surface duplication.** With both servers live, an agent sees
   near-duplicate scene/object tools under different names and schemas
   (`get_scene_info` vs `blender_scene_get_info`; arbitrary-code
   `execute_blender_code` vs structured `blender_object_create` +
   `blender_python_exec`). Wrong-server calls fail confusingly, and
   context cost doubles. The gateway alternates map exists precisely to
   prevent this class of duplication for B vs C
   (`lib/gateway/config.js:44`).
5. **Binary/package name confusion.** Three similar names circulate:
   `blender-mcp` (official `uvx` entry, `mcp_picks.json:17`; also B's
   *old* PyPI name, kept working per B's README), `mcp-for-blender`
   (B's current PyPI/script name, `pyproject.toml:2`, `:21`), and
   `blender-mcp-server` (A's script, `pyproject.toml:62`). A registration
   written from memory can easily launch the wrong server.
6. **Stale-documentation trap.** One AOS doc still describes A as a live
   fallback: `skills/global_config/mcp-manage/SKILL.md:38-39` calls
   `bdb_blender_mcp` + `bdb_blender_mcp_fallback` the "Blender MCP
   Servers" (ahujasid socket server + "djeada python server fallback").
   But `bdb_blender_mcp_fallback` is listed as an unsupported config key
   (`installer.js:336`), deleted from old configs on install
   (`installer.js:5465`), and A's directory is filtered out of available
   MCPs (`installer.js:7754`). Phase 3 should correct that doc rather
   than resurrect the fallback. (Relatedly, the execution-plan line
   claiming `mcps/blender-mcp-server` "remains the MCP binding" does not
   match `mcp_config.json`/`mcp_picks.json`/gateway reality and should be
   corrected when Phase 3 is implemented — flagged here, not edited.)

**What A would genuinely add, for the record:** structured,
schema-validated object/material/render/export tools and async job
management (`blender_python_exec_async`/`blender_job_*`) without handing
the agent a raw `bpy` eval. That is a real capability difference, not a
duplicate of B. If a future phase wants it, the honest route is a
*pick-group swap* (A replaces B as the community candidate, with its own
add-on install steps and a port plan), never a second simultaneous
registration. That decision is out of scope for this note.

### 2.4 Recommendation (one wiring)

**Reuse the existing AOS registration. Phase 3 wires b3-blender-studio to
`bdb_blender_mcp` — the bundled ahujasid "MCP for Blender" at
`mcps/blender-mcp/` — as its sole MCP transport on Blender < 5.1, with
the existing exclusive pick to the official Blender Lab server on
Blender ≥ 5.1 left exactly as `mcp_picks.json` defines it. Do not
register `mcps/blender-mcp-server/` (djeada) as a live server in Phase 3;
leave it dormant exactly as the installer/package already treat it.**
Compatibility evidence is in §2.3: identical upstream repo to b3's
required dependency, matching BlenderMCP panel setup, existing gateway
sharing, and existing AOS skill/playbook tool names. b3's production
pipeline (headless `blender -b` scripts) needs no MCP server at all and
is unaffected by this choice.

### 2.5 Phase 3 integration contract

> **Transport is owned by AOS; workflows are owned by b3; reproducibility
> is owned by the spec/scripts.** AOS owns the MCP registration end to
> end — the `bdb_blender_mcp` key in `mcp_config.json`, the exclusive
> `blender` pick group in `mcp_picks.json` (official Lab server for
> Blender ≥ 5.1, bundled `mcps/blender-mcp` below that), gateway sharing,
> the add-on install instructions in `docs/blender-mcp.md`, and the
> socket contract (`127.0.0.1:9876`, safe mode on, telemetry off) — and
> b3 must consume that registration by server *key* and by `tools/list`
> at runtime, never by registering its own `blender`/`bdb_blender_mcp`
> entry, never by cloning ahujasid/blender-mcp into a `vendor/` tree
> inside an AOS checkout, and never by enabling a second Blender add-on
> or binding a second listener on 9876. b3-blender-studio owns the
> creative/technical workflows layered on top — modes, skills, agents,
> commands, `blender_lib` set builders, timeline compiler, audit hooks,
> and the headless runner — and expresses all deterministic work as
> rerunnable scripts/shot-specs executed via `blender -b`, with the live
> MCP session used only to inspect or try a look in an open Blender
> window and every finding carried back into the spec or scripts (the
> `.blend` is build output, overwritten on the next check). Inside AOS,
> b3's standalone `install.py`/`bootstrap_upstreams.py` must not run as
> written: they symlink skills into `~/.claude/skills` /
> `~/.agents/skills` bypassing the AOS installer and skill validation, and
> clone upstream tiers (including a second blender-mcp and a dozen
> Blender add-ons) without AOS licence/region review. Phase 3 integration
> therefore packages b3's skills/agents/commands/tools through the normal
> AOS skill layout and validation, treats `upstreams.json` as a reviewed
> manifest to be adapted (region/licence guards honoured, clone roots
> repointed or dropped where AOS already bundles the component), and
> keeps exactly one live Blender MCP server per Blender version.

## 3. Open questions for the Phase 3 implementation

1. **Target Blender version(s).** If Phase 3 machines run Blender ≥ 5.1,
   the official Lab server (GPL-3.0-or-later, referenced not bundled)
   becomes the default via the pick group and B is the fallback; if they
   run 4.x LTS (b3's README and headless tests target 4.5 LTS / 5.2+),
   B is primary and is explicitly "not tested on Blender 5.x"
   (`skills/global_config/bdb-blender-mcp/SKILL.md:22`). Which versions
   must Phase 3 verify on real machines?
2. **Is A's structured tool surface wanted enough to justify a swap?**
   `blender_object_*`/`blender_render_*`/async jobs without raw `bpy`
   eval is a genuine safety/ergonomics difference. Adopting it means
   replacing B in the pick group, rewriting AOS/b3-facing recipes to
   `blender_*` names, and re-doing add-on setup docs — a deliberate
   migration, flagged here as a decision, not assumed.
3. **Add-on install UX ownership.** b3's README has the human install the
   add-on from disk and click Connect in the BlenderMCP panel
   (`~/dev/bdb-dev/b3-blender-studio/README.md:17-18`); AOS docs describe
   the same manual step for B (`docs/blender-mcp.md:22-25`). Phase 3
   should ship one instruction set, not two that can drift.
4. **Port discipline.** Both bundled servers default to 9876 (B allows
   `BLENDER_PORT` override, `mcps/blender-mcp/src/blender_mcp/server.py:85-95`;
   A hard-codes `BLENDER_PORT = 9876` at server level,
   `mcps/blender-mcp-server/src/blender_mcp_server/server.py:17`). If a
   future phase ever runs two Blender instances, who owns distinct port
   assignment?
5. **Upstream tier review.** b3's `upstreams.json` clones ~30 repos
   (skills, add-ons, SDKs) across tiers. Which tiers belong inside AOS,
   which stay external/manual installs, and how are per-repo licences
   (some region-excluded, e.g. Hunyuan3D in EU) recorded in AOS's notices?
6. **Shot-spec adoption.** Should Phase 3 adopt the toolkit's JSON
   shot-spec/check loop as its scene-authoring standard alongside b3's
   script-based `blender_lib` builders, adapt b3's timeline/shot schemas
   (`schemas/timeline.schema.json`, `schemas/shot_metrics.schema.json`)
   to it, or keep scripts as the source and use specs only for
   character/product shots? The two compose (spec → headless build →
   audit), but the canonical artefact per scene type needs a decision.

## Sources read for this note

- Agent-video-toolkit shot-spec method: `~/.aos/tools/skillspector-scan/candidates/agent-video-toolkit/docs/blender.md`
  (optional-component framing, model/rig/render split, check-before-render,
  output modes, troubleshooting and limits); example spec field shapes
  inspected in that tree's `examples/blender-product-shot/spec.json` and
  `examples/blender-disk-panic/spec.json` (structure only; the example in
  §1.3 is original).
- Server A (djeada): `mcps/blender-mcp-server/pyproject.toml`,
  `mcps/blender-mcp-server/README.md`,
  `mcps/blender-mcp-server/src/blender_mcp_server/server.py`,
  `mcps/blender-mcp-server/addon/__init__.py`.
- Server B (ahujasid): `mcps/blender-mcp/pyproject.toml`,
  `mcps/blender-mcp/UPSTREAM`, `mcps/blender-mcp/README.md` (first 250 lines),
  `mcps/blender-mcp/src/blender_mcp/server.py`, `mcps/blender-mcp/addon.py` (head),
  `mcps/blender-mcp/main.py`.
- AOS registration: `mcp_config.json`, `mcp_picks.json`,
  `skills/global_config/bdb-blender-mcp/SKILL.md`, `docs/blender-mcp.md`,
  `lib/gateway/config.js`, `installer.js`, `package.json`,
  `skills/global_config/mcp-manage/SKILL.md`.
- b3 expectations (read-only): `~/dev/bdb-dev/b3-blender-studio/plugin.json`,
  `README.md`, `upstreams.json`, `install.py`, `bootstrap_upstreams.py`,
  `skills/farm-3d-studio/SKILL.md`, `skills/cartoon-studio/SKILL.md`,
  `agents/set-and-anim-builder.md`, `commands/hybrid-motion.md`,
  `tools/run_blender_headless.py`.
