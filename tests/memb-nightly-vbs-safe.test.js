'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { install } = require('../lib/memb-nightly');

test('memb-nightly refuses unsafe home on Windows', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mn-'));
  const q = path.join(tmp, 'a"b');
  const r1 = await install({ home: q, platform: 'win32' });
  assert.ok(r1.error, 'quote path should produce error');
  const p = path.join(tmp, 'x%y');
  const r2 = await install({ home: p, platform: 'win32' });
  assert.ok(r2.error, 'percent path should produce error');
  const safe = path.join(tmp, 'some user', 'café');
  const r3 = await install({ home: safe, platform: 'win32' });
  assert.equal(r3.error, undefined);
});
