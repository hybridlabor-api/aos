// Go-Gate daemon uninstall + upgrade-restart helpers (cloud-CI no-leftovers):
// the systemd unit / launchd plist / Windows task, the persisted port file and the
// daemon+hook script copies leave with the uninstall; a hook-spawned orphan is stopped
// by its persisted port, scoped to that listener pid only. All commands are injected.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ur = require('../lib/uninstall-records.js');
const gateOff = require('../lib/gate-off.js');

const tmpHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'go-gate-daemon-'));
const put = (home, rel, body) => {
  const f = path.join(home, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, body);
  return f;
};

test('goGatePort: only the daemon shape in its own port range counts', () => {
  const home = tmpHome();
  assert.equal(ur.goGatePort(home), null);
  put(home, '.aos/go-gate-port.json', JSON.stringify({ port: 7811, updatedAt: 'x' }));
  assert.equal(ur.goGatePort(home), 7811);
  for (const bad of ['{"port": 80}', '{"port": "7811"}', '{"other": 1}', 'not json']) {
    put(home, '.aos/go-gate-port.json', bad);
    assert.equal(ur.goGatePort(home), null, bad);
  }
});

test('parseGoGateListenerPids: exact :port LISTENING lines only (netstat), pid list (lsof)', () => {
  const win = [
    '  TCP    127.0.0.1:7799            0.0.0.0:0              LISTENING       4242',
    '  TCP    127.0.0.1:17800           0.0.0.0:0              LISTENING       9999',
    '  TCP    127.0.0.1:7799            127.0.0.1:50000        ESTABLISHED     7777',
  ].join('\r\n');
  assert.deepEqual(ur.parseGoGateListenerPids(win, { platform: 'win32', port: 7799 }), [4242]);
  assert.deepEqual(ur.parseGoGateListenerPids('4242\n3131\n', { platform: 'linux', port: 7799 }), [4242, 3131]);
  assert.deepEqual(ur.parseGoGateListenerPids('', { platform: 'linux', port: 7799 }), []);
});

test('stopGoGateDaemonByPort: kills only the listener pid on the persisted port and verifies it is gone', () => {
  const home = tmpHome();
  put(home, '.aos/go-gate-port.json', JSON.stringify({ port: 7799 }));
  const killed = [];
  let calls = 0;
  const run = () => {
    calls++;
    return { stdout: calls === 1 ? '4242\n' : '', status: 0 };
  };
  const res = ur.stopGoGateDaemonByPort({ home, platform: 'linux', run, kill: (pid) => { killed.push(pid); return true; } });
  assert.deepEqual(killed, [4242]);
  assert.equal(res.stopped, true);
  assert.equal(res.port, 7799);
});

test('stopGoGateDaemonByPort: no listener, no port file, or a pid that survives is never reported stopped', () => {
  const home = tmpHome();
  const empty = () => ({ stdout: '', status: 0 });
  assert.equal(ur.stopGoGateDaemonByPort({ home, platform: 'linux', run: empty, kill: () => true }).none, true);
  put(home, '.aos/go-gate-port.json', JSON.stringify({ port: 7799 }));
  assert.equal(ur.stopGoGateDaemonByPort({ home, platform: 'linux', run: empty, kill: () => true }).none, true);
  const stillThere = () => ({ stdout: '  TCP    127.0.0.1:7799            0.0.0.0:0              LISTENING       4242\r\n', status: 0 });
  const res = ur.stopGoGateDaemonByPort({ home, platform: 'win32', run: stillThere, kill: () => true });
  assert.equal(res.stopped, false);
  assert.deepEqual(res.still, [4242]);
});

