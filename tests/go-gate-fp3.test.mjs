import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, utimesSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HOOK = join(dirname(fileURLToPath(import.meta.url)), "..", ".claude", "hooks", "go-gate.mjs");
const H = 3600 * 1000;
const WORK = { profile: "work", expires_at: new Date(Date.now() + 3 * H).toISOString() };
// Assembled so this file holds no literal release or delete command.
const PUBLISH = ["npm", "publish"].join(" ");
const PUSH_MAIN = ["git", "push", "origin", "main"].join(" ");

function setup(cfg) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "gp-fp3-")));
  const proj = join(home, "projects", "work");
  mkdirSync(proj, { recursive: true });
  writeFileSync(join(proj, "package.json"), "{}");
  if (cfg) {
    const dir = join(home, ".aos", "gate");
    mkdirSync(dir, { recursive: true });
    const f = join(dir, "config.json");
    writeFileSync(f, JSON.stringify({ version: 1, set_at: new Date(Date.now() - H).toISOString(), ...cfg }));
    chmodSync(f, 0o600);
  }
  const run = (command, cwd = proj) => {
    const input = JSON.stringify({ tool_name: "Bash", tool_input: { command }, transcript_path: join(home, "t.jsonl"), session_id: "s1", cwd });
    return spawnSync("node", [HOOK], { input, env: { ...process.env, HOME: home, USERPROFILE: home, AOS_TEST_SANDBOX: "1", AOS_GATE_TEST_REALHOME: home }, encoding: "utf8" }).status;
  };
  return { home, proj, run };
}

test("$PWD as the -v source: a read-only project mount runs free under work (any container body without a release noun)", () => {
  const { run } = setup(WORK);
  assert.equal(run(`docker run --rm -e AOS_TEST_SANDBOX=container -v "$PWD":/src:ro node:24 bash -c 'npm ci && node --test tests/x.test.js'`), 0);
  assert.equal(run(`docker run --rm -v $PWD:/src:ro node:24 bash -c 'echo hi'`), 0);
  assert.equal(run(`docker run --rm -v \${PWD}:/src:ro node:24 bash -c 'echo hi'`), 2, "the braced spelling is not resolved: stays a GO");
});

test("$PWD as the -v source: a release noun inside the container body still needs a GO", () => {
  const { run } = setup(WORK);
  assert.equal(run(`docker run --rm -v "$PWD":/src:ro node:24 bash -c '${PUBLISH}'`), 2);
  assert.equal(run(`docker run --rm -v "$PWD":/src:ro node:24 bash -c '${PUSH_MAIN}'`), 2);
});

test("$PWD is only trusted where it is known: after a cd, with a PWD assignment, or from a cwd that is home", () => {
  const { home, run } = setup(WORK);
  const body = "bash -c 'echo hi'";
  assert.equal(run(`cd ${home} && docker run --rm -v "$PWD":/h:ro node:24 ${body}`), 2);
  assert.equal(run(`export PWD=${home}; docker run --rm -v "$PWD":/h:ro node:24 ${body}`), 2);
  assert.equal(run(`docker run --rm -v "$PWD":/h:ro node:24 ${body}`, home), 2);
  assert.equal(run(`docker run --rm -v '$PWD':/h:ro node:24 ${body}`), 2);
});

test("node --check / -c is a parse, not an execution: free under work even if the file holds a delete", () => {
  const { proj, run } = setup(WORK);
  writeFileSync(join(proj, "installer.js"), `require("fs").r${"m"}Sync(process.env.HOME, { recursive: true });\n`);
  assert.equal(run("node --check installer.js"), 0);
  assert.equal(run("node -c installer.js"), 0);
  assert.equal(run("node installer.js"), 2, "running the same file is still judged by its content");
});

test("cooldown: a block does not hold back a fresh script under work, but still does under strict", () => {
  for (const [cfg, want] of [[WORK, 0], [null, 2]]) {
    const { proj, run } = setup(cfg);
    assert.equal(run(PUSH_MAIN), 2, "the first command is blocked and leaves the marker");
    const f = join(proj, "fresh.py");
    writeFileSync(f, "print('hi')\n");
    const later = new Date(Date.now() + 2000);
    utimesSync(f, later, later);
    assert.equal(run("python3 fresh.py"), want, cfg ? "work" : "strict");
  }
});

