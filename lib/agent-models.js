'use strict';
// Shared by installer.js (compilers) and bin/aos-doctor.mjs. Format checks only: no provider
// lists, no network. See docs/agent-models.md.
const HARNESSES = ['claude', 'codex', 'opencode', 'antigravity'];
const AGY_DOCUMENTED = ['inherit', 'flash', 'pro'];

// Returns a problem description, or null when the value is usable for that harness.
function modelProblem(harness, value) {
    if (!HARNESSES.includes(harness)) return `unknown harness (use ${HARNESSES.join(', ')})`;
    if (typeof value !== 'string' || value === '') return 'must be a non-empty string';
    if (/\s/.test(value)) return 'must not contain whitespace or newlines';
    if (harness === 'opencode' && !/^[^/]+\/.+$/.test(value)) return 'must be provider/model without whitespace';
    return null;
}

// Non-fatal: agy documents only tiers, and concrete ids may silently fail to register there.
function modelWarning(harness, value) {
    if (harness !== 'antigravity' || modelProblem(harness, value) || AGY_DOCUMENTED.includes(value)) return null;
    return `agy documents only ${AGY_DOCUMENTED.join('|')}; a concrete id may silently fail to register in agy (see docs/agent-models.md)`;
}

module.exports = { HARNESSES, AGY_DOCUMENTED, modelProblem, modelWarning };
