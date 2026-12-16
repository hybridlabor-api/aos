#!/usr/bin/env python3
"""Headless Blender runner for AOS with optional automatic post-audit hook."""
from __future__ import annotations
import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

MACOS_BLENDER = "/Applications/Blender.app/Contents/MacOS/Blender"
PLUGIN_ROOT = Path(__file__).resolve().parent.parent


def resolve_blender_bin() -> str:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from blender_locate import find_blender

    found, _source = find_blender()
    if found:
        return found
    raise FileNotFoundError("Blender binary not found. Set BLENDER_BIN or add blender to PATH.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Run a Python script inside headless Blender.")
    parser.add_argument("--script", required=True, help="Path to .py script")
    parser.add_argument("--blend", default=None, help="Optional .blend file")
    parser.add_argument("--audit-json", default=None, help="If set, run post_blender_audit.py after execution")
    parser.add_argument("--mode", default="2d5-cartoon", help="Mode for post-audit validation")
    parser.add_argument("--extra-args", nargs="*", default=[], help="Args passed after '--'")
    args = parser.parse_args()

    blender_bin = resolve_blender_bin()
    cmd = [blender_bin, "-b"]
    if args.blend:
        cmd.append(args.blend)
    # Blender 4.5 ignores PYTHONPATH for sys.path, so put tools/ on it explicitly before the script runs.
    bootstrap = f"import sys; sys.path.insert(0, {str(PLUGIN_ROOT / 'tools')!r})"
    cmd.extend(["--python-exit-code", "1", "--python-expr", bootstrap, "--python", args.script])
    if args.extra_args:
        cmd.append("--")
        cmd.extend(args.extra_args)

    env = os.environ.copy()
    env["PYTHONPATH"] = f"{PLUGIN_ROOT / 'tools'}{os.pathsep}{env.get('PYTHONPATH', '')}"
    env["LANG"] = "en_US.UTF-8"

    proc = subprocess.run(cmd, capture_output=True, text=True, env=env)
    audit_result = None
    final_code = proc.returncode

    if proc.returncode == 0 and args.audit_json:
        audit_cmd = [
            sys.executable,
            str(PLUGIN_ROOT / "hooks" / "post_blender_audit.py"),
            "--audit-json", args.audit_json,
            "--mode", args.mode,
        ]
        audit_proc = subprocess.run(audit_cmd, capture_output=True, text=True)
        try:
            audit_result = json.loads(audit_proc.stdout)
        except json.JSONDecodeError:
            audit_result = {"ok": False, "raw": audit_proc.stdout, "stderr": audit_proc.stderr}
        if audit_proc.returncode != 0:
            final_code = audit_proc.returncode

    result = {
        "ok": final_code == 0,
        "returncode": final_code,
        "command": " ".join(cmd),
        "audit": audit_result,
        "stdout_tail": proc.stdout[-3000:],
        "stderr_tail": proc.stderr[-3000:],
    }
    print(json.dumps(result, indent=2))
    sys.exit(final_code)


if __name__ == "__main__":
    main()
