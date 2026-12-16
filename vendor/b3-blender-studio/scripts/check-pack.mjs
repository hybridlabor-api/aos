// Packs the plugin, unpacks the tarball and runs the smoke test from there, so a file missing from "files" fails here.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const win = process.platform === "win32";
const tmp = mkdtempSync(join(tmpdir(), "b3-pack-"));
// On Windows npm is a .cmd file and needs a shell; pass one command string, not args (Node DEP0190).
const q = (s) => '"' + s + '"';
const run = (cmd, args, cwd) => win && cmd === "npm"
  ? spawnSync([cmd, ...args.map(q)].join(" "), { cwd, encoding: "utf8", shell: true })
  : spawnSync(cmd, args, { cwd, encoding: "utf8" });

const pack = run("npm", ["pack", "--pack-destination", tmp, "--silent"], root);
if (pack.status !== 0) { console.error(pack.stderr); process.exit(1); }
const tgz = readdirSync(tmp).find((f) => f.endsWith(".tgz"));
const untar = run("tar", ["-xzf", tgz], tmp);
if (untar.status !== 0) { console.error(untar.stderr); process.exit(1); }
const pkg = join(tmp, "package");
let py = null;
for (const [cmd, pre] of [["python3", []], ["python", []], ["py", ["-3"]]]) {
  const r = run(cmd, [...pre, "--version"], pkg);
  if (r.status === 0) { py = [cmd, pre]; break; }
}
if (!py) { console.error("check-pack: no python found"); process.exit(1); }
const smoke = run(py[0], [...py[1], "tests/smoke_test.py"], pkg);
process.stdout.write(smoke.stdout || "");
if (smoke.status !== 0) { console.error(smoke.stderr); console.error("check-pack: smoke test failed inside the packed tarball"); process.exit(1); }
console.log("pack ok");