test('reverseGoGateDaemon: unit, plist, port file and script copies go; a foreign port file and edited scripts survive as .bak', () => {
  const home = tmpHome();
  const shipped = fs.readFileSync(path.join(__dirname, '..', '.claude', 'hooks', 'go-gate-daemon.mjs'), 'utf8');
  put(home, '.config/systemd/user/go-gate-daemon.service', '[Unit]\n');
  put(home, 'Library/LaunchAgents/com.bdb.go-gate.plist', '<plist/>\n');
  put(home, '.aos/go-gate-port.json', JSON.stringify({ port: 7820 }));
  put(home, '.claude/hooks/go-gate-daemon.mjs', shipped);
  const editedHook = put(home, '.claude/hooks/go-gate-hook.mjs', 'user edited\n');
  put(home, '.aos/bin/go-gate-daemon.mjs', shipped);
  const cmds = [];
  const run = (cmd, args) => { cmds.push([cmd, ...args]); return { status: 0 }; };
  const capture = () => ({ stdout: '', status: 0 });

  const dry = ur.reverseGoGateDaemon({ home, dryRun: true, platform: 'linux', run, capture });
  assert.ok(dry.some((l) => /go-gate-daemon\.service/.test(l)), dry.join('\n'));
  assert.ok(fs.existsSync(editedHook), 'dry run deletes nothing');

  const lines = ur.reverseGoGateDaemon({ home, dryRun: false, platform: 'linux', run, capture });
  assert.deepEqual(cmds, [['systemctl', '--user', 'disable', '--now', 'go-gate-daemon']]);
  for (const gone of ['.config/systemd/user/go-gate-daemon.service', 'Library/LaunchAgents/com.bdb.go-gate.plist',
    '.aos/go-gate-port.json', '.claude/hooks/go-gate-daemon.mjs', '.claude/hooks/go-gate-hook.mjs', '.aos/bin/go-gate-daemon.mjs']) {
    assert.ok(!fs.existsSync(path.join(home, gone)), `${gone} removed (${lines.join('; ')})`);
  }
  // The edited hook was backed up before removal, like every other uninstall edit.
  assert.ok(fs.readdirSync(path.join(home, '.claude', 'hooks')).some((n) => n.startsWith('go-gate-hook.mjs.') && n.endsWith('.bak')));

  put(home, '.aos/go-gate-port.json', '{"mine":true}');
  const kept = ur.reverseGoGateDaemon({ home, dryRun: false, platform: 'linux', run, capture });
  assert.ok(fs.existsSync(path.join(home, '.aos', 'go-gate-port.json')), 'foreign shape kept');
  assert.ok(kept.some((l) => /not a Go-Gate port file/.test(l)), kept.join('\n'));
});

test('reverseGoGateDaemon (win32): the GoGateDaemon task and NSSM service are unregistered', () => {
  const home = tmpHome();
  const cmds = [];
  ur.reverseGoGateDaemon({ home, dryRun: false, platform: 'win32', run: (c, a) => { cmds.push([c, ...a]); }, capture: () => ({ stdout: '' }) });
  assert.deepEqual(cmds, [
    ['schtasks', '/Delete', '/F', '/TN', 'GoGateDaemon'],
    ['nssm', 'stop', 'GoGateDaemon'],
    ['nssm', 'remove', 'GoGateDaemon', 'confirm'],
  ]);
});

test('gate-off removeDaemonService removes the same unit, plist and port file (shared paths)', () => {
  const home = tmpHome();
  put(home, '.config/systemd/user/go-gate-daemon.service', '[Unit]\n');
  put(home, 'Library/LaunchAgents/com.bdb.go-gate.plist', '<plist/>\n');
  put(home, '.aos/go-gate-port.json', JSON.stringify({ port: 7899 }));
  const removed = gateOff.removeDaemonService({ home });
  assert.ok(!fs.existsSync(path.join(home, '.config', 'systemd', 'user', 'go-gate-daemon.service')));
  assert.ok(!fs.existsSync(path.join(home, 'Library', 'LaunchAgents', 'com.bdb.go-gate.plist')));
  assert.ok(!fs.existsSync(path.join(home, '.aos', 'go-gate-port.json')));
  assert.equal(removed.length, 3);
});

test('reverseRegistrations includes the go-gate daemon reversal', () => {
  const home = tmpHome();
  put(home, '.config/systemd/user/go-gate-daemon.service', '[Unit]\n');
  // No port file here: reverseRegistrations has no command injection, and the port-file
  // removal is covered above with injected capture (a real lsof must never run in a test).
  const lines = ur.reverseRegistrations({ home, env: {}, platform: 'linux' });
  assert.ok(!fs.existsSync(path.join(home, '.config', 'systemd', 'user', 'go-gate-daemon.service')), lines.join('\n'));
});
