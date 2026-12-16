# Curated motion packs — pointers only

Selective intake from `iart-ai/motion-skills`, shortlisted after a SkillSpector scan of the upstream packs. This file is **not a vendoring**: no upstream skill bodies, templates, or scripts are copied here. It records which packs were judged worth consulting, what each is for, and how the scan rated it, so a future session can look the upstream pack up deliberately instead of installing the whole collection sight-unseen.

Each pack below still scored **CAUTION** (on partial scans — see the note under the table), so treat upstream instructions as a reference to adapt, not as a trusted install. Prefer the engines and workflow already described in `godmode-media-creation/SKILL.md`; reach for a pack when its specific job (a chart race, a lower third, a repo launch film) is the task at hand.

## Shortlisted packs (CAUTION)

| Pack | When to use it | SkillSpector scan |
|---|---|---|
| `animated-infographic` | A designed infographic scene — a few icons, key numbers, and connectors revealed in a paced sequence. | MEDIUM 37 — CAUTION |
| `animation-principles` | Motion feels stiff, floaty, or robotic, or timing/easing/stagger choices need diagnosis; tool-agnostic. | LOW 12 — CAUTION |
| `chart-animation` | The numbers are the film: bar-chart races, counters, rankings over time, or one chart template rendered across many datasets. | MEDIUM 49 — CAUTION |
| `explainer-video` | A short narrated explainer (roughly 30–90s) taken from script through storyboard, narration/caption sync, and polish. | LOW 12 — CAUTION |
| `lower-thirds` | Transparent-background name straps and other broadcast overlays (corner bugs, subscribe reminders) for a stream or editor. | MEDIUM 49 — CAUTION |
| `motion-art-direction` | Creative direction before animating: locking tone, pacing, and a repeatable motion language, including what not to move. | LOW 12 — CAUTION |
| `remotion-video` | A programmatic, React/Remotion composition rendered headlessly to MP4/GIF/WebM, especially templated or data-driven output. | MEDIUM 37 — CAUTION |
| `repo-launch-video` | A 15–30s launch or release film for a software project, built only from facts its own repository states (README, manifest, changelog). | LOW 12 — CAUTION |

Note on the scores: the rollup records all ten motion-pack scans as partial/incomplete, so a CAUTION verdict here means "shortlisted for selective, manual use", not "cleared to install wholesale".

## Excluded after scan

- `javascript-animation` — **HIGH 70 — DO_NOT_INSTALL**; excluded on its scan verdict alone, not shortlisted for use.
- `talking-head-b-roll` — **CRITICAL 86 — DO_NOT_INSTALL**; excluded on its scan verdict alone, not shortlisted for use.

## Optional tooling watchlist

- **`screencli`** (`usefulagents/screencli`, scan: LOW 12 — CAUTION) — a CLI that records an AI-driven browser session and outputs a polished MP4 with trimming, zoom, and click/cursor highlighting. Low priority and not vendored; revisit only when a concrete launch-video recording need appears.

## Attribution

- Motion packs: `iart-ai/motion-skills` — MIT License, © iart.ai. Pointers only; no upstream text reproduced beyond short pack names and paraphrased summaries.
- `screencli`: MIT License, © Dan Leshem (`usefulagents/screencli`). Watchlist pointer only; not vendored.
