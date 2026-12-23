// `aos doctor --parity`: read-only comparison of the agent names each harness loads against the shipped agents/*.md.
// Nothing is deleted; stale AOS copies are listed with exact `rm --` lines for the user to run.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const slugOf = (name) => name.toLowerCase().replace(/_/g, '-');
// Persona-less primary agents the installer adds to OpenCode on top of the source agents.
const OPENCODE_EXTRA = new Set(['master-session', 'project-orchestrator']);
const ls = (dir) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };

export function sourceAgents(root) {
  return new Set(ls(join(root, 'agents')).filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => slugOf(e.name.slice(0, -3))));
}

// Files the installer never writes into a harness dir but older installs / other tools did; the slug must be a shipped agent.
function staleIn(dir, source, isLegacy) {
  return ls(dir).filter((e) => e.isFile() && isLegacy(e.name) && source.has(slugOf(e.name.replace(/\.(bak|md|toml|json)(\..*)?$/, '').replace(/\.\d+.*$/, ''))))
    .map((e) => join(dir, e.name));
}

export function agentParity({ home, root }) {
  const source = sourceAgents(root);
  const found = (names) => new Set(names.map(slugOf));
  const ocDir = join(home, '.config', 'opencode', 'agents');
  const codexDir = join(home, '.codex', 'agents');
  const agyDir = join(home, '.gemini', 'config', 'agents');
  const harness = {
    opencode: found(ls(ocDir).filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => e.name.slice(0, -3))),
    codex: found(ls(codexDir).filter((e) => e.isFile() && e.name.endsWith('.toml')).map((e) => e.name.slice(0, -5))),
    agy: found(ls(agyDir).filter((e) => e.isDirectory() && existsSync(join(agyDir, e.name, 'agent.md'))).map((e) => e.name)),
  };
  const report = {};
  for (const [name, have] of Object.entries(harness)) {
    report[name] = {
      count: have.size,
      missing: [...source].filter((s) => !have.has(s)).sort(),
      extra: [...have].filter((s) => !source.has(s) && !(name === 'opencode' && OPENCODE_EXTRA.has(s))).sort(),
    };
  }
  // Stale: AOS-named copies where the installer does not write (or in an old format), which can shadow the current ones.
  const stale = [
    ...staleIn(join(home, '.opencode', 'agents'), source, () => true), // OpenCode also reads ~/.opencode as a project dir
    ...staleIn(codexDir, source, (n) => !n.endsWith('.toml')), // *.md and *.bak
    ...staleIn(agyDir, source, () => true), // legacy flat files; current agents are <slug>/agent.md directories
  ].sort();
  return { source: source.size, harnesses: report, stale, cleanup: stale.map((f) => `rm -- '${f.replace(/'/g, `'\\''`)}'`) };
}

export function formatParity(r) {
  const out = [`Source agents: ${r.source}`];
  for (const [name, h] of Object.entries(r.harnesses)) {
    out.push(`${name}: ${h.count} loaded, ${h.missing.length} missing, ${h.extra.length} extra`);
    if (h.missing.length) out.push(`  missing: ${h.missing.join(', ')}`);
    if (h.extra.length) out.push(`  extra: ${h.extra.join(', ')}`);
  }
  out.push(`stale AOS copies: ${r.stale.length}`);
  if (r.cleanup.length) out.push('Cleanup (read-only check, nothing was deleted; run yourself):', ...r.cleanup.map((c) => `  ${c}`));
  return out.join('\n');
}

export const parityOk = (r) => r.stale.length === 0 && Object.values(r.harnesses).every((h) => h.missing.length === 0);
