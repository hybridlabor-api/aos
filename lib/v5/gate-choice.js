'use strict';
// The one go-gate question (what it is, on / single harnesses / off), shared by the installer wizard, `aos update` and Settings.
const { GATE_HARNESSES, gateOf, gateHarnessesOf, readSettings, writeSettings } = require('./profile');

const LABELS = { claudecode: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode' };
const GATE_HELP = [
    'Go-gate (optional): agents wait for your GO before they push, publish, change a version, merge a PR, create a release or wipe your home folder.',
    '  GO as your whole message: allows it until your next message',
    '  gogate off in the chat: off for this session; gogate hard turns it on again, gogate status shows the state',
    '  aos-gate profile off --for 1h in a terminal: off everywhere for a while',
    '  aos, Settings, Go-gate: on or off for good, for every harness or single ones',
].join('\n');

const describeGate = (st) => {
    const only = gateHarnessesOf(st);
    return gateOf(st) === 'off' || !only ? gateOf(st) : `on: ${only.map((k) => LABELS[k]).join(', ')}`;
};

// st without the gate choice, plus the new one. harnesses null = every harness.
function withGate(st, gate, harnesses = null) {
    const { gateHarnesses, ...rest } = st;
    return { ...rest, gate, gateAsked: true, ...(gate === 'on' && harnesses ? { gateHarnesses: harnesses } : {}) };
}

// Returns the new settings, or null for back/cancel. installed = harness keys found on this machine.
async function askGate({ ui, st, installed, initial = gateOf(st) }) {
    const here = GATE_HARNESSES.filter((k) => installed.has(k));
    const only = gateHarnessesOf(st);
    const v = await ui.select('Go-gate: do you want to activate it?', [
        { value: 'off', label: 'off (agents can push, publish and delete without a GO)' },
        { value: 'on', label: 'on for every harness' },
        ...(here.length > 1 && ui.multi ? [{ value: 'some', label: `on for single harnesses (${here.map((k) => LABELS[k]).join(', ')})` }] : []),
    ], initial === 'on' && only && here.length > 1 && ui.multi ? 'some' : initial);
    if (v === 'on' || v === 'off') return withGate(st, v);
    if (v !== 'some') return null;
    const picked = await ui.multi('Go-gate: active in', here.map((k) => ({ value: k, label: LABELS[k] })), only ? here.filter((k) => only.includes(k)) : []);
    if (!Array.isArray(picked)) return null;
    const keys = here.filter((k) => picked.includes(k));
    return keys.length ? withGate(st, 'on', keys) : withGate(st, 'off');
}

// `aos update`: an existing install is asked once; unattended runs keep what they have. True when the choice changed.
async function askGateOnce({ home, ui, unattended = false, installed, write }) {
    if (unattended || !ui || typeof ui.select !== 'function') return false;
    const st = readSettings(home, () => {});
    if (st.gateAsked === true) return false;
    write(`${GATE_HELP}\n`);
    const next = await askGate({ ui, st, installed });
    if (!next) return false;
    writeSettings(home, next);
    return describeGate(next) !== describeGate(st);
}

module.exports = { GATE_HELP, LABELS, describeGate, withGate, askGate, askGateOnce };
