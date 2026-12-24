#!/usr/bin/env node
// aos-router — inspect and edit the layered role/target routing table.
//
//   show   effective table and which layer (shipped/user/project) owns each part
//   set    write a role preference list to ~/.aos/router.json or ./.aos/router.json
//   limits current window/weekly limits
//   test   which target routeFor would pick for a role now
import '../lib/cli-help-guard.mjs';
import { parseArgs } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import tableMod from '../lib/router/table.js';
import routeMod from '../lib/router/route.js';

const { loadLayeredRouterTable, KNOWN_ROLES, KNOWN_TARGETS, MODEL_RE, deepMerge, layerPath, validateRouterTable, loadJsonIfExists: readJson, provenance } = tableMod;
const { routeFor } = routeMod;

const HOME = process.env.HOME || process.env.USERPROFILE || os.homedir();
const PROJECT_ROOT = process.cwd();
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHIPPED_PATH = path.join(REPO_ROOT, 'config', 'router.json');

const USAGE = `usage:
  aos-router version [--json]
  aos-router show [--json]
  aos-router set <role> <target[,target...]> [--project|--user] [--json]
  aos-router set-model <target> <model>|--default [--project|--user] [--json]
  aos-router limits [--json]
  aos-router test <role> [--json]`;

let flags = {};
let positionals = [];
try {
  ({ values: flags, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      project: { type: 'boolean' },
      user: { type: 'boolean' },
      default: { type: 'boolean' },
      version: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  }));
} catch (error) {
  if (process.argv.includes('--json')) console.log(JSON.stringify({ ok: false, error: error.message }));
  else console.error(`aos-router: ${error.message}`);
  process.exit(2);
}

function routerPaths() {
  return layerPath(HOME, PROJECT_ROOT);
}

function loadRawLayers() {
  const { user, project } = routerPaths();
  return {
    shipped: readJson(SHIPPED_PATH),
    userLayer: readJson(user),
    projectLayer: readJson(project),
  };
}

function fatal(msg) {
  if (flags.json) console.log(JSON.stringify({ ok: false, error: msg }));
  else console.error(`aos-router: ${msg}`);
  process.exit(2);
}

const [cmd, ...rest] = positionals;