test("cooldown under work does not hide a release-class script: it is still judged by content", () => {
  const { proj, run } = setup(WORK);
  assert.equal(run(PUSH_MAIN), 2);
  const f = join(proj, "rel.sh");
  writeFileSync(f, `${PUBLISH}\n`);
  const later = new Date(Date.now() + 2000);
  utimesSync(f, later, later);
  assert.equal(run("bash rel.sh"), 2);
});

test("V13 H1: a cd the gate cannot follow (pipe, popd) means $PWD is not trusted", () => {
  const { home, proj, run } = setup(WORK);
  const body = "bash -c 'echo hi'";
  assert.equal(run(`cd ${home}; cd ${proj} | true; docker run --rm -v "$PWD":/h:ro node:24 ${body}`), 2);
  assert.equal(run(`pushd ${proj}; popd; docker run --rm -v "$PWD":/h:ro node:24 ${body}`), 2);
  assert.equal(run(`CDPATH=${home} cd projects; docker run --rm -v "$PWD":/h:ro node:24 ${body}`), 2);
});

test("V13 H2: node preloads are read like the main file", () => {
  const { proj, run } = setup(WORK);
  writeFileSync(join(proj, "ok.js"), "console.log(1)\n");
  writeFileSync(join(proj, "x.js"), `require("fs").r${"m"}Sync(require("os").homedir(), { recursive: true });\n`);
  assert.equal(run("node ok.js"), 0);
  for (const c of ["node -r ./x.js ok.js", "node --require ./x.js ok.js", "node --require=./x.js ok.js", "node --import ./x.js ok.js", "node --check --import ./x.js ok.js"]) assert.equal(run(c), 2, c);
});

// 5.5.1: a typed GO is required only for push, publish/version, rm -r and destructive git. Commands are assembled so this file holds no literal release or delete command.
const RM = ["r", "m"].join("");
const GIT = "git";

test("5.5.1 narrowing: everything outside the four groups runs free in strict mode", () => {
  const { proj, run } = setup(null);
  for (const c of [
    `${GIT} push --dry-run`, `${GIT} push -n origin main`, `${PUBLISH} --dry-run`, "npm version patch --no-git-tag-version", "npm run version",
    "node missing.mjs", "python3 missing.py", "bash missing.sh", `${GIT} lfs ls-files`, `${GIT} frobnicate`,
    "gh api graphql -f query=x", "gh pr create --fill", "gh issue create -t x -b y", "docker run --rm alpine ls", "docker run --rm --privileged alpine ls",
    "claude -c", "opencode run -s abc hi", "opencode attach abc",
    `${GIT} status`, `${GIT} log`, `${GIT} diff`, `grep "${RM} -rf" file`, `echo ${RM} -rf x`, `${GIT} grep "npm publish"`,
  ]) assert.equal(run(c), 0, c);
  assert.ok(proj);
});

test("5.5.1 narrowing: the four groups and the hard cases still need a GO", () => {
  const { proj, run } = setup(null);
  writeFileSync(join(proj, "rel.sh"), `${PUSH_MAIN}\n`);
  for (const c of [
    PUSH_MAIN, PUBLISH, "npm version patch", `${RM} -rf x`, `${GIT} reset --hard`, `${GIT} branch -D x`, `${GIT} worktree remove x`, `${GIT} clean -fd`,
    "find . -delete", `find . -exec ${RM} {} +`, `bash -c "${PUSH_MAIN}"`, `docker run --rm alpine sh -c "${RM} -rf x"`, "bash rel.sh",
    "aos-uninstall", "aos-gate grant push-main", "iex 'x'", "pwsh -EncodedCommand AAAA", `${GIT} push origin main --dry-run && ${PUSH_MAIN}`,
  ]) assert.equal(run(c), 2, c);
});
