"""Console entry points: ``ochem``, ``organic-chemistry-reaction-mcp`` and ``python -m organic_chemistry_reaction``."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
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


SKILL_NAME = "organic-chemistry-graph"


def install_skill(folder: Optional[Path] = None) -> Path:
    """Copy the Agent Skill to ``folder/organic-chemistry-graph`` and return that path.

    ``folder`` is an agent's skills folder, ``~/.claude/skills`` by default. An earlier copy of
    this skill is replaced as a whole, but only once the new copy is complete. Anything else
    under that name is left alone and raises :class:`FileExistsError`.
    """
    source = skill_dir().resolve()
    folder = (folder or Path("~/.claude/skills")).expanduser().resolve()
    target = folder / SKILL_NAME
    if source in (target, folder, *folder.parents):
        raise ValueError(f"{folder} belongs to the installed package; choose another folder")
    if os.path.lexists(target):
        manual = target / "SKILL.md"
        ours = manual.is_file() and re.search(rf"^name:\s*{SKILL_NAME}\s*$", manual.read_text("utf-8", "replace"), re.M)
        if target.is_symlink() or not ours:
            raise FileExistsError(f"{target} exists and is not a copy of this skill; move it away first")
    folder.mkdir(parents=True, exist_ok=True)
    # Next to the target, so that the renames stay on one disk.
    work = Path(tempfile.mkdtemp(prefix=f".{SKILL_NAME}-", dir=folder))
    new, old = work / "new", work / "old"
    try:
        shutil.copytree(source, new, ignore=shutil.ignore_patterns("._*", ".DS_Store", "__pycache__"))
        if target.exists():
            target.rename(old)
        try:
            new.rename(target)
        except OSError:
            if old.exists():
                old.rename(target)
            raise
    finally:
        if target.exists() or not old.exists():  # never delete the only copy left
            shutil.rmtree(work, ignore_errors=True)
    return target


def info_main(argv: Optional[List[str]] = None) -> int:
    """``python -m organic_chemistry_reaction``: version and paths, as JSON."""
    args = sys.argv[1:] if argv is None else argv
    if args and args[0] in ("-h", "--help"):
        print(
            "usage: python -m organic_chemistry_reaction [--skill-dir | --install-skill [FOLDER]]\n\n"
            "Prints the version, the Node.js in use and the bundled paths as JSON.\n"
            "--install-skill copies the Agent Skill into FOLDER (default ~/.claude/skills), or updates it there.\n"
            "--skill-dir prints only the directory of the bundled Agent Skill.\n\n"
            "Commands: ochem ..., organic-chemistry-reaction-mcp [--http]"
        )
        return 0
    if args and args[0] == "--skill-dir":
        print(skill_dir())
        return 0
    if args and args[0] == "--install-skill":
        if len(args) > 2 or args[1:2] and (not args[1] or args[1].startswith("-")):
            print("usage: python -m organic_chemistry_reaction --install-skill [FOLDER]", file=sys.stderr)
            return 1
        try:
            target = install_skill(Path(args[1]) if args[1:] else None)
        except (OSError, ValueError, shutil.Error) as exc:
            print(f"The skill was not installed: {exc}", file=sys.stderr)
            return 1
        # A pipe on Windows may not have all characters of the path (cp1252, 化学); the skill is installed all the same.
        encoding = getattr(sys.stdout, "encoding", None) or "utf-8"
        print(str(target).encode(encoding, "backslashreplace").decode(encoding))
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