function versionValue() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    if (typeof pkg.version === 'string') return pkg.version;
  } catch {}
  try {
    return fs.readFileSync(path.join(REPO_ROOT, '.aos-version'), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

function writeLayer(destPath, layer) {
  const dir = path.dirname(destPath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = path.join(dir, `.${path.basename(destPath)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    fs.writeFileSync(tempPath, JSON.stringify(layer, null, 2) + '\n', { flag: 'wx' });
    fs.renameSync(tempPath, destPath);
  } catch (error) {
    try { fs.unlinkSync(tempPath); } catch (cleanupError) { if (cleanupError.code !== 'ENOENT') throw cleanupError; }
    throw error;
  }
}

function validateLayerWrite(destKey, layer) {
  const paths = routerPaths();
  const userLayer = destKey === 'user' ? layer : readJson(paths.user);
  const projectLayer = destKey === 'project' ? layer : readJson(paths.project);
  validateRouterTable(deepMerge(readJson(SHIPPED_PATH), userLayer, projectLayer));
}

function runCommand() {
  if (flags.version || cmd === 'version') {
    const value = versionValue();
    if (flags.json) {
      console.log(JSON.stringify({ ok: true, aos: value, api: 1, roles: KNOWN_ROLES, targets: KNOWN_TARGETS }));
    } else {
      console.log(`AOS ${value ?? 'unknown'}`);
    }
  } else if (flags.help || positionals.length === 0) {
    console.log(USAGE);
    process.exit(flags.help ? 0 : 2);
  } else if (cmd === 'show') {
    const table = loadLayeredRouterTable({ home: HOME, projectRoot: PROJECT_ROOT });
    const { shipped, userLayer, projectLayer } = loadRawLayers();
    const sources = provenance(table, shipped, userLayer, projectLayer);
    if (flags.json) {
      console.log(JSON.stringify({ schema: 1, table, sources, paths: routerPaths() }, null, 2));
    } else {
      console.log('Effective routing table');
      console.log(`Sources: ${Object.entries(sources).map(([k, v]) => `${k}=${v}`).join(', ')}\n`);
      console.log(`enforce: ${table.enforce}`);
      console.log(`roles:   ${table.roles.join(', ')}`);
      console.log('\nTargets:');
      for (const [name, cfg] of Object.entries(table.targets)) {
        console.log(`  ${name}: model=${cfg.model ?? '(session default)'}, limits=${cfg.limits ? 'yes' : 'no'}`);
      }
      console.log('\nPreferences:');
      for (const role of table.roles) {
        console.log(`  ${role}: ${(table.preferences[role] || []).join(' > ')}`);
      }
      console.log('\nLimits:');
      if (table.limits) {
        for (const [window, limits] of Object.entries(table.limits)) {
          console.log(`  ${window}: soft=${limits.soft}, hard=${limits.hard}`);
        }
      }
    }
  } else if (cmd === 'limits') {
    const table = loadLayeredRouterTable({ home: HOME, projectRoot: PROJECT_ROOT });
    if (flags.json) {
      console.log(JSON.stringify(table.limits || {}, null, 2));
    } else {
      console.log('Current limits');
      if (!table.limits) {
        console.log('(none)');
      } else {
        for (const [window, limits] of Object.entries(table.limits)) {
          console.log(`  ${window}: soft=${limits.soft}, hard=${limits.hard}`);
        }
      }
    }
  } else if (cmd === 'test') {
    const role = rest[0];
    if (!role) fatal('test needs a role, e.g. aos-router test architect');
    const res = routeFor(role, { home: HOME, projectRoot: PROJECT_ROOT });
    if (flags.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`Role "${role}" would route to: ${res.target}`);
      console.log(`Model: ${res.model ?? '(session default)'}`);
      console.log(`Reason: ${res.reason}`);
    }
  } else if (cmd === 'set') {
    const [role, targetsRaw] = rest;
    if (!role || !targetsRaw) fatal('set needs <role> <target[,target...]>');
    if (!KNOWN_ROLES.includes(role)) fatal(`unknown role "${role}"; valid: ${KNOWN_ROLES.join(', ')}`);
    const targets = targetsRaw.split(',').map((s) => s.trim()).filter(Boolean);
    if (targets.length === 0) fatal('target list must not be empty');
    const unknown = targets.filter((t) => !KNOWN_TARGETS.includes(t));
    if (unknown.length) fatal(`unknown target(s): ${unknown.join(', ')}; valid: ${KNOWN_TARGETS.join(', ')}`);

    if (flags.project && flags.user) fatal('use --project or --user, not both');
    const destKey = flags.project ? 'project' : 'user';
    const destPath = routerPaths()[destKey];
    if (!destPath) fatal('project router layer resolves to the user layer; use --user');

    const layer = readJson(destPath) || {};
    layer.preferences = { ...(layer.preferences || {}), [role]: targets };

    validateLayerWrite(destKey, layer);
    writeLayer(destPath, layer);

    if (flags.json) {
      console.log(JSON.stringify({ written: destPath, role, targets }, null, 2));
    } else {
      console.log(`Wrote ${destKey} preference for "${role}": ${targets.join(' > ')}`);
      console.log(`Path: ${destPath}`);
    }
  } else if (cmd === 'set-model') {
    const [target, model] = rest;
    if (!target || !KNOWN_TARGETS.includes(target)) fatal(`set-model needs a target from: ${KNOWN_TARGETS.join(', ')}`);
    if (flags.project && flags.user) fatal('use --project or --user, not both');
    if (rest.length > 2 || (flags.default ? model !== undefined : model === undefined)) {
      fatal('set-model needs either <model> or --default');
    }

    const destKey = flags.project ? 'project' : 'user';
    const destPath = routerPaths()[destKey];
    if (!destPath) fatal('project router layer resolves to the user layer; use --user');
    const layer = readJson(destPath) || {};
    const targets = { ...(layer.targets || {}) };
    const currentTarget = targets[target];
    if (currentTarget != null && (typeof currentTarget !== 'object' || Array.isArray(currentTarget))) {
      fatal(`target "${target}" must be an object in the router layer`);
    }
    const targetConfig = { ...(currentTarget || {}) };

    if (flags.default) {
      delete targetConfig.model;
      if (Object.keys(targetConfig).length) targets[target] = targetConfig;
      else delete targets[target];
      if (Object.keys(targets).length) layer.targets = targets;
      else delete layer.targets;
    } else {
      if (!MODEL_RE.test(model)) fatal(`model must match ${MODEL_RE}`);
      if (target === 'opencode-go' && model.includes('/')) fatal('model for opencode-go must be a bare model id');
      targetConfig.model = model;
      targets[target] = targetConfig;
      layer.targets = targets;
    }

    validateLayerWrite(destKey, layer);
    writeLayer(destPath, layer);
    const effective = loadLayeredRouterTable({ home: HOME, projectRoot: PROJECT_ROOT });
    const result = { ok: true, target, model: effective.targets[target].model, layer: destKey, path: destPath };
    if (flags.json) console.log(JSON.stringify(result));
    else console.log(`Set ${destKey} model for "${target}": ${result.model ?? '(session default)'}`);
  } else {
    fatal(`unknown command "${cmd}"\n${USAGE}`);
  }
}

try {
  runCommand();
} catch (error) {
  fatal(error?.message || String(error));
}
