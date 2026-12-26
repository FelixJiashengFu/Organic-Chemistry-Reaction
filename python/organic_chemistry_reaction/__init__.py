"""Organic Chemistry Reaction · 有机化学图解 (Python distribution).

The mechanism engine, the ``ochem`` command line and the MCP server are
written in dependency-free JavaScript and run on Node.js >= 18. This package
ships them unchanged and starts them for you:

* ``ochem ...`` runs the command line (analyze, render, check, verify, page, cdxml ...);
* ``organic-chemistry-reaction-mcp`` runs the MCP server (stdio, or ``--http``);
* ``analyze``, ``check``, ``balance``, ``verify`` ... are typed Python functions that share one
  running Node process (see :mod:`organic_chemistry_reaction.api`); ``ochem()`` runs any command;
* ``python -m organic_chemistry_reaction`` prints the version and where everything is, and
  installs the Agent Skill.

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
from .api import (
    ArrowSuggestion, AtomChange, AtomMapping, AtomPair, AtomState, Balance, Balanced, BondChange, ChemInputError, Classification,
    AtomDestination, Draft, Engine, EngineError, EngineTimeoutError, IsotopeProbe, MappingAnalysis, MappingCandidate, MappingCost,
    Molecule, ReactionCenter, Verification, VerificationError,
    analyze, analyze_many, balance, check, classify, draft, map_reaction, page, reaction_center, render, suggest_arrows,
    to_cdxml, verify,
)

__version__ = "2.10.0"

__all__ = [
    "__version__",
    "ArrowSuggestion",
    "AtomChange",
    "AtomDestination",
    "AtomMapping",
    "AtomPair",
    "AtomState",
    "Balance",
    "Balanced",
    "BondChange",
    "ChemInputError",
    "Classification",
    "Draft",
    "Engine",
    "EngineError",
    "EngineTimeoutError",
    "IsotopeProbe",
    "MappingAnalysis",
    "MappingCandidate",
    "MappingCost",
    "Molecule",
    "NodeNotFoundError",
    "OchemError",
    "ReactionCenter",
    "Verification",
    "VerificationError",
    "analyze",
    "analyze_many",
    "balance",
    "check",
    "classify",
    "draft",
    "find_node",
    "map_reaction",
    "mcp_dir",
    "mcp_server_script",
    "ochem",
    "ochem_script",
    "page",
    "reaction_center",
    "render",
    "run_ochem",
    "skill_dir",
    "suggest_arrows",
    "to_cdxml",
    "verify",
]


class OchemError(RuntimeError):
    """``ochem`` reported a usage or input error, or stopped without a report."""

    # Defaults, because unpickling (multiprocessing) passes only the message.
    def __init__(self, message: str, returncode: int = 1, stdout: str = "", stderr: str = ""):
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
    both return the full JSON report, as the CLI does. Any other exit code, or
    code 2 without a report, raises :class:`OchemError`. Commands that print
    text return it as a string: ``render`` and ``frame`` (SVG) and ``cdxml`` with
    a SMILES (CDXML) when there is no ``-o``, ``batch`` without ``-o`` (one JSON
    reply per line, also when some of them failed), ``--help``, ``--version`` and
    ``chemdraw`` with ``--text``. A call that takes longer than ``timeout``
    seconds raises :class:`subprocess.TimeoutExpired`.

    >>> ochem("analyze", "CCO")["formula"]  # doctest: +SKIP
    'C2H6O'
    """
    proc = run_ochem(args, timeout=timeout)
    text = proc.stdout.strip()
    if proc.returncode in (0, 2):
        if text.startswith("<") or (args[:1] == ("batch",) and "-o" not in args and text):
            return text
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            if proc.returncode == 0:
                return text
    message = proc.stderr.strip() or text or f"ochem exited with code {proc.returncode}"
    raise OchemError(message, proc.returncode, proc.stdout, proc.stderr)
