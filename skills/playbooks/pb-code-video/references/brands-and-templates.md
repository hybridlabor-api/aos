# Brands, templates and design source

Use this reference before rendering. A brand fixes what every video looks
like and sounds like. A template fixes how a recurring video is built. A
design source decides the look for one project. Keep the three separate:
the brand is stored once, the template is reused per format, and the
design-source choice is recorded per project.

## Brand system

A brand is the single place where a project's visual identity is defined
for video. Store it once and apply it to every render, instead of picking
colors or fonts again in each composition. If two videos from the same
project disagree on color, type or logo placement, the brand file is
wrong or was not loaded. Fix the brand file; do not patch one render.

A brand covers five areas:

1. **Color** - the grounds, ink and one accent used on screen.
2. **Type** - the font families, weights and size steps.
3. **Voice and tone** - narrator voice if narration is used, pacing, and
   how on-screen copy should sound (formality, sentence length, words to
   avoid, product names and spelling).
4. **Logo usage** - which mark file to use on light, dark and colored
   grounds, minimum size, clear space, and where it may appear.
5. **Spacing and rhythm** - margins, grid, title position, and how text
   enters and holds. Rhythm rules stop every scene from inventing its own
   layout.

Keep brand assets (logo files, optional background clips or watermarks)
next to the brand definition so a render never depends on a file that
lives in another project.

### Suggested BRAND.md structure

Store one `BRAND.md` per brand, for example in a `brands/<brand-name>/`
folder next to its assets. Use this field list; delete fields that do not
apply and add project fields at the end:

```markdown
# Brand: <name>

- name: <display name>
- description: <one line: whose brand this is and when to use it>
- status: draft | active

## Colors
- accent: <#RRGGBB>            # the one color that marks "look here"
- ground_light: <#RRGGBB>
- ground_dark: <#RRGGBB>
- ink_on_light: <#RRGGBB>
- ink_on_dark: <#RRGGBB>
- ink_muted: <#RRGGBB>         # secondary text only
- overlay: <rgba(...)>         # scrim over footage, if used
- divider: <#RRGGBB>

## Type
- font_primary: <family stack> # headings and body
- font_mono: <family stack>    # code, data labels
- sizes: <h1/h2/body/label steps in px at 1920x1080, max ~5 sizes>

## Voice
- narrator: <voice id or "none">   # "none" = no narration for this brand
- pacing: <words per minute range, or "on-screen text only">
- tone: <short description of how copy should sound>
- copy_rules: <spelling variant, product names, claims to check, banned words>

## Logo
- mark_light_ground: <path to mark file>
- mark_dark_ground: <path to mark file, or "same mark, white fill">
- mark_min_size_px: <smallest size the mark may be rendered at>
- clear_space: <minimum clear space, e.g. height of one letter>
- placement: <where the mark appears: e.g. opening end frame only>

## Layout and motion
- margin_px: <safe margin at 1920x1080>
- title_anchor: <e.g. "left edge aligned across all scenes">
- text_hold: <minimum on-screen time for body text>
- transitions: <default transition and when effects are allowed>

## Assets
- backgrounds: <paths or "none">
- watermark: <path or "none">
```

Rules for using a brand file:

- Load the brand at composition setup. Read colors, fonts and assets from
  it; do not hard-code brand values inside scenes. One exception per scene
  is a defect, not a style choice.
- If a scene needs a color or font that is not in the brand, add it to the
  brand file first (with a reason) or record it as a design-source
  exception. Do not add it silently to one scene.
- When a brand changes (new accent, new font), update the file once. All
  templates that read the brand pick the change up on the next render.
- A project with no brand file uses the default brand for that project
  folder. Say so in the execution record; do not claim a custom brand was
  applied.

## Templates

A template is a reusable composition structure: the scene order, slide
components and timing for a recurring format, parameterized by the brand
and by per-video config (title, sections, durations, assets).

Typical templates:

- **Opening / end card** - brand mark, title treatment and close, reused
  at the head or tail of otherwise different videos.
- **Series format** - fixed chapter structure (intro, segments, summary,
  call to action) for a numbered series released over time.
- **Format templates** - product demo, tutorial, changelog or comparison
  shapes, each with its own opening, body scenes and end card.

