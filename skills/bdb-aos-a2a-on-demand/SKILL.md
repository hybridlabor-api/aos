---
name: bdb-aos-a2a-on-demand
description: |
  On-demand A2A listener control for Claude Code. Provides slash commands to start/stop
  the A2A sidecar and inbox monitor when the user explicitly asks, instead of running
  them as always-on hooks. Usage: /a2a start, /a2a stop, /a2a status, /a2a send <peer> <task>.
category: bdb-core
---

# bdb-aos-a2a-on-demand

On-demand A2A control for Claude Code sessions.

## Slash Commands

### `/a2a start [--mode live|codex|spawn] [--thread <id>] [--headless]`
Start the A2A sidecar and inbox monitor for this session.
- `--mode live` (default): sidecar in live mode, drained by a2a-inbox hook
- `--mode codex`: sidecar in codex mode with thread id
- `--mode spawn`: sidecar in spawn mode (headless-friendly)
- `--thread <id>`: thread id for codex mode
- `--headless`: start in headless mode (uses `--mode spawn --background`), no interactive terminal needed

### `/a2a stop`
Stop the A2A sidecar and inbox monitor for this session.

### `/a2a status`
Show whether the A2A sidecar is running and its peer name.

### `/a2a send <peer> <task>`
Send a task to another A2A peer. The peer must be running.

### `/a2a reply <taskId> "<answer>"`
Reply to an inbound task by its taskId.

## Implementation

The skill wires into the existing A2A infrastructure:
- `a2a-session.mjs` hook (SessionStart) - starts sidecar on demand
- `a2a-inbox.mjs` hook (UserPromptSubmit) - drains inbox on demand  
- `aos-a2a` CLI - sends/replies to peers

## Usage in Session

```
# Start A2A when you want to communicate with other agents
/a2a start

# Check status
/a2a status

# Send a task to another peer
/a2a send opencode-ses_abc123 "review the PR #42"

# Reply to an inbound message
/a2a reply task_123 "LGTM, merging"

# Stop when done
/a2a stop
```

## Hook Integration

When A2A is started on demand:
1. SessionStart hook runs `a2a-session.mjs` with `--harness claude`
2. UserPromptSubmit hook runs `a2a-inbox.mjs drain` to deliver pending messages
3. Stop hook runs `a2a-inbox.mjs stop` to clean up

The hooks remain in the config but only execute when the user has explicitly started A2A.