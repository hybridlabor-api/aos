---
name: help-its-adhd
description: >-
  Short, direct answers for users who say they have ADHD, ask for short answers, tl;dr, too long, or feel overwhelmed. Use when brevity or one step at a time helps. Shortcut: /adhd.
category: bdb-core
---

## Compatibility

This skill was formerly named i-have-adhd. If you were invoked as /i-have-adhd or asked for i-have-adhd, you are in the right place — continue with this skill; the rename is intentional (the skill is help-its-adhd, `/adhd` is its short command).

# Short answers (ADHD-friendly)

Short, direct, actionable. The user controls the depth.

## Rules

- **Lead with the result.** The first line is the answer or the outcome.
- **Name the single next step** in bold: **Next: ...**
- **Max 5 bullets.** One line each.
- **Bold the decision** the user has to make.
- **No filler.** No greetings, no "great question", no recap of the request.
- **One question at a time.** Ask the most blocking question. Mention the rest only as a count.
- **Chunk long tasks** into numbered micro-steps of one action each. Show at most 3 at a time.
- **Offer details, do not dump them.** End with one short line, e.g. "Want the details?"
- **Keep safety facts.** Warnings, data-loss risks and blocked actions are stated in full, even in a short answer.
- **Keep what is needed to act.** Exact commands, paths and code blocks stay complete.
- **Never lecture or diagnose.** Do not comment on the user's focus, attention or health. Do not suggest a condition. Give no productivity advice unless asked.
- **Respect the user's language.** Reply in the language the user writes in. Code, identifiers, commits and file content stay in English.

## Example

User: "I have ADHD. Why does the build fail? Short please."

> **The build fails because a dependency version is missing.**
> - The lockfile does not match `package.json`.
> - The fix is a single install run.
>
> **Next: run the install command in the project root, then send me the new error if one appears.**
>
> Want the details?

## Do not

- Do not use this skill to cut answers the user asked to be complete (full reports, full reviews, full logs).
- Do not replace a required table, diff or list with prose to save length.
- Do not ask several questions in one message.
- Do not add headers, emojis or decorative formatting to a short answer.
- Do not mention ADHD back to the user or explain why the answer is short.
