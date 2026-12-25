"""Install a built wheel into a fresh virtual environment and smoke-test what it installs.

把构建好的 wheel 装进一个全新的虚拟环境，检查它装出来的命令、Python 接口和 MCP 服务器。

    python tools/check-python-dist.py dist/organic_chemistry_reaction-2.1.0-py3-none-any.whl

Needs Node.js >= 18 on PATH (the [node] extra is not installed here). Exits non-zero on the first failure.
"""

from __future__ import annotations

import json
import os
import queue
import subprocess
import sys
import tempfile
import threading
import venv
from pathlib import Path

WIN = os.name == "nt"


def fail(message: str) -> None:
    print(f"FAIL: {message}", file=sys.stderr)
    raise SystemExit(1)


def ok(message: str) -> None:
    print(f"ok   {message}")


def run(cmd, **kw) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", timeout=180, **kw)


def mcp_session(cmd, env) -> list:
    """Initialize an MCP stdio server and list its tools and prompts."""
    proc = subprocess.Popen(
        cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        text=True, encoding="utf-8", env=env,
    )
    lines: "queue.Queue[str]" = queue.Queue()
    threading.Thread(target=lambda: [lines.put(l) for l in proc.stdout], daemon=True).start()

    def call(msg_id, method, params=None):
        proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": msg_id, "method": method, "params": params or {}}) + "\n")
        proc.stdin.flush()
        while True:
            try:
                reply = json.loads(lines.get(timeout=60))
            except queue.Empty:
                proc.kill()
                fail(f"no reply to {method} from {cmd[0]}: {proc.stderr.read()[-800:]}")
            if reply.get("id") == msg_id:
                return reply

    try:
        init = call(1, "initialize", {
            "protocolVersion": "2025-06-18", "capabilities": {},
            "clientInfo": {"name": "check-python-dist", "version": "0"},
        })
        proc.stdin.write(json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n")
        proc.stdin.flush()
        tools = call(2, "tools/list")["result"]["tools"]
        prompts = call(3, "prompts/list")["result"]["prompts"]
        analyzed = call(4, "tools/call", {"name": "analyze_molecule", "arguments": {"smiles": "CCO"}})["result"]
        return [init["result"], tools, prompts, analyzed]
    finally:
        proc.stdin.close()
        try:
            proc.wait(timeout=20)
        except subprocess.TimeoutExpired:
            proc.kill()


def main() -> None:
    if len(sys.argv) != 2:
        fail("usage: check-python-dist.py <wheel>")
    wheel = Path(sys.argv[1]).resolve()
    if not wheel.is_file():
        fail(f"no such wheel: {wheel}")
    expected_version = wheel.name.split("-")[1]

    with tempfile.TemporaryDirectory(prefix="ocr-wheel-") as tmp:
        env_dir = Path(tmp) / "venv"
        venv.create(env_dir, with_pip=True)
        bindir = env_dir / ("Scripts" if WIN else "bin")
        exe = lambda name: str(bindir / (name + (".exe" if WIN else "")))
        python = exe("python")

        r = run([python, "-m", "pip", "install", "--no-deps", "--no-index", str(wheel)])
        if r.returncode:
            fail("pip install: " + r.stderr[-1500:])
        ok(f"installed {wheel.name} into a clean venv")

        # Run from an empty directory so nothing is imported from the source tree.
        work = Path(tmp) / "work"
        work.mkdir()
        env = {k: v for k, v in os.environ.items() if not k.startswith(("OCG_", "PYTHON"))}
        env["OCG_OUTPUT_DIR"] = str(work / "out")

        r = run([python, "-m", "organic_chemistry_reaction"], cwd=work, env=env)
        if r.returncode:
            fail("python -m organic_chemistry_reaction: " + r.stdout + r.stderr)
        info = json.loads(r.stdout)
        if info["version"] != expected_version:
            fail(f"__version__ {info['version']} != wheel {expected_version}")
        if str(env_dir.resolve()) not in str(Path(info["skill_dir"]).resolve()):
            fail(f"skill_dir is outside the venv: {info['skill_dir']}")
        ok(f"python -m organic_chemistry_reaction: version {info['version']}, node {info['node']}")

        r = run([python, "-m", "organic_chemistry_reaction", "--skill-dir"], cwd=work, env=env)
        if not (Path(r.stdout.strip()) / "SKILL.md").is_file():
            fail("--skill-dir does not point at SKILL.md: " + r.stdout)
        ok("--skill-dir points at the bundled SKILL.md")

        r = run([exe("ochem"), "analyze", "CCO"], cwd=work, env=env)
        if r.returncode or json.loads(r.stdout)["formula"] != "C2H6O":
            fail("ochem analyze CCO: " + r.stdout[:500] + r.stderr[-500:])
        ok("ochem analyze CCO -> C2H6O")

        r = run([exe("ochem"), "classify", "CC(=O)O.OCC>>CC(=O)OCC.O"], cwd=work, env=env)
        if r.returncode or json.loads(r.stdout).get("label") != "esterification":
            fail("offline model in the wheel: " + r.stdout[:500] + r.stderr[-500:])
        ok("offline reaction classifier works with no extras")

        r = run([exe("ochem"), "check", "CC(=O)O.OCC>>CC(=O)OCC.O"], cwd=work, env=env)
        if r.returncode:
            fail("ochem check (balanced): exit %s %s" % (r.returncode, r.stderr))
        r = run([exe("ochem"), "check", "CC(=O)O.OCC>>CC(=O)OCC"], cwd=work, env=env)
        if r.returncode != 2:
            fail("ochem check (unbalanced) should exit 2, got %s" % r.returncode)
        ok("ochem check: exit 0 when balanced, 2 when not")

        spec = Path(info["skill_dir"]) / "assets" / "fischer-esterification.json"
        page = work / "out" / "fischer.html"
        r = run([exe("ochem"), "page", str(spec), "-o", str(page)], cwd=work, env=env)
        if r.returncode or not page.is_file() or page.stat().st_size < 10000:
            fail("ochem page: " + r.stdout[-500:] + r.stderr[-500:])
        ok(f"ochem page builds the Fischer esterification page ({page.stat().st_size} bytes)")

        code = (
            "from organic_chemistry_reaction import ochem, OchemError, __version__\n"
            "assert ochem('analyze', 'CCO')['formula'] == 'C2H6O'\n"
            "assert ochem('render', 'c1ccccc1O').startswith('<svg')\n"
            "assert ochem('check', 'CC(=O)O.OCC>>CC(=O)OCC')['balanced'] is False\n"
            "try:\n    ochem('analyze', 'C1CC')\nexcept OchemError as e:\n    assert e.returncode == 1\n"
            "else:\n    raise SystemExit('bad SMILES did not raise')\n"
            "print(__version__)\n"
        )
        r = run([python, "-c", code], cwd=work, env=env)
        if r.returncode:
            fail("Python API: " + r.stdout + r.stderr[-1500:])
        ok("Python API: ochem() returns JSON / SVG, raises OchemError on bad input")

        tests = Path(__file__).resolve().parents[1] / "tests" / "test_api.py"
        r = run([python, str(tests)], cwd=work, env=env)
        if r.returncode:
            fail(f"{tests.name}: {r.stderr[-6000:]}")
        ok(f"{tests.name} passes with the installed wheel: {r.stderr.strip().splitlines()[-1]}")

        for name in ("organic-chemistry-reaction-mcp", "organic-chemistry-graph-mcp"):
            init, tools, prompts, analyzed = mcp_session([exe(name)], env)
            if analyzed.get("isError"):
                fail(f"{name} analyze_molecule: {analyzed}")
            ok(f"{name}: {init['serverInfo']['name']} {init['serverInfo'].get('version')}, "
               f"{len(tools)} tools, {len(prompts)} prompts, analyze_molecule works")

        bad = dict(env, OCG_NODE=str(work / "no-such-node"))
        r = run([exe("ochem"), "analyze", "CCO"], cwd=work, env=bad)
        if r.returncode != 127 or "Node.js" not in r.stderr:
            fail("missing Node should exit 127 with an install hint, got %s: %s" % (r.returncode, r.stderr))
        ok("a missing Node gives exit 127 and the install hint")

    print("ALL PASS")


if __name__ == "__main__":
    main()
