# JSON shot specs — validate before you render

Attribution: method summarised in own words from
digitalsamba/agent-video-toolkit `docs/blender.md` (MIT). No upstream code or
example text is copied; the example spec below is composed for this package.
Full research note: `production_artifacts/aos-skills-tools-integration/phase3-shot-specs-and-boundary.md`.

## Core idea

A scene is described once as a single declarative JSON file (the *shot
spec*): who is in it, where they are, what they do and when, and how each
shot is filmed. The scene is rebuilt from that file on every run — nothing
hand-edited live in Blender is the source of truth. The same spec produces
the same film on any machine with Blender installed, which is what makes
the method usable by an agent unattended: no window, no add-on, no socket
has to be open.

Three layers stay apart:

- **Model** — a static mesh with colours. It cannot move. Built from a JSON
  character description (the "clay cast") or imported from a
  generated/external model file (`.glb`, `.gltf`, `.obj`, `.fbx`, `.stl`).
- **Rig** — the shared skeleton, face, fingers, and named motion verbs
  (`walk`, `sit_down`, `carry`, `sip`, `type`, `look`, `lean`,
  `expression`, …) that seat any model and act it. A verb is written once
  and works on every character; a rig fault is fixed once in the shared
  library, not per film.
- **Render** — one spec places rigged characters and props in a set, places
  cameras, keys the acting, and draws every frame. Renders are slow and
  disposable: change a number in the spec, re-render the shot.

So "hold that look longer" is a spec change (a number), while "the mug goes
through the table" is a rig change (fix the shared library, prove it on two
bodies, re-render). A live MCP session on an open Blender window is a
different job — trying a look with a person watching. Anything learned
there must be carried back into the spec or rig library, because the next
build overwrites the `.blend` file. The built scene file is build output,
never the result.

One spec yields three output modes from the same source: a whole film
(picture plus sound mixed in), one clip per shot (optionally transparent
background and/or ProRes), or both. Clip mode writes a `clips.json`
manifest recording each clip's `fps`, `resolution`, length in frames, and
the frame of every sound event, so a host timeline can cut on the acting.
Clips that join must start and end in the same pose and share a `clock`.

Studio/product sets are the simplest useful case: no character, a curved
floor-to-wall backdrop with soft lights, props scaled in metres, and only
three shot types (`product` three-quarter view, `orbit` around the prop,
`reveal` starting screen-edge-to-edge then pulling back). Camera distance
comes from prop size, and a prop with a screen is checked for staying
readable (facing the lens) through the shot.

## Field structure (paraphrased)

| Field | Meaning | Notes |
|---|---|---|
| `title` | Human-readable film/stage name | Free text. |
| `fps` | Frames per second of the whole spec | Integer. Must match the host composition and any screen-video asset. |
| `resolution` | Output frame size as `"WxH"` | String like `"1920x1080"` or `"1080x1920"`. Camera placement depends on the frame shape. |
| `engine` | Render engine | Default fast real-time engine (EEVEE); the traced engine (Cycles) is roughly ten times slower per frame. |
| `look` | Colour/exposure grade | View transform (e.g. AgX vs `Standard` for colour-accurate screen content), named look, and `exposure` offset. |
| `set` | The place | `kind` selects the set (`desk_room`, `desk`, `lecture_hall`, `kitchen`, `living_room`, `pub`, `studio`). Brings room/furniture, lights, and standing/sitting marks. Optional `palette` (e.g. `backdrop` hex) and `screen` block for on-screen content. |
| `set.props[]` | Things a character or camera deals with | `id`, `kind` (`phone`, `card`, `model`, `logo`, …), kind-specific fields: screen `image`/`video`, or `file` + `size` (metres) for an imported model; `at: [x, y]`, `turn` (degrees). |
| `cast[]` | The characters | `id` + `kind` (clay character, or fitted character from a generated model). Clay characters are named choices plus hex colours and a `seed` filling omitted choices deterministically. |
| `shots[]` | Camera programme | `id`, `dur` (seconds), `type`, usually a `subject` (cast/prop id or `screen`). Framing types (`wide`, `medium`, `closeup`, `side`, `front_wide`, `insert`, `over_shoulder`) and moving/product types (`orbit`, `reveal`, `pull_out`, `push_in`, `product`, `ident`). Optional `az`/`az_to`, `elev`, `shake`. |
| `beats[]` | Acting on a timeline | `at` (start), `do` (verb), verb parameters (`speed`, `amount`, `target`, `face`, `pose`, `text`, `dur`, …), optional `until`. Times in seconds, relative to a shot (`"S2_alert+0.5"`), absolute, or on a narration word (`"cue:<words>"`). |
| `score[]` | Music mood spans | `from`/`to` (same time grammar as beats) plus a `mood` label. |
| `voice` | Narration timing source | Lists captions file(s); enables `cue:` beat times. |

## Composed example (character-free product stage)

Original to this package; values and ids are invented here.

