---
name: nightshift
description: >-
  Unattended overnight maintenance of one repo: 16 small jobs (bugs, security, tests, docs and more), each on its own local branch, with a morning report. Use for "nightshift", "work overnight" or nightly upkeep. Never pushes. Not for features.
category: engineering-method
source: "openslop/nightshift (MIT)"
---

# Nightshift

The repo gets a little better while the user is away. Each job reads the code, makes at most one worthwhile change on a local branch, and reports. In the morning the user reads one page and decides what gets pushed.

## Neighbours

| Need | Use |
|---|---|
| Upkeep of one repo overnight, no ticket needed | `nightshift` (this) |
| Turn feedback and tickets into changes, set autonomy policies | `factory` |
| Review open pull requests | `factory-review-prs` |
| Repeat one prompt until a condition holds | `loop-templates` |

## Jobs

Each file is `references/jobs/<job>.md`. Every job also follows `references/jobs/_common.md`.

| Job | What it does |
|---|---|
| `security` | Threat-models the app, fixes the worst reachable hole |
| `quality` | Scores the repo, fixes the worst finding |
| `bugs` | Fixes bugs a user would notice |
| `issues` | Solves one small open issue |
| `tests` | Removes tests that prove nothing, adds ones that do |
| `smoke-tests` | Keeps a few calm end-to-end tests alive |
| `docs` | Corrects false lines in the guide files |
| `drift` | Finds text and copies that no longer match the code |
| `simplify` | Deletes and flattens what is not needed |
| `readability` | Clearer names and flow |
| `cleanliness` | Rebuilds one tangled module |
| `maintainability` | Makes the next change easier |
| `performance` | One measured speedup |
| `architecture` | One safe step toward a better structure |
| `conventions` | Applies the repo's written rules |
| `conventions-followup` | Works the list `conventions` left behind |

## Before the shift (the user is still here)

1. Agree on the repo, the jobs and the stop time. Default for a first night: `bugs`, `docs`, `tests`.
2. Fill in the settings of `_common.md`. Run `$CHECKS` once now, so a broken baseline is known before the night.
3. Create the worktree and `$STATE_DIR`.
4. Ask once for the local permissions the checks need. Say plainly that anything guarded will wait until morning.
5. Check usage with `stay-within-limits`.

To start later or every night, use the harness scheduler. Creating a schedule is a write: show the job definition and wait for the user's GO. The saved prompt names this skill, the jobs and the stop time, and never contains a GO.

## The shift

Run the jobs one after another, each with fresh context (a subagent where the harness has them):

> Read `<skill-dir>/references/jobs/_common.md`, then `<skill-dir>/references/jobs/<job>.md`. Follow both. Settings: <filled settings>.

- Run `date` before each job. Start nothing in the last quarter of the time box.
- No progress for 10 minutes: stop the job, mark it `blocked`, go on.
- Check each result yourself (branch exists, diff matches the report, `$CHECKS` output) before writing it down.

## The morning report

One page, `$STATE_DIR/<YYYY-MM-DD>/report.md`, worst or most useful first:

| Job | Outcome | Branch | Gain in one line | Proposed PR title |
|---|---|---|---|---|

Below it: what is blocked and what it needs, and anything marked `PRIVATE` by the security job. Then ask which branches to push. After the user's GO, push exactly those. When the user turns one down, put the reason into `lessons.md` as a general rule.

## Differences from upstream

Upstream runs the agent with permission prompts turned off and opens pull requests by itself. This version does neither. Its runner scripts, terminal console and settings files are not included.
