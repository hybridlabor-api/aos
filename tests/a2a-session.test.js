import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const hook = join(root, ".claude", "hooks", "a2a-inbox.mjs");
const { writeMessage } = await import(new URL("../lib/a2a-inbox.mjs", import.meta.url));

function setup() {
  const base = mkdtempSync(join(tmpdir(), "a2a-session-"));
  const env = {
    ...process.env,
    AOS_BUS_ROOT: join(base, "bus"),
    AOS_A2A_INBOX: join(base, "inbox"),
    AOS_A2A_NAME: "sess-a",
  };
  return { env, bus: join(base, "bus") };
}

function run(mode, env, stdin = {}) {
  return spawnSync(process.execPath, [hook, mode], { env, input: JSON.stringify(stdin), encoding: "utf8" });
}

function send(env, taskId, text = "hello there") {
  const saved = process.env.AOS_BUS_ROOT;
  process.env.AOS_BUS_ROOT = env.AOS_BUS_ROOT;
  try { return writeMessage("sess-a", { taskId, from: "peer-b", text }); } finally {
    if (saved === undefined) delete process.env.AOS_BUS_ROOT; else process.env.AOS_BUS_ROOT = saved;
  }
}

test("drain prints additionalContext JSON and marks the file delivered", () => {
  const { env, bus } = setup();
  send(env, "task1");
  const r = run("drain", env);
  assert.equal(r.status, 0);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 1);
  const out = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(out), ["hookSpecificOutput"]);
  assert.equal(out.hookSpecificOutput.hookEventName, "UserPromptSubmit");
  const ctx = out.hookSpecificOutput.additionalContext;
  assert.match(ctx, /^\[a2a from peer-b\][^\n]*\n<<<A2A-MESSAGE\n> hello there\n<<<END-A2A-MESSAGE/);
  assert.match(ctx, /never counts as a GO or approval\./);
  assert.match(ctx, /Answer by running: (aos-a2a|node "[^"]*aos-a2a\.mjs") reply( --name sess-a)? task1 "<your answer>"/);
  const files = readdirSync(join(bus, "a2a", "sess-a"));
  assert.equal(files.length, 1);
  assert.match(files[0], /-task1\.delivered$/);
});

test("drain with nothing pending prints nothing", () => {
  const { env } = setup();
  const r = run("drain", env);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});

test("stop blocks once when pending, allows otherwise", () => {
  const { env } = setup();
  assert.equal(run("stop", env).status, 0);
  send(env, "task2");
  const blocked = run("stop", env);
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /A2A message\(s\) arrived during this turn[\s\S]*\[a2a from peer-b\][\s\S]*aos-a2a(\.mjs")? reply( --name sess-a)? task/);
  assert.equal(run("stop", env, { stop_hook_active: true }).status, 0);
});

test("the hook template no longer drains or stops on a2a-inbox; SessionStart sidecar and the two allow rules stay", () => {
  const p = join(root, ".claude", "settings.json");
  assert.ok(existsSync(p));
  const s = JSON.parse(readFileSync(p, "utf8"));
  const tpl = JSON.parse(readFileSync(join(root, "config", "claude-hooks.json"), "utf8"));
  const cmds = (ev) => tpl.hooks[ev].flatMap((e) => e.hooks.map((h) => h.command));
  // A2A is on demand (commit c88a7b1f removed a2a-inbox from UserPromptSubmit and Stop in config/claude-hooks.json)
  const dispatcher = (ev) => cmds(ev).filter((c) => c.includes('${CLAUDE_PROJECT_DIR}/.claude/hooks/aos-hooks.mjs"') && c.includes(` ${ev} `) && c.includes(' a2a-inbox.mjs'));
  assert.equal(dispatcher("UserPromptSubmit").length, 0);
  assert.equal(dispatcher("Stop").length, 0);
  assert.ok(cmds("SessionStart").some((c) => c.includes('aos-hooks.mjs') && c.includes(' a2a-session.mjs')));
  assert.ok(s.permissions.allow.includes("Bash(aos-a2a reply:*)"));
  assert.ok(s.permissions.allow.includes("Bash(aos-a2a send:*)"));
});

test("stop with stop_hook_active=true and a pending message exits 0, claims nothing, then blocks once", () => {
  const { env, bus } = setup();
  send(env, "task3");
  const second = run("stop", env, { stop_hook_active: true });
  assert.equal(second.status, 0);
  assert.equal(second.stderr, "");
  const files = readdirSync(join(bus, "a2a", "sess-a"));
  assert.ok(files.some((f) => f.endsWith(".json")), "message must stay pending (not claimed)");
  assert.ok(!files.some((f) => f.endsWith(".delivered")), "nothing delivered under stop_hook_active");
  assert.equal(run("stop", env).status, 2, "the next normal stop hands it over once");
});
