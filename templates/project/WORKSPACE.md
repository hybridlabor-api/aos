# Workspace — <workspace-name>

Map of the projects under the workspace root `<workspace-root>`. Update this table when a project is added, moved, or retired.

## Projects

| Project          | Path                          | Stack                 | Status                   | Owner role    |
|------------------|-------------------------------|-----------------------|--------------------------|---------------|
| <project-name>   | `<workspace-root>/<project-dir>` | <primary-language> / <framework> | <active / paused / archived> | <owner-role>  |
| <project-name-2> | `<workspace-root>/<project-dir-2>` | <stack>             | <status>                 | <owner-role>  |

## Conventions

- Each project keeps its own `AGENTS.md` with the rules for that repository.
- Shared tooling and cross-project rules live in `<shared-rules-path>`.
- Git worktrees for parallel work sit next to the project they belong to and are removed after merge.

## Status Legend

- **active:** in development or in use.
- **paused:** kept, no current work.
- **archived:** read-only, kept for reference.

## Cross-Project Dependencies

| Consumer         | Depends on       | Notes              |
|------------------|------------------|--------------------|
| <project-name>   | <project-name-2> | <interface-or-api> |
