'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const profile = require('../lib/v5/profile.js');
const selection = require('../lib/gateway/selection.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aos-choices-'));

test('update question: only asked on missing setting; existing setting is untouched', async () => {
    let selectCalls = 0;
    const mockSelect = async () => {
        selectCalls++;
        return 'auto';
    };

    // Existing 'auto' setting: returns immediately, does not prompt
    const keepAuto = await profile.resolveUpdateMode({
        currentSetting: 'auto',
        interactive: true,
        selectFn: mockSelect,
    });
    assert.strictEqual(keepAuto, 'auto');
    assert.strictEqual(selectCalls, 0, 'must not prompt when updates is already auto');

    // Existing 'off' setting: returns immediately, does not prompt
    const keepOff = await profile.resolveUpdateMode({
        currentSetting: 'off',
        interactive: true,
        selectFn: mockSelect,
    });
    assert.strictEqual(keepOff, 'off');
    assert.strictEqual(selectCalls, 0, 'must not prompt when updates is already off');

    // Existing 'notify' setting: returns immediately, does not prompt
    const keepNotify = await profile.resolveUpdateMode({
        currentSetting: 'notify',
        interactive: true,
        selectFn: mockSelect,
    });
    assert.strictEqual(keepNotify, 'notify');
    assert.strictEqual(selectCalls, 0, 'must not prompt when updates is already notify');

    // Missing setting: prompts and accepts the interactive choice
    const chosen = await profile.resolveUpdateMode({
        currentSetting: undefined,
        interactive: true,
        selectFn: mockSelect,
    });
    assert.strictEqual(chosen, 'auto');
    assert.strictEqual(selectCalls, 1, 'must prompt when setting is missing');
});

test('update question: non-interactive defaults to notify without prompting', async () => {
    let selectCalls = 0;
    const mockSelect = async () => {
        selectCalls++;
        return 'auto';
    };

    const res = await profile.resolveUpdateMode({
        currentSetting: undefined,
        interactive: false,
        selectFn: mockSelect,
    });
    assert.strictEqual(res, 'notify');
    assert.strictEqual(selectCalls, 0, 'must not prompt in non-interactive mode');
});

test('hasConfiguredUpdates: checks disk settings file', () => {
    const home = tmp();
    assert.strictEqual(profile.hasConfiguredUpdates(home), false, 'missing file means unconfigured');

    const settingsDir = path.join(home, '.aos');
    fs.mkdirSync(settingsDir, { recursive: true });

    // File exists but no updates key
    fs.writeFileSync(path.join(settingsDir, 'v5-settings.json'), JSON.stringify({ disabled: [] }));
    assert.strictEqual(profile.hasConfiguredUpdates(home), false, 'no updates key means unconfigured');

    // File exists with valid updates key
    fs.writeFileSync(path.join(settingsDir, 'v5-settings.json'), JSON.stringify({ updates: 'auto' }));
    assert.strictEqual(profile.hasConfiguredUpdates(home), true, 'configured updates key recognized');

    fs.writeFileSync(path.join(settingsDir, 'v5-settings.json'), JSON.stringify({ updates: 'notify' }));
    assert.strictEqual(profile.hasConfiguredUpdates(home), true, 'notify recognized');

    fs.writeFileSync(path.join(settingsDir, 'v5-settings.json'), JSON.stringify({ updates: 'off' }));
    assert.strictEqual(profile.hasConfiguredUpdates(home), true, 'off recognized');
});

