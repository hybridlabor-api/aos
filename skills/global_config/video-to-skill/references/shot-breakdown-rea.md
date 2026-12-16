# Shot-by-shot breakdown

Use this when the user asks how a video was made, what happens in it
shot by shot, or how to remake it — alongside, or instead of, extracting
a procedure with the parent skill. The goal is a list a second person
could rebuild the video from: what is seen, what is heard, how the edit
is joined, and what each shot needs in order to exist again.

## Work through the video in three passes

**Pass 1 — overview.** Scan the whole timeline quickly (a contact sheet
or evenly spaced frames plus the transcript) and mark the obvious cut
points and any repeated footage: intros replayed at the end, a clip
shown twice, a still held while narration continues. Repeat sightings
are logged once and cross-referenced, not broken down twice.

**Pass 2 — shot log.** Walk the timeline at playback speed and write one
row per shot — a shot is the stretch between two cuts, or between a cut
and a major in-shot change (a screen switch, a camera reposition). For
each shot take three frames: the first settled moment after the cut, a
mid-shot moment, and the last moment before the next cut. The settled
frame is the reference; the others catch motion the middle hides.

**Pass 3 — verify the uncertain rows.** Rewatch narrow ranges around
anything ambiguous: a cut you cannot place, text you cannot read, a
sound whose source is unclear, movement too fast to judge from stills.
Slow the range down, zoom the frame, or listen to that range alone.
Whatever stays unresolved is written as "to confirm", with the reason
and the check that would settle it — never upgraded to a fact.

## Row format

Keep observations, inferences and the remake recipe in separate columns;
mixing them is how guesses harden into claims.

| Field | What to record |
|---|---|
| # | Shot number, in timeline order |
| Time | Start and end timestamps, and duration |
| Cut in / out | Hard cut, jump cut, dissolve, fade, match cut, whip, cut on action — how this shot begins and how it leaves |
| Camera / framing | Shot size, angle, and movement (static, pan, push-in, handheld, screen capture). For screen recordings: which window or region fills the frame |
| Picture origin | What kind of material this is — filmed footage, screen recording, slides, animation or code-rendered graphics, a still image, generated imagery. State it as a judgement with a confidence, and say what evidence decided it |
| On-screen text / UI | Wording visible in the scene itself, copied exactly: labels, commands, titles inside a recording. Keep post-hoc overlays in their own field |
| Overlays and packaging | Subtitles or captions (their timing and styling), title cards, stickers, picture-in-picture, arrows or highlights added in the edit — each with its on/off times |
| Audio cues | Speech (who, and roughly what is said — full wording lives in the transcript), music character and whether cuts land on its beat, and sound effects pinned to the visual event they accent (a click, a pop, a whoosh), with timestamps |
| Narrative job | One line: what this shot does for the viewer — hook, context, demonstration, evidence, transition, payoff |
| Remake recipe | Per shot: what material must be obtained or created (shoot it, record it, generate it, render it from code, reuse a still), the assets a remake needs on hand, and the concrete steps in order. Note anything that must be supplied by the user because it cannot be recreated (their own screen, product, footage) |

End the list with three short sections:

- **Assets to prepare** — everything a remake needs before starting:
  source recordings, photos, reference images, fonts, music, props.
- **Rhythm notes** — average shot length, where the pace changes, and
  whether cuts follow the music, the narration, or the action.
- **Open questions** — the "to confirm" items from pass 3, grouped by
  what would resolve each one.

## Rules of thumb

- Judge picture origin from evidence inside the frames — motion
  artefacts, inconsistent details, text rendering, edge behaviour —
  not from subject matter or visual style alone. A cartoon look can be
  rendered code; a glossy product shot can be generated. When the
  evidence is thin, give a leaning and a percentage instead of a verdict.
- Distinguish what was in the scene from what the edit added. Text that
  belongs to a screen recording is scene content; the same words burned
  in later as a caption are packaging. The remake recipe differs:
  re-record the first, re-typeset the second.
- Keep shot boundaries at the original cuts even when a remake would
  merge two similar shots into one generation or one shoot. Boundaries
  describe the video as it is; merging is a recipe decision and belongs
  in the recipe column.
- The same material reused later in the timeline (a teaser replayed in
  full at the end) gets one recipe and a pointer from the second row —
  a remake should produce it once.
- Special moments the user calls out — a reveal, a trick, a mistake, a
  highlight — get a denser treatment: frames at tighter intervals
  across the moment, and the exact point where the change happens
  noted to the tenth of a second.

Source method: JuneYaooo/rea-video (Apache-2.0) — reimplemented in own words, no code copied.
