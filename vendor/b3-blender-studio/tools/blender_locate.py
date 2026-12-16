"""Locate the Blender binary: BLENDER_BIN, PATH, then default install folders (newest version first)."""
from __future__ import annotations
import os
import re
import shutil
import sys
from pathlib import Path

MACOS_BLENDER = "/Applications/Blender.app/Contents/MacOS/Blender"


def _version_key(path):
    m = re.search(r"(\d+)\.(\d+)", str(path))
    return (int(m.group(1)), int(m.group(2))) if m else (0, 0)


def find_blender():
    """Return (path, source) or (None, None)."""
    env_bin = os.environ.get("BLENDER_BIN", "")
    if env_bin and os.path.isfile(env_bin):
        return env_bin, "BLENDER_BIN"
    on_path = shutil.which("blender")
    if on_path:
        return on_path, "PATH"
    if os.path.isfile(MACOS_BLENDER):
        return MACOS_BLENDER, "macOS"
    if sys.platform == "win32":
        base = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Blender Foundation"
        if base.is_dir():
            found = sorted(base.glob("Blender*/blender.exe"), key=_version_key, reverse=True)
            if found:
                return str(found[0]), "Program Files"
    for cand in ("/usr/bin/blender", "/usr/local/bin/blender", "/opt/blender/blender", "/snap/bin/blender"):
        if os.path.isfile(cand):
            return cand, "linux"
    return None, None