A template reads the brand for color, type and logo, and takes the video's
own data (titles, copy, clips, durations) as config. Build it that way
from the start: components take values from the brand and the config, so
the same template works for the next episode without editing scenes.

### Template vs one-off

Create a template when:

- the same format will recur (a series, weekly clips, per-release videos);
- the opening, end card or chapter structure repeats even if content differs;
- two or more videos already share the same scene order by hand.

Use a one-off composition when:

- the video is a single launch film, promo or demo with no planned repeat;
- the structure is still being explored and may change after the first cut.

One-off first, template second is a valid path: build the first video
plainly, and extract a template only when the repeat actually happens.
Extracting too early freezes a structure that has not been tested yet.

A template earns its keep only if it renders standalone, with a documented
config (fields, defaults, required assets) and a short note on what it is
for. Record the template name and the config used in the execution record,
the same way the chosen engine is recorded.

Note for Hyperframes launch films: `/brag` owns the concept, storyboard,
tone and delivery for its short project launch films, and picks its
composition per project. A brand file still applies to a brag render when
the project has one - load its colors, type and logo instead of inventing
values per film. A brag film does not become a template just because it
rendered well once.

## Design source

The design source is whoever or whatever decides how one project looks:
the palette, the type pairing and the visual idea. This is separate from
the brand file, which stores the values. The design source produces the
values; the brand file records and applies them.

Per project, choose exactly ONE design source for the video-design step:

1. **The project's own video-design skill** - the default when the project
   ships one. It works from the brand file and its own rules.
2. **An external design skill or plugin** installed in the session, for
   example a taste or frontend-design skill. Use it when the user asks
   for it or when the project has no design skill of its own.

Record the choice before building, in the project record or brief, as one
line, for example:

```
design source: <skill-name or "project video-design">
```

Then write the decisions the source produced (grounds per act, ink on
each ground, the single accent, type family and weights, and any rule the
source asked to turn off) into a short design note for the project, and
build from that note. Every later session reads the same note, so the
project does not drift between sessions.

Rules:

- **Never silently mix sources.** Do not take the palette from one source
  and the typography from another without recording it as the choice. If
  two sources disagree, the recorded source wins; the other is noted as
  rejected, not blended in.
- If the chosen source conflicts with a standing video rule (for example
  it wants a gradient glow in every scene), the standing rule wins unless
  the brand requires the exception. Record the exception in the design
  note under "rules turned off" so a reviewer can see it.
- If no design source is recorded for a project, ask once which source to
  use and record the answer. Do not proceed on an assumed default without
  writing it down.
- A design source does not need to know the render engine. It only needs
  to answer five things: the grounds, the ink on each ground, one accent,
  the type family and weights, and the rules it wants off. If a source
  cannot answer those, it is not a usable design source for video.

### Critique the render from a contact sheet

After rendering, make a contact sheet: one settled frame per scene, tiled
in order. Read the sheet as a whole before reading any single frame, and
score only what is visible in the pictures - automated checks can measure
contrast and text size, but they cannot say whether the video is good.
Make separate passes: what is seen in one second; whether color changes
match the story's turns; whether neighboring scenes differ clearly in
lightness; whether the accent sits on one thing per frame; whether any
un-chosen color appears; whether titles share one left edge; and whether
every frame has one dominant thing. Score design, clarity, idea and
content, apply caps for visible defects (three-line titles, unreadable
small text, unsupported numbers), fix the top problems in order - untrue
content first, then acts and color, then hierarchy, then type - and
re-render. Stop after about three rounds when a round finds nothing above
detail level.

## Using this reference in pb-code-video

Before the Route step selects an engine, confirm three things and record
them in the brief or execution record:

1. which brand file applies (or "default brand, no custom file");
2. which template applies, or "one-off composition";
3. which design source was chosen for this project, recorded in one line.

If any of the three is missing and the project needs it, resolve it before
rendering. Rendering first and aligning brand, template and design source
afterwards costs a re-render for every mismatch.

Concepts source: digitalsamba/agent-video-toolkit creating-brands/creating-templates + video-design/sources (MIT) — reimplemented in own words, no code or text copied.
