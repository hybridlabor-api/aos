---
name: fabric-swarm
description: >-
  Fabric mode for N similar workers taking items from one shared pool. Use for
  one list of many near-identical items (files, tickets, pages), one worker each.
category: bdb-core
---

# `/fabric-swarm` — many similar workers, one shared pool

**When:** one list of many near-identical items (files, tickets, pages) that each fit one worker. If items depend on each other, use `fabric-graph` instead.

**Agents never invoke each other.** The dispatcher (the main session) decides every next step. Workers only return a result.

## Pool file

`production_artifacts/swarm.json`, written ONLY by the dispatcher:

```json
{ "goal": "", "worker_brief": "", "max_workers": 4, "review_done": false,
  "items": [ { "id": "", "input": "", "status": "open|claimed|done|failed", "worker": "", "attempts": 0, "result": "" } ] }
```

- The dispatcher clamps `max_workers` to 1..6 on write.
- `--skill=<name>` is passed through into the `worker_brief` of every worker.
- Workers never write it; they return their result to the dispatcher.
- The claim: the dispatcher marks an item `claimed` for a worker before starting it, so no item runs twice.
- Attempt counter: `attempts` is incremented exactly once per attempt, when the dispatcher claims an item (`open` -> `claimed`). Nowhere else. Max 2 attempts per item.
- `review_done` is `false` until the one review pass has run (see Loop step 4).
- Resume: the file is the source of truth. On resume, every `claimed` item goes back to `open`; the interrupted attempt already counted at claim, so nothing is incremented. If that item already has `attempts` = 2, it becomes `failed` with result `interrupted` instead.

## Width

Default 4 workers at a time, hard cap 6 (same as workstreams). Harness or user limits may lower it. Each worker is a subagent with the same `worker_brief` plus exactly one item.

## Loop

1. Fill free slots with the next `open` item: mark it `claimed`, set `worker`, and increment `attempts` by 1. This is the only place `attempts` is incremented.
2. On a result: mark `done` with a one-line `result`.
3. On a worker failure, without touching `attempts`: if `attempts` < 2, set the item back to `open`; if `attempts` = 2, mark it `failed` with the error as `result`.
4. When no item is `open` or `claimed` and `review_done` is `false`, run the review pass once over the `done` results (a reviewer subagent reads them against the `worker_brief`), then set `review_done` to `true`. Rejected items go back to `open` with `attempts` set to 1 (a reset, not an increment), so each gets exactly one more attempt: its next claim makes `attempts` 2. Then return to step 1. The dispatcher writes the review verdict (rejected items back to `open`) and `review_done: true` in one write of swarm.json, so a crash cannot repeat the review.
5. When no item is `open` or `claimed` and `review_done` is `true`, the run ends: report done/failed counts. No second review round.

## Stop

All items `done` or `failed`, or the user stops it, or usage reaches 95 % via `stay-within-limits` (pause and keep the file).

## Coordination board (`BOARD.md`, optional)

For overnight or multi-worktree runs, the lead/dispatcher may keep a single-page human-readable `BOARD.md`. It is **single-writer** (written only by the lead/dispatcher, never by workers). Machine state (`production_artifacts/swarm.json`) stays authoritative for `aos-fabric` and resume; keep `BOARD.md` local (add to `.gitignore` or `.git/info/exclude`) unless a repo explicitly opts into tracking it.

Sections:
- **Rules** — ground rules, file-ownership boundaries, and hard stops.
- **Announce** — `Goal`, `Done means`, `Off limits`, `Base commit`, `Started` / `Stop at`.
- **Assign** — table: `Task | Owner | Files | Status`.
- **Notes** — short factual observations and decisions.
- **Subtasks** — follow-up items split out during the run.
- **Landed** — table: `Task | Commit | Tester | Reviewer`.
- **Waiting for the human** — questions, approvals, or blocked items requiring a human decision.

## Brief header and hand-off contract

- **Structured brief header:** include `Goal`, `Task`, `Base commit`, and `Check` for builders; include `Commit` for `tester` and `reviewer`. Reviewer briefs **omit** `Goal` and any implementer claim or reasoning.
- **One file, one owner:** assign disjoint file lists and isolate workers in dispatcher-managed git worktrees (`aos-acp` or manual worktrees — workers never create or delete worktrees). Workers verify `git rev-parse --git-dir` contains `worktrees` and stop if it does not.
- **Completion sentinel:** in prose/subagent hand-offs, workers end with `DONE <task-id> <commit>` (`DONE <task-id>` for `scout` with no commit). No `DONE` line means the task is not finished — ask what is still running or blocked.
- **Dual-pass merge gate:** both `tester` and `reviewer` must pass the **exact same commit SHA**. Changing even one line after a pass invalidates both passes and requires re-running both on the new commit.
- **Two-fix failure cap:** same failure after two fixes means stop and report instead of looping. Start with the lower-cost executor and escalate to planning after two failures (models come from `aos-router`).

## Safety

Workers get no push, merge or publish. A swarm run never counts as a GO. Destructive or external writes stay behind the go-gate. Models per role come from the router or `.aos/pipeline.json`, never from this skill.
