# Scroll-story patterns

Pattern vocabulary for scroll-driven sections, distilled in own words. Use one
scroll moment per page or section — one thing that happens because the visitor
scrolls — and keep everything else quiet enough for it to read. These patterns
complement the beat kit's pinned decks: pick the pattern first, then compose
beats inside it.

Shared mechanics underneath all of them: scroll progress through a tall stage
(0 at pin start, 1 at unpin) is the timeline, beats are written as windows of
that progress, and a single requestAnimationFrame loop reads layout first and
writes styles second. Never put a CSS transition on a property the loop writes
every frame, and size stages in small-viewport units so mobile browser bars do
not resize the stage mid-scroll.

## 1. Frame-film (scroll-scrubbed frame sequence)

- **When to use:** a camera move, product turn, or reveal the visitor should
  play with the scrollbar, where the subject must stay registered and scrubbing
  must be exact in both directions.
- **Mechanics:** capture one continuous shot with no cuts, encode it as a
  numbered still-image sequence (landscape and portrait cuts), and paint the
  nearest decoded frame to a canvas on each scroll tick — a frame lookup, not
  a video seek. Load coarse-to-fine (resting frames and sparse strides first,
  then the gaps), keep the source shot slow with the subject held in frame, and
  map progress to film time through a monotone curve so flat stretches hold on
  the beats that matter while steep stretches travel between them. Steer the
  crop focal point over time when copy overlays part of the frame.
- **Pitfalls:** scrubbing a video element by writing its current time every
  tick seeks asynchronously and drops frames under fast scrolling — use stills.
  A few hundred full-size decoded bitmaps will exhaust phone memory, so prefer
  compressed image elements. The portrait cut must be recomposed, not cropped,
  or the subject leaves the frame. Lift any loading gate on a spread of decoded
  frames (with a timeout), never on the whole sequence. Reduced motion: show
  the end state or a representative still instead of scrubbing.

## 2. Layer parallax (multi-depth layers at different scroll rates)

- **When to use:** depth from stills — a scene that parts as you scroll —
  without a film or WebGL.
- **Mechanics:** cut one render into same-size layers with transparency, stack
  them far-to-near inside a pinned stage, and move each at its own rate
  (transform and opacity only): far layers barely drift and settle, near layers
  travel furthest, especially on exit. Give every layer the identical crop
  (same object-fit and focal position) so they stay registered at every width,
  and ship a recomposed portrait set. Place headline copy between layer groups
  so foreground passes in front of it. The front layer can carry a solid block
  in the next section's colour so the pinned stage hands off with no seam.
- **Pitfalls:** travel must stay within each layer's transparent margin or an
  edge shows. Large layered images are a load budget — compress, size to the
  cut, and mark decorative layers hidden from assistive tech. Reduced motion:
  keep the scrollbar-driven mapping, drop any ambient drift that runs on its
  own.

## 3. Self-drawing path (SVG stroke draw-on-scroll)

- **When to use:** a route, timeline, process, or diagram with a real order,
  where the sequence itself is the content.
- **Mechanics:** draw each leg as its own SVG path over a faint dashed ghost of
  the whole route, normalising each leg to the same 0–1 dash units so scroll
  progress maps uniformly regardless of leg length. Drive stroke-dashoffset per
  leg inside its own progress window, ride a marker along the active leg using
  the path's point-at-length API, and let a counter, label, or step caption
  follow the same window so number and line always agree. Use tabular numbers
  for the readout; discrete caption changes only when the active leg changes.
- **Pitfalls:** screen readers should get the finished route as text, not a
  per-frame counter (keep fast-changing readouts out of live regions, announce
  step changes politely). Recomputing path lengths every frame is wasteful —
  measure once, on resize at most. Reduced motion: render the path fully drawn
  with its final readout.

## 4. Sideways reel (horizontal pan sections)

- **When to use:** three to six stills or cards that should pass in sequence,
  with one item becoming the focus at a time.
