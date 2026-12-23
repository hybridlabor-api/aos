#!/usr/bin/env node
// REST-only mini release-please for Forgejo.
//
// Why this exists: the npm release-please CLI (17.3.0) lists releases over
// GraphQL (POST <api>/graphql). On this Forgejo instance that endpoint
// returns 405 (GET is 404), and the --latest-tag-* overrides are ignored in
// manifest mode, so the CLI cannot create releases here. This script uses
// plain git plus the Forgejo REST API (no GraphQL) and node:* only.
//
// Modes:
//   --mode pr   Compute the next version from conventional commits since the
//               newest v* tag, bump package.json / the manifest / every
//               config extra-file / CHANGELOG.md, commit that on the fixed
//               branch `release-please--branches--main`, push it, and open
//               (or reuse) the release PR against main. No releasable
//               commits -> log and exit 0.
//   --mode tag  If the manifest version is newer than the newest v* tag,
//               tag HEAD as v<manifest> and push the tag. The common case
//               (manifest == newest tag) is a no-op exit 0.
//
// Versioning semantics (verified from release-please-config.json, packages
// "." ): "versioning": "always-bump-patch". Every release bumps the patch
// component by one, regardless of feat/fix/breaking commits. The base is the
// larger of the newest v* tag version and the manifest version (both are the
// released version in the steady state; taking the max keeps the computed
// version monotonic if a release PR merged but its tag was never created).
// A `Release-As: X.Y.Z` footer on any parsed commit overrides the computed
// version with exactly X.Y.Z.
//
// Env:
//   FORGEJO_TOKEN or GITHUB_TOKEN  token for REST calls and git push.
//                                  FORGEJO_TOKEN (sourced by the workflow
//                                  from the AOS_FORGEJO_TOKEN repo secret —
//                                  Forgejo reserves the FORGEJO_ secret
//                                  prefix) is preferred when both are set:
//                                  the per-run github.token can clone/push
//                                  on this Forgejo but cannot create PRs
//                                  (POST pulls -> 404). The workflow also
//                                  passes GITHUB_TOKEN for clone/push.
//   FORGEJO_API_URL                 default https://git.awsbdb.rcentry.pro/api/v1
//   GITHUB_REPOSITORY               owner/repo (the workflow sets this);
//                                   falls back to tim/aos
//   RELEASE_DATE                    YYYY-MM-DD override for the changelog date

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RELEASE_BRANCH = 'release-please--branches--main';
export const DEFAULT_API_URL = 'https://git.awsbdb.rcentry.pro/api/v1';
export const DEFAULT_REPO = 'tim/aos';
export const SCRIPT_NAME = 'scripts/release-please-rest.mjs';

// Types that make a range releasable on their own. Everything else
// conventional (docs, chore, ci, test, refactor, ...) is parsed and grouped
// under "Other" in the changelog, but does not trigger a release by itself;
// a chore-only / docs-only range is therefore a no-op.
export const RELEASABLE_TYPES = new Set(['feat', 'fix', 'perf', 'revert']);

const USAGE = `Usage: node ${SCRIPT_NAME} [--mode pr|tag]

Modes:
  pr    (default) open/update the release PR from commits since the newest v* tag
  tag   tag HEAD as v<manifest version> when that is newer than the newest v* tag

Env: FORGEJO_TOKEN or GITHUB_TOKEN; FORGEJO_API_URL (default ${DEFAULT_API_URL});
     GITHUB_REPOSITORY (default ${DEFAULT_REPO}); RELEASE_DATE (YYYY-MM-DD).
`;

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

// Replace every occurrence of the token (and any oauth2 URL password) in a
// string so error output never leaks secrets.
export function sanitize(text, token) {
  let out = String(text ?? '');
  if (token) out = out.split(token).join('***');
  return out.replace(/oauth2:[^@\s/]+@/g, 'oauth2:***@');
}

