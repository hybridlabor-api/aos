/**
 * @typedef {import('js-yaml').YamlMap} YamlMap
 *
 * NOTE: This module depends on the npm package `js-yaml`.
 * Add it to package.json: `npm i js-yaml`
 * The package.json currently has no YAML dependency.
 */
import { load as parseYaml } from 'js-yaml';
import { readFile } from 'node:fs/promises';

const AGY_MODELS_URL = new URL('../../../../../../config/agy-models.json', import.meta.url);
const FALLBACK_AGY_MODELS = {
  models: {
    flash_medium: 'gemini-3.8-flash-medium',
    flash_high: 'gemini-3.8-flash-high',
  },
  roles: {
    media_generation: 'gemini-3.8-flash-medium',
    fast_coding: 'gemini-3.8-flash-medium',
    deep_research: 'gemini-3.8-flash-high',
  },
};

async function loadAgyModels() {
  try {
    const raw = await readFile(AGY_MODELS_URL, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      models: { ...FALLBACK_AGY_MODELS.models, ...(parsed.models || {}) },
      roles: { ...FALLBACK_AGY_MODELS.roles, ...(parsed.roles || {}) },
    };
  } catch (_) {
    return FALLBACK_AGY_MODELS;
  }
}

function resolveAgyPlaceholders(rule, agyModels) {
  if (!rule || !Array.isArray(rule.candidates)) return rule;
  return {
    ...rule,
    candidates: rule.candidates.map((candidate) => {
      if (!candidate || typeof candidate.model !== 'string') return candidate;
      const m = candidate.model.match(/^\$\{agy\.([a-z0-9_]+)\}$/i);
      if (!m) return candidate;
      const key = m[1];
      const resolved = agyModels.roles[key] || agyModels.models[key];
      return resolved ? { ...candidate, model: resolved } : candidate;
    }),
  };
}

/**
 * Load and merge the rulebook YAML files.
 *
 * @param {{ defaultsPath: string; overridePath?: string }} opts
 * @param {string} opts.defaultsPath - Path to the default rulebook YAML (e.g. packages/core/rulebook.default.yaml)
 * @param {string} [opts.overridePath] - Path to the user override rulebook YAML (e.g. ~/.config/mcsc/rulebook.yaml)
 * @returns {import('./rulebook.types.js').Rule[]} Merged rule list, with overrides applied by id,
 *   disabled ids removed, and unknown ids appended.
 */
export async function loadRulebook({ defaultsPath, overridePath }) {
  const [defaultsContent, agyModels] = await Promise.all([
    readFile(defaultsPath, 'utf8'),
    loadAgyModels(),
  ]);
  const defaultsYaml = parseYaml(defaultsContent);

  // Build a Map keyed by rule id for O(1) lookups and whole-rule replace
  const merged = new Map();
  for (const rule of defaultsYaml.rules || []) {
    merged.set(rule.id, resolveAgyPlaceholders(rule, agyModels));
  }

  // Apply override layer
  if (overridePath) {
    try {
      const overrideContent = await readFile(overridePath, 'utf8');
      const overrideYaml = parseYaml(overrideContent);

      // Per architecture.md §2: a top-level `disabled: [id]` list removes
      // shipped rules — this is NOT a per-rule field.
      for (const id of overrideYaml.disabled || []) {
        merged.delete(id);
      }

      // Whole-rule replace by id (Map#set both replaces a known id and
      // appends an unknown one — no deep-merging of candidate arrays).
      for (const rule of overrideYaml.rules || []) {
        merged.set(rule.id, resolveAgyPlaceholders(rule, agyModels));
      }
    } catch (_) {
      // If override file doesn't exist or can't be parsed, keep defaults as-is
    }
  }

  return [...merged.values()];
}