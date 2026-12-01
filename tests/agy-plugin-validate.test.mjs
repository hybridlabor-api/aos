import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const probe = spawnSync('agy', ['--version'], { encoding: 'utf8' });
const HAS_AGY = !probe.error && probe.status === 0;

let tempHome = null;
after(() => {
  if (tempHome) fs.rmSync(tempHome, { recursive: true, force: true });
});

function getTempHome() {
  if (!tempHome) tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'aos-agy-val-'));
  return tempHome;
}

for (const [label, target] of [
  ['root plugin', ROOT],
  ['subfolder plugin', path.join(ROOT, 'plugins', 'bdb-aos')],
]) {
  test(`agy plugin validate --strict --json (${label}) has 0 error findings`, { skip: !HAS_AGY && 'agy not on PATH' }, () => {
    const home = getTempHome();
    const res = spawnSync('agy', ['plugin', 'validate', '--strict', '--json', target], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    assert.ok(!res.error, `spawn agy failed: ${res.error?.message}`);
    let parsed;
    try {
      parsed = JSON.parse(res.stdout);
    } catch (err) {
      assert.fail(`agy plugin validate did not emit valid JSON (exit ${res.status}): ${err.message}\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
    }
    const findings = Array.isArray(parsed.findings) ? parsed.findings : [];
    const errors = findings.filter((f) => f.severity === 'error');
    assert.equal(errors.length, 0, `${label} errors: ${JSON.stringify(errors, null, 2)}`);
  });
}
