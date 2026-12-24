import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findProjectRoot, resolveProjectIdentifiers } from '../.claude/hooks/memb-inject.mjs';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'memb-project-ids-'));
after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

function git(args, cwd) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: 'ignore' });
  assert.equal(result.status, 0, result.error?.message || `git ${args.join(' ')} failed`);
}

function initRepo(name, packageName) {
  const root = path.join(tmpRoot, name);
  fs.mkdirSync(root, { recursive: true });
  git(['init'], root);
  git(['config', 'user.name', 'Test User'], root);
  git(['config', 'user.email', 'test@example.invalid'], root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: packageName }));
  git(['add', 'package.json'], root);
  git(['commit', '-m', 'Initial commit'], root);
  return root;
}

test('worktree identifiers include the main checkout basename', () => {
  const mainRoot = initRepo('main-checkout', '@scope/monorepo');
  const worktree = path.join(tmpRoot, 'feature-worktree');
  git(['worktree', 'add', worktree, '-b', 'feature'], mainRoot);

  assert.equal(findProjectRoot(worktree, path.join(tmpRoot, 'home')), worktree);
  const ids = resolveProjectIdentifiers(worktree, path.join(tmpRoot, 'home'));
  assert.ok(ids.includes('main-checkout'));
  assert.ok(ids.includes('@scope/monorepo'));
  assert.ok(ids.includes('monorepo'));
  assert.equal(ids.basenameOnly, false);
});

test('monorepo identifiers include the repository name as well as package names', () => {
  const root = initRepo('repo-name', '@scope/monorepo');
  const ids = resolveProjectIdentifiers(root, path.join(tmpRoot, 'home'));

  assert.ok(ids.includes('repo-name'));
  assert.ok(ids.includes('@scope/monorepo'));
  assert.ok(ids.includes('monorepo'));
  assert.equal(ids.basenameOnly, false);
});

test('generic repository names are excluded from project identifiers', () => {
  const genericRoot = path.join(tmpRoot, 'code');
  fs.mkdirSync(genericRoot, { recursive: true });
  git(['init'], genericRoot);
  git(['config', 'user.name', 'Test User'], genericRoot);
  git(['config', 'user.email', 'test@example.invalid'], genericRoot);
  fs.writeFileSync(path.join(genericRoot, 'README.md'), 'test');
  git(['add', 'README.md'], genericRoot);
  git(['commit', '-m', 'Initial commit'], genericRoot);

  const ids = resolveProjectIdentifiers(genericRoot, path.join(tmpRoot, 'home'));
  assert.deepEqual([...ids], []);
  assert.equal(ids.basenameOnly, false);
});

test('missing git fails closed and leaves basename fallback accurate', (t) => {
  const projectRoot = path.join(tmpRoot, 'missing-git');
  fs.mkdirSync(path.join(projectRoot, '.git'), { recursive: true });
  const previousPath = process.env.PATH;
  t.after(() => { process.env.PATH = previousPath; });
  process.env.PATH = '';

  const ids = resolveProjectIdentifiers(projectRoot, path.join(tmpRoot, 'home'));
  assert.deepEqual([...ids], ['missing-git']);
  assert.equal(ids.basenameOnly, true);
});

test('timed-out git lookup fails closed', { skip: process.platform === 'win32' }, (t) => {
  const root = path.join(tmpRoot, 'slow-repo');
  const bin = path.join(tmpRoot, 'slow-bin');
  fs.mkdirSync(path.join(root, '.git'), { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const fakeGit = path.join(bin, 'git');
  fs.writeFileSync(fakeGit, '#!/bin/sh\nexec /bin/sleep 2\n', { mode: 0o755 });

  const previousPath = process.env.PATH;
  t.after(() => { process.env.PATH = previousPath; });
  process.env.PATH = bin;

  const started = Date.now();
  const ids = resolveProjectIdentifiers(root, path.join(tmpRoot, 'home'));
  assert.ok(Date.now() - started < 1500, 'git lookup must be bounded');
  assert.deepEqual([...ids], ['slow-repo']);
  assert.equal(ids.basenameOnly, true);
});
