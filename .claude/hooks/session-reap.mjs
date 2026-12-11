#!/usr/bin/env node
// SessionEnd: stop this session's own stdio MCP launchers (lib/session-reap.js). Fails open, prints nothing.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
// Installed copy lives in ~/.claude/hooks, the library in ~/.agents/lib; the repo layout has it two levels up.
export function hook(req = createRequire(import.meta.url)) {
  for (const rel of ['../../lib/session-reap.js', '../../.agents/lib/session-reap.js']) {
    try { return req(path.join(here, rel)).reapSessionMcps(); } catch { /* next location */ }
  }
  return [];
}

try { if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) hook(); } catch { /* never block session end */ }
