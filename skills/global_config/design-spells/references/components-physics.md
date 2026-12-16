# Components Physics

Physical-interaction patterns for the cases a fixed spell recipe cannot cover: something follows the pointer, is dragged and flung, settles after a release, idles on a canvas, or moves as text. Use these only when the interaction itself is physical. If the job is a state change with a fixed start and end (colour, opacity, a toggle flipping), a CSS transition is simpler and cheaper — see Pattern 1, "When a tween still wins".

Shared rules for every pattern below:

- **Write per-frame values to CSS custom properties or a ref's `style`, never to render state.** Re-rendering a tree at frame rate is the single most common cause of jank in physics components.
- **One interaction per component.** Name it in one sentence ("the card leans toward the cursor", "the rail keeps the flick's speed and snaps"). If it takes two sentences, it is two components.
- **Keep the real control in the DOM.** Canvas and WebGL layers are decoration (`aria-hidden="true"`); the button, slider or link underneath carries the label, the focus ring and the keyboard behaviour.
- **Cap the pixel ratio at 2** on every canvas/WebGL surface, and paint only while the element is on screen and the tab is visible (Pattern 4).

---

## 1. Spring physics

- **Feel goal:** motion that follows, settles or answers a press with a sense of weight — and that can change its mind mid-flight without a visible jump.
- **Mechanism:** a spring integrates a force toward its target every sub-step: pull proportional to the remaining distance, opposed by damping proportional to current speed, divided by mass. Because it carries velocity, it can be retargeted at any moment and it arrives already moving the right way. Step it in fixed sub-steps (for example 1/240 s) inside the frame loop so it behaves identically at 30, 60 and 144 Hz, and declare it settled only when both remaining distance and speed fall below a small precision threshold — then it can sleep (Pattern 4).
- **Tuning knobs:**
  - *Stiffness* — how eagerly it chases the target. Higher reads "snappy", lower reads "heavy or dreamy".
  - *Damping* — how much overshoot survives. The damping ratio `c / (2·√(k·m))` is the intuition that matters: **1.0** settles with no overshoot, **below 1** overshoots and wobbles, **above 1** creeps in slowly.
  - *Mass* — scales both other knobs together; raising mass slows everything without changing the overshoot character.
  - A good general-purpose starting spring is stiffness around 170, damping around 20, mass 1 (ratio ≈ 0.77: quick arrival, one small overshoot, no wobble). Small controls (presses, toggles) want stiffer and more damped (≈ 320 / 32); large surfaces and slow follows want softer (≈ 90 / 18). Reserve a deliberately under-damped spring (ratio ≈ 0.3) for pieces that must visibly bounce — and see Pattern 7 on why that is rare here.
  - When a designer says "about 300 ms with a little bounce", convert: pick a natural period, derive stiffness from angular frequency squared times mass, and damping from the desired bounce fraction. You rarely need the exact algebra in the component; you need the two dials above turned independently.
- **When a spring beats a tween:** the target moves (pointer-following), the motion is interrupted or retargeted (hover off mid-animation), the gesture hands over velocity on release (Patterns 2–3), or several properties must travel together and settle together. **When a tween still wins:** colour, opacity, and any one-shot state change with nothing interrupting it — a transition runs off the main thread and cannot overshoot.
- **Accessibility / perf pitfalls:**
  - *Reduced motion:* jump the spring straight to its target (no integration, no overshoot). Motion the visitor drives directly (a drag) may still follow the pointer, but without overshoot.
  - *Frame budget:* fixed-substep integration is cheap for a handful of springs; step every spring each frame and only then check "did any move" — short-circuiting the check freezes the springs after the first settled one. Stop the loop when all have settled.
  - *Precision:* a 0.01 threshold suits pixels and degrees; normalised 0–1 values need a tighter one (≈ 0.001) or the surface visibly stops one step early.

## 2. Pointer physics: following, tilt and magnetic attraction

- **Feel goal:** a surface that leans, glows or pulls toward the cursor so the pointer feels like it touches something, and a primary control that reaches a little toward the hand.
- **Mechanism:** convert the pointer position into a 0–1 point inside the element that actually draws (a canvas that bleeds past its button is measured against the canvas, not the button), then feed spring targets derived from it: tilt angles from the offset from centre, a glare position from the point itself, a magnetic offset from `(pointer − centre) × strength`. Clamp every derived target to a sane radius. On leave, return all targets to rest and let the springs settle. Gate all of it to real hover-capable pointers (see pitfalls) and give touch its own press feedback instead.
- **Tuning knobs:**
  - *Max tilt* (degrees at the edge, commonly 8–12) and *glare radius/strength* — the visible personality.
  - *Magnetic strength and clamp radius* — keep the lean small (a few pixels, never more than ~6 px on a button) and at most one element per screen; a control that runs away from the hand is worse than a still one.
  - *Spring choice* — the general-purpose spring from Pattern 1 for follows; a snappier one for the magnetic return so the element snaps home on leave.
