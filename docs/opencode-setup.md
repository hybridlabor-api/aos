# OpenCode setup

The AOS installer copies these into `~/.config/opencode` (`%APPDATA%\opencode` on Windows):

- `plugins/bdb-aos.js` with `plugins/aos-hooks/` and `plugins/lib/` (go-gate, loop keeper, bus)
- `commands/fabric-graph.md` and one generated `commands/bdb-aos-<cmd>.md` per AOS command, called as `/bdb-aos-<cmd>` (flat hyphen names; a colon is not valid in Windows file names)

The command files are generated from `plugin-commands.json` by `node scripts/build-plugin-manifest.mjs` and checked by `--check`. A command may carry `bodies.opencode`; without it the Claude body is used with `/bdb-aos:<cmd>` rewritten to `/bdb-aos-<cmd>`.

## Updating and your edits

- A command file you edited is kept; the shipped version lands next to it as `<file>.new`.
- A file that already existed under a shipped name but was never installed by AOS is kept the same way.
- The installer never deletes files it did not create.

## Lean MCP set

OpenCode deliberately runs a small MCP set (`memb_mcp`, `deja`, `zavora_computer_use`). The other servers from the master list are written with `"enabled": false` (not started) and `aos-doctor` warns when anything beyond the lean set is enabled. AOS never adds ComfyUI MCPs. Media playbooks stop with "Missing MCP" on OpenCode by design.

## Optional components (off by default)

```bash
AOS_OPENCODE_OPTIONAL=ponytail,loop,rtk aos        # or: aos --opencode-optional=ponytail,loop,rtk
```

- `ponytail`: appends `@dietrichgebert/ponytail@5.3.2` to `plugin[]`
- `loop`: appends `@bybrawe/opencode-loop@0.6.8` to `plugin[]`
- `rtk`: prints `brew install rtk && rtk init -g --opencode`; AOS installs nothing

Entries are appended only when no entry for that package exists, after a timestamped `opencode.jsonc.<ts>.bak` backup. AOS never runs foreign installers (the `opencode-loop` npx installer rewrites the config) and skips `orca-opencode-status.js` (the Orca app maintains it) and `dag.jsonc` / GraphAgent (AGPL engine, different program).

## Optional permission (off by default)

```bash
AOS_OPENCODE_PERMISSION=external_directory aos     # or: aos --opencode-permission=external_directory
```

Without it OpenCode 1.x asks on every access outside the working directory, including `~/.agents` skills. The opt-in sets only `permission.external_directory`, scoped to AOS paths:

```json
"permission": { "external_directory": { "~/.agents/**": "allow", "~/.config/opencode/**": "allow" } }
```

- An existing `permission.external_directory` (any form) is left untouched and a note is printed. A string `permission` (for example `"allow"`) is refused, not replaced. Unparseable config is refused.
- A timestamped `.bak` backup is made before the change; a second run changes nothing and makes no backup. Writing the config drops `//` comments, as with every other AOS config write.
- Schema evidence: the OpenCode 1.18.30 binary accepts a string or a pattern record for `external_directory`, and the permissions docs show `~` and `$HOME` expansion in patterns. Whether the `**` globs match the AOS paths on your machine was not run against a live OpenCode.
- Uninstall: AOS does not record this key, so it stays in place as your config. Remove it by hand.
- Nothing else is touched: no other `permission` key and no `mcp` entry.

## Known limits

- **`/loop-shell` and the go-gate (unverified).** `opencode-loop` can run shell commands as child processes. `tool.execute.before`, where the AOS go-gate sits, may never see them. Do not schedule `git push`, publish or other gated commands through them. The installer prints this warning whenever `opencode-loop` is in `plugin[]`.
- **Machine prompts are never human.** Every prompt the plugin sends itself (loop nudge, bus wake) is `synthetic` and carries `aos_loop` or `aos_bus` metadata, so it cannot count as a GO. A test scans the plugin source for this.
- **Double loading of `bdb-aos.js`.** OpenCode auto-loads `plugins/*.{ts,js}` and also loads paths in `plugin[]`. Verified by running OpenCode 1.18.30 with a probe plugin (init side effect counted, no model call): auto-load alone, auto-load plus the same file as an absolute path, as a `file://` URL, or as a path containing `..` each load it exactly once. A different file also named `bdb-aos.js` (checkout path, symlinked config dir) loads twice, giving two gates and two loop keepers. On Windows (AOS 5.4.0 Lenovo test) the same file in `plugin[]` plus auto-load gave two `plugin_origins`, so the installer relies on auto-load alone: it puts no `bdb-aos.js` entry in `plugin[]`, removes its own entry from an older install (textually, comments stay), and warns when `opencode.jsonc` holds another one; `aos-doctor` also reads `opencode.json` and `config.json`, which the installer does not touch.
- **`zavora_computer_use` needs Node.js 20+ and network on first start.** It runs as `npx -y @zavora-ai/computer-use-mcp@7.4.0` (pinned); nothing is bundled or built locally.
- **Windows config directory.** OpenCode 1.18.30 reads `config.json`, `opencode.json` and `opencode.jsonc` (merged, in that order) from `$XDG_CONFIG_HOME/opencode` or `~/.config/opencode` on every platform; its bundle has no `%APPDATA%` lookup for config (checked in the binary, not on a Windows machine). `%APPDATA%\opencode` and `~/.opencode` copies are not the global config: `aos-doctor` lists them as duplicates. AOS writes the gateway `aos` entry and the direct `memb_mcp`/`deja` entries into a commented `opencode.jsonc` as a text patch (comments, formatting and user entries stay; backup beside the file); uninstall removes exactly those entries the same way.

## OpenCode 2

- **Supported versions.** The AOS plugin runs on OpenCode 1.18.29 or newer and on OpenCode 2.x. OpenCode 2.x needs AOS 6.2 or newer.
- **Update order.** Update AOS first, then OpenCode.
- **Back up the database before the first 2.x start.** Copy `~/.local/share/opencode/opencode.db` (or `$XDG_DATA_HOME/opencode/opencode.db`). OpenCode 2 migrates this file on its first start.
- **No way back to 1.x with the migrated database.** OpenCode 1.x does not read the migrated database, so going back to 1.x is not supported. Keep the backup for that case.
- **External directories.** OpenCode 2 allows external directories by default. The optional `external_directory` permission above is not needed there.
- **`opencode debug config` on 2.x.** It prints the config documents only, with no `plugin_origins`, `command` or `mcp` maps. `aos-doctor` checks the plugin and command files instead.
- **Skill usage.** The skill usage counts in `~/.aos/skill-usage.json` read OpenCode 1.x sessions only. On a database with only OpenCode 2 tables, the counts already cached stay as they are.

## Verifying

```bash
aos-doctor            # OpenCode plugin file, hooks, registration, commands, CLI view, MCP set; aos-acp; go-check
opencode debug config # what OpenCode 1.x resolved: plugin_origins, command, mcp, agent (2.x: see OpenCode 2 below)
opencode debug skill  # skills it found
```

Checked on OpenCode 1.18.30 against a fresh `HOME` after a full install: `plugin_origins` holds one `file://.../plugins/bdb-aos.js`, `command` holds the 14 `bdb-aos-*` commands plus `fabric-graph`, 29 agents came from `~/.opencode/agents` (21 before the ECC language-reviewer round), `debug skill` lists 249 unique skills, and the log shows no plugin error. Tests: `tests/opencode-verify.test.js`; with `AOS_E2E_CLI=1` it installs into a temp `HOME` and asks the real `opencode`.
