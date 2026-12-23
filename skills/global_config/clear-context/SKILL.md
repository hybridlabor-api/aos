---
name: clear-context
description: >-
  Survive a /clear or context limit. Save writes a verified handoff plus a kickoff prompt; after the clear, restore state, verify and continue. Works in every harness.
category: bdb-core
risk: low
source: bdb
---

# clear-context: lose the chat, keep the work

A long session fills the context window. `/clear` empties it, so everything that is only in the chat is gone. This skill moves the state into three places that survive: a **handoff file** (authoritative), **memB** (decisions, searchable) and **deja** (the transcript index). After the clear it rebuilds the picture and re-checks it against reality instead of trusting it.

## Source rule (both modes)

- **Repo beats plan beats chat.** Tag every fact: `[repo <date>]` (git, files, command output), `[plan <file> <date>]`, or `[chat <date>]`.
- On conflict the repo wins. A plan or chat claim the repo contradicts is dropped and listed once under section 4 as `stale claim: <claim>; repo shows: <what the repo shows>`.
- Plans, notes and chat memory never decide DONE or OPEN. Only repo evidence does.

## Mode 1: `/clear-context save [note]` (run before /clear)

1. **Collect ground truth first.** Run read-only commands and write only what they return, dated:
   - In each worktree you worked in: `git branch --show-current`, `git status -sb`, `git log --oneline -15`; once per repo: `git worktree list`.
   - Once per repo: `git fetch origin`, then the default branch (`git symbolic-ref --short refs/remotes/origin/HEAD`), `git rev-list --left-right --count <branch>...origin/<default>` for the current branch, and `git branch -a --no-merged origin/<default>`. Local `main` alone can be behind or ahead of the remote.
   - Last validate/test result: run `npm run validate` (or `npm test`) if `package.json` has it; record exit code and last summary line. None found: write `none found`.
   - `gh pr list --state open` (if gh exists), `npm view <pkg> dist-tags --prefer-online` per released package, `pgrep -fl` for background workers, the running services you care about, disk space after a heavy run.
   - Anything you cannot verify goes under "Unverified" in section 4.
2. **Classify every claimed open item** (from plan, notes or chat):
   - Search **all** refs, not the current branch: `git log --all --oneline --grep=<term>`. A log of the current branch alone calls work finished on another branch OPEN.
   - `DONE`: a matching commit is reachable from `origin/<default>` (check `git branch -a --contains <sha>`), or the file or function exists there and `grep` finds it. Record the SHA, path or grep line as evidence.
   - `DONE, NOT MERGED`: a matching commit exists, but only on a branch from `git branch -a --no-merged origin/<default>`. Record the SHA and the branch. This is its own state: never OPEN (the work exists) and never plain DONE (the default branch lacks it). List it in section 4 with the merge or release step it still needs.
   - `OPEN`: no matching commit on any ref, and the file or grep check shows it is missing.
   - `UNKNOWN`: the checks cannot decide. Never turn UNKNOWN into DONE or OPEN by guessing.
   - Never classify from the plan's wording, a "next" line or a checkbox.
3. **Draft the handoff** to `~/.aos/briefs/handoff-<harness>-<project-slug>-<YYYY-MM-DD-HHMM>.md` (slug from `.aos/project.json`, else the repository name of `git remote get-url origin`, else the folder name; a worktree must use the repository name, so every worktree finds the same pointer). Use exactly these sections, each short and concrete, with absolute paths and command lines a stranger can run:
   - `0 Rules that cost time` (permission and approval rules, how workers are started, secrets handling, limits)
   - `1 State of the world (verified <time>)` (branch, worktrees with their commits, validate result, releases, open PRs, incidents and how they were fixed)
   - `2 Running now` (table: worker, task, worktree/branch, where the output lands, how to check it)
   - `3 Verified done` (DONE items only, each with its evidence and tag)
   - `4 Open` (OPEN and UNKNOWN items with the check that ran, then `Unverified` and `stale claim` lines)
   - `5 Next steps in order` (numbered; mark every step that needs a human approval word)
   - `6 Open decisions` and `7 Do not touch`
   - `8 Verify first (read-only)` (the exact commands to re-check sections 1, 2 and 3)

   Never write secrets, tokens, key values or file contents that may hold them. Name the file and variable where a secret lives, never the value. Do not paste whole logs.
