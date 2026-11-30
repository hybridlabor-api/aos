#!/usr/bin/env node

// Generates plugins/bdb-aos-design/skills/ as byte-identical copies of the design
// skills. skills/ is the single source; the plugin folder is never edited by hand.
// The target folder is rebuilt from scratch, so stale copies disappear too.
//
// Usage: node scripts/build-design-plugin.mjs [--check]

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');

const SOURCES = [
  'skills/global_config/design-router',
  'skills/global_config/design-matrix',
  'skills/global_config/apple-design-rules',
  'skills/global_config/scroll-beat-kit',
  'skills/global_config/design-spells',
  'skills/global_config/creative-direction',
  'skills/basic/godmode-ui-ux',
];
const DST = join(ROOT, 'plugins', 'bdb-aos-design', 'skills');

function listFiles(dir, base = dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, base, out);
    else if (entry.isFile()) out.push(full.slice(base.length + 1).split(/[\\/]/).join('/'));
    else throw new Error(`${full}: only regular files and folders may be copied (no symlinks)`);
  }
  return out.sort();
}

// Expected copies, keyed by "<skill-name>/<relative file>", so the plugin layout matches the manifest.
const expected = new Map();
for (const src of SOURCES) {
  const name = src.split('/').pop();
  const srcDir = join(ROOT, src);
  const skillMd = join(srcDir, 'SKILL.md');
  if (!existsSync(skillMd)) throw new Error(`${src}/SKILL.md missing`);
  if (!readFileSync(skillMd, 'utf8').split('\n').includes(`name: ${name}`)) {
    throw new Error(`${src}/SKILL.md frontmatter name does not match folder ${name}`);
  }
  for (const rel of listFiles(srcDir)) expected.set(`${name}/${rel}`, readFileSync(join(srcDir, rel)));
}

if (CHECK) {
  const have = existsSync(DST) ? listFiles(DST) : [];
  const problems = [];
  for (const rel of expected.keys()) if (!have.includes(rel)) problems.push(`missing ${rel}`);
  for (const rel of have) if (!expected.has(rel)) problems.push(`stale ${rel}`);
  for (const [rel, bytes] of expected) {
    if (have.includes(rel) && !readFileSync(join(DST, rel)).equals(bytes)) problems.push(`differs ${rel}`);
  }
  if (problems.length > 0) {
    console.error(`plugins/bdb-aos-design/skills is out of date (${problems.join(', ')}) — run: node scripts/build-design-plugin.mjs`);
    process.exit(1);
  }
  console.log(`design plugin copies up to date: ${SOURCES.length} skills, ${expected.size} files`);
} else {
  rmSync(DST, { recursive: true, force: true });
  for (const [rel, bytes] of expected) {
    const path = join(DST, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
  console.log(`Wrote ${SOURCES.length} design skills (${expected.size} files) to plugins/bdb-aos-design/skills/`);
}
