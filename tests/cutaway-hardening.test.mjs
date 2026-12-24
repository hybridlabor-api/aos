// Hardening checks for skills/media-eventtech/cutaway. No browser, no npm packages, no network: the fixes are proven
// with a stubbed DOM, a fake esbuild and plain child processes. The skill's own code is copied to a temp folder when
// it has to be loaded as an ES module (the repo root has no "type" field).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const cutaway = join(repo, 'skills', 'media-eventtech', 'cutaway');
const cleanup = [];
after(() => { for (const d of cleanup) rmSync(d, { recursive: true, force: true }); });
const tmp = (prefix) => {
  const d = mkdtempSync(join(tmpdir(), `${prefix}-`));
  cleanup.push(d);
  return d;
};
const esmCopy = (dir, files) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}\n');
  for (const f of files) copyFileSync(join(cutaway, 'sims', 'kit', f), join(dir, f));
  return dir;
};

// ---- L1: sheet.mjs --name is one plain folder name, checked before anything is removed
for (const bad of ['../x', 'a/b', '..', '.']) {
  test(`sheet.mjs rejects --name ${JSON.stringify(bad)} before touching the disk`, () => {
    const t = tmp('sheet-name');
    const media = join(t, 'media');
    mkdirSync(media);
    writeFileSync(join(media, 'clip.mp4'), '');
    mkdirSync(join(t, 'x'));
    writeFileSync(join(t, 'x', 'keep.txt'), 'keep');
    const r = spawnSync(process.execPath, [join(cutaway, 'sheet.mjs'), '--video', join(media, 'clip.mp4'), '--name', bad], {
      cwd: media, encoding: 'utf8',
    });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /--name/);
    assert.equal(readFileSync(join(t, 'x', 'keep.txt'), 'utf8'), 'keep');
    assert.deepEqual(readdirSync(media), ['clip.mp4']);
  });
}

// ---- L2: merge() ignores prototype-polluting keys from ?config
test('merge ignores __proto__, constructor and prototype keys', async () => {
  const dir = esmCopy(tmp('merge-esm'), ['util.js']);
  const { merge } = await import(pathToFileURL(join(dir, 'util.js')).href);
  const untrusted = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}},"nested":{"y":2},"b":2}');
  const cfg = merge({ a: 1, nested: { x: 1 } }, untrusted);
  assert.equal(cfg.b, 2);
  assert.equal(cfg.a, 1);
  assert.deepEqual({ ...cfg.nested }, { x: 1, y: 2 });
  assert.equal(Object.getPrototypeOf(cfg), Object.prototype);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.x, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

// ---- F1: story text becomes text nodes, never markup
test('director puts story text in text nodes only', async () => {
  const dir = esmCopy(tmp('director-esm'), ['util.js', 'director.js']);
  const created = [];
  const ctx = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : (t[k] = () => undefined)),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  const matches = (el, sel) => {
    if (typeof el !== 'object' || el === null || !el.tagName) return false;
    if (sel.startsWith('.')) return el.className.split(/\s+/).includes(sel.slice(1));
    return el.tagName === sel.toUpperCase();
  };
  const findAll = (root, sel, out = []) => {
    for (const c of root.children ?? []) {
      if (matches(c, sel)) out.push(c);
      findAll(c, sel, out);
    }
    return out;
  };
  const makeEl = (tag = 'div', cls = '') => {
    const el = {
      tagName: String(tag).toUpperCase(), className: cls, textContent: '', children: [], style: {}, dataset: {},
      width: 0, height: 0, offsetWidth: 0,
      get firstElementChild() { return el.children[0] ?? null; },
      classList: { add() {}, remove() {}, toggle() {}, contains(c) { return el.className.split(' ').includes(c); } },
      append(...n) { el.children.push(...n); },
      appendChild(n) { el.children.push(n); return n; },
      replaceChildren(...n) { el.children = [...n]; },
      querySelector(s) { return findAll(el, s)[0] ?? null; },
      querySelectorAll(s) { return findAll(el, s); },
      getContext() { return ctx; },
      getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; },
      setAttribute() {}, addEventListener() {}, insertAdjacentHTML() {},
    };
    created.push(el);
    return el;
  };
  globalThis.document = {
    createElement: (tag) => makeEl(tag),
    querySelector: () => makeEl('div'),
    getElementById: () => makeEl('canvas'),
    head: { appendChild() {} },
  };
  globalThis.window = globalThis;
  globalThis.innerWidth = 1600;
  globalThis.innerHeight = 900;

  const app = makeEl('div');
  app.append(makeEl('canvas', 'dir-glitch'), makeEl('div', 'dir-flash'), makeEl('div', 'dir-story'));
  const { createDirector } = await import(pathToFileURL(join(dir, 'director.js')).href);
  const director = createDirector(app, {
    duration: 10,
    story: [{
      at: 0,
      text: '<img src=x onerror=1>*hi* <b>there</b>',
      tag: '<script>t</script>',
      sub: '<i>sub</i>',
      kind: 'hero',
    }],
  });
  director.post(2.5);

  assert.equal(created.filter((e) => ['IMG', 'SCRIPT', 'B', 'I'].includes(e.tagName)).length, 0);
  assert.ok(created.some((e) => e.textContent === '<script>t</script>'), 'tag text stays literal');
  assert.ok(created.some((e) => e.textContent === '<i>sub</i>'), 'sub text stays literal');
  assert.ok(created.some((e) => e.textContent === '<img'), 'first word stays literal');
});

