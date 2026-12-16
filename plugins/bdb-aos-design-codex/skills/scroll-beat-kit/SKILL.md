---
name: scroll-beat-kit
description: "Build scroll-driven pinned stories with four beats for scroll story, pinned scroll sections, beat or scroll-driven product story. Use when a page needs a pinned, scroll-timed sequence."
category: design-ui-ux
trigger: ["scroll story", "pinned scroll sections", "beat", "scroll-driven product story"]
license: MIT
source: Scroll Beat Kit by Omar Farook (@buildwithomar), https://github.com/buildwithomar/scroll-beat-kit
---

# Scroll Beat Kit

A beat section is a pinned stage where text and a visual move through a short sequence of beats as the reader scrolls. The scroll position is the timeline: no autoplay, no snapping, and scrolling back up rewinds exactly.

## When to use

- A product or feature story that pins and plays four beats while the reader scrolls.
- Requests that name "scroll story", "pinned scroll sections", "beat" or "scroll-driven product story".
- Not for: general animation or static sections. Use `motion` for those.

## Setup (never clobber)

- The kit is the folder `assets/template/` inside this skill. Treat it as read-only.
- No `scroll/` in the project yet: copy `assets/template/` to `<project>/scroll/`. Copy, never move or link.
- `scroll/` already exists: do not re-scaffold. Say it is set up and offer a new deck in it.
- Each deck is its own folder `scroll/<deck>/` with `index.html`, `brand.css`, its fonts, `brief.md` and `beatmap.md`. Never overwrite an existing deck; create a new folder and commit the current state first.
- Serve over HTTP for every preview and check: `cd scroll && python3 -m http.server 8769`. On `file://` the checks fail in a way that looks like a rendering bug.
- Read `scroll/docs/GUIDE.md` before the first deck, and `scroll/docs/model.md` before the first `draw()`.

## Moves (a vocabulary, not a layout)

- Moves: assemble, flip, spin, split into two, split into three, fold back into one, backflip, go responsive, come apart in 3D.
- Layouts (`data-layout`): `stack`, `stack-below`, `split`, `split-reverse`.
- `scroll/gallery.html` performs every move. It is a reference, not a deck. Copy its mechanics, then compose freely. A deck that still looks like the grey wireframe is not finished.
- Beyond the beat kit's moves, `references/scrolltide-patterns.md` collects six scroll-story patterns (frame-film, layer parallax, self-drawing path, sideways reel, typo moves, sticky/stacked reveals) and the checkpoint screenshot method.

## Interview (one message)

Ask in one message:

1. What do you build?
2. What is the page for?
3. Which website is the brand taken from (URL)?

Then ask for an unstructured brain dump. Derive the beats yourself (`scroll/docs/intake.md`). Never ask the user to supply the beats.

## Brand from the URL

- Run `node scripts/brand-from-url.cjs <url> --out <deck>/brand.css` inside `scroll/`. It writes every token, downloads the brand's fonts beside the file, and reports contrast and every guess.
- Act on its notes, then show the gallery in the brand: `gallery.html?brand=<deck>/brand.css`.
- Brand values live in `brand.css` only. No hex code or font name in a deck's own CSS.

## Four beats (approval gate)

- Four beats, five at most. Each beat is one idea said by one move, chosen for what it means.
- Propose the beats as a table: beat, move, and the line it says.
- Build only what the user approves. Record the approved table in `<deck>/beatmap.md`.

## Build loop

1. Write `<deck>/brief.md` from `assets/template/templates/brief.md`, then brand from the URL.
2. Propose the four beats and wait for approval.
3. Copy `gallery.html` to `<deck>/index.html`. Point its links at `../beat-engine.css`, `../beat-engine.js` and `<deck>/brand.css`. Cut the timeline to the approved beats.
4. Build beat by beat at `?beatdbg=1`, which shows story time, the beat map and frame cost.
5. Keep the engine contract (`scroll/docs/GUIDE.md`, "Fixed vs free"): timings in story time, reads in `read()`, writes in `draw()`, travel in item widths and never pixels, budgets measured against the stage and not the viewport, copy reflows instead of scaling, and reduced motion ships the end state.
6. Safari: no per-frame custom properties on the pin, sizes measured only on resize, faces decided from angles, filters only in the beat that needs them.

## Verification (before calling a deck done)

- `node scripts/beat-capture.cjs http://localhost:8769/<deck>/`: every beat moves, rests and hands off; nothing is clipped; text never overlaps.
- `bash scripts/sweep-beats.sh --src ../<deck>/index.html`: must pass at 8 widths.
- `node scripts/scroll-perf.mjs`: must pass in WebKit and Chromium. The setup is in the script header. Needs Node 22+ and a Chrome or Chromium (found automatically, or set `CHROME_PATH`). If Playwright is missing, say so and ask before installing it.
- Look at the stills. The scripts prove nothing is clipped, not that the deck is composed.

## Proof rule: Safari and Chrome, desktop and phone

- Do not call a deck done until it passes the checks at phone width (390x844) and desktop width (1440x900).
- WebKit (Safari) is covered only by `scroll-perf.mjs`. It must pass there, including the iPhone address-bar resize that makes scroll decks jump on Safari.
- Report which of these ran. A check that was not run is reported as not run.

## Ship

`node scripts/bundle.cjs <deck>/index.html --out <deck>/dist/index.html` inlines the engine, CSS, brand and fonts into one file for a single-file host.

## Font licensing (warning)

Fonts downloaded by `brand-from-url` are licensed to that brand. Use them only in that brand's own deck. Never bundle one brand's licensed fonts into another deck, the gallery or the template.

## Secrets

Keep API keys and tokens out of deck files. Use the project's secret store.

## Source and license

Adapted from the upstream Scroll Beat Kit (MIT, Copyright (c) 2026 Omar Farook). The copied `assets/template/` is the upstream kit, with the default brand kept neutral. The upstream `manifest.json` says "community" while its LICENSE file says MIT; the LICENSE file governs. See `THIRD_PARTY_NOTICES.md`.
