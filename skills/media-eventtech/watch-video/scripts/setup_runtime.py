#!/usr/bin/env python3
"""Create and verify a private Python runtime for watch-video."""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import venv
from pathlib import Path


MINIMUM_PYTHON = (3, 10)


def environment_python(environment: Path) -> Path:
    candidates = (
        environment / "bin" / "python",
        environment / "Scripts" / "python.exe",
    )
    return next(
        (candidate for candidate in candidates if candidate.is_file()), candidates[0]
    )


def require_system_tools() -> None:
    missing = [name for name in ("ffmpeg", "ffprobe") if shutil.which(name) is None]
    if missing:
        sys.exit(
            "missing system tools: "
            + ", ".join(missing)
            + ". Install FFmpeg, make both commands available on PATH, and rerun setup."
        )


def run_check(command: list[str], label: str) -> None:
    result = subprocess.run(
        command, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout).strip()
        sys.exit(f"{label} check failed: {detail}")


def verify(environment: Path, url_support: bool) -> None:
    python = environment_python(environment)
    if not python.is_file():
        sys.exit(f"runtime not found: {environment}. Run setup without --check first.")
    run_check([str(python), "-c", "from PIL import Image"], "Pillow")
    if url_support:
        run_check([str(python), "-m", "yt_dlp", "--version"], "yt-dlp")
    require_system_tools()
    print(f"runtime ready: {environment}")
    print("URL support: " + ("ready" if url_support else "not installed"))


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Set up the watch-video Python runtime"
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify the existing runtime without changing it",
    )
    parser.add_argument(
        "--local-only",
        action="store_true",
        help="Skip yt-dlp and support local video files only",
    )
    parser.add_argument(
        "--recreate",
        action="store_true",
        help="Replace the existing private environment",
    )
    args = parser.parse_args()

    if sys.version_info < MINIMUM_PYTHON:
        sys.exit("watch-video requires Python 3.10 or newer")

    skill_dir = Path(__file__).resolve().parent.parent
    environment = Path.home() / ".cache" / "aos-watch-video" / "venv"  # same path as RUNTIME in run.py
    url_support = not args.local_only
    if args.check:
        verify(environment, url_support)
        return

    require_system_tools()
    if args.recreate and environment.exists():
        shutil.rmtree(environment)
    environment.parent.mkdir(parents=True, exist_ok=True)
    venv.EnvBuilder(with_pip=True).create(environment)
    python = environment_python(environment)
    requirements = skill_dir / (
        "requirements-url.txt" if url_support else "requirements.txt"
    )
    subprocess.run(
        [
            str(python),
            "-m",
            "pip",
            "install",
            "--disable-pip-version-check",
            "-r",
            str(requirements),
        ],
        check=True,
    )
    verify(environment, url_support)


if __name__ == "__main__":
    main()
