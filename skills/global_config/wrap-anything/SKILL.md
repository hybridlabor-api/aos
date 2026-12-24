---
name: wrap-anything
description: >-
  Create year-in-review videos from the user's own data and style: a p5.js sketch exported as a 1080x1920 video. Use when the user wants a year-in-review or recap video made from their own data.
category: media-eventtech
source: "Butter-Creatives/wrap-anything (MIT)"
---

# Wrap Anything

Use this technique to create year-in-review videos with your own content and style.

## 1. Gather data

Get the user, if not already provided, to give you the data they want in the video. This may be manual content they tell you, images or video they want included, a json/csv dump from some external service, etc. If the user does not have the data yet, research how to get it, and guide them through the process of giving it to you.

- Prefer an official data export when the service offers one. Check the service's docs for how long it takes, and tell the user up front: some exports take hours or days, so they shouldn't expect the data to be available right away.
- Use only official exports and data the user gives you. Do not scrape a third-party service's pages.

## 2. Pick a style

Analyze the user's brand style (e.g. looking at a website or images), and write code *inspired* by the `references` folder, geared towards the motifs from their brand. Ask the user to attach visual references (screenshots, brand images, other videos they like) before you start designing.

### Reference sketches

Each file is a standalone, runnable HTML page with one p5.js sketch. Colors, text, and sizes are constants at the top of the file. Open the file for the techniques worth lifting; the doc comment at the top of each one lists them. Most of them are backgrounds with no text or images of their own: they're meant to sit behind whatever foreground content a scene needs, and several only fill part of the frame to leave room for it. The intros and the ranking list include their own content.

| File | What it looks like | Good for |
| --- | --- | --- |
| `references/2024/intro.html` | The year's two glyphs as a spiral of repeated, rotating copies with a 3-color gradient fill; gradient frames wipe in at the start | Intro (includes the year text) |
| `references/2024/rectangles.html` | Nested gradient rectangles that scale and rotate in around an off-center anchor, spin, then collapse | Background |
| `references/2024/ribbons.html` | Vertical bezier ribbons flowing through a 4-color palette, over a drifting starfield | Background |
| `references/2024/diamond.html` | Rows of gradient bars that slide out into a diamond (horizontal or vertical) | Background |
| `references/2025/intro.html` | Scrolling stripe/ring shader panels, a giant squished year sliding across, a wobbling accent line, circle-clip reveal | Intro (includes the year text) |
| `references/2025/checkers.html` | A scrolling checkerboard band with an accent-color wave | Background |
| `references/2025/concentric.html` | A band of rippling concentric rings with one highlighted ring, plus a wobbling line | Background |
| `references/2025/flip.html` | A staggered grid of coins flipping over in a wave, plus a wobbling line | Background |
| `references/2025/ranking-simple.html` | A ranked list: number column, then each entry on a filled bar, text shrunk to fit, centered on the canvas | Multi Spotlight (Top N), brings its own content |
| `references/2026/year-card.html` | Glowing concentric rings with either the big gradient year or a spinning globe in the middle | Intro or End card (includes the year text) |
| `references/2026/ripple-background.html` | Blurred 3D petal shapes drifting in two groups, mapped through a 5-stop palette with grain; several presets | Background |
| `references/2026/stat-counter.html` | One big number that counts up, with a headline that changes by stage and a label underneath | Count, brings its own content |
| `references/2026/ranked-list.html` | A title and numbered rows that slide in, with one highlighted row and an equalizer | Multi Spotlight (Top N), brings its own content |

`references/ease.js` is a set of easing functions (`linear`, plus sine, quad, cubic, quart, quint, expo, circ, and elastic, each as `easeIn`, `easeOut`, and `easeInOut`). Each takes a progress `t` from 0 to 1 and returns the eased value. Copy the ones you need into the sketch.

The references load fonts from Google Fonts and no media of their own. When a scene loads images or video, serve the project from a local server (see step 5) rather than opening it from `file://`.

## 3. Pick scenes

A year-in-review template will have a number of scenes, starting with an intro and generally ending with an end card. Here are types of scenes you may pull from (you may have more than one of each, especially if using them for different metrics):

- **Intro**: Required. A splashy graphic usually with bold typography indicating the current year.
- **Count**: Typography-focused with usually one big number, such as total minutes listened, or miles run, or dollars saved, etc.
- **Spotlight**: Media-focused with usually a picture singled out. Used for things like a top artist, album, song, etc. Generally has subheadings to explain the focused media.
- **Multi Spotlight**: Similar to the above, but might be a 2x2 grid for Top 4, or column of images + titles for a Top N, etc.
- **Archetype**: Picking one of a set of options describing the data, e.g. "Explorer" for someone who listens to a variety of music or "Purist" for someone who only listens to one thing. Often paired with an abstract graphic specific to each archetype. If coding this up, come up with a small set (4-5) of archetypes that the code handles, including descriptions of when to pick each in comments, so that others using your project as a template can pick the right one for their data.
- **Fact**: Highlight an interesting insight from the data, e.g. "In February you used your agent 2x more than any other month". Often with a playful subheading like, "Must have been a busy month!"
- **Transition**: Not unique per user, just there to segue between topics. e.g. "Who else got a lot of play this year?" This will also be typographic on an abstract background, but with less bold typography than other scenes.
- **End card**: Optional. Sometimes a stylistic remix of the intro graphics.

