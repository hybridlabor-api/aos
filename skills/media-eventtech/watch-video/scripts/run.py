#!/usr/bin/env python3
"""Run watch-video commands through the skill's private Python environment."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path


COMMANDS = {
    "acquire": "acquire.py",
    "normalize-transcript": "normalize_transcript.py",
    "sample-frames": "sample_frames.py",
    "validate-report": "validate_report.py",
}


def child_environment(python: Path) -> dict[str, str]:
    """Return only environment values required by skill subprocesses.

    The URL workflow may require temporary-directory, proxy, and custom CA
    settings in managed networks. Other credentials and unrelated values are
    intentionally excluded.
    """
    allowed_names = (
        "SYSTEMROOT",
        "WINDIR",
        "TEMP",
        "TMP",
        "TMPDIR",
        "HOME",
        "USERPROFILE",
        "LANG",
        "LC_ALL",
        "PYTHONUTF8",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "NO_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
        "no_proxy",
        "SSL_CERT_FILE",
        "SSL_CERT_DIR",
        "REQUESTS_CA_BUNDLE",
        "CURL_CA_BUNDLE",
    )
    env = {name: value for name in allowed_names if (value := os.getenv(name))}
    parent_path = os.getenv("PATH", "")
    path_entries = [str(python.parent)]
    path_entries.extend(
        entry
        for entry in parent_path.split(os.pathsep)
        if entry and Path(entry).is_absolute()
    )
    env["PATH"] = os.pathsep.join(path_entries)
    return env


# Outside the skill folder, so a skill update neither deletes it nor sees it as a change.
RUNTIME = Path.home() / ".cache" / "aos-watch-video" / "venv"


def venv_python() -> Path | None:
    candidates = (
        RUNTIME / "bin" / "python",
        RUNTIME / "Scripts" / "python.exe",
    )
    return next((candidate for candidate in candidates if candidate.is_file()), None)


def usage() -> str:
    commands = "\n  ".join(sorted(COMMANDS))
    return f"usage: run.py <command> [arguments]\n\ncommands:\n  {commands}"


def main() -> None:
    if len(sys.argv) < 2 or sys.argv[1] in {"-h", "--help"}:
        print(usage())
        raise SystemExit(0 if len(sys.argv) >= 2 else 2)

    command = sys.argv[1]
    script_name = COMMANDS.get(command)
    if script_name is None:
        sys.exit(f"unknown command: {command}\n\n{usage()}")

    scripts_dir = Path(__file__).resolve().parent
    python = venv_python() or Path(sys.executable)
    completed = subprocess.run(
        [str(python), str(scripts_dir / script_name), *sys.argv[2:]],
        env=child_environment(python),
        check=False,
    )
    raise SystemExit(completed.returncode)


if __name__ == "__main__":
    main()