- **Accessibility / perf pitfalls:**
  - *Touch:* hover effects must never attach on touch devices — a phone fires hover on tap and it sticks. Gate in script with a hover-and-fine-pointer media check and in CSS with `@media (hover: hover) and (pointer: fine)`. Touch gets a press state (`:active` scale/ripple), never nothing.
  - *Reduced motion:* never attach the handlers; the surface stays flat and the press feedback remains.
  - *Frame budget:* read the element's box once on pointer-enter, not on every move — a layout read per move event thrashes layout. Write results to CSS custom properties inside the sleeping loop, not to state.
  - *Focus:* a following surface must not swallow or move the focus ring; the DOM control underneath keeps `:focus-visible` styling that is visible on every background.

## 3. Drag with momentum, velocity tracking and snap

- **Feel goal:** content that follows the finger or cursor exactly while held, keeps the flick's speed on release, resists past the ends, and settles on the nearest sensible stop — the same result from the keyboard.
- **Mechanism:** on pointer-down, capture the pointer so the drag survives leaving the element, and record the start point and the current position. While held, write the position directly (no spring — a spring during the drag feels like dragging through syrup), track recent pointer samples (roughly the last 100 ms) to estimate release velocity in px/s, and apply a rubber-band factor (past the ends, content moves about a third as far as the pointer). On release, project where the content would coast to (`position + velocity × coast-time`, coast ≈ 0.15–0.2 s), snap to the stop nearest that projection — not to the release point — and hand the release velocity to the settle spring so the motion continues the gesture instead of restarting from rest. A drag that ended still reports velocity 0 and must not fling.
- **Tuning knobs:**
  - *Coast factor* — how far a flick travels; tune so a gentle release lands on the nearest stop and a hard flick skips cards.
  - *Rubber-band give* (≈ 0.35) — how much the ends resist.
  - *Moved threshold* (a few px) — a real drag must swallow the click that follows it, or tapping a link inside the track fires on release.
  - *Settle spring* — the general-purpose spring, with velocity inherited from the release.
- **Accessibility / perf pitfalls:**
  - *Keyboard parity is part of the pattern, not an extra:* arrow keys move between stops, Home/End jump to the ends, real previous/next buttons exist, and a polite live region announces "2 of 5". Focus stays on a focusable viewport with a visible ring.
  - *Touch scrolling:* set `touch-action` so the page still scrolls on the other axis (`pan-y` for a horizontal drag); reserve `touch-action: none` for a full 2D surface where the page must not scroll at all.
  - *Reduced motion:* the settle jumps to the target stop; the drag itself still follows the pointer one-to-one.
  - *Frame budget:* measure step size on resize (observer on the track), write one transform per frame, and swallow exactly one click after a moved drag.

## 4. The frame loop: idle and ambient motion that does not annoy

- **Feel goal:** ambient motion (a particle field, a breathing glow, a slow drift) that is alive while seen and completely silent — in cost and in attention — when not.
- **Mechanism:** one `requestAnimationFrame` loop per component that (a) clamps the frame delta to `[0, ~1/20 s]` in both directions — the first timestamp a browser hands over can precede your setup clock, and an unclamped delta after a tab switch flings a spring across the screen; (b) runs only while the element intersects the viewport (with a small root margin) and the tab is visible; and (c) sleeps when its tick reports "nothing moved", waking again from whatever event starts motion (pointer, prop change, resize). Ambient fields that never settle rely on the on-screen half of the loop instead of the sleep half.
- **Tuning knobs:**
  - *Max delta* (≈ 50 ms) — the tab-switch guard.
  - *Dampening form* — express decay as `exp(−k·dt)` rather than a fixed per-frame multiplier, or motion speed changes with the display's refresh rate.
  - *Ambient amplitude and speed* — slow wave amplitudes (a few px) and periods of seconds, not hundreds of milliseconds; if a visitor notices the loop before the content, it is too loud.
