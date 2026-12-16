# Finish gate: browser consistency check and copy lint

The AOS finish gate is the last check between "built" and "handed over". It
answers two questions with evidence, not impressions: does the page hold up
in a real browser at desktop and phone widths, and does the visible copy say
only true, consistent things?

## When it runs

- After the build is complete and before the result is handed over, demoed
  as finished, or opened as a PR.
- Again after any fix that changes layout, assets, interaction, or copy.
  A layout fix reruns the browser check at every affected width; a copy
  fix reruns the copy lint.
- If a check cannot run at all (the page will not open, assets will not
  load), record it as `NOT CHECKED`. NOT CHECKED is never a PASS: handoff
  waits until the check is run or the user waives it in writing.

## Check A — Browser consistency

Open the built page in a browser and check it at **1440px** (desktop) and
**390px** (phone). Add every breakpoint the page actually switches at
(often a tablet width between them). Take a screenshot at each width and
keep the files as evidence (suggested names: `shots/finish-1440.png`,
`shots/finish-390.png`).

Verify at every width:

- **No horizontal overflow.** The page does not scroll sideways; nothing is
  cut off at the right edge and no element sits outside the viewport.
- **Nothing broken loads.** No broken-image icons, empty image frames,
  missing fonts (fallback type showing), or failed asset requests in the
  console/network view.
- **Interactive states are reachable.** Links, buttons, menus, tabs, and
  form fields can be reached and used by keyboard and pointer/touch;
  hover, focus, and pressed states are visible where they exist; a menu
  opens and closes; nothing essential works only on hover.
- **Layout holds at narrow widths.** Columns stack instead of squeezing,
  text is not clipped or overlapped, sticky bars do not cover content,
  tap targets stay usable, and the gutter survives at phone width.

Fail conditions (Check A):

- Horizontal page scroll or content past the viewport edge at any checked
  width.
- A broken or empty image, video frame, or font on a visible part of the
  page.
- A primary action (the page's main button/link/form) unreachable, hidden
  behind another element, or with no visible focus state.
- Overlapping, clipped, or unreadable text at any checked width.
- A missing screenshot for a required width.

## Check B — Copy lint

Scope is **user-facing strings only**: headings, buttons, labels, help
text, error and empty-state messages, navigation items, and visible
numbers. Code comments, internal identifiers, commit messages, and test
fixtures that never render are out of scope.

Verify:

- **No filler.** No lorem ipsum, dummy text, or placeholder strings
  ("your text here", bracketed stand-ins) in rendered copy.
- **No task markers in the UI.** No TODO, TBD, FIXME, or "coming soon"
  notes left in visible copy.
- **One term per concept.** The same thing or action carries the same
  wording everywhere (one name for the cart, one verb for signing in).
  Different actions may differ; synonyms for the same action may not.
- **No invented claims or stats.** Any number, percentage, guarantee,
  customer count, award, or superlative in copy traces to the brief or a
  source the user supplied. Untraced claims are removed, not softened.
- **Spelling and grammar pass.** A full read of the rendered strings for
  spelling, grammar, capitalisation, and punctuation consistency.
- **Numbers and units formatted consistently.** One convention per page
  for thousands separators, decimals, currency placement, date formats,
  and unit spacing (for example "12 kg" everywhere, never mixed with
  "12kg").

Fail conditions (Check B):

- Lorem, placeholder, or TODO/TBD text visible in the UI.
- An invented or untraced claim, stat, price, or guarantee.
- Two different terms for the same primary concept or action.
- A spelling or grammar error in visible copy.

## Recording the result

One line per check, each with its evidence. Record the gate in the
handoff note, PR description, or build report:

```text
FINISH GATE (build <short id or git sha>, <date>)
- browser-consistency@1440: PASS — shots/finish-1440.png
- browser-consistency@390: FAIL — horizontal overflow on pricing row — shots/finish-390.png
- copy-lint: PASS — 0 findings — <page or copy file>
- overall: FAIL
```

Use exactly these verdicts: `PASS`, `FAIL`, `WARN`, `NOT CHECKED`.

## What blocks handoff, what only warns

**Blocks handoff (FAIL):** every fail condition above; a `NOT CHECKED`
without a written waiver; recorded `FAIL` lines not yet fixed and rerun.

**Warns (record, fix or waive with a reason, then hand over):**

- A number/unit formatting inconsistency that does not change meaning.
- Terminology drift in secondary copy that is not a primary action.
- A cosmetic spacing irregularity visible in a screenshot that hides or
  clips nothing.
- A hover-only affordance missing on touch, where the same action works
  by tap and keyboard.

A waived item is recorded on its own line with the reason, for example:
`copy-lint: WARN — "12kg" in spec table — waived: data imported verbatim
from supplier sheet`. Waivers never apply to invented claims, placeholder
text, or broken primary actions.

Fix every FAIL, rerun the affected check, and update the record. The gate
passes when every line is `PASS`, or `PASS`/`WARN` with each WARN fixed or
waived above.

## Attribution

Gate concept adapted from Leonxlnx/taste-skill (MIT) — checks
reimplemented in own words for AOS; no upstream code or text copied.
