---
name: bidibox-render
description: >-
  Run AOS video jobs — TTS, rendering and media transforms — on Bidibox serverless GPU/CPU via MCP 2.0 (REST fallback) instead of Modal or RunPod.
category: media-eventtech
user-invocable: true
---

# Bidibox Render — Agent Guide

> **Status: scaffold.** This skill runs AOS video jobs on Bidibox, but every
> Bidibox-specific value (MCP address, auth, pricing, regions) is a
> `TODO(user)` placeholder until the official Bidibox docs are supplied.
> Do not invent those values and do not run jobs against guessed settings.
> Setup steps: `references/bidibox-setup.md`.

## 1. When to use

Use this skill when an AOS video job needs cloud compute instead of a local
run:

- Text-to-speech, rendering, or media transforms packaged by another skill
  (for example `pb-code-video` or `godmode-media-creation`) that should run
  on Bidibox serverless GPU/CPU rather than Modal or RunPod.
- A local run is too slow, lacks the required hardware, or the task
  explicitly asks for the Bidibox backend.

Do not use it for live show control, interactive editing sessions, or jobs
that must run offline.

## 2. Binding decision: MCP first, REST fallback

Bidibox exposes both a REST API and an MCP 2.0 server. This skill binds the
**MCP 2.0 server first**; the REST API is a fallback only.

- Use MCP for submit, status, and output collection whenever the required
  tools are present in `tools/list`.
- Fall back to REST only for a concrete, stated reason (tool missing,
  transport failure) — and say so in the report. Never switch transports
  silently, and never mix paths inside one job without flagging it.

## 3. Job lifecycle

### 3.1 Pack the job

1. Gather the job inputs under one directory: scripts/prompts, media files,
   and every parameter the job needs.
2. Write a short manifest next to the inputs: input files, parameters, and
   the expected outputs (file names and formats). Verification in step 3.4
   checks against this manifest.
3. TODO(user): maximum input size and the accepted transfer method (upload
   vs. URL reference) — from official docs. See Open inputs #5.
4. TODO(user): maximum runtime / timeout limits per job — from official
   docs. See Open inputs #9.

### 3.2 Submit via Bidibox MCP 2.0

1. Connect to the Bidibox MCP server and confirm it answers `tools/list`.
   Authenticate with the credential from the environment (section 4).
2. Take tool names and argument schemas from `tools/list` only. Never guess
   a tool name or an argument name.
3. TODO(user): submission tool name and input schema, exactly as reported
   by `tools/list` once connected. See Open inputs #4.
4. Submit the packaged job and record the returned job identifier in the
   job manifest directory.

### 3.3 Poll and collect outputs

1. Poll the job status until it reaches a terminal state (done or failed).
   TODO(user): status vocabulary and recommended polling interval from
   official docs. See Open inputs #4.
2. Collect every output artifact the manifest expects.
   TODO(user): output delivery method (download URLs, artifact references,
   or other) from official docs. See Open inputs #6.
3. If some outputs are missing, report the job as partial (section 5) —
   never present a partial result as complete.

### 3.4 Verify artifacts locally

Before hand-off, check every collected artifact on this machine:

- `ffprobe` each media file: stream present, duration and dimensions match
  the manifest expectation.
- `file` check each non-media artifact type.
- Compare against the manifest from step 3.1: every expected output present,
  no unexpected extras silently dropped.

A job is done only when verification passes. Failed verification is reported
as a failed or partial job, with the failing check named.

## 4. Configuration (placeholders — fill from official docs)

Values are supplied by the user from the official Bidibox docs. Until then
this section stays a scaffold; the setup checklist is in
`references/bidibox-setup.md`.

- MCP server address:
  TODO(user): Bidibox MCP server address (URL or launch command) — from
  official docs, to be filled in. Open inputs #1.
- Authentication:
  TODO(user): auth method and credential type (API key, token, OAuth) —
  from official docs. The credential is passed via an environment variable
  only, never committed or pasted into chat. Open inputs #2.
- REST fallback base URL:
  TODO(user): Bidibox REST API base URL — from official docs, to be filled
  in. Open inputs #3.

## 5. Failure rules

- **No silent local fallback.** If Bidibox fails, never re-run the job
  locally without saying so explicitly. A local re-run is a different job
  with different cost and quality characteristics; the user decides.
- **Partial outputs are reported, not hidden.** Missing, truncated, or
  failed artifacts are named in the report with the job identifier.
- **Transport switches are stated.** If REST was used instead of MCP, the
  report says which path ran and why.
- **No invented values.** If a needed Bidibox value is still a placeholder,
  stop and ask for the official docs value instead of guessing.

## 6. Cost and region notes

- TODO(user): cost model (per-second, per-job, free tier, minimums) — from
  official docs. Open inputs #7.
- TODO(user): Available regions, how a region is selected, and any latency
  notes — from official docs. Open inputs #8.
- Until the cost model is filled in, quote no price to the user; report
  only the job identifier so spend can be read from the Bidibox billing
  view once the docs are supplied.

## Open inputs

The following items must be supplied by the user from the official Bidibox
documentation before this skill can run a real job:

1. TODO(user): Bidibox MCP server address — from official docs, to be filled in.
2. TODO(user): Auth method and credential type, plus the official environment variable name for the credential — from official docs.
3. TODO(user): Bidibox REST API base URL (fallback path) — from official docs, to be filled in.
4. TODO(user): MCP tool names, input schemas, job status vocabulary, and polling guidance, exactly as reported by `tools/list` and the official docs.
5. TODO(user): Input transfer method (upload vs. URL) and maximum input size — from official docs.
6. TODO(user): Output collection method (download URLs or artifact references) — from official docs.
7. TODO(user): Cost model, free tier, and billing granularity — from official docs.
8. TODO(user): Available regions and region selection method — from official docs.
9. TODO(user): Maximum runtime / timeout limits per job — from official docs.
10. TODO(user): Official Bidibox documentation URL — to fill in once supplied, then replace every placeholder above from it.

Setup pattern adapted from digitalsamba/agent-video-toolkit docs/modal-setup.md (MIT) — Bidibox specifics intentionally left as placeholders until official docs are supplied.
