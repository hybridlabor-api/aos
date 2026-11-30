---
name: grill-me
description: Relentless interview to sharpen a plan or design before committing. Use on "grill me" or "grill this plan", to stress-test a decision, or before handing a plan to a fabric run or plan-canvas review.
category: engineering-method
---

<!-- Source: mattpocock/skills skills/productivity/grill-me — MIT, see THIRD_PARTY_NOTICES.md -->

Invoke skill `grilling` and follow it.

That skill is the whole interview: design tree, frontier rounds, multiple-choice questions with a recommended answer each (`AskUserQuestion` in Claude Code, numbered options in chat on harnesses without it). Nothing is restated here — a second copy would drift from the first.

**Use `grill-with-docs` instead whenever there is a working directory.** Same interview, but it also runs `domain-modeling`, so terminology and decisions land in `CONTEXT.md` and ADRs as they are settled rather than evaporating with the session. Reach for this one when there is no repo to write to, or when the outcome is a decision rather than a document.

## Glossary convention

- Grilling results are written to `GLOSSARY.md` when the project has none: create it at the repo root with a table of **term**, **meaning**, **decided on** (date and session).
- An existing glossary is appended to, never rewritten.
- Cross-skill calls use the standard Skill-tool wording, `invoke skill <name>`, never a harness-specific command.