export function parseArgs(argv) {
  const args = { mode: 'pr', help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    let key = arg;
    let value;
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        key = arg.slice(0, eq);
        value = arg.slice(eq + 1);
      }
    }
    if (key === '--mode') {
      const mode = (value ?? argv[++i] ?? '').trim();
      if (mode !== 'pr' && mode !== 'tag') {
        throw new Error(`Invalid --mode ${JSON.stringify(mode)} (expected "pr" or "tag")`);
      }
      args.mode = mode;
    } else if (key === '--help' || key === '-h') {
      args.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

function runGit(cwd, args, { token } = {}) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
  } catch (err) {
    const details = sanitize(err.stderr?.toString() || err.message || String(err), token);
    throw new Error(`git ${args[0]} failed: ${details.trim()}`);
  }
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

export function parseVersion(input) {
  if (typeof input !== 'string') return null;
  const m = input.trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.') : [],
  };
}

export function formatVersion(v) {
  const base = `${v.major}.${v.minor}.${v.patch}`;
  return v.prerelease && v.prerelease.length ? `${base}-${v.prerelease.join('.')}` : base;
}

// -1 / 0 / 1. A stable release outranks any prerelease of the same X.Y.Z;
// numeric prerelease identifiers compare numerically.
export function compareVersion(a, b) {
  const va = typeof a === 'string' ? parseVersion(a) : a;
  const vb = typeof b === 'string' ? parseVersion(b) : b;
  if (!va || !vb) throw new Error(`Cannot compare versions: ${a} vs ${b}`);
  for (const key of ['major', 'minor', 'patch']) {
    if (va[key] !== vb[key]) return va[key] < vb[key] ? -1 : 1;
  }
  const pa = va.prerelease ?? [];
  const pb = vb.prerelease ?? [];
  if (pa.length === 0 && pb.length === 0) return 0;
  if (pa.length === 0) return 1;
  if (pb.length === 0) return -1;
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    const na = /^\d+$/.test(pa[i]) ? Number(pa[i]) : null;
    const nb = /^\d+$/.test(pb[i]) ? Number(pb[i]) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return na < nb ? -1 : 1;
    } else if (pa[i] !== pb[i]) {
      return pa[i] < pb[i] ? -1 : 1;
    }
  }
  return 0;
}

export function bumpPatch(version) {
  const v = typeof version === 'string' ? parseVersion(version) : version;
  if (!v) throw new Error(`Invalid version for patch bump: ${version}`);
  return formatVersion({ major: v.major, minor: v.minor, patch: v.patch + 1, prerelease: [] });
}

// ---------------------------------------------------------------------------
// Conventional-commit parsing
// ---------------------------------------------------------------------------

// type(optional-scope)(!): description
const SUBJECT_RE = /^([A-Za-z]+)(?:\(([^)]*)\))?(!)?:\s+(.+)$/;

export function parseConventionalSubject(subject) {
  const m = String(subject).match(SUBJECT_RE);
  if (!m) return null;
  return {
    type: m[1].toLowerCase(),
    scope: m[2] ? m[2].trim() : null,
    breaking: m[3] === '!',
    description: m[4].trim(),
  };
}