```json
{
  "title": "Desk accessories on the studio stage",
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

Reading it: 30 fps, 1280x720, fast engine, a standard (uncompressed) view
transform so the card image matches its source colours, a light blue-grey
cyclorama, a 0.42 m wide card and a real-world-sized mug model (9.5 cm —
`size` is metres) placed left of centre and turned 24 degrees, then a
3-second reveal onto the card followed by a 2.5-second orbit around the mug
from -30 to +30 degrees azimuth at 10 degrees elevation.

## Validation checklist: check before you render

Iterate in `check`, render when the contact sheet reads right. `check`
(seconds) builds the whole scene, verifies every camera by geometry, writes
a labelled contact sheet of stills plus the built `.blend`, and reports
failures as data (which camera, why) instead of as a ruined multi-minute
render. A spec mistake (unknown face, pose, shot type, hair style) is a
named error listing the valid choices, raised before anything renders.

### Required fields and references

- [ ] `fps` and `resolution` present and sane (`"WxH"` string).
- [ ] `set.kind` is a known set; every prop `kind` is known; every imported
      `file` exists and has a supported extension.
- [ ] Every shot has `id`, `dur` > 0, and a known `type`; shots that need a
      subject name one that exists (cast id, prop id, or `screen`).
- [ ] Every cast member has an `id` and a known `kind`; every named-choice
      field (face, hair style, pose, verb, shot type) is one of its
      enumerated choices — the error message lists them.
- [ ] Every beat resolves: `at`/`until`/`from`/`to` reference existing shot
      ids (optionally `+offset`, `.end`, `-offset`), absolute seconds, or a
      `cue:` word present in the listed captions file; the `do` verb exists
      for that cast member's rig.
- [ ] Screen-video assets are rendered at the spec's `fps` (one video frame
      per scene frame). A mismatch is a spec error, refused before
      rendering: re-render the video at `fps` or change `fps`.
- [ ] When clips feed a host composition, clip `fps` equals the
      composition's `fps`, and shots are addressed by `id` (manifest order
      changes on re-render), never by position.

### Units and value ranges

- [ ] Times (`dur`, beat offsets, score spans) are in **seconds**;
      frame-based host work converts via `clips.json`, never hand-typed
      frame numbers.
- [ ] Sizes and placements are in **metres** (`size`, `width`, `at`:
      a mug is ~0.095, a card is tens of centimetres). Camera distance is
      derived from subject size, so a wrong unit silently breaks framing.
- [ ] Angles (`az`, `az_to`, `elev`, `turn`) are in **degrees**.
- [ ] Colours are hex strings (`#RRGGBB`).
- [ ] `exposure` is a small offset (order -1…0 typical); the check enforces
      an exposure window per shot.

### Camera and light assumptions

- [ ] Framing is by shot *type*, not hand-placed cameras: framing types
      derive position from cast/prop marks; moving types derive distance
      from subject size.
- [ ] The frame shape matters: a `wide` shot in 9:16 crops the desk, and
      solver placement is built in the spec's own `resolution`. Check in
      the delivery shape (`--res` for vertical).
- [ ] A set brings its own lights. `look.exposure` (and `view`) is the grade
      knob; the darkest skin tones read dim in a `wide` room shot — raise
      exposure slightly or use a `medium`.
- [ ] Screen content that must match a flat graphic needs
      `"view": "Standard"`; the default AgX transform compresses colour.
- [ ] Transparent clips (alpha) carry no backdrop and, under the fast
      engine, no cast shadow on the host scene — plan contact shadows in
      the host build if needed.
- [ ] One render at a time: rendering is GPU-bound. Queue, don't fan out.
- [ ] Draft at low resolution first (motion judgement), confirm on the
      contact sheet, then render full size once.

### Failure modes the check surfaces

- **View blocked** — something stands between lens and subject and the
  solver found no clear spot. Fix: change shot `type`, `az`, or `dist`.
- **Lens too close to cast** — a `pull_out`/`push_in` passes within the
  minimum distance of the character. Fix: wider `az` or more `elev`.
- **Screen turns away** — an orbit/product shot rotates a screened prop
  away from the lens for over half the shot. Fix: narrow `az` to `az_to`.
- **Exposure out of window** — e.g. a light backdrop fills the frame.
  Fix: darken `palette.backdrop` a step or raise the shot's `fill`.
- **Unknown enum** — a cast field is not one of its choices; the error lists
  the valid values. Fix the spec, re-check.
- **fps mismatch** — screen video or host composition fps differs from spec
  fps. Fix the render or the spec before rendering frames.
- **Rig limits (not spec errors)** — a walk passes through furniture unless
  bent around it; a `lean` can carry resting hands through a table; a
  standing arm cannot reach a low table (sit first); one character per set;
  clay hands are a single bone. Design around them; they are not camera
  failures.
- **Environment limits** — Blender 4.2+ required; without a GPU the fast
  engine crawls or needs a software OpenGL fallback and the traced engine
  is the dependable (slow) choice; Windows is untested upstream. Time one
  frame before committing to a long render; a check takes seconds, a
  character film hours across sessions.