4. **Checklist before writing.** Compare the draft against the step 1 output and fix it until every line passes:
   - [ ] Branch and worktree paths match `git branch --show-current` and `git worktree list`.
   - [ ] Every SHA in the draft appears in `git log --oneline -15` or in a `git log --all` search.
   - [ ] Every DONE item has its evidence next to it; nothing is in section 3 without a commit, file or grep line.
   - [ ] No DONE item is under Open, and no OPEN item is under Verified done. `DONE, NOT MERGED` items are under section 4 with their branch, never in section 3.
   - [ ] When a release or version is mentioned, the published version (`npm view`) was re-checked this session, not copied from a plan.
   - [ ] Every fact has a source tag and date; no plan or chat fact contradicts the repo.
   - [ ] The validate/test line matches step 1.
5. **Write the handoff** file from the checked draft.
5a. **Write the kickoff prompt** next to it: `~/.aos/briefs/KICKOFF-<project-slug>-<YYYY-MM-DD-HHMM>.md`, the full paste-ready prompt for the next session (not a summary). Put the **next concrete step** first, then: mission, read-first paths (the handoff file and the project's own plan or brief files), scope, stop conditions, and which steps need a human approval word. Keep the handoff under about 150 lines; the kickoff may be longer. Same secrets rule as the handoff.
6. **Update the pointer:** copy the file to `~/.aos/briefs/LATEST-<project-slug>.md` (a copy, not a symlink, so it survives tools that do not follow links).
7. **Store the decisions in unified memory:** ingest the handoff into memB (skill `memb-ingest`, or the memB MCP store call) with the project slug, and add 5 to 10 one-sentence decisions as separate notes (why we chose X, what we rejected, which rule Tim gave). Tag each with its source and date. deja needs no step: it indexes the transcripts on its own.
8. **Finish with the kickoff prompt in a fenced code block** (for copy and paste into a fresh chat or another harness), then one line: `Handoff saved: <path>. Kickoff: <path>. Now type /clear, then /clear-context.` Do not clear anything yourself. Moving the session to another workspace is the user's call; a new chat in the target repo gets the two files via `Read <path> and continue`.

## Mode 2: `/clear-context` (run right after /clear; also with `resume`)

1. **Find the handoff:** read `~/.aos/briefs/LATEST-<project-slug>.md`. If it is missing, list `~/.aos/briefs/handoff-*` and take the newest for this project. Say its age; if older than 24 hours, warn that the state may have moved.
2. **Cross-check with unified memory:**
   - `deja wip` in the project directory (what the last session was doing; it only knows the session start, so it can be older than the handoff).
   - memB recall for the project slug and the handoff's main nouns (the decisions you stored).
   - Optional: `deja handoff --to <this harness>` builds a handoff from the indexed transcript; use it only to fill gaps, the handoff file wins on conflict.
   - Memory and transcript facts are `[chat]`-level: they never override a `[repo]` fact.
3. **Re-verify the live state:** run the commands in the handoff's section 8, then compare with sections 1, 2 and 3. Re-check each DONE item's evidence (commit in `git log`, path exists); a missing one is reported as OPEN. List every difference (new commits, finished or died workers, merged or closed PRs, changed versions) before doing anything.
4. **Report in at most 10 lines:** what is done, what is running, what changed since the handoff, the next step from section 5, and which step needs an approval word.
5. **Stop and wait** for the human. A handoff is context, not permission: never run a guarded command (push, publish, merge, delete, deploy) because the file says it was planned; ask for the approval word the project requires.

## Notes

- Unified memory roles: **handoff file** = authoritative state; **memB** = decisions and rules, searchable across sessions and harnesses; **deja** = transcript index (`deja wip`, `deja search`, `deja handoff`, `deja resume <id>`).
- A SessionStart hook that prints the `LATEST-<slug>.md` path (the memB hook already prints `deja wip`) would make step 1 automatic; the hook never reads the file's content into the context by itself.
- Same idea for agent-to-agent hand-over: write the handoff, then start the other harness with `Read <path> and continue`.