export function extractReleaseAs(body) {
  const m = String(body ?? '').match(/^Release-As:\s*(v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s*$/m);
  return m ? m[1].replace(/^v/, '') : null;
}

export function isMergeCommit(commit) {
  const parents = Array.isArray(commit?.parents)
    ? commit.parents
    : String(commit?.parents ?? '').trim().split(/\s+/).filter(Boolean);
  return parents.length > 1 || /^Merge\b/.test(String(commit?.subject ?? ''));
}

export function isIgnoredCommit(commit) {
  if (isMergeCommit(commit)) return true;
  const parsed = commit.parsed ?? parseConventionalSubject(commit.subject);
  // The previous release commit itself never counts towards the next release.
  return !!parsed && parsed.type === 'chore' && parsed.scope === 'release';
}

// Parse `git log` output in the format produced by parseGitLog:
// %H US %P US %s US %b RS  (fields separated by \x1f, records by \x1e).
export function parseGitLogOutput(raw) {
  const commits = [];
  for (const record of String(raw).split('\x1e')) {
    if (!record.trim()) continue;
    const [sha, parents, subject, ...bodyParts] = record.replace(/^\n/, '').split('\x1f');
    const body = bodyParts.join('\x1f');
    const commit = {
      sha: (sha ?? '').trim(),
      parents: (parents ?? '').trim().split(/\s+/).filter(Boolean),
      subject: (subject ?? '').trim(),
      body,
      parsed: null,
      releaseAs: extractReleaseAs(body),
    };
    if (!commit.sha || !commit.subject) continue;
    commit.parsed = parseConventionalSubject(commit.subject);
    if (isIgnoredCommit(commit)) continue;
    // Non-conventional subjects (free-form messages) are not changelog fodder.
    if (!commit.parsed) continue;
    commits.push(commit);
  }
  return commits;
}

export function parseGitLog(cwd, range) {
  const raw = runGit(cwd, [
    'log',
    '--format=%H%x1f%P%x1f%s%x1f%b%x1e',
    ...(range ? [range] : []),
  ]);
  return parseGitLogOutput(raw);
}

export function hasReleasableCommits(commits) {
  return commits.some(
    (c) => RELEASABLE_TYPES.has(c.parsed?.type) || !!c.releaseAs,
  );
}

export function groupCommits(commits) {
  const groups = { features: [], bugFixes: [], other: [] };
  for (const commit of commits) {
    if (commit.parsed?.type === 'feat') groups.features.push(commit);
    else if (commit.parsed?.type === 'fix') groups.bugFixes.push(commit);
    else groups.other.push(commit);
  }
  return groups;
}

// Next version per config semantics (see header). Returns null when the
// range holds nothing releasable and no Release-As footer.
export function computeNextVersion({ commits, latestTagVersion, manifestVersion, versioning = 'always-bump-patch' }) {
  const parsed = (commits ?? [])
    .map((c) => ({
      ...c,
      parsed: c.parsed ?? parseConventionalSubject(c.subject),
      releaseAs: c.releaseAs ?? extractReleaseAs(c.body),
    }))
    .filter((c) => c.parsed && !isIgnoredCommit(c));

  const releaseAs = parsed.find((c) => c.releaseAs)?.releaseAs;
  if (releaseAs && parseVersion(releaseAs)) return formatVersion(parseVersion(releaseAs));
  if (!hasReleasableCommits(parsed)) return null;

  const strategy = String(versioning ?? '').trim();
  if (strategy !== 'always-bump-patch') {
    throw new Error(
      `Unsupported versioning strategy ${JSON.stringify(strategy)} in release-please-config.json; ` +
      'this script implements "always-bump-patch" only and refuses to guess.',
    );
  }
  const candidates = [latestTagVersion, manifestVersion]
    .filter(Boolean)
    .map((v) => { const p = parseVersion(v); return p ? formatVersion(p) : null; })
    .filter(Boolean);
  if (candidates.length === 0) {
    throw new Error('No version base: neither a v* tag nor a manifest version is available.');
  }
  const base = candidates.reduce((a, b) => (compareVersion(a, b) >= 0 ? a : b));
  return bumpPatch(base);
}

// ---------------------------------------------------------------------------
// Changelog / PR body rendering
// ---------------------------------------------------------------------------

export function commitUrl(commitBaseUrl, sha) {
  return `${String(commitBaseUrl).replace(/\/+$/, '')}/${sha}`;
}

export function formatCommitLine(commit, commitBaseUrl) {
  const { scope, description } = commit.parsed;
  const text = scope ? `**${scope}:** ${description}` : description;
  const short = commit.sha.slice(0, 7);
  return `* ${text} ([${short}](${commitUrl(commitBaseUrl, commit.sha)}))`;
}

function groupSections(groups, commitBaseUrl) {
  const defs = [
    ['### Features', groups.features],
    ['### Bug Fixes', groups.bugFixes],
    ['### Other', groups.other],
  ];
  const parts = [];
  for (const [heading, list] of defs) {
    if (!list || list.length === 0) continue;
    parts.push(`${heading}\n\n${list.map((c) => formatCommitLine(c, commitBaseUrl)).join('\n')}`);
  }
  return parts.join('\n\n');
}

export function buildChangelogSection({ version, date, commits, commitBaseUrl }) {
  const groups = groupCommits(commits);
  const body = groupSections(groups, commitBaseUrl);
  return `## [${version}] - ${date}${body ? `\n\n${body}` : ''}\n`;
}

export function insertChangelogSection(existing, section) {
  const content = String(existing ?? '');
  const trimmedSection = String(section).replace(/\n+$/, '\n');
  const lines = content.split('\n');
  if (lines[0]?.trim() === '# Changelog') {
    const rest = lines.slice(1).join('\n').replace(/^\n+/, '');
    return `# Changelog\n\n${trimmedSection}${rest ? `\n${rest}` : ''}`;
  }
  return content ? `${trimmedSection}\n${content}` : trimmedSection;
}

export function buildPrBody({ version, commits, commitBaseUrl }) {
  const body = groupSections(groupCommits(commits), commitBaseUrl);
  return [
    `Release ${version}, computed from conventional commits since the newest v* tag.`,
    '',
    body,
    '',
    `Created by ${SCRIPT_NAME}.`,
    '',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// JSONPath subset used by release-please-config.json extra-files:
// $.version and $.plugins[<index>].version style paths only.
// ---------------------------------------------------------------------------

export function setJsonPathValue(root, jsonpath, value) {
  const m = String(jsonpath).match(/^\$(.*)$/);
  if (!m) throw new Error(`Unsupported jsonpath (must start with $): ${jsonpath}`);
  const tokens = [];
  const tokenRe = /\.([A-Za-z_$][\w$-]*)|\[(\d+)\]/g;
  let consumed = 0;
  let tm;
  const tail = m[1];
  while ((tm = tokenRe.exec(tail)) !== null) {
    if (tm.index !== consumed) throw new Error(`Unsupported jsonpath: ${jsonpath}`);
    consumed = tokenRe.lastIndex;
    tokens.push(tm[1] !== undefined ? tm[1] : Number(tm[2]));
  }
  if (consumed !== tail.length || tokens.length === 0) {
    throw new Error(`Unsupported jsonpath: ${jsonpath}`);
  }
  let node = root;
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const token = tokens[i];
    if (node === null || typeof node !== 'object' || !(token in node)) {
      throw new Error(`jsonpath ${jsonpath} does not exist in target document`);
    }
    node = node[token];
  }
  const last = tokens[tokens.length - 1];
  if (node === null || typeof node !== 'object' || !(last in node)) {
    throw new Error(`jsonpath ${jsonpath} does not exist in target document`);
  }
  node[last] = value;
  return root;
}

// ---------------------------------------------------------------------------
// Repo / config helpers
// ---------------------------------------------------------------------------

export function getLatestTagVersion(cwd) {
  const out = runGit(cwd, ['tag', '--list', 'v*', '--sort=-v:refname']);
  const tags = out.split('\n').map((t) => t.trim()).filter(Boolean);
  // Prefer the newest stable X.Y.Z tag; fall back to any semver tag.
  for (const tag of tags) {
    const v = parseVersion(tag);
    if (v && v.prerelease.length === 0) return { tag, version: formatVersion(v) };
  }
  for (const tag of tags) {
    const v = parseVersion(tag);
    if (v) return { tag, version: formatVersion(v) };
  }
  return { tag: null, version: null };
}

export function readJsonFile(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function writeJsonFile(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function describeConfig(config) {
  const pkg = config?.packages?.['.'];
  if (!pkg) throw new Error('release-please-config.json has no packages["."] entry');
  return pkg;
}

// Resolve the "<origin>/<owner>/<repo>" base used for commit links from the
// API URL: https://git.awsbdb.rcentry.pro/api/v1 -> https://git.awsbdb.rcentry.pro
// plus the repo slug. Pure string work so tests can pin it down.
export function commitBaseFromApiUrl(apiUrl, repoSlug) {
  const origin = String(apiUrl).replace(/\/api\/v\d+\/?$/, '').replace(/\/+$/, '');
  return `${origin}/${repoSlug}/commit`;
}

function oauthPushUrl(remoteUrl, token) {
  if (!/^https:\/\//.test(remoteUrl)) {
    throw new Error(`Refusing to build an oauth2 push URL from a non-HTTPS remote: ${sanitize(remoteUrl, token)}`);
  }
  // Strip any userinfo already present (the workflow clones with an
  // oauth2:-credentialed URL), else the result has a doubled userinfo.
  const clean = remoteUrl.replace(/^https:\/\/[^/]*@/, 'https://');
  return clean.replace(/^https:\/\//, `https://oauth2:${token}@`);
}

function resolveToken(env) {
  return env.FORGEJO_TOKEN || env.GITHUB_TOKEN || null;
}

// ---------------------------------------------------------------------------
// Forgejo REST (no GraphQL anywhere)
// ---------------------------------------------------------------------------

async function forgejoApi({ apiUrl, token, method, pathname, body }) {
  const url = `${String(apiUrl).replace(/\/+$/, '')}${pathname}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new Error(`${method} ${pathname} request failed: ${sanitize(err.message, token)}`);
  }
  const text = await res.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* keep raw text for the error excerpt */ }
  if (!res.ok) {
    const excerpt = sanitize(parsed?.message || text || res.statusText, token).slice(0, 500);
    const err = new Error(`${method} ${pathname} failed with HTTP ${res.status}: ${excerpt}`);
    err.status = res.status;
    throw err;
  }
  return parsed;
}

async function findOpenPrForHead({ apiUrl, token, repoSlug, branch }) {
  // Idempotent re-runs: ask Forgejo for open PRs whose head is this branch
  // (head=<owner>:<branch>) and reuse one instead of POSTing a duplicate.
  // The local head.ref check keeps this correct even if a server ignores
  // the head filter.
  const owner = String(repoSlug).split('/')[0];
  const head = owner ? `${encodeURIComponent(owner)}:${encodeURIComponent(branch)}` : encodeURIComponent(branch);
  for (let page = 1; page <= 20; page += 1) {
    const prs = await forgejoApi({
      apiUrl,
      token,
      method: 'GET',
      pathname: `/repos/${repoSlug}/pulls?state=open&head=${head}&limit=50&page=${page}`,
    });
    if (!Array.isArray(prs) || prs.length === 0) return null;
    const hit = prs.find((pr) => pr?.head?.ref === branch);
    if (hit) return hit;
    if (prs.length < 50) return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Modes
// ---------------------------------------------------------------------------

function today(env) {
  if (env.RELEASE_DATE && /^\d{4}-\d{2}-\d{2}$/.test(env.RELEASE_DATE)) return env.RELEASE_DATE;
  return new Date().toISOString().slice(0, 10);
}

function applyVersionBumps({ cwd, version, pkgConfig, commitBaseUrl, date, commits }) {
  const changed = [];

  const packagePath = path.join(cwd, 'package.json');
  const pkgJson = readJsonFile(packagePath);
  pkgJson.version = version;
  writeJsonFile(packagePath, pkgJson);
  changed.push('package.json');

  const manifestPath = path.join(cwd, '.release-please-manifest.json');
  const manifest = readJsonFile(manifestPath);
  manifest['.'] = version;
  writeJsonFile(manifestPath, manifest);
  changed.push('.release-please-manifest.json');

  const extraFiles = pkgConfig['extra-files'] ?? [];
  const byPath = new Map();
  for (const entry of extraFiles) {
    if (entry.type && entry.type !== 'json') {
      throw new Error(`Unsupported extra-files type ${JSON.stringify(entry.type)} for ${entry.path}; only "json" is implemented`);
    }
    if (!byPath.has(entry.path)) byPath.set(entry.path, []);
    byPath.get(entry.path).push(entry.jsonpath);
  }
  for (const [relPath, jsonpaths] of byPath) {
    const file = path.join(cwd, relPath);
    const doc = readJsonFile(file);
    for (const jsonpath of jsonpaths) setJsonPathValue(doc, jsonpath, version);
    writeJsonFile(file, doc);
    changed.push(relPath);
  }

  const changelogPath = path.join(cwd, 'CHANGELOG.md');
  const existing = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf8') : '# Changelog\n';
  const section = buildChangelogSection({ version, date, commits, commitBaseUrl });
  fs.writeFileSync(changelogPath, insertChangelogSection(existing, section));
  changed.push('CHANGELOG.md');

  return changed;
}

async function runPrMode(ctx) {
  const { cwd, token, apiUrl, repoSlug } = ctx;
  const config = readJsonFile(path.join(cwd, 'release-please-config.json'));
  const pkgConfig = describeConfig(config);
  const versioning = pkgConfig.versioning ?? 'always-bump-patch';

  const manifestPath = path.join(cwd, '.release-please-manifest.json');
  const manifestParsed = fs.existsSync(manifestPath)
    ? parseVersion(readJsonFile(manifestPath)['.'])
    : null;
  const manifestVersion = manifestParsed ? formatVersion(manifestParsed) : null;

  const { tag, version: tagVersion } = getLatestTagVersion(cwd);
  const range = tag ? `${tag}..HEAD` : 'HEAD';
  const commits = parseGitLog(cwd, range);
  const nextVersion = computeNextVersion({
    commits,
    latestTagVersion: tagVersion,
    manifestVersion,
    versioning,
  });

  if (!nextVersion) {
    console.log(`No releasable commits since ${tag ?? '(no tag)'}; nothing to release.`);
    return 0;
  }

  const changelogPath = path.join(cwd, 'CHANGELOG.md');
  if (fs.existsSync(changelogPath)) {
    const existing = fs.readFileSync(changelogPath, 'utf8');
    if (new RegExp(`^## \\[${nextVersion.replace(/\./g, '\\.')}\\]`, 'm').test(existing)) {
      console.log(`CHANGELOG.md already has a [${nextVersion}] section and version ${nextVersion} is computed again; treating as already released.`);
      return 0;
    }
  }

  if (!token) {
    throw new Error('FORGEJO_TOKEN or GITHUB_TOKEN is required to push the release branch and open the release PR.');
  }

  const commitBaseUrl = commitBaseFromApiUrl(apiUrl, repoSlug);
  const date = today(ctx.env);

  // Fixed release branch, reset from current HEAD on every run. The push
  // below uses --force-with-lease against the fetched remote state, so an
  // existing open PR for this branch is updated in place.
  runGit(cwd, ['checkout', '-B', RELEASE_BRANCH, 'HEAD'], { token });

  const changed = applyVersionBumps({ cwd, version: nextVersion, pkgConfig, commitBaseUrl, date, commits });
  runGit(cwd, ['add', '--', ...changed], { token });
  const status = runGit(cwd, ['status', '--porcelain'], { token });
  if (!status.trim()) {
    console.log(`Version ${nextVersion} bump produced no changes; nothing to release.`);
    return 0;
  }
  runGit(cwd, [
    '-c', 'user.name=release-please-rest[bot]',
    '-c', 'user.email=release-please-rest@awsbdb.rcentry.pro',
    'commit', '-m', `chore(release): ${nextVersion}`,
  ], { token });

  const remoteUrl = runGit(cwd, ['remote', 'get-url', 'origin'], { token }).trim();
  const pushUrl = oauthPushUrl(remoteUrl, token);

  let lease = null;
  try {
    runGit(cwd, ['fetch', pushUrl, RELEASE_BRANCH], { token });
    lease = runGit(cwd, ['rev-parse', 'FETCH_HEAD'], { token }).trim() || null;
  } catch {
    lease = null; // branch does not exist remotely yet -> plain push
  }
  const pushArgs = ['push', pushUrl, ...(lease ? [`--force-with-lease=refs/heads/${RELEASE_BRANCH}:${lease}`] : []), `HEAD:refs/heads/${RELEASE_BRANCH}`];
  runGit(cwd, pushArgs, { token });
  console.log(`Pushed ${RELEASE_BRANCH} for release ${nextVersion}.`);

  const existingPr = await findOpenPrForHead({ apiUrl, token, repoSlug, branch: RELEASE_BRANCH });
  if (existingPr) {
    console.log(`Release PR #${existingPr.number} already exists for ${RELEASE_BRANCH}: ${existingPr.html_url ?? existingPr.url ?? ''}`.trim());
    console.log(`Leaving it in place; the branch push updates it.`);
    return 0;
  }

  const body = buildPrBody({ version: nextVersion, commits, commitBaseUrl });
  let created;
  try {
    created = await forgejoApi({
      apiUrl,
      token,
      method: 'POST',
      pathname: `/repos/${repoSlug}/pulls`,
      body: { title: `chore(release): ${nextVersion}`, head: RELEASE_BRANCH, base: 'main', body },
    });
  } catch (err) {
    // A concurrent/previous run may have created it between the GET and POST.
    const raced = await findOpenPrForHead({ apiUrl, token, repoSlug, branch: RELEASE_BRANCH }).catch(() => null);
    if (raced) {
      console.log(`Release PR #${raced.number} already exists for ${RELEASE_BRANCH}: ${raced.html_url ?? raced.url ?? ''}`.trim());
      return 0;
    }
    throw err;
  }
  console.log(`Created release PR #${created?.number}: ${created?.html_url ?? created?.url ?? ''}`.trim());
  return 0;
}

async function runTagMode(ctx) {
  const { cwd, token } = ctx;
  const manifestPath = path.join(cwd, '.release-please-manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('.release-please-manifest.json not found');
  const manifestRaw = readJsonFile(manifestPath)['.'];
  const manifestParsed = parseVersion(manifestRaw);
  if (!manifestParsed) throw new Error(`Invalid manifest version: ${JSON.stringify(manifestRaw)}`);
  const manifestVersion = formatVersion(manifestParsed);

  const { tag, version: tagVersion } = getLatestTagVersion(cwd);
  if (tagVersion && compareVersion(manifestVersion, tagVersion) <= 0) {
    console.log(`Manifest version ${manifestVersion} is not newer than newest tag ${tag} (${tagVersion}); nothing to tag.`);
    return 0;
  }

  if (!token) {
    throw new Error('FORGEJO_TOKEN or GITHUB_TOKEN is required to push the release tag.');
  }

  const tagName = `v${manifestVersion}`;
  const existing = runGit(cwd, ['tag', '--list', tagName], { token }).trim();
  if (!existing) runGit(cwd, ['tag', tagName, 'HEAD'], { token });

  const remoteUrl = runGit(cwd, ['remote', 'get-url', 'origin'], { token }).trim();
  const pushUrl = oauthPushUrl(remoteUrl, token);
  runGit(cwd, ['push', pushUrl, `refs/tags/${tagName}`], { token });
  console.log(`Created and pushed tag ${tagName} at HEAD.`);
  return 0;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  const cwd = env.RELEASE_PLEASE_REST_CWD || process.cwd();
  const apiUrl = (env.FORGEJO_API_URL || DEFAULT_API_URL).replace(/\/+$/, '');
  const repoSlug = env.FORGEJO_REPO || env.GITHUB_REPOSITORY || DEFAULT_REPO;
  const token = resolveToken(env);
  const ctx = { cwd, token, apiUrl, repoSlug, env };
  return args.mode === 'tag' ? runTagMode(ctx) : runPrMode(ctx);
}

const isMain = (() => {
  try {
    return !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

if (isMain) {
  main().then(
    (code) => process.exit(code ?? 0),
    (err) => {
      const message = sanitize(
        sanitize(err?.message ?? String(err), process.env.FORGEJO_TOKEN),
        process.env.GITHUB_TOKEN,
      );
      console.error(`release-please-rest failed: ${message}`);
      process.exit(1);
    },
  );
}
