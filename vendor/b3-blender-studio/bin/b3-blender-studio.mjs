#!/usr/bin/env node
// b3-blender-studio CLI — no dependencies.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IS_WIN = process.platform === "win32";

function packageVersion() {
  try {
    return JSON.parse(readFileSync(join(PKG_ROOT, "package.json"), "utf8")).version || "unknown";
  } catch {
    return "unknown";
  }
}

function isFile(p) {
  try { return statSync(p).isFile(); } catch { return false; }
}

function isExecutable(p) {
  if (!isFile(p)) return false;
  if (IS_WIN) return true;
  try { return (statSync(p).mode & 0o111) !== 0; } catch { return false; }
}

function findOnPath(names) {
  const dirs = (process.env.PATH || "").split(delimiter).filter(Boolean);
  const exts = IS_WIN ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";") : [""];
  for (const dir of dirs) {
    for (const name of names) {
      for (const ext of exts) {
        const cand = join(dir, name + (name.toLowerCase().endsWith(ext.toLowerCase()) ? "" : ext));
        if (isExecutable(cand)) return cand;
      }
    }
  }
  return null;
}

function versionOf(name) {
  const m = /(\d+)\.(\d+)/.exec(name);
  return m ? Number(m[1]) * 100 + Number(m[2]) : 0;
}

const MIN_BLENDER = 405; // the plugin needs Blender 4.5 LTS or 5.2+

function findBlender() {
  const envBin = process.env.BLENDER_BIN;
  if (envBin && isExecutable(envBin)) return envBin;
  const onPath = findOnPath(IS_WIN ? ["blender", "blender.exe"] : ["blender", "Blender"]);
  if (onPath) return onPath;
  const candidates = [];
  if (process.platform === "darwin") {
    candidates.push("/Applications/Blender.app/Contents/MacOS/Blender");
  }
  if (IS_WIN) {
    const pf = process.env["ProgramFiles"] || "C:\\Program Files";
    const base = join(pf, "Blender Foundation");
    candidates.push(join(base, "blender.exe"));
    try {
      // Newest install first: "Blender 4.5" must win over "Blender 3.6".
      const dirs = readdirSync(base).filter((e) => e.toLowerCase().startsWith("blender"));
      dirs.sort((a, b) => versionOf(b) - versionOf(a));
      for (const entry of dirs) candidates.push(join(base, entry, "blender.exe"));
    } catch { /* base dir missing */ }
  } else if (process.platform !== "darwin") {
    candidates.push("/usr/bin/blender", "/usr/local/bin/blender", "/opt/blender/blender", "/snap/bin/blender");
  }
  for (const c of candidates) if (isExecutable(c)) return c;
  return null;
}

// Other Blender installs in Program Files, so doctor can say which one it did not pick.
function otherBlenders(chosen) {
  if (!IS_WIN || process.env.BLENDER_BIN) return [];
  const base = join(process.env["ProgramFiles"] || "C:\\Program Files", "Blender Foundation");
  try {
    return readdirSync(base).filter((e) => e.toLowerCase().startsWith("blender"))
      .map((e) => join(base, e, "blender.exe")).filter((p) => p !== chosen && isExecutable(p));
  } catch { return []; }
}

function tryVersion(cmd, args) {
  try {
    const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 15000 });
    return r.status === 0 && /Python 3/.test((r.stdout || "") + (r.stderr || "")) ? cmd : null;
  } catch {
    return null;
  }
}

function findPython() {
  const candidates = IS_WIN
    ? [["python3", []], ["python", []], ["py", ["-3"]], ["python3.exe", []], ["python.exe", []]]
    : [["python3", []], ["python", []], ["py", ["-3"]]];
  for (const [cmd, pre] of candidates) {
    // No PATH pre-check: Windows Store aliases (python.exe) cannot be stat'ed by Node but do run.
    if (tryVersion(cmd, [...pre, "--version"])) return { cmd, pre };
  }
  return null;
}

function report(label, found) {
  console.log(`${found ? "OK" : "MISSING"} ${label}${found ? ` (${found})` : ""}`);
}

function doctor() {
  const blender = findBlender();
  const python = findPython();
  const ffmpeg = findOnPath(IS_WIN ? ["ffmpeg", "ffmpeg.exe"] : ["ffmpeg"]);
  const ffprobe = findOnPath(IS_WIN ? ["ffprobe", "ffprobe.exe"] : ["ffprobe"]);
  report("blender", blender);
  if (blender && versionOf(blender) && versionOf(blender) < MIN_BLENDER) {
    console.log("WARN blender is older than 4.5; the plugin needs Blender 4.5 LTS or 5.2+ (set BLENDER_BIN)");
  }
  const others = otherBlenders(blender);
  if (blender && others.length) {
    console.log("NOTE more Blender installs found: " + others.join(", ") + "; the newest is used, set BLENDER_BIN to pick another (for example 4.5 LTS)");
  }
  report("python", python ? python.cmd + (python.pre.length ? " " + python.pre.join(" ") : "") : null);
  report("ffmpeg", ffmpeg);
  report("ffprobe", ffprobe);
  const ok = Boolean(blender) && Boolean(python);
  process.exit(ok ? 0 : 1);
}

function install(rest) {
  const python = findPython();
  if (!python) {
    console.error("MISSING python: no python3, python or 'py -3' found on PATH");
    process.exit(1);
  }
  const script = join(PKG_ROOT, "install.py");
  if (!isFile(script)) {
    console.error(`install.py not found at ${script}`);
    process.exit(1);
  }
  const r = spawnSync(python.cmd, [...python.pre, script, ...rest], { cwd: PKG_ROOT, stdio: "inherit" });
  process.exit(r.status === null ? 1 : r.status);
}

const HELP = `b3-blender-studio ${packageVersion()}

Usage: b3-blender-studio <command> [args]

Commands:
  doctor              Check blender, python, ffmpeg, ffprobe; OK/MISSING per tool;
                      exit 1 if blender or python is missing
  install [args...]   Run 'python install.py' with the remaining args, cwd = package root
                      (python3, python or 'py -3', whichever works)
  path                Print the package root
  --version           Print the version
  --help              Show this help
`;

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case "doctor": doctor(); break;
  case "install": install(rest); break;
  case "path": console.log(PKG_ROOT); break;
  case "--version": case "-v": case "version": console.log(packageVersion()); break;
  case "--help": case "-h": case "help": case undefined: process.stdout.write(HELP); break;
  default:
    console.error(`unknown command: ${cmd}\n`);
    process.stdout.write(HELP);
    process.exit(1);
}
