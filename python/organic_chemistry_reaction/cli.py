"""Console entry points: ``ochem``, ``organic-chemistry-reaction-mcp`` and ``python -m organic_chemistry_reaction``."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import List, Optional

from . import __version__
from ._node import NodeNotFoundError, find_node, node_env
from ._paths import mcp_server_script, ochem_script, skill_dir


def _run(script: Path, argv: List[str]) -> int:
    try:
        node = find_node()
    except NodeNotFoundError as exc:
        # Match Node's UTF-8 output when a Windows caller reads the bilingual hint from a pipe.
        if os.name == "nt" and not sys.stderr.isatty() and hasattr(sys.stderr, "reconfigure"):
            sys.stderr.reconfigure(encoding="utf-8")
        print(exc, file=sys.stderr)
        return 127
    cmd = [node, str(script), *argv]
    env = node_env()
    if os.name != "nt":
        # Replace this process: stdio, signals and exit codes pass straight through (MCP stdio needs this).
        sys.stdout.flush()
        sys.stderr.flush()
        os.execve(node, cmd, env)
    try:
        return subprocess.call(cmd, env=env)
    except KeyboardInterrupt:
        return 130


def ochem_main(argv: Optional[List[str]] = None) -> int:
    """``ochem``: analyze, render, check, verify, page, cdxml, read ... (see ``ochem`` with no arguments)."""
    return _run(ochem_script(), sys.argv[1:] if argv is None else argv)


def mcp_main(argv: Optional[List[str]] = None) -> int:
    """``organic-chemistry-reaction-mcp``: the MCP server (stdio by default, ``--http`` for Streamable HTTP / SSE)."""
    return _run(mcp_server_script(), sys.argv[1:] if argv is None else argv)


def info_main(argv: Optional[List[str]] = None) -> int:
    """``python -m organic_chemistry_reaction``: version and paths, as JSON."""
    args = sys.argv[1:] if argv is None else argv
    if args and args[0] in ("-h", "--help"):
        print(
            "usage: python -m organic_chemistry_reaction [--skill-dir]\n\n"
            "Prints the version, the Node.js in use and the bundled paths as JSON.\n"
            "--skill-dir prints only the Agent Skill directory (to copy into ~/.claude/skills/).\n\n"
            "Commands: ochem ..., organic-chemistry-reaction-mcp [--http]"
        )
        return 0
    if args and args[0] == "--skill-dir":
        print(skill_dir())
        return 0
    try:
        node: Optional[str] = find_node()
        node_error = None
    except NodeNotFoundError as exc:
        node, node_error = None, str(exc)
    info = {
        "version": __version__,
        "node": node,
        "node_error": node_error,
        "ochem": str(ochem_script()),
        "mcp_server": str(mcp_server_script()),
        "skill_dir": str(skill_dir()),
    }
    utf8 = (getattr(sys.stdout, "encoding", "") or "").lower().replace("-", "") == "utf8"
    print(json.dumps(info, ensure_ascii=not utf8, indent=2))
    return 0 if node else 127


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(info_main())
