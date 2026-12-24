#!/usr/bin/env node
// AOS project doctor: reports how completely one project folder is wired into
// AOS. Read-only — it never installs or edits anything.
//   node aos-project-doctor.mjs [dir] [--json]

import { existsSync, readFileSync, lstatSync, readlinkSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const HELP_ARGS = process.argv.slice(2);
if (HELP_ARGS[0] === 'help' || HELP_ARGS.includes('--help') || HELP_ARGS.includes('-h')) {
  process.stdout.write(`aos-project-doctor - how completely one project folder is wired into AOS (read-only)
Usage: node aos-project-doctor.mjs [dir] [--json]
Exit: 0 all checks ok, 1 at least one check not ok.
`, () => process.exit(0));
  await new Promise(() => {});
}
const args = process.argv.slice(2).filter((a) => a !== '--json');
const JSON_OUT = process.argv.includes('--json');
const ROOT = path.resolve(args[0] || process.cwd());
const HOME = os.homedir();

// .aos/project.json is what /aos-project-init writes. Its slug is the stable
// memB project_id: deriving it from the folder name means a rename orphans
// every memory bound to the old one, and two folders with the same basename
// share a memory scope.
const aosConfig = (() => {
  try { return JSON.parse(readFileSync(path.join(ROOT, '.aos', 'project.json'), 'utf8')); }
  catch { return null; }
})();
const PROJECT = aosConfig?.slug || path.basename(ROOT);

const results = [];
const add = (area, name, ok, detail, fix) => results.push({ area, name, ok, detail, fix });
const p = (...rel) => path.join(ROOT, ...rel);
const git = (...a) => { try { return execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };

// ---------------------------------------------------------------- git
function checkGit() {
  const inRepo = git('rev-parse', '--is-inside-work-tree') === 'true';
  add('git', 'repository', inRepo, inRepo ? git('rev-parse', '--show-toplevel').replace(HOME, '~') : 'not a git repo',
    'git init && git add -A && git commit -m "chore: initial commit"');
  if (!inRepo) return;

  const remote = git('remote', 'get-url', 'origin');
  add('git', 'origin remote', !!remote, remote || 'local-only (fine for a scratch project, blocks gh/CI)',
    'gh repo create <name> --private --source=. --remote=origin');

  if (remote && remote.includes('github.com')) {
    let vis = null;
    try {
      vis = execFileSync('gh', ['repo', 'view', '--json', 'visibility', '-q', '.visibility'], { cwd: ROOT, encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch { /* gh missing or not authenticated */ }
    add('git', 'repo is private', vis === 'PRIVATE', vis ? `visibility: ${vis}` : 'could not read visibility (gh missing or unauthenticated)',
      'gh repo edit --visibility private --accept-visibility-change-consequences');
  }

  const ignore = existsSync(p('.gitignore')) ? readFileSync(p('.gitignore'), 'utf8') : '';
  add('git', '.gitignore covers .env', /(^|\n)\s*\.?\*?\.env/.test(ignore), ignore ? '.gitignore present' : 'no .gitignore',
    'Add `.env` and `*.env` to .gitignore; keep live secrets outside the repo.');
}

// ---------------------------------------------------------------- aos config
function checkAosConfig() {
  const machineConfig = (() => {
    try { return JSON.parse(readFileSync(path.join(HOME, '.agents', 'aos-config.json'), 'utf8')); }
    catch { return null; }
  })();
  const machineOk = !!(machineConfig?.workspaceRoot && machineConfig?.domains?.length && machineConfig?.userId);
  add('aos', 'machine vocabulary', machineOk,
    machineOk
      ? `workspaceRoot "${machineConfig.workspaceRoot}" · ${machineConfig.domains.length} domains · userId "${machineConfig.userId}"`
      : 'missing or incomplete in ~/.agents/aos-config.json — /aos-project-init requires machine vocabulary',
    'Run /aos-setup (or `aos-config propose` / `aos-config set`) to configure machine vocabulary.');

  add('aos', '.aos/project.json', !!aosConfig,
    aosConfig
      ? `slug "${aosConfig.slug}"${aosConfig.domain ? ` · domain ${aosConfig.domain}` : ''}${aosConfig.watch ? ' · überwacht' : ''}`
      : 'missing — memB binding falls back to the folder name, which breaks on rename',
    'Run /aos-project-init in this folder.');

  if (aosConfig && aosConfig.slug !== path.basename(ROOT)) {
    add('aos', 'slug vs folder', true, `slug "${aosConfig.slug}" ≠ folder "${path.basename(ROOT)}" — intentional, the slug wins`, '');
  }
}

// ---------------------------------------------------------------- agent docs
function checkAgentDocs() {
  const agents = p('AGENTS.md');
  add('docs', 'AGENTS.md', existsSync(agents), existsSync(agents) ? `${readFileSync(agents, 'utf8').split('\n').length} lines` : 'missing — no repo-specific agent rules',
    'Run `aos project init --files` or write AGENTS.md manually.');

  for (const alias of ['CLAUDE.md', 'RULES.md', 'CODEX.md']) {
    const f = p(alias);
    let ok = false; let detail = 'missing';
    if (existsSync(f)) {
      const isLink = lstatSync(f).isSymbolicLink();
      const target = isLink ? readlinkSync(f) : null;
      const content = !isLink ? readFileSync(f, 'utf8') : '';
      const isPointer = !isLink && (content.includes('AGENTS.md') || content.includes('Read [AGENTS.md]'));
      ok = (isLink && path.basename(target) === 'AGENTS.md') || isPointer;
      detail = isLink ? `-> ${target}` : (isPointer ? 'pointer to AGENTS.md' : 'a real file without AGENTS.md pointer (will drift from AGENTS.md)');
    }
    add('docs', alias, ok, detail, `Run \`aos project init --files\` or point ${alias} to AGENTS.md`);
  }
}

// ---------------------------------------------------------------- harness
function checkHarness() {
  for (const [rel, what] of [
    ['.agents/graph.md', 'dispatcher-graph contract'],
    ['.agents/nodes.json', 'node registry'],
    ['.claude/workflows', 'dispatcher workflow'],
    ['.claude/hooks/go-gate.mjs', 'release gate hook'],
    ['.claude/agents', 'agent definitions'],
    ['.claude/settings.json', 'project hook wiring'],
  ]) {
    add('harness', rel, existsSync(p(rel)), existsSync(p(rel)) ? what : `missing — ${what} unavailable here`,
      'npx' + ' -y @hybridlabor-api/aos --project-harness   (run inside the project)');
  }
}

// ---------------------------------------------------------------- openwiki
function checkWiki() {
  // OpenWiki 0.9 writes openwiki/; older runs and hand-made wikis use .openwiki/.
  const dir = ['openwiki', '.openwiki'].map((d) => p(d)).find((d) => existsSync(d)) || p('openwiki');
  const dirName = path.basename(dir);
  const pages = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')) : [];
  add('openwiki', 'OpenWiki initialized', pages.length > 0, pages.length ? `${dirName}/ present (${pages.length} pages: ${pages.slice(0, 4).join(', ')}${pages.length > 4 ? ' …' : ''})` : 'no openwiki/ or .openwiki/ present',
    'Run in a real terminal (no agents!): openwiki --init   (run inside the project; needs provider credentials in ~/.openwiki/.env first)');

  // Without this file OpenWiki loads zero rules and indexes .venv, node_modules
  // and its own output — measured at 23% junk on one small repo.
  add('openwiki', '.openwikiignore', existsSync(p('.openwikiignore')),
    existsSync(p('.openwikiignore')) ? 'exclusions in place' : 'missing — the wiki will index dependencies and its own pages',
    'cp ~/.claude/skills/aos-project-init/assets/openwikiignore.template .openwikiignore');

  // A wiki that exists is not a wiki that is refreshed.
  let watched = false;
  try { watched = (JSON.parse(readFileSync(path.join(HOME, '.openwiki', 'projects.json'), 'utf8')).projects || []).includes(ROOT); }
  catch { /* the daemon has not written it yet */ }
  add('openwiki', 'watched', watched || pages.length === 0,
    watched ? 'in projects.json' : pages.length ? 'has a wiki but the daemon never refreshes it' : 'no wiki, nothing to watch',
    'Add this path to ~/.openwiki/projects.json, or let /aos-project-init do it.');
}

// ---------------------------------------------------------------- memB
async function checkMemb() {
  const dbPath = path.join(HOME, '.MemBDB', 'memb.db');
  if (!existsSync(dbPath)) {
    add('memB', 'entries for the project slug', false, 'no memB store on this machine', 'Run /aos-setup first.');
    return;
  }
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 5000;');
    const row = db.prepare(`
      SELECT COUNT(*) AS n FROM memb_vectors
      WHERE json_extract(payload, '$.project_id') = ?
         OR json_extract(payload, '$.metadata.project_id') = ?
    `).get(PROJECT, PROJECT);
    const n = Number(row?.n || 0);
    add('memB', 'entries for the project slug', n > 0, n > 0 ? `${n} memories bound to project_id "${PROJECT}"` : `0 memories bound to project_id "${PROJECT}" (advice to ingest)`,
      'Ingest the project: python3 memb_ingest.py <project dir>  (see /aos-project-init, section 5)');
  } catch (e) {
    add('memB', 'entries for the project slug', false, `could not read the store (${e.message.split('\n')[0]})`,
      'node:sqlite is unflagged only from Node 22.13; on 22.5-22.12 upgrade Node (or pass --experimental-sqlite). Otherwise inspect via the memB WebUI on :8088.');
  }
}


// ---------------------------------------------------------------- workspace
function checkWorkspace() {
  const parent = path.dirname(ROOT);
  if (parent === ROOT || parent === HOME) return;
  try {
    const siblings = readdirSync(parent).filter((f) => {
      try { return lstatSync(path.join(parent, f)).isDirectory(); } catch { return false; }
    });
    if (siblings.length >= 3) {
      const map = path.join(parent, 'WORKSPACE.md');
      const hasMap = existsSync(map);
      if (!hasMap) {
         add('workspace', 'WORKSPACE.md map', true, `parent folder ${parent.replace(HOME, '~')} has ${siblings.length} items but no WORKSPACE.md map`, `Consider creating ${map.replace(HOME, '~')} to map these projects for the router.`);
      } else {
         add('workspace', 'WORKSPACE.md map', true, `parent folder has WORKSPACE.md map`, '');
      }
    }
  } catch { /* failed to read workspace */ }
}

// ---------------------------------------------------------------- report

function report() {
  if (JSON_OUT) {
    console.log(JSON.stringify({ project: PROJECT, root: ROOT.replace(HOME, '~'), ok: results.every((r) => r.ok), results }, null, 2));
    return;
  }
  console.log(`\nProject: ${PROJECT}  (${ROOT.replace(HOME, '~')})`);
  let area = '';
  for (const r of results) {
    if (r.area !== area) { area = r.area; console.log(`\n${area.toUpperCase()}`); }
    console.log(`  ${r.ok ? '✅' : '❌'} ${r.name.padEnd(24)} ${r.detail}`);
    if (!r.ok) console.log(`     ↳ fix: ${r.fix}`);
  }
  const bad = results.filter((r) => !r.ok);
  console.log(`\n${results.length - bad.length}/${results.length} checks pass.` + (bad.length ? ` ${bad.length} need attention.` : ' Project is fully wired.'));
}

checkGit();
checkAosConfig();
checkAgentDocs();
checkHarness();
checkWiki();
await checkMemb();
checkWorkspace();
report();
process.exit(results.some((r) => !r.ok) ? 1 : 0);