You may also create new slide types for the unique domain the user asks for, e.g.:
- A map of the world for places you've traveled
- A gold/silver/bronze podium ranking top 3 best scores/times/etc
- A time visualization like GitHub's green squares for contributions

Each scene hovers around 7s. It can be shorter if there is not much content, and longer if there is more content (e.g. for Top N), but make sure you do not put so much content that it would not be parseable in ~10s.

## 4. Assemble the code

Copy `assets/template` to make the project for the user. Write a single p5.js 2.4.0 sketch that combines the pieces needed: backgrounds, foreground elements (custom layouts, or just simple text + images), and configure the variables for each to make sure the fonts and colors match the user's chosen brand style. Handle timing such that scenes play back one after the other. The template is set up to loop at a given amount of frames and also use that for the export duration; update that variable to be the sum of all the scene lengths.

If you can, check that it runs and fix any errors you encounter before giving it to the user. If you have browser automation access, also inspect the sketch visually at several points in each scene to check your work, e.g. for text that is cut off, overlapping, or offscreen.

### Template conventions

- The canvas is 360x640 CSS pixels with `pixelDensity(3)`, so the export is 1080x1920 at 60fps. Design in 360x640 coordinates. The main canvas is in WEBGL mode, so its origin is the center of the canvas. To use 2D mode for some scenes, draw those scenes into a `createGraphics()` and draw that onto the main canvas.
- Time everything from `frameCount`, e.g. `(frameCount - 1) % totalFrames`. The export runs `frameCount` from 1 to `totalFrames` and locks `millis()` to it, but in the live preview `millis()` is wall-clock time that never loops.
- The export button passes `totalFrames` to `exportVideo(totalFrames)`. Keep the sketch's loop and the button using the same constant.
- Load fonts with `loadFont('<Google Fonts css2 URL>')`. WEBGL `text()` only works with a font loaded this way. The template already includes p5.woff2, which Google's woff2 files need.
- The references write shaders with p5.strands: `buildMaterialShader(fn)` with `pixelInputs.begin()` / `pixelInputs.end()` (and `objectInputs`, `finalColor`, etc.). Follow that style.
- Make sure text never gets cut off, overlaps other elements, or goes offscreen. Handle text wrapping.
- Prefer constants at the top of the file over DOM inputs (color pickers, sliders) so the user can change things in the code.
- `createVideo()` and `loadImage()` (for GIFs) are wrapped by the template so videos and GIFs follow the export clock automatically. Their files must be same-origin (see step 5).

### Combining reference sketches into scenes

The references are written to run on their own, so they need adapting before they can be one scene among several:

- Turn each `setup()` into an init function and each `draw()` into a function like `drawIntro(frame)`, where `frame` is the frame within that scene (0 at the scene's start). Drop each reference's own `totalFrames`: the template's is the one that matters.
- Replace `frameCount` with the scene's local `frame`, and `millis()` with `frame * 1000 / 60`. Some references time their intro/exit against `totalFrames` or a fixed number of seconds, so give each scene its own length in place of that.
- Keep each `draw()` wrapped in `push()` / `pop()`, otherwise shader, stroke, and transform state leaks from one scene into the next.
- The references each declare their own top-level constants with the same names (`c1`, `c2`, `bgColor`, `FONT_URL`, ...), which collide when combined. Merge the ones scenes have in common, like the color scheme and fonts, into one shared set at the top of the sketch and have every scene use it. This keeps the video visually consistent and makes it easy to restyle. Only rename or namespace what genuinely differs per scene.

## 5. Deliver for export

The template code includes code to record an export at the click of a button. It renders the video and downloads `wrapped.mp4` (or `wrapped.webm` if the browser can't encode H.264). The export has no audio: if the user wants music or voiceover, tell them to add it in a video editor afterward.

Your final message should be short. Do not write a big paragraph summarizing what you built, listing every scene, or explaining the code. Just tell the user how to view and export their project, which ideally means giving them a link to open in their browser and telling them to click the export button there. One or two sentences, plus the link.

If media needs to be loaded, then the sketch won't work from a `file://` URL: you will need to launch an http server from the sketch folder, e.g. via python if available. If loading video, use one that supports HTTP Range requests instead, like `npx http-server@14.1.1 -c-1`: with `python3 -m http.server` videos can't be seeked, so the export fails with a "couldn't seek video" error. Whether you simply give the user a link to the file or give them a `localhost` link will depend on this.

## 6. Offer next steps

After giving the export instructions, offer the user, in one line, to adjust scenes, timing or layout in the sketch code. Do not send the project to a third-party service unless the user asks for one by name.
