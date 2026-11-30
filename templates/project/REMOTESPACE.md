# Remote Space — <project-name>

Describes the remote or cloud development space used by <project-name>. Placeholders only; no real hosts, addresses, or credentials belong in this file.

## Host

- **Host alias:** `<host-alias>` (defined in the local SSH config or the provider console)
- **Provider / region:** <provider-and-region>
- **Access:** <access-method, e.g. SSH key via agent>

## How to Connect

1. Confirm the alias resolves: `<connect-check-command>`
2. Open a session: `<connect-command>`
3. Confirm the working directory: `<remote-project-path>`

Keys and passwords stay in the local key agent or secret store. Never paste them here.

## What Runs Where

| Component        | Runs on | Notes                       |
|------------------|---------|-----------------------------|
| Source code      | <local-or-remote> | <sync-method>     |
| Build            | <where> | <command>                   |
| Tests            | <where> | <targeted-test-command>     |
| Services / DB    | <where> | <service-names>             |
| Logs             | <where> | <log-path>                  |

## Do Not Change Without Confirmation

- <production service configuration>
- <firewall or network rules>
- <database schema or data>
- <DNS or certificate settings>
- <scheduled jobs and cron entries>

## Rollback Notes

- **Before any change:** take a snapshot or backup of <what-to-snapshot> with `<snapshot-command>`.
- **Revert a deployment:** `<rollback-command>`.
- **Restore data:** `<restore-procedure>`.
- **Verify after rollback:** `<health-check-command>`.
- **Owner to contact if rollback fails:** <owner-role>.
