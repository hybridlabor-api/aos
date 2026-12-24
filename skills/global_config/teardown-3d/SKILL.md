---
name: teardown-3d
description: >-
  Build a robotic cutaway or exploded view of a machine from one reference image: three.js code that takes it apart on camera, with a 60 fps teardown film. Not for meshes or CAD (godmode-3d-creation) or .glb export (pb-image-to-3d).
category: media-eventtech
source: "Nyxera0x/cutaway (MIT)"
---

# Teardown 3D

One picture in, one object out: built from code, opened part by part, filmed. A visitor sees the object move, presses a button, and that part comes apart under its own camera while live cards react. The same code records the film frame by frame, with a score built on the same timeline.

`<skill-dir>` below is the folder this file lives in. Builds and renders go to `./teardown-out` in the folder you run from.

## How it differs from the neighbours

| Skill | Method | Output |
|---|---|---|
| `teardown-3d` (this) | Hand-written three.js code: the agent models every part procedurally and tunes it against a reference picture | Interactive HTML page and a 60 fps MP4 with a score. No mesh file. |
| `godmode-3d-creation` | Generative 3D: text or image to mesh or CAD through local engines | Mesh or CAD model |
| `pb-image-to-3d` | Playbook: ComfyUI image-to-3D, then Blender cleanup | `.glb` |

## Setup (ask the user before each step)

These steps change the machine. Ask the user to agree to each one before running it.

1. **npm packages.** `cd "<skill-dir>" && npm install` pulls `three`, `esbuild`, `playwright` and two fonts from the npm registry. `esbuild` and `fsevents` run install scripts.
2. **Chromium.** `npx playwright install chromium` downloads a browser from the Playwright CDN. To use an existing browser instead, set `CHROMIUM` (and `CHROMIUM_ARGS` if needed).
3. **ffmpeg and ffprobe.** Not installed by this skill. Put them on PATH, or set `FFMPEG` and `FFPROBE`. Needed only for video and contact sheets.
4. **Python 3.** Standard library only. Set `PYTHON` to pick an interpreter. Needed only for sound.

Note: `run_sfx.py` executes the score script, and `sims/build.mjs` executes the object's code. Run only folders you wrote or have read.

## The example

The one shipped example is a robotic wasp:

| Folder | What it is |
|---|---|
| `sims/wasp-shared/` | The object and its film: body, materials, studio, tour, page wiring, score |
| `sims/wasp-film/` | The entry: `main.js` and `timeline.json` (the beats in seconds). It opens as a looping page. |
| `sims/green/` | The green page around any object, and the green look (`look.js`) |
| `sims/kit/` | The runtime shared by every object: config, director, HUD, stage, capture hooks |
| `sfx/` | The sound engine: generators, mix, mastering, the score kit |

Build it and open the HTML. It takes itself apart.

```
node "<skill-dir>/sims/build.mjs" wasp-film        # → teardown-out/dist/wasp-film.html, offline
```

Start a new object from this example: copy its body and keep its tour, its beat times and its camera rules.

## The method

Read the four files in `docs/` before the first object, and keep `docs/JOB_DESCRIPTION.md` open the whole time.

| File | What it holds |
|---|---|
| `docs/JOB_DESCRIPTION.md` | The brief: the look, the order of work, the camera, the film, the short version. Every correction the user gives goes into it, one line per mistake. |
| `docs/CHECKLIST.md` | How to write 10 to 12 numbered lines on what one picture stands on, with a template. |
| `docs/PROMPTS.md` | Every prompt, from the reference image to the sound. |
| `docs/LESSONS.md` | Every mistake so far and the line it added to the brief. |

The order, every time:

1. **The reference.** One picture. If the user has none, generate one with the prompt in `docs/PROMPTS.md`. It sets the look and nothing else: never import it, rebuild it.
2. **Measure the picture.** Body height, head length, jaw or limb length as shares of the body length. Dark-pixel share (luma under 80) in its bounding box.
3. **Write the checklist** for this picture before the first line of code.
4. **The still loop.** Build, render a still posed like the reference, stack reference | still | an approved still, plus the stack at 900 px wide, and grade every line yes / partial / no against the picture. **Stop after round 2 and show the user.** Nothing gets filmed until they say yes.
5. **The film.** Port the example with the closest body 1:1: its tour, its beat times, its moves, distances scaled. Change the body only. Give every part its own camera.
6. **The short version.** Its own script, never pieces of the long film.
7. **Render and score.**

## How an object is built

One folder per object, split by job. The example follows this layout:

