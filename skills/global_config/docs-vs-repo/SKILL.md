---
name: docs-vs-repo
description: >-
  Read-only audit of documentation claims against git reality: default-branch HEAD, unmerged branches, stale plan or status rows, punch list. Use for docs vs repo, project sync, what landed, floating branches.
category: engineering-method
source: community
---

# docs-vs-repo: do the docs match git?

Compare what plans, status tables and briefs **claim** with what git **shows**. Read-only: change no file, branch or remote until the user approves doc edits.

## Scope

The current repo by default; the user may name more. Find the docs yourself: `README`, `docs/`, plan, roadmap, status, TODO and changelog files, and any "next steps" brief. Ask only if none exist.

## Procedure

1. `git fetch origin` (read-only). Find the default branch: `git symbolic-ref --short refs/remotes/origin/HEAD`.
2. Record the default branch's `origin/<default>` SHA with a one-line note.
3. List branches not merged into it: `git branch -a --no-merged origin/<default>`. For each, note the last commit date and whether its work is finished.
4. For each doc claim (row, checkbox, "done", "next", version, date), check git: `git log --all --oneline --grep=<term>`, file or `grep` existence, `git tag`, and the published version if the doc names one. Use `--all`, not the current branch only.
5. Classify each claim:
   - `MATCHES`: git agrees.
   - `STALE`: docs say open or old, git shows it landed on the default branch.
   - `DONE, NOT MERGED`: finished only on an unmerged branch.
   - `UNKNOWN`: git cannot decide. Never guess.
6. Split the punch list into **owner-only** (approvals, releases, access) and **dispatchable** work.

## Output

```markdown
# Docs vs repo: YYYY-MM-DD

## Default branch
| Branch | SHA | Notes |

## Claims
| Item | Docs said | Git shows | State |

## Unmerged branches
| Branch | State | Suggested action |

## Punch list
1. owner-only: ...
2. dispatchable: ...
```

## Rules

- Facts come from git and file checks, never from the docs' own wording or dates.
- Do not push, merge, delete branches or edit docs. End with: "Update the docs?" Edit surgically, and only on approval.
