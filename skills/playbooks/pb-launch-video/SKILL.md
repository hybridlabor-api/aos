---
name: pb-launch-video
description: >-
  Turn a live app, landing page, SaaS demo or product walkthrough into a short launch video (live URL): composition
  brief, render in Hyperframes or Remotion, ffprobe check, hand-off
  after GO.
category: media-eventtech
kind: playbook
trigger: ["launch video", "video of the shipped app", "promo clip for the landing page", "product walkthrough", "SaaS demo", "screen recording", "live URL"]
inputs: [url, project, length, formats, render_tool]
requires:
  skills: [brag, remotion, "hyperframes (external)", "ffprobe (external)"]
  agents: []
  mcps: []
  store: []
go_points: [publish]
outputs: ["renders/<project>/launch_<fmt>.mp4", "renders/<project>/publish.md", "production_artifacts/pb-launch-video-<date>.md"]
verify: "ffprobe shows the asked WxH and duration per file"
difficulty: intermediate
est_time: 30-90 min
---

# Launch video of a shipped app
Part of pb-content-studio (step e: build and render).
What you get: a short launch video per format, checked with ffprobe, handed off for publishing after your GO.
Availability: hyperframes is optional (not shipped); without it the render falls back to the remotion skill.

## Inputs
- url — the live URL of the shipped app or landing page (for example from pb-landing-page)
- project — a slug for `renders/<project>/`
- length — target duration in seconds
- formats — for example 16:9 (1920x1080) and 9:16 (1080x1920)
- render_tool — `hyperframes` or `remotion` (remotion needs an existing Remotion project)

## Steps
1. Preflight — ask render_tool first; then `command -v ffprobe` and, for hyperframes, hyperframes listed in the harness skill list or its SKILL.md under the harness skills dir (`~/.claude/skills`, `~/.agents/skills`, `~/.codex/skills`, `~/.config/opencode/skills`). ffprobe missing → stop with "Missing tool: ffprobe. Install ffmpeg and rerun." Hyperframes missing → log "hyperframes not installed: remotion fallback" and use render_tool = remotion with the remotion skill, asking for the path of an existing Remotion project. Remotion chosen without an existing project → stop and ask for its path. Write nothing except the run log on a stop — all probes answered
2. Ask — url, project slug, length, formats, render_tool → run log and `renders/<project>/` — all answered; `curl -sI <url>` returns 200
3. brag — url → composition brief in `renders/<project>/brief.md` (scenes, copy lines, length, formats; brag's brief stage only, the render choice stays with render_tool) — stops for approval
4. Demo script — write `renders/<project>/demo-script.md` from the approved brief (per beat: goal, on-screen action/clicks, narration line, timing budget, fallback if UI differs; product version pinned) and walk every beat once against the live URL before any recording/render — timings sum to length, no beat needs a capability the pinned version lacks; see `references/demo-director-pattern.md`
5. Render — either way one file per format:
   - hyperframes: brag with hyperframes → `renders/<project>/launch_<fmt>.mp4`
   - remotion: from the Remotion project dir, `npx remotion render <Composition> <out>` per format (network/npm on first run needs approval)
6. ffprobe — per file: `ffprobe -v error -select_streams v:0 -show_entries stream=width,height:format=duration -of json <file>` → WxH and duration in the run log — equals the asked WxH, duration within 1 s of length; on a mismatch stop with "export <format> has WxH, expected ...", do not publish, invent no conversion command; then the clips stop for approval (taste review)
7. [GO] publish — destination and the full file list shown. The run stops here until the human types GO. No publish MCP or CLI exists on this machine, so the GO releases the hand-off: the files plus the caption in `renders/<project>/publish.md`; upload is manual unless the human named a tool in step 2 — hand-off file written

Run log: `production_artifacts/pb-launch-video-<date>.md` in the start directory, never committed

Rules
- Anything other than the literal GO (case-insensitive) is not a GO; a GO covers only that one step, one time.
- A failed check stops the run: write the failure into the run log and report. No silent retries.
- GO is by contract in every harness. The go-gate hook is only a backstop on Claude Code, OpenCode and agy (Codex: unverified; Cursor, Kimi: none). A missing hook is never permission to proceed.
- Write one run-log line per step as it completes (`N. done|skipped|failed — artifact — check result`) and `WAITING FOR GO: <step>` at each gate.