| File | Job |
|---|---|
| `bee.js` | The body, built from code: shells, gears, pistons, hoses, lenses, membranes. Every part that comes apart is its own group with a named anchor; `pose(state)` sets the whole object for one moment. |
| `parts.js` | The shop: materials (gloss white shell, accent, graphite, black, steel, lens, glass) and shape helpers. `PAL` holds the colours. |
| `stage.js` | The studio: paper backdrop, lights, soft floor shadow, post. `frame(cam)` draws one frame. |
| `tour.js` / `tour_v2.js` | The film as functions of time: each act's clock, the flight, the explode, every camera, the telemetry for the page. |
| `guides.js` | Construction guides drawn in world space round the object. |
| `sim_green.js` | The wiring: state for t → pose, flight, camera, page. Applies the green look. |
| `../green/` | The page around the object (title, pill buttons the cursor presses, a section list, metric cards, labels with leaders) and the green look. |
| `score.py` | The sound on the film's timeline. |

For an object outside this skill, make a folder with a `main.js` and import the kit by name: `import {runSim} from 'teardown-kit/runtime.js'`. Build it with `node "<skill-dir>/sims/build.mjs" ./my-object`.

`build.json` in an object folder may hold `{"swap": {"heavy.glb": "light.glb"}}`: every import of `heavy.glb` is served from `light.glb` in the same folder. Swap targets may not leave that folder.

## Rules that decide whether it works

1. **Start from the picture, never from imagination.** Asked for a robotic animal with nothing to match, the model returns a generic toy. With a picture and a checklist it rebuilds what is in front of it.
2. **Port the closest approved film.** A new body on an existing choreography works; a new body on a new choreography costs about twice the rounds. Flag an object with no close body before starting.
3. **Measure, don't eyeball.** Features can pass the checklist while the whole reads as a tidy white diagram. Dark share must reach 0.8 of the reference's; proportions must match within a few hundredths.
4. **One main set of limbs.** Legs, or wings, or tentacles. Two systems fighting for the same half second is noise.
5. **Dense core, plates with gaps.** Break white surfaces into separate curved plates in 3 sizes with gaps over the mechanism. A long smooth shell reads as a toy however many rounds it gets.
6. **Every beat its own camera.** Aim at the part itself, from its own side and height, and push in while it hangs open. Check with `sims/green/cam_track.mjs`: if az, el and distance barely move between beats, the film looks parked.
7. **Review after round 2, two objects at a time.** A note after round 2 changes the outcome; after round 6 it only costs tokens.

## The green look

`sims/green/look.js` turns any object green without touching its code: set `PAL.orange` and the paper before the build, then call `retint(root)` after the build and after every pose. It handles material colours, emissive glows, HDR glow colours above 1, colours a pose rewrites every frame, lights and vertex colours. `SHIFT` moves the subject into the page's 3D window. Before a render, run `node sims/green/probe_warm.mjs <entry> <t> <global>`: it lists any warm colour left.

## render(t) contract

```js
import {runSim} from '../kit/runtime.js';

const DEFAULTS = {duration: 20, fps: 60, hud: {enabled: false}, director: {enabled: false}};

runSim(DEFAULTS, async ({cfg, canvas, capture}) => {
  // build the scene, precompute anything stateful
  return {render(t) { /* draw frame t from scratch */ return {}; }, resize() {}};
});
```

