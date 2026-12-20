"""Organic Chemistry Reaction · 有机化学图解 (Python distribution).

The mechanism engine, the ``ochem`` command line and the MCP server are
written in dependency-free JavaScript and run on Node.js >= 18. This package
ships them unchanged and starts them for you:

* ``ochem ...`` runs the command line (analyze, render, check, verify, page, cdxml ...);
* ``organic-chemistry-reaction-mcp`` runs the MCP server (stdio, or ``--http``);
* ``python -m organic_chemistry_reaction`` prints the version and where everything is.

Node is taken from ``OCG_NODE``, then ``node`` on PATH, then the optional
``nodejs-wheel-binaries`` dependency (``pip install "organic-chemistry-reaction[node]"``).

机理引擎、``ochem`` 命令行与 MCP 服务器是零依赖的 JavaScript，运行在 Node.js ≥ 18 上；
本包原样打包并代为启动它们。
"""

from __future__ import annotations

import json
import subprocess
from typing import Any, Iterable, Optional

from ._node import NodeNotFoundError, find_node, node_env
from ._paths import mcp_dir, mcp_server_script, ochem_script, skill_dir

__version__ = "2.3.0"

__all__ = [
    "__version__",
    "NodeNotFoundError",
    "OchemError",
    "find_node",
    "mcp_dir",
    "mcp_server_script",
    "ochem",
    "ochem_script",
    "run_ochem",
    "skill_dir",
]


class OchemError(RuntimeError):
    """``ochem`` reported a usage or input error (exit code 1)."""

    def __init__(self, message: str, returncode: int, stdout: str, stderr: str):
        super().__init__(message)
        self.returncode = returncode
        self.stdout = stdout
        self.stderr = stderr


def run_ochem(
    args: Iterable[str],
    *,
    input: Optional[str] = None,
    timeout: Optional[float] = None,
    cwd: Optional[str] = None,
) -> "subprocess.CompletedProcess[str]":
    """Run ``ochem`` with ``args`` and return the finished process (text mode, UTF-8)."""
    cmd = [find_node(), str(ochem_script()), *map(str, args)]
    return subprocess.run(
        cmd,
        input=input,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=timeout,
        cwd=cwd,
        env=node_env(),
    )


def ochem(*args: str, timeout: Optional[float] = 120) -> Any:
    """Run ``ochem`` and return its parsed JSON output.

    Exit code 0 (success) and 2 (verification failed / reaction not conserved)
    both return the full JSON report, as the CLI does. Exit code 1 raises
    :class:`OchemError`. ``render`` and ``frame`` without ``-o`` print SVG
    text, which is returned as a string.

    >>> ochem("analyze", "CCO")["formula"]  # doctest: +SKIP
    'C2H6O'
    """
    proc = run_ochem(args, timeout=timeout)
    if proc.returncode not in (0, 2):
        message = (proc.stderr or proc.stdout).strip() or f"ochem exited with code {proc.returncode}"
        raise OchemError(message, proc.returncode, proc.stdout, proc.stderr)
    text = proc.stdout.strip()
    if text.startswith("<"):
        return text
    return json.loads(text)