- **Accessibility / perf pitfalls:**
  - *Reduced motion:* ambient loops stop (draw one still frame if the surface needs it); visitor-driven motion (drag, slider) still follows. Watch the media query for changes at runtime, not just at load.
  - *Distraction floor:* nothing flashes more than three times a second; anything that moves on its own for more than five seconds needs a pause control. A loop that only runs during a real wait (a loader) is not ambient — it stops when the wait ends.
  - *Battery/frame budget:* a component idling at 60 fps off-screen or settled is pure waste — this is why the loop sleeps and why off-screen and hidden-tab pausing are mandatory, not polish. Never drive a render framework's state per frame.

## 5. Canvas 2D interaction surfaces

- **Feel goal:** thousands of small things — dust, trails, grids, ink — reacting to the pointer, without a GPU program.
- **Mechanism:** size the canvas to its CSS box at a pixel ratio capped at 2 and draw in CSS pixels via a scale transform. Keep particle state in typed arrays allocated on resize (never objects allocated per frame, which hitch on garbage collection), give each particle a soft spring home plus a slow drift wave, and push particles away from the pointer within a reach radius. Batch draws by style: set the fill once, then many small rectangles — changing style per particle is the slowest thing a 2D canvas does, and rectangles beat arcs at dot sizes. Read colours from CSS custom properties so the host can restyle you.
- **Tuning knobs:**
  - *Density scaled by area, with a hard cap* (≈ 11 particles per 10,000 CSS px, capped in the low thousands) — a field sized for a laptop must not triple on a 4K monitor.
  - *Home-spring stiffness and pointer push strength/reach* — how far the field parts and how quickly it returns.
  - *Damping rate* in `exp(−k·dt)` form (Pattern 4) so the feel is refresh-rate independent.
- **Accessibility / perf pitfalls:**
  - *Reduced motion:* draw one still frame; only the pointer's own wake (the field parting under the cursor) may animate, and it settles quickly.
  - *Touch:* a full-surface canvas takes `touch-action: none` only if it is the primary interaction; otherwise leave page scrolling intact and let touch simply not drive the field.
  - *Semantics:* decorative canvases are `aria-hidden="true"` and never focusable; anything the field means must also be said in text. Re-seed on resize via an observer on the canvas itself, not `window.resize`.

## 6. WebGL interaction surfaces — and when 2D canvas is enough

- **Feel goal:** liquid edges, refraction, light that follows the pointer — per-pixel effects CSS and 2D canvas genuinely cannot draw.
- **Mechanism:** one fragment shader over a full-screen triangle (no geometry buffers to manage), driven by spring-smoothed uniforms for pointer position, hover and press. Draw shapes as signed distance fields in the shader and blend them with a smooth minimum so a following drop melts into an edge instead of cutting a crease; squash the field slightly on press. The DOM control stays on top with real text; the canvas is decoration behind it, slightly larger than the control (declared bleed) so effects can leave the edge.
- **Choosing the surface:**
  | Reach for | When |
  |---|---|
  | DOM + CSS/springs | Cards, toggles, menus, text, most controls — the lightest option |
  | Canvas 2D | Many small particles, strokes, grids, ink; no lighting or distortion (Pattern 5) |
  | WebGL, one fragment shader | Liquid/glassy surfaces, refraction, distortion, per-pixel light |
  | A 3D library | Only real geometry: models, 3D type, a mesh that folds |
  
  One component, one technique: a WebGL layer stacked on a canvas field for a single effect is two GPU-heavy layers for one job.
- **Tuning knobs:**
  - *Pixel-ratio cap* (2) and *power preference* — a "low-power" context hint is enough for a decorative surface.
  - *Bleed* — how far past the control the canvas may paint; declare it in the hand-over notes so the host leaves room.
  - *Anti-aliasing width* — smooth the distance field over about one device pixel in the shader; the canvas anti-alias flag does nothing for a full-screen triangle.
- **Accessibility / perf pitfalls:**
  - *Context loss is normal:* browsers drop WebGL contexts on GPU resets and backgrounded tabs and cap how many a page may hold. Prevent the default on the loss event (without it the browser never offers the context back), rebuild all programs/textures from scratch on restore, and show a flat CSS fallback when WebGL2 is unavailable. Never destroy the context yourself on teardown — a remounted component then owns a dead canvas.
  - *Colours:* read them from CSS custom properties at build time (rebuild on restore re-reads them), output premultiplied alpha end to end or edges fringe dark on light backgrounds, and write your own integer-lattice hash for shader noise — the common sine-based hashes collapse into hard blocks at large coordinates.
  - *Reduced motion / touch:* springs jump to target (pointer position may still follow, without travel animation); touch gets the press squash, never a stuck hover state.
  - *Frame budget:* the WebGL layer renders inside the same sleeping loop (Pattern 4) — a settled liquid button must not repaint at 60 fps.