- `render(t)` is pure: no `Math.random` (use `rng(seed)` from `kit/util.js` at setup), no `Date`, no state carried between frames. Capture calls it at arbitrary times.
- Anything integrated over time (a gait, a gear's busy clock, a speed ramp) is tabulated at load; `render` only reads the tables.
- Every beat goes into the entry's `timeline.json` in seconds. The score reads the same file.
- A short version may run its scene faster than the film: `{"duration": 11.3, "film": 10.0}` plays 11.3 s of scene in 10 s.
- Frame 0 is the thumbnail. It must already show the object big, front 3/4, moving.

## Commands

Run from the folder that holds `teardown-out`. Replace `wasp-film` with another entry for your own object.

```
node "<skill-dir>/sims/build.mjs" wasp-film
node "<skill-dir>/sims/capture.mjs" wasp-film --size 1600x900 --dpr 1.2 --stills beats --timeline "<skill-dir>/sims/wasp-film/timeline.json" --cols 4 --out teardown-out/wasp-beats.png
node "<skill-dir>/sims/capture.mjs" wasp-film --size 1600x900 --dpr 1.2 --still 9.4 --out teardown-out/wasp-9.4.png
node "<skill-dir>/sims/capture.mjs" wasp-film --size 1600x900 --dpr 2.4 --out teardown-out/wasp-4k.mp4
TL="<skill-dir>/sims/wasp-film/timeline.json" python "<skill-dir>/run_sfx.py" "<skill-dir>/sims/wasp-shared/score.py"
ffmpeg -y -i teardown-out/wasp-4k.mp4 -i teardown-out/wasp-score.wav -map 0:v -map 1:a -vf scale=1920:1080:flags=lanczos -c:v libx264 -crf 16 -pix_fmt yuv420p -c:a aac -b:a 256k -shortest -movflags +faststart teardown-out/wasp.mp4
```

`--size` is the CSS layout and `--dpr` multiplies it: 1600 x 900 at 1.2 gives 1920 x 1080, at 2.4 gives 4K to bring down to 1080p (thin veins stay sharp). Capture prints the GPU it got; a software renderer means the GPU flags in `paths.mjs` did not take. The header of `sims/capture.mjs` lists every option.

The score writes to `OUT`, which defaults to `teardown-out/wasp-score.wav`.

For a short version whose scene runs faster than its film, score the scene and stretch the sound by the same factor:

```
TL="<skill-dir>/sims/wasp-film/timeline.json" OUT=teardown-out/scene.wav python "<skill-dir>/run_sfx.py" "<skill-dir>/sims/wasp-shared/score.py"
ffmpeg -y -i teardown-out/scene.wav -af atempo=1.12 teardown-out/score.wav
```

## Review loop

You cannot watch the video; you can look at frames. Never report an object as done without reading sheets of the current render.

1. `--stills beats`: one tile per timeline beat, 0.3 s after it, each labelled `t=`.
2. Read every tile against the checklist below.
3. Zoom in: `--stills every:0.2 --from A --to B` for a transition, `--still T` for one full frame.
4. `node sims/green/cam_track.mjs <entry> <global>` prints the camera every 0.5 s. `node sims/green/anchors_dump.mjs <entry> <global>` prints the anchor table `A` the close-up cameras aim at; the entry must expose `A` on its global.
5. Fix, rebuild, go back to 1. Stop when a full pass finds nothing.
6. Final: `node "<skill-dir>/sheet.mjs" --video teardown-out/wasp.mp4 --timeline "<skill-dir>/sims/wasp-film/timeline.json"` and read that sheet too. `sheet.mjs` takes `--name` for the sheet's file name; it must be a plain name, not a path.

Checklist:

- **The object.** Every part that comes apart goes back where it was; nothing passes through anything; the cards match the motion.
- **Composition.** The opening part fills the frame; the rest may run off. Labels never cover the part they name.
- **The look.** No warm colour left (`probe_warm.mjs`). Green only as lines and glows, never dots.
- **Camera.** A new side, height or distance at every beat. No beat parked.
- **Timing.** A part opens in about 1 s, holds, closes in 0.5 s; a new beat every 2 to 3 s.

## three.js traps the example already hit

- A glow colour above 1 (an HDR `MeshBasicMaterial`) breaks `getHSL`: read and write it at unit peak.
- A colour the pose rewrites every frame comes back each frame: retint whatever changed since the last write.
- Colours baked into vertex attributes ignore the material: retint the `color` attribute too.
- `smoothstep(a, b, x)` with `a > b` returns 0 on Windows (ANGLE/D3D). Write `1.0 - smoothstep(b, a, x)`.
- One NaN pixel blacks out the whole frame through bloom. Clamp every `pow()` base in a shader.

## Sound

`sfx/` synthesises every sound in pure Python (48 kHz, reproducible) and reads the film's timeline, so sound cannot drift out of sync. `python "<skill-dir>/run_sfx.py" --list` shows the generators. `sfx/score_kit.py` holds the bed and accents the score uses: a chord bed with soft drums, a pad, airy whooshes, clicks and ticks.

- Every time comes from the timeline, never a typed number.
- Mastering is automatic: −14 LUFS, true peak ≤ −2 dBFS.
- Accent, never narrate: a quiet click per button, a short accent on every part that moves, continuous motion silent.

## Taste, with numbers

- Frame 0: the front 3/4 hero view, the object big and already moving.
- A beat every 2 to 3 s. Visible wing beats 1.5 to 2.5 Hz; faster only as a motion-blurred fan.
- Bristles and spikes 0.15 to 0.25 of the limb's thickness.
- The object fills 60-70% of the 3D window at rest; the opening part fills the frame.
- One accent colour, and it marks what is moving right now.

## Credits and licence

Derived from [Nyxera0x/cutaway](https://github.com/Nyxera0x/cutaway) (MIT). The kit, frame capture, sound engine and review rules come from [whaleyxbt/claude-motion](https://github.com/whaleyxbt/claude-motion) (MIT). Both licence texts are in `LICENSE`; third-party notices are in `THIRD_PARTY_NOTICES.md` at the repository root.
