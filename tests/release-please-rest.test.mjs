// Fixture-repo tests for scripts/release-please-rest.mjs: the pure helpers
// (version math, conventional parsing, grouping, changelog rendering, the
// extra-files jsonpath subset) plus a real git repo exercising parseGitLog.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const {
  parseVersion,
  formatVersion,
  compareVersion,
  bumpPatch,
  parseConventionalSubject,
  parseGitLogOutput,
  parseGitLog,
  groupCommits,
  hasReleasableCommits,
  computeNextVersion,
  getLatestTagVersion,
  buildChangelogSection,
  insertChangelogSection,
  setJsonPathValue,
  commitBaseFromApiUrl,
  sanitize,
} = await import('../scripts/release-please-rest.mjs');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMMIT_BASE = 'https://git.awsbdb.rcentry.pro/tim/aos/commit';

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function makeFixtureRepo(t, { tag = 'v6.0.0' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-rest-test-'));
  t.after(() => {
    assert.ok(dir.startsWith(os.tmpdir()), `fixture cleanup path must stay under tmpdir: ${dir}`);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.email', 'test@example.invalid']);
  git(dir, ['config', 'user.name', 'release-please-rest test']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'fixture', version: '6.0.0' }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\n');
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'chore(release): initial 6.0.0']);
  if (tag) git(dir, ['tag', tag]);
  return dir;
}

function commit(dir, message, file = `file-${Math.random().toString(36).slice(2)}.txt`) {
  fs.writeFileSync(path.join(dir, file), `${message}\n`);
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', message]);
}

test('version helpers: parse, compare, always-bump-patch math', () => {
  assert.deepEqual(parseVersion('v6.0.0'), { major: 6, minor: 0, patch: 0, prerelease: [] });
  assert.deepEqual(parseVersion('6.0.0'), { major: 6, minor: 0, patch: 0, prerelease: [] });
  assert.equal(parseVersion('not-a-version'), null);
  assert.equal(parseVersion('6.0'), null);
  assert.equal(formatVersion(parseVersion('v5.4.9')), '5.4.9');
  assert.equal(bumpPatch('6.0.0'), '6.0.1');
  assert.equal(bumpPatch('v5.4.9'), '5.4.10');
  assert.equal(bumpPatch('6.0.0-beta.1'), '6.0.1');
  assert.ok(compareVersion('6.0.1', '6.0.0') > 0);
  assert.ok(compareVersion('6.0.0', '6.0.1') < 0);
  assert.equal(compareVersion('6.0.0', 'v6.0.0'), 0);
  assert.ok(compareVersion('6.0.0', '6.0.0-beta.1') > 0);
});

test('parseConventionalSubject handles scope, breaking marker, and rejects free-form', () => {
  assert.deepEqual(parseConventionalSubject('feat(api): add thing'), {
    type: 'feat', scope: 'api', breaking: false, description: 'add thing',
  });
  assert.deepEqual(parseConventionalSubject('fix!: repair it'), {
    type: 'fix', scope: null, breaking: true, description: 'repair it',
  });
  assert.equal(parseConventionalSubject('Merge pull request #2'), null);
  assert.equal(parseConventionalSubject('just some words'), null);
});

test('parseGitLogOutput drops merges and chore(release), keeps conventional commits', () => {
  const rec = (sha, parents, subject, body = '') => `${sha}\x1f${parents}\x1f${subject}\x1f${body}\x1e`;
  const raw =
    rec('a'.repeat(40), 'p1 p2', 'Merge branch x') +
    rec('b'.repeat(40), 'p1', 'chore(release): 6.0.1') +
    rec('c'.repeat(40), 'p1', 'feat(api): add thing') +
    rec('d'.repeat(40), 'p1', 'fix: repair thing', '\nSome body.\n\nRelease-As: 7.2.0\n') +
    rec('e'.repeat(40), 'p1', 'free form message');
  const commits = parseGitLogOutput(raw);
  assert.equal(commits.length, 2);
  assert.equal(commits[0].parsed.type, 'feat');
  assert.equal(commits[0].parsed.scope, 'api');
  assert.equal(commits[1].releaseAs, '7.2.0');
});

test('setJsonPathValue implements the $.version / $.plugins[i].version subset', () => {
  const doc = { version: '1.0.0', plugins: [{ version: '1.0.0' }, { version: '1.0.0' }] };
  setJsonPathValue(doc, '$.version', '2.0.0');
  setJsonPathValue(doc, '$.plugins[1].version', '2.0.0');
  assert.equal(doc.version, '2.0.0');
  assert.equal(doc.plugins[0].version, '1.0.0');
  assert.equal(doc.plugins[1].version, '2.0.0');
  assert.throws(() => setJsonPathValue(doc, '$.missing.version', '2.0.0'), /does not exist/);
  assert.throws(() => setJsonPathValue(doc, 'plugins[1].version', '2.0.0'), /must start with \$/);
  assert.throws(() => setJsonPathValue(doc, '$..version', '2.0.0'), /Unsupported jsonpath/);
});

test('commitBaseFromApiUrl and sanitize never leak a token', () => {
  assert.equal(
    commitBaseFromApiUrl('https://git.awsbdb.rcentry.pro/api/v1', 'tim/aos'),
    'https://git.awsbdb.rcentry.pro/tim/aos/commit',
  );
  const dirty = 'push https://oauth2:s3cr3t@example.invalid/x.git failed with s3cr3t';
  const clean = sanitize(dirty, 's3cr3t');
  assert.ok(!clean.includes('s3cr3t'), clean);
});

test('fixture repo: grouping, changelog links, and patch bump since v6.0.0', (t) => {
  const dir = makeFixtureRepo(t);
  assert.deepEqual(getLatestTagVersion(dir), { tag: 'v6.0.0', version: '6.0.0' });
  commit(dir, 'feat(api): add the thing');
  commit(dir, 'fix: repair the thing');
  commit(dir, 'perf(core): speed the thing up');
  commit(dir, 'docs: describe the thing');
  // A feature branch merged with --no-ff contributes a real merge commit.
  git(dir, ['checkout', '-b', 'feature-x']);
  commit(dir, 'feat(side): side thing');
  git(dir, ['checkout', 'main']);
  commit(dir, 'fix: mainline fix');
  git(dir, ['merge', '--no-ff', '-m', 'Merge branch feature-x', 'feature-x']);
  commit(dir, 'chore(release): 6.0.1');

  const commits = parseGitLog(dir, 'v6.0.0..HEAD');
  assert.ok(commits.length >= 5, `expected parsed commits, got ${commits.length}`);
  assert.ok(!commits.some((c) => /^Merge\b/.test(c.subject)), 'merge commit must be ignored');
  assert.ok(!commits.some((c) => c.subject === 'chore(release): 6.0.1'), 'chore(release) must be ignored');

  const groups = groupCommits(commits);
  assert.ok(groups.features.some((c) => c.parsed.description === 'add the thing'));
  assert.ok(groups.features.some((c) => c.parsed.description === 'side thing'));
  assert.ok(groups.bugFixes.some((c) => c.parsed.description === 'repair the thing'));
  assert.ok(groups.other.some((c) => c.parsed.type === 'perf'));
  assert.ok(groups.other.some((c) => c.parsed.type === 'docs'));

  assert.ok(hasReleasableCommits(commits));
  assert.equal(
    computeNextVersion({ commits, latestTagVersion: '6.0.0', manifestVersion: '6.0.0', versioning: 'always-bump-patch' }),
    '6.0.1',
    'feat/fix/perf under always-bump-patch still only bump the patch',
  );

  const section = buildChangelogSection({ version: '6.0.1', date: '2026-12-16', commits, commitBaseUrl: COMMIT_BASE });
  assert.ok(section.startsWith('## [6.0.1] - 2026-12-16\n'));
  assert.ok(section.includes('### Features'));
  assert.ok(section.includes('### Bug Fixes'));
  assert.ok(section.includes('### Other'));
  const feat = commits.find((c) => c.parsed.description === 'add the thing');
  assert.ok(section.includes(`**api:** add the thing ([${feat.sha.slice(0, 7)}](${COMMIT_BASE}/${feat.sha}))`));

  const merged = insertChangelogSection('# Changelog\n## [6.0.0] - 2026-01-01\n', section);
  assert.ok(merged.startsWith('# Changelog\n\n## [6.0.1] - 2026-12-16\n'));
  assert.ok(merged.includes('## [6.0.0] - 2026-01-01'));
});

test('Release-As footer overrides the computed patch bump', (t) => {
  const dir = makeFixtureRepo(t);
  commit(dir, 'feat: shiny new thing\n\nRelease-As: 7.2.0');
  const commits = parseGitLog(dir, 'v6.0.0..HEAD');
  assert.equal(commits[0].releaseAs, '7.2.0');
  assert.equal(
    computeNextVersion({ commits, latestTagVersion: '6.0.0', manifestVersion: '6.0.0', versioning: 'always-bump-patch' }),
    '7.2.0',
  );
});

test('no-op: chore-only / docs-only range has no releasable commits', (t) => {
  const dir = makeFixtureRepo(t);
  commit(dir, 'chore(ci): tweak the pipeline');
  commit(dir, 'docs: polish wording');
  commit(dir, 'chore(release): 6.0.1');
  const commits = parseGitLog(dir, 'v6.0.0..HEAD');
  assert.ok(!hasReleasableCommits(commits));
  assert.equal(
    computeNextVersion({ commits, latestTagVersion: '6.0.0', manifestVersion: '6.0.0', versioning: 'always-bump-patch' }),
    null,
  );
});

test('manifest ahead of the tag keeps the next version monotonic', () => {
  const commits = parseGitLogOutput(
    `${'a'.repeat(40)}\x1f\x1ffeat: x\x1f\x1e`,
  );
  // Tag still at 6.0.0 but the manifest already moved to 6.0.1 (release PR
  // merged, tag not yet created): the next computed version must not reuse
  // 6.0.1, it bumps patch from the larger base.
  assert.equal(
    computeNextVersion({ commits, latestTagVersion: '6.0.0', manifestVersion: '6.0.1', versioning: 'always-bump-patch' }),
    '6.0.2',
  );
  assert.throws(
    () => computeNextVersion({ commits, latestTagVersion: '6.0.0', manifestVersion: '6.0.0', versioning: 'semver-elsewhere' }),
    /Unsupported versioning strategy/,
  );
});

test('workflow uses the REST script in both modes and never the GraphQL CLI', () => {
  const workflow = fs.readFileSync(path.join(repoRoot, '.forgejo/workflows/release-please.yml'), 'utf8');
  assert.ok(!/^\s*uses:/m.test(workflow), 'workflow must not use any uses: steps');
  assert.ok(workflow.includes('node scripts/release-please-rest.mjs --mode pr'));
  assert.ok(workflow.includes('node scripts/release-please-rest.mjs --mode tag'));
  assert.ok(!workflow.includes('release-please github-release'));
  assert.ok(!workflow.includes('release-please release-pr'));
  assert.ok(workflow.includes('image: node:24-bookworm'));
  assert.ok(workflow.includes('oauth2:${{ github.token }}@'));
  assert.ok(
    workflow.includes('FORGEJO_TOKEN: ${{ secrets.AOS_FORGEJO_TOKEN }}'),
    'PR step must pass the AOS_FORGEJO_TOKEN repo secret as FORGEJO_TOKEN (Forgejo reserves the FORGEJO_ secret prefix; github.token cannot create PRs on this Forgejo)',
  );
});
