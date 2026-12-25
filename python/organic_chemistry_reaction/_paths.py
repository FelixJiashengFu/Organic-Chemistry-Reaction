"""Where the bundled JavaScript lives, in a wheel and in an editable install alike."""

from __future__ import annotations

from pathlib import Path

_HERE = Path(__file__).resolve().parent
# In the repository the files live where tools/sync.mjs keeps them (see pyproject.toml).
_SOURCE = {"mcp": "mcp", "skill": "skills/organic-chemistry-graph"}


def _bundled(subpackage: str, marker: str) -> Path:
    candidates = (
        _HERE / subpackage,  # wheel / regular install
        _HERE.parents[1] / _SOURCE[subpackage],  # editable install or source checkout
    )
    for location in candidates:
        if (location / marker).is_file():
            return location
    raise FileNotFoundError(
        f"organic_chemistry_reaction: bundled file {subpackage}/{marker} is missing; reinstall the package"
    )


def mcp_dir() -> Path:
    """Directory of the MCP server (``server.mjs``, ``lib/``, ``docs/``, ``catalog.json``)."""
    return _bundled("mcp", "server.mjs")


def mcp_server_script() -> Path:
    """Path of ``server.mjs``."""
    return mcp_dir() / "server.mjs"


def skill_dir() -> Path:
    """Directory of the ``organic-chemistry-graph`` Agent Skill (contains ``SKILL.md``).

    ``python -m organic_chemistry_reaction --install-skill`` copies it into
    ``~/.claude/skills/``, or into the skills folder of another agent.
    """
    return _bundled("skill", "SKILL.md")


def ochem_script() -> Path:
    """Path of ``ochem.mjs``, the command line inside the skill."""
    return skill_dir() / "scripts" / "ochem.mjs"
