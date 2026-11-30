# <project-name> — Agent Rules

Canonical rules for every AI harness working in this repository. `CLAUDE.md` points here.

## Project Facts

- **Name:** <project-name>
- **Purpose:** <one-sentence purpose>
- **Primary language:** <primary-language>
- **Framework / runtime:** <framework-and-version>
- **Entry point:** <path/to/entry>
- **Owner role:** <owner-role>

## Commands

| Task  | Command                |
|-------|------------------------|
| Build | `<build-command>`      |
| Test  | `<targeted-test-command>` |
| Lint  | `<lint-command>`       |

- Run targeted tests for the files you change. Do not run the full suite unless the task asks for it.
- Check machine load before heavy builds or test runs.

## Conventions

- Code, comments, file content, and commit messages are in English.
- Comment only the *why* behind non-obvious logic.
- Keep changes minimal and scoped to the task.
- <add project-specific conventions here>

## Safety Rules

- **Snapshot first.** Before modifying, refactoring, or deleting any file, commit or otherwise capture the current state so it can be reverted.
- **Ask before destructive actions.** Deletions beyond a single file, history rewrites, force pushes, and production changes need explicit confirmation.
- **No secrets in files.** Never write API keys, tokens, passwords, private keys, or personal data into tracked files. Use environment variables or the project secret store.
- **Stay in scope.** Do not edit files outside the task's stated paths without asking.

## Task Routing

- For multi-step or cross-project work, use the AOS routing table (`ask-tim` skill or `bdb-aos` entry point) to pick the skill or flow.
- Plans go through the plan canvas before execution when the task is large.

## Answer Style

- Lead with the result.
- Give the file path(s) that matter.
- State the decision the user must make, if any.
- Keep status updates to a few lines. Do not restate file contents.
