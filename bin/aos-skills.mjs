#!/usr/bin/env node
import '../lib/cli-help-guard.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import leanSkills from '../lib/lean-skills.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = process.env.HOME || process.env.USERPROFILE || os.homedir();
const USAGE = 'usage: aos-skills status --json';

function resolveSkillDir(dir, home) {
  if (!dir || typeof dir !== 'string') return null;
  if (dir.startsWith('~')) return path.join(home, dir.slice(1).replace(/^[\\/]+/, ''));
  if (dir.startsWith('$HOME')) return path.join(home, dir.slice(5).replace(/^[\\/]+/, ''));
  if (dir.startsWith('$CLAUDE_CONFIG_DIR')) {
    const configDir = process.env.CLAUDE_CONFIG_DIR?.trim();
    return path.join(configDir ? path.resolve(configDir) : path.join(home, '.claude'), dir.slice(18).replace(/^[\\/]+/, ''));
  }
  return path.resolve(dir);
}

function skillRoots(home) {
  const harnesses = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib', 'harnesses.json'), 'utf8'));
  const roots = new Set([path.join(home, '.agents', 'skills'), path.join(home, '.gemini', 'config', 'skills')]);
  for (const harness of harnesses) {
    const root = resolveSkillDir(harness.skills_dir, home);
    if (root) roots.add(root);
  }
  return [...roots];
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === '--help' || command === '-h') {
    console.log(USAGE);
    return;
  }
  if (command !== 'status' || args.length !== 1 || args[0] !== '--json') {
    console.log(JSON.stringify({ ok: false, error: USAGE }));
    process.exitCode = 2;
    return;
  }
  try {
    console.log(JSON.stringify(leanSkills.statusJson({ home: HOME, root: ROOT, roots: skillRoots(HOME) })));
  } catch (error) {
    console.log(JSON.stringify({ ok: false, error: error?.message || String(error) }));
    process.exitCode = 1;
  }
}

main();
