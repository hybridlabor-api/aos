#!/usr/bin/env node
// Verify manifest consistency for the b3-blender-studio AOS extra plugin. No dependencies.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];

function fail(msg) { errors.push(msg); }
function readJson(rel) {
  const p = join(ROOT, rel);
  if (!existsSync(p)) { fail(`${rel}: file not found`); return null; }
  try { return JSON.parse(readFileSync(p, "utf8")); }
  catch (e) { fail(`${rel}: invalid JSON: ${e.message}`); return null; }
}
function checkPath(rel, what) {
  if (!rel || typeof rel !== "string") { fail(`${what}: missing path`); return; }
  const p = join(ROOT, rel.replace(/^\.\//, ""));
  if (!existsSync(p)) fail(`${what}: path does not exist: ${rel}`);
}

const claude = readJson(".claude-plugin/plugin.json");
const marketplace = readJson(".claude-plugin/marketplace.json");
const rootPlugin = readJson("plugin.json");
const pkg = readJson("package.json");

const versions = [];
if (claude?.version) versions.push([".claude-plugin/plugin.json", claude.version]);
if (rootPlugin?.version) versions.push(["plugin.json", rootPlugin.version]);
if (pkg?.version) versions.push(["package.json", pkg.version]);
if (marketplace?.metadata?.version) versions.push(["marketplace.json metadata.version", marketplace.metadata.version]);

const plugins = marketplace?.plugins || [];
for (const p of plugins) {
  if (p.version) versions.push([`marketplace.json plugin "${p.name}"`, p.version]);
  checkPath(p.source || "./", `marketplace.json plugin "${p.name}" source`);
}

if (versions.length === 0) {
  fail("no versions found");
} else {
  const first = versions[0][1];
  for (const [where, v] of versions) {
    if (v !== first) fail(`version mismatch: ${where}=${v} but ${versions[0][0]}=${first}`);
  }
}

// marketplace sanity
if (marketplace) {
  if (!marketplace.name) fail("marketplace.json: missing name");
  if (!marketplace.owner?.name) fail("marketplace.json: missing owner.name");
  if (plugins.length === 0) fail("marketplace.json: no plugins");
}

// license everywhere
for (const [name, obj] of [[".claude-plugin/plugin.json", claude], ["plugin.json", rootPlugin], ["package.json", pkg]]) {
  if (obj && obj.license !== "Apache-2.0") fail(`${name}: license is not Apache-2.0`);
}
if (!existsSync(join(ROOT, "LICENSE"))) fail("LICENSE file missing");

// listed paths exist (.claude-plugin + root plugin.json)
for (const [label, obj] of [[".claude-plugin/plugin.json", claude], ["plugin.json", rootPlugin]]) {
  if (!obj) continue;
  for (const kind of ["skills", "agents", "commands"]) {
    const list = obj[kind];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      // root plugin.json lists skill files directly; .claude-plugin lists skill dirs
      checkPath(entry, `${label} ${kind}`);
    }
  }
}

// every skills/*/SKILL.md has frontmatter name + description
const skillsDir = join(ROOT, "skills");
if (!existsSync(skillsDir)) {
  fail("skills/ directory missing");
} else {
  for (const name of readdirSync(skillsDir)) {
    const dir = join(skillsDir, name);
    if (!statSync(dir).isDirectory()) continue;
    const skillFile = join(dir, "SKILL.md");
    if (!existsSync(skillFile)) { fail(`skills/${name}: SKILL.md missing`); continue; }
    const text = readFileSync(skillFile, "utf8");
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) { fail(`skills/${name}/SKILL.md: no frontmatter`); continue; }
    const fm = m[1];
    if (!/^name:\s*\S/m.test(fm)) fail(`skills/${name}/SKILL.md: frontmatter missing name`);
    if (!/^description:\s*\S/m.test(fm)) fail(`skills/${name}/SKILL.md: frontmatter missing description`);
  }
}

// no forbidden product-name text anywhere (excluding .git, node_modules, __pycache__)
const SKIP = new Set([".git", "node_modules", "__pycache__", ".npm"]);
function scan(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) { scan(p); continue; }
    let text;
    try { text = readFileSync(p, "utf8"); } catch { continue; }
    const needle = "B3 A" + " OS";
    if (text.includes(needle)) fail(`${p.slice(ROOT.length + 1)}: contains forbidden text "${needle}"`);
  }
}
scan(ROOT);

if (errors.length) {
  console.error("manifest check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log("manifests ok");