test('director.js never assigns innerHTML', () => {
  const src = readFileSync(join(cutaway, 'sims', 'kit', 'director.js'), 'utf8');
  assert.equal(/\.innerHTML\s*=/.test(src), false);
});

// ---- F2 / F3-free build: sims/build.mjs copies nothing outside the sim folder
const fakeEsbuild = `'use strict';
const fs = require('node:fs');
const path = require('node:path');
module.exports = {
  async build(opts) {
    const resolvers = [];
    const b = { onResolve: (f, cb) => resolvers.push([f.filter, cb]), onLoad() {} };
    for (const p of opts.plugins) p.setup(b);
    const entry = opts.entryPoints[0];
    const src = fs.readFileSync(entry, 'utf8');
    const re = /(?:from|import)\\s*['"]([^'"]+)['"]/g;
    let m;
    while ((m = re.exec(src))) {
      for (const [filter, cb] of resolvers) {
        if (!filter.test(m[1])) continue;
        const r = await cb({ path: m[1], resolveDir: path.dirname(entry), importer: entry, kind: 'import-statement' });
        if (r) break;
      }
    }
    return { outputFiles: [{ text: 'export {};' }] };
  },
};
`;
const makeBuildEnv = () => {
  const t = tmp('build-env');
  const deps = join(t, 'deps');
  mkdirSync(join(deps, 'node_modules', 'esbuild'), { recursive: true });
  writeFileSync(join(deps, 'node_modules', 'esbuild', 'index.js'), fakeEsbuild);
  const fontDirs = [
    join(deps, '@fontsource', 'jetbrains-mono', 'files'),
    join(deps, '@fontsource-variable', 'inter', 'files'),
  ];
  for (const d of fontDirs) mkdirSync(d, { recursive: true });
  for (const w of [400, 600, 700]) writeFileSync(join(fontDirs[0], `jetbrains-mono-latin-${w}-normal.woff2`), 'x');
  writeFileSync(join(fontDirs[1], 'inter-latin-wght-normal.woff2'), 'x');
  return { t, deps, out: join(t, 'out') };
};
const runBuild = (env, objDir) => spawnSync(process.execPath, [join(cutaway, 'sims', 'build.mjs'), objDir], {
  encoding: 'utf8',
  env: { ...process.env, CUTAWAY_DEPS: env.deps, CUTAWAY_OUT: env.out },
});

test('build copies no file outside the sim folder and writes no assets.json', () => {
  const env = makeBuildEnv();
  const obj = join(env.t, 'obj');
  mkdirSync(obj);
  writeFileSync(join(env.t, 'secret.txt'), 'outside');
  writeFileSync(join(obj, 'main.js'), "import './heavy.glb';\nexport const x = 1;\n");
  writeFileSync(join(obj, 'build.json'), JSON.stringify({
    external: { 'three': 'three' },
    files: ['../secret.txt'],
  }));
  const r = runBuild(env, obj);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(join(env.out, 'dist')), ['obj.html']);
  assert.equal(existsSync(join(env.out, 'dist', 'assets.json')), false);
});

test('build refuses a swap target that leaves the sim folder', () => {
  const env = makeBuildEnv();
  const obj = join(env.t, 'obj');
  mkdirSync(obj);
  writeFileSync(join(env.t, 'outside.glb'), 'x');
  writeFileSync(join(obj, 'main.js'), "import './heavy.glb';\nexport const x = 1;\n");
  writeFileSync(join(obj, 'build.json'), JSON.stringify({ swap: { 'heavy.glb': '../../outside.glb' } }));
  const r = runBuild(env, obj);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /leaves the sim folder/);
});

test('build accepts a swap target inside the sim folder', () => {
  const env = makeBuildEnv();
  const obj = join(env.t, 'obj');
  mkdirSync(obj);
  writeFileSync(join(obj, 'light.glb'), 'x');
  writeFileSync(join(obj, 'main.js'), "import './heavy.glb';\nexport const x = 1;\n");
  writeFileSync(join(obj, 'build.json'), JSON.stringify({ swap: { 'heavy.glb': 'light.glb' } }));
  const r = runBuild(env, obj);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(statSync(join(env.out, 'dist', 'obj.html')).size > 0);
});

// ---- Brand-neutral: no project, vendor or person names left in the vendored tree
const denylist = [
  'claude', 'anthropic', 'openai', 'gpt', 'vespion', 'vx-9', 'mellis', 'hb-7', 'hb7', 'cessna', 'vespera', 'longcat',
  'robobee', 'piranha', 'tarantula', 'octopus', 'shark', 'sim2', 'coffee', 'freesound', 'barty', 'user_', 'C:\\',
];
const allowedCredit = /whaleyxbt\/claude-motion|Nyxera0x\/cutaway|^source:/;
const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'cutaway-out' || name === 'package-lock.json' || name === 'LICENSE') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
test('the vendored tree carries no project, vendor or person names', () => {
  const hits = [];
  for (const file of walk(cutaway)) {
    const buf = readFileSync(file);
    if (buf.includes(0)) continue;
    const lines = buf.toString('utf8').split('\n');
    lines.forEach((line, i) => {
      if (allowedCredit.test(line.trim())) return;
      const low = line.toLowerCase();
      for (const word of denylist) {
        if (low.includes(word.toLowerCase())) hits.push(`${relative(cutaway, file)}:${i + 1} [${word}]`);
      }
    });
  }
  assert.deepEqual(hits, []);
});