## 7. Drop-in entrances and dropped-object settling

- **Feel goal:** a panel, sheet or dropped tile that arrives and comes to rest like it has weight — visibly settling, never bouncing like a toy.
- **Mechanism:** start the element a short distance and a small scale away from rest (for example 12 px of rise and 0.98 scale) and let an ease-out transition or a near-critically-damped spring (ratio ≈ 0.8–1.0) carry it home. For an object dropped by the visitor, the settle spring is the same one from Pattern 3: inherit the release velocity, let the spring bring it to its resting stop, and stop. Restraint is the mechanism's tuning, not an afterthought: at most one small overshoot, no repeated oscillation, no elastic easing on anything the visitor must read or tap next.
- **Tuning knobs:**
  - *Start offset and scale* — small enough that the arrival reads as "placed", not "thrown".
  - *Damping ratio* — keep it at or modestly below 1; a playful ratio (≈ 0.3, several visible bounces) is reserved for a deliberate, single, non-interactive flourish and never for controls, sheets or anything over a reading flow.
  - *Duration* for the timed variant — 200–300 ms for state changes; entrances may run a little longer (≈ 700 ms) only when they are the page's one opening gesture.
- **Accessibility / perf pitfalls:**
  - *Reduced motion:* no travel at all — the end state (scrim, panel, tile in place) appears at once or with a short opacity fade. The resting position must be identical either way; motion never carries meaning.
  - *No-JS / first paint:* if the hidden start state depends on a class added after hydration, the element must still be visible without it.
  - *Frame budget:* transform and opacity only; keep the element rendered and toggle a state attribute — toggling `display` kills the transition and forces a repaint.

## 8. Kinetic text covered by physics

- **Feel goal:** a headline that rises letter by letter into place and then is simply, stably readable.
- **Mechanism:** split the text into graphemes (user-perceived characters, so emoji and accented letters stay whole), wrap each word in a non-breaking inline block, and stagger letters with a per-letter delay — shrinking the stagger on long lines so the last letter still lands within about a second. Animate only `translate` and `opacity` so the line never reflows. Trigger once, when the headline enters the viewport.
- **Tuning knobs:**
  - *Per-letter stagger* (≈ 20–25 ms, capped by total time) and *rise distance* (≈ 0.5 em).
  - *Per-letter duration* (≈ 600–700 ms ease-out) — the letter's own travel, distinct from the stagger.
  - *Trigger margin* — fire slightly before the headline is fully in view, never re-run on scroll back.
- **Accessibility / perf pitfalls:**
  - *One readable copy:* keep the whole sentence in a visually hidden span for screen readers, search and translation, and mark the split letters `aria-hidden` — split letters alone are spelled out one by one. Lines break between words, never mid-word.
  - *Reduced motion:* letters are simply visible; no stagger, no rise.
  - *Frame budget:* one transition per letter, compositor-only properties; without JavaScript the text must still show — hide the start state only behind a hydration marker.

## 9. The drop-in contract for physics components

- **Feel goal:** the component drops into a page it has never seen without breaking that page or being broken by it — physics included.
- **Mechanism:** one short class prefix per component, carried by every class, custom property and keyframe name, and declared on the component's root (never `:root`, never bare element selectors). Per-frame values travel through those prefixed custom properties. The component fills its slot instead of sizing the page, isolates its stacking context, takes colours and fonts (with fallbacks) from prefixed custom properties, and declares any bleed past its box. Keep the component's files apart from any demo page beside it.
- **Tuning knobs:**
  - *Custom-property names* — prefixed defaults the host can override from one place.
  - *Declared bleed* — the exact pixels a canvas or glow paints outside the box, stated in the hand-over notes.
  - *Expected parent size* — stated explicitly when the component needs room to move.
- **Accessibility / perf pitfalls:**
  - A physics layer that leaks a global selector or a `:root` token restyles the host silently — the contract exists to make that impossible.
  - Container queries need a container above the querying element; putting the container on the wrong node resolves units against the viewport and distorts the physics surface.
  - Every interactive physics component still ships the floor: a real DOM control with an accessible name, a visible `:focus-visible` ring on every background, 44 × 44 px targets where possible (never under 24 × 24), keyboard parity for everything the pointer can do, and live regions announcing results, never per-frame motion.

---

Techniques distilled from scrolltide/components-skill (MIT © Scrolltide) — described in own words, no code copied.
