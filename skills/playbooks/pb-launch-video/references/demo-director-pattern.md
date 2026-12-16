# Demo-director pattern

A planned, faithful walkthrough of a real product. The idea is simple: write
down exactly what will happen on screen before you record or render anything,
so the film shows the product working rather than an impression of it. A short
written script is cheap to change; a rendered video is not.

Use this pattern whenever the launch video claims to show the shipped app,
a landing page, or a SaaS demo at a live URL. It sits between the composition
brief and the render: the brief decides what the film is about, the demo script
decides, beat by beat, what the viewer will actually see happen.

## When to use it, and when not

- Use it when the value is a workflow the viewer can watch: open a page, take
  an action, see the result.
- Use it as a hybrid when the frame around the app is designed (titles,
  captions, clean backgrounds) but the inside of that frame is the real app.
- Skip the full walkthrough treatment when there is little or no interface to
  show and the film is a designed announcement. Even then, write the beat list
  first; only the faithfulness rules below relax, not the habit of planning.

## The demo script

Write the script to `renders/<project>/demo-script.md` (or alongside the
composition brief if the project layout differs). One row per beat, in the
order the viewer will see them. A beat is one clear thing happening: opening
a view, clicking a control, typing a query, getting a result.

For every beat, record five things:

1. **Goal** — what the viewer should understand or notice by the end of this
   beat, in one short sentence. If you cannot state it, the beat earns nothing
   and should be cut.
2. **On-screen action** — the concrete steps in the real UI: page or view,
   control clicked or hovered, text typed, key pressed, and the visible result
   the action produces. Name controls as they are labelled in the product.
3. **Narration / caption line** — the exact words spoken or shown over the
   beat. Keep them plain, specific, and in the viewer's terms. Describe what
   is happening; do not decorate it.
4. **Timing budget** — how many seconds the beat gets, including the pause
   before and after the action so the viewer can register the result. Beat
   budgets should add up to the target length from the brief.
5. **Fallback if the UI differs** — what to do when the live or recorded UI
   does not match the script: which alternate path still shows the same goal,
   or when to cut the beat entirely. Decide this on paper, not mid-recording.

Cover the whole script with a short header:

- Target length, formats, and render tool, copied from the brief so the script
  and the render cannot drift apart.
- The live URL (or local build) and the product version being shown.
- The one idea of the film: the single outcome the walkthrough demonstrates.
- Test data used on screen, if any, so nothing private or unrealistic appears.

Rules for the script itself:

- Write the script before recording or rendering. Do not improvise the order
  of actions in front of a recorder.
- Keep beats sequential and honest to the real workflow. If a step takes real
  time in the product, budget real time, or state plainly on screen that time
  has been compressed.
- Prefer fewer, complete beats over many clipped ones. One action shown fully
  beats three actions only touched.
- Mark any beat that depends on a login, seeded data, or a network call, so
  the pre-render checklist can confirm it works before the expensive part.
- If a beat needs the product to do something it cannot do at the pinned
  version, cut the beat. Do not script around a missing capability.

## Faithfulness rules

These rules are what separate a walkthrough from a mood piece:

- **Real app only.** Inside the app frame, show the actual product: the real
  pages, real components, and real labels from the pinned version. If you
  recreate a screen for rendering, copy its real strings, density, and states
  from the running app rather than tidying it into a cleaner fictional one.
- **No fake UI states.** Do not invent screens, dialogs, empty states,
  success messages, or data the product does not produce. A scripted
  simulation may skip waiting and remove errors; it may never add capability
  the product lacks.
- **Version pin.** Record the exact version, build, or deploy shown in the
  script header, and re-check it at render time. If the URL now serves a
  different version, update the script or cut the affected beats before
  rendering, never after.
- **Realistic data only.** Use seed or demo data that matches what a real user
  could have. No invented names presented as real customers, no testimonials
  the product page does not carry, no numbers nobody measured.
- **Readable by camera, not by scaling.** Keep the UI at its natural size and
  make it readable with framing and pauses. Do not blow text up inside the
  app frame just for the video.
- **Outside the frame, stay plain.** Titles, captions, and backgrounds around
  the app should use the product's own look. In a walkthrough, let the product
  be the picture; decoration competes with the evidence.

## Pre-render checklist

Complete this against the running app before any recording or render:

- [ ] The script header matches the brief: length, formats, render tool.
- [ ] The URL loads the pinned version; the version was re-checked today.
- [ ] Every beat was walked through once by hand, in order, without errors.
- [ ] Every login, seed-data, and network dependency in the script works now.
- [ ] Each beat's fallback was tried or judged unnecessary, in writing.
- [ ] Beat timings add up to the target length, with pauses included.
- [ ] Narration lines name only things the pinned version actually does.
- [ ] The window, viewport, and zoom used for recording match the script.
- [ ] No private data, tokens, or internal URLs can appear on screen.
- [ ] The first and last beats were checked: the film opens on the product
      itself, and ends on a real result, not a decorative card.

If any item fails, fix the script or the setup first. Rendering over a broken
beat only makes the problem more expensive.

Pattern source: precious112/demo-director (MIT) — reimplemented in own words.
