"""Find a Node.js >= 18 to run the bundled JavaScript."""

from __future__ import annotations

import importlib.util
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Dict, Optional

MIN_NODE = 18

HINT = (
    "Organic Chemistry Reaction needs Node.js >= {min}. Install Node.js "
    "(https://nodejs.org), or run: pip install \"organic-chemistry-reaction[node]\", "
    "or point OCG_NODE at a node executable.\n"
    "需要 Node.js ≥ {min}：请安装 Node.js，或 pip install \"organic-chemistry-reaction[node]\"，"
    "或用 OCG_NODE 指定 node 可执行文件。"
).format(min=MIN_NODE)


class NodeNotFoundError(RuntimeError):
    """No usable Node.js was found."""


def _major(node: str) -> Optional[int]:
    try:
        out = subprocess.run(
            [node, "--version"], capture_output=True, text=True, timeout=20
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    match = re.match(r"v?(\d+)\.", out.strip())
    return int(match.group(1)) if match else None


def _bundled_node() -> Optional[str]:
    spec = importlib.util.find_spec("nodejs_wheel")
    if not spec or not spec.origin:
        return None
    root = Path(spec.origin).parent
    exe = root / "node.exe" if os.name == "nt" else root / "bin" / "node"
    return str(exe) if exe.is_file() else None


_cache: Optional[str] = None


def find_node() -> str:
    """Return the absolute path of a Node.js executable (major version >= 18).

    Order: ``OCG_NODE`` (a path or a command name) → ``node`` on PATH → ``nodejs-wheel-binaries`` (the ``[node]`` extra).
    """
    global _cache
    if _cache:
        return _cache
    explicit = os.environ.get("OCG_NODE")
    if explicit:
        # A bare command name is fine for subprocess, but os.execve needs the path. Absolute paths
        # also stay right when the caller changes directory later.
        node = os.path.abspath(shutil.which(explicit) or explicit)
        major = _major(node)
        if major is None:
            raise NodeNotFoundError(f"OCG_NODE={explicit!r} does not run. " + HINT)
        if major < MIN_NODE:
            raise NodeNotFoundError(f"OCG_NODE={explicit!r} is Node {major}. " + HINT)
        _cache = node
        return node
    tried = []
    for candidate in (shutil.which("node"), _bundled_node()):
        if not candidate:
            continue
        major = _major(candidate)
        if major is not None and major >= MIN_NODE:
            _cache = os.path.abspath(candidate)
            return _cache
        tried.append(f"{candidate} (Node {major})" if major else candidate)
    found = f" Found only: {', '.join(tried)}." if tried else ""
    raise NodeNotFoundError(HINT + found)


def node_env() -> Dict[str, str]:
    """Environment for the Node process.

    When ``nvkchem`` or ``rdkit`` is importable from this Python (the ``[nvkchem]`` and
    ``[rdkit]`` extras) and the matching variable is not set, point that optional helper
    at this interpreter.
    """
    env = dict(os.environ)
    for variable, module in (("OCG_NVKCHEM_PYTHON", "nvkchem"), ("OCG_RDKIT_PYTHON", "rdkit")):
        if variable not in env and importlib.util.find_spec(module) is not None:
            env[variable] = sys.executable
    return env