test('media server selection: forced list and non-interactive detection defaults', () => {
    const home = tmp();
    fs.mkdirSync(path.join(home, '.agents'), { recursive: true });

    // Manifest with tier 1 (Pro MEDIA)
    fs.writeFileSync(path.join(home, '.agents', '.bdb-manifest.json'), JSON.stringify({ tier: '1' }));

    // Non-interactive default with no apps detected -> empty list
    const fsNoApps = {
        readdirSync: () => (() => { throw new Error('ENOENT'); })(),
        readFileSync: (p) => fs.readFileSync(p),
    };
    assert.deepEqual(selection.mediaServersFor(home, { platform: 'darwin', fsImpl: fsNoApps }), []);

    // Non-interactive with apps detected -> still empty: media servers are opt-in (#255)
    const fsApps = {
        readdirSync: (d) => (d === '/Applications' ? ['TouchDesigner', 'Resolume Arena'] : []),
        readFileSync: (p) => fs.readFileSync(p),
    };
    assert.deepEqual(selection.mediaServersFor(home, { platform: 'darwin', fsImpl: fsApps }), []);

    // Forced list via options forces servers regardless of app detection
    assert.deepEqual(
        selection.mediaServersFor(home, { platform: 'darwin', fsImpl: fsNoApps, forced: 'grandma3,unreal' }),
        ['bdb_grandma3_mcp', 'bdb_unreal_mcp']
    );

    // Forced list via --media-servers=all
    assert.deepEqual(
        selection.mediaServersFor(home, { platform: 'darwin', fsImpl: fsNoApps, forced: 'all' }),
        selection.SERVER_GROUPS.media
    );
});

test('askUpdatesOnce: existing notify is asked once, then remembered', async () => {
    const home = tmp();
    fs.mkdirSync(path.join(home, '.aos'), { recursive: true });
    fs.writeFileSync(path.join(home, '.aos', 'v5-settings.json'), JSON.stringify({ updates: 'notify' }));
    let calls = 0, initial;
    const ui = { select: async (_m, _o, init) => { calls++; initial = init; return 'auto'; } };
    assert.strictEqual(await profile.askUpdatesOnce({ home, ui }), 'auto');
    assert.strictEqual(initial, 'notify');
    const st = profile.readSettings(home, () => {});
    assert.strictEqual(st.updates, 'auto');
    assert.strictEqual(st.updatesAsked, true);
    assert.strictEqual(await profile.askUpdatesOnce({ home, ui }), null);
    assert.strictEqual(calls, 1);
});

test('askUpdatesOnce: unattended or no UI never asks and sets no marker', async () => {
    const home = tmp();
    fs.mkdirSync(path.join(home, '.aos'), { recursive: true });
    fs.writeFileSync(path.join(home, '.aos', 'v5-settings.json'), JSON.stringify({ updates: 'off' }));
    let calls = 0;
    const ui = { select: async () => { calls++; return 'auto'; } };
    assert.strictEqual(await profile.askUpdatesOnce({ home, ui, unattended: true }), null);
    assert.strictEqual(await profile.askUpdatesOnce({ home, ui: {} }), null);
    assert.strictEqual(calls, 0);
    const st = profile.readSettings(home, () => {});
    assert.strictEqual(st.updates, 'off');
    assert.notStrictEqual(st.updatesAsked, true);
});

test('askUpdatesOnce: wizard marker suppresses the question', async () => {
    const home = tmp();
    profile.writeSettings(home, { disabled: [], updates: 'notify', updatesAsked: true });
    let calls = 0;
    await profile.askUpdatesOnce({ home, ui: { select: async () => { calls++; return 'auto'; } } });
    assert.strictEqual(calls, 0);
});

test('updates modes: notify and off selections are accepted and persisted (auto already covered above)', async () => {
    // resolveUpdateMode passes the interactive choice through for every mode, not just auto.
    for (const mode of ['notify', 'off']) {
        const chosen = await profile.resolveUpdateMode({
            currentSetting: undefined,
            interactive: true,
            selectFn: async () => mode,
        });
        assert.strictEqual(chosen, mode, `interactive "${mode}" selection must be returned`);
    }
    // askUpdatesOnce persists a notify/off pick with the asked-once marker, like auto.
    for (const mode of ['notify', 'off']) {
        const home = tmp();
        fs.mkdirSync(path.join(home, '.aos'), { recursive: true });
        fs.writeFileSync(path.join(home, '.aos', 'v5-settings.json'), JSON.stringify({ updates: 'auto' }));
        const ui = { select: async () => mode };
        assert.strictEqual(await profile.askUpdatesOnce({ home, ui }), mode);
        const st = profile.readSettings(home, () => {});
        assert.strictEqual(st.updates, mode, `"${mode}" pick must be persisted`);
        assert.strictEqual(st.updatesAsked, true);
        assert.strictEqual(await profile.askUpdatesOnce({ home, ui }), null, 'persisted pick must not be asked again');
    }
});
