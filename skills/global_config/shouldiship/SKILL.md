---
name: shouldiship
description: "Go-live readiness verdict (ship, hold or no) with checklist evidence. Use when: should I ship, ready to release, go live check."
category: engineering-method
trigger: ["should I ship", "ready to release", "go live check"]
---

# /shouldiship

Go-live readiness check. Output: one-screen verdict (SHIP / HOLD / NO) with the evidence behind each line. It only judges. It never deploys, merges, publishes, tags or pushes.

## Scope

Run in the repo being released. Inputs: base ref (default `origin/main`) and PR number, if one exists.

## Checklist

| # | Item | How to check (read-only) | Pass evidence |
|---|------|--------------------------|---------------|
| 1 | Tests green | `gh pr checks <n>` (no failing, none pending); no PR: `gh run list --branch <branch> --limit 1` | all checks success, run id shown |
| 2 | Diff reviewed | `gh pr view <n> --json reviewDecision,isDraft` | `APPROVED`, not draft |
| 3 | Scope clear | `git diff --stat <base>...HEAD`, `git log --oneline <base>..HEAD` | files and commits match the stated scope |
| 4 | Clean tree | `git status --short` | empty output |
| 5 | Rollback plan | ADR in `production_artifacts/decisions/` or PR body | concrete revert or rollback step, not "revert if needed" |
| 6 | Secrets scan | `git diff <base>...HEAD \| grep -ciE 'api[_-]?key\|secret\|token\|password\|BEGIN [A-Z ]*PRIVATE KEY'` | count 0 (report counts and file:line only) |
| 7 | Migrations | `git diff --name-only <base>...HEAD`, filter for migration or schema paths | none, or each has a backward-compatible or tested down step |
| 8 | Skips and debug | `grep -lE '\.only\(\|\.skip\(\|console\.log' <changed files>` | no hits |
| 9 | Docs and changelog | changed files include CHANGELOG or README when behavior changed | updated, or internal-only change stated |
| 10 | Monitoring | ADR or PR names a metric, threshold and owner for rollback | all three present |
| 11 | Open blockers | `gh pr view <n> --json reviewThreads`; `gh issue list --label blocker --state open` | zero unresolved threads and blocker issues |
| 12 | Door class | ADR-lite `Type:` line for the change | two-way, or one-way with a recorded GO |

## Verdict rules

- **SHIP**: every applicable item passes with evidence.
- **HOLD**: any blocking item fails, or any item is unverified. Items 1, 2, 4, 6 and 11 always block. Items 7, 9, 10 and 12 block when their condition applies.
- **NO**: a hard stop with a named item: a secret hit (item 6), a one-way change with no recorded GO (item 12), or a rollback plan that is missing for a one-way change.
- **Unverified** means the check could not run or its output was not read. Write it as `unverified`. Never pass an item because a command was skipped, a tool is missing or the result looks plausible.

## Output format

```
VERDICT: SHIP | HOLD | NO
Scope: <branch or PR #, base, commit count>
Checks: <pass> pass, <fail> fail, <unverified> unverified

Blockers (max 3)
1. <item> — <evidence, or "unverified">
2. <item>
3. <item>

Next step: <one line, e.g. "Run pb-ship for PR #12 after GO">
Decision needed: <one multiple-choice question, options A / B / C>
```

## Rules

- Read-only only: `git status|diff|log|show` and `gh pr|run|issue view|list|checks`. No push, merge, publish, version, deploy or `rm`.
- Never run the full `npm test`. Read the last CI result instead. Run the validator only when the human asks.
- Never print secret values, IPs, hostnames, emails or user names. Report file:line and counts only.
- The verdict is advice. Shipping needs the human's literal GO, asked as one multiple-choice question.
- Answer in chat. Write no report file.

## Hand-off

- **pb-ship**: merges the ready PRs of one repo one by one after GO. shouldiship never merges.
- **godmode-shipping**: runs the technical release gate (tests, flags, rollback design) and the `release` plan.
- **bdb-shipping-skill**: door classification, ADR-lite and post-ship check-back when items 5, 10 or 12 are missing.
- **bdb-deploy**: rsync deploy to a server after GO. shouldiship never triggers a deploy.