- **Mechanics:** pin the section, translate a horizontal track by scroll
  progress, and judge each card by its distance from a fixed focus line: the
  nearest card is full-size and opaque, others dim and shrink slightly, and
  each picture drifts a little against its own frame as it passes (oversize it
  so the drift never reveals an edge). Section length sets the pace — roughly
  one card-width of travel per comfortable scroll increment. Show a counter
  and progress bar fed by the same progress value.
- **Pitfalls:** the page must never scroll sideways itself; clip overflow on
  the root rather than an ancestor that would break pinning. On phones, stack
  the intro above the track and widen the cards instead of squeezing the
  desktop layout. Keep real alt text and list semantics — these items are
  content, discoverable without motion. Reduced motion: keep the pan (the
  visitor drives it), drop the inner drift.

## 5. Typo moves (kinetic type tied to scroll position)

- **When to use:** big type as the visual event — a wordmark, a resolving
  headline, instrument-style readouts, or a nav that must read over changing
  backgrounds.
- **Mechanics:** tie letter-spacing, blur, opacity, or a fitted width to the
  same progress windows as any other beat (e.g. tracking closes and blur clears
  as a title resolves). For a wordmark that must span edge-to-edge, measure the
  rendered text at a probe size and scale it to its container — including after
  fonts load and on resize — instead of guessing a viewport-width font size.
  Readouts (counters, clocks, distances) can follow their visual beat's window.
  A fixed nav can use blend-mode difference so one colour reads on both dark
  and light grounds, provided interactive elements inside it stay legible.
- **Pitfalls:** per-frame filters are expensive — clear the filter once the
  effect lands. Scroll-driven readouts are texture: hide them from assistive
  tech if they tick every frame. Wide tracking leaves trailing space after the
  last letter, which throws off centring unless compensated. Reduced motion:
  show the resolved type at its final size, tracking, and opacity.

## 6. Sticky/stacked reveals (pinned stage, quiet sections)

- **When to use:** the frame every other pattern lives in, and the ordinary
  entrances for sections between and below pinned stages.
- **Mechanics:** a tall section with a sticky full-height child creates the
  pin; progress through the tall section drives the stage, and scrolling back
  up rewinds it exactly. For non-stage content, an IntersectionObserver adds
  an in-view class once per element and a transform/opacity transition does
  the entrance, optionally staggered by sibling index. Hide reveal targets
  only after script has actually run (a js class on the root), so content is
  visible with no JavaScript.
- **Pitfalls:** an ancestor with overflow hidden/auto/scroll or a transform
  silently breaks sticky pinning or re-anchors fixed elements — debug the
  ancestors first. Elements inside a pinned stage are driven by progress, not
  by the observer. If the reveal script fails late, targets can stay hidden,
  so load it early or add a fallback that reveals everything. Reduced motion:
  no movement, end state visible, and no smooth-scroll smoothing.

## Checkpoint Screenshot method

A scroll page can look right at the top and be broken three screens down, so
check it where it changes — for every pattern above:

1. Serve the page over HTTP and capture screenshots at 0, 25, 50, 75, and
   100% of each pinned stage's scroll (add stops inside a beat's window if no
   checkpoint catches it fully formed), at a desktop width (1440px) and a
   phone width (390px). Add a reduced-motion capture set.
2. Open every shot in order and compare against intent: did something change
   since the last checkpoint (identical neighbours mean a stuck stage, a
   dead loop, or frames that never loaded)? Is the subject in frame on the
   phone shots? Can every visible line be read over film or layers? Do the
   holds hold, and does the stage hand off cleanly to the next section?
3. Fix everything blocking (script errors, broken media, sideways scroll,
   clipped or overlapping copy, blank bands at hand-off) and anything that
   fails at any checkpoint, at either width.
4. Re-shoot after fixes and look again — one more round is normal. Report
   which checkpoints ran; if screenshots were impossible, say so and check
   the code instead. Never claim a visual check that did not happen.

## Attribution

Pattern ideas distilled from scrolltide/ai-studio-skill skill texts (MIT); build code © Scrolltide was not copied — all patterns reimplemented/described in own words.
