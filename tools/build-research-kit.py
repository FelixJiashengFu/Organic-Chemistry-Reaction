"""Build, validate and pack six worked examples alongside the offline app and wheel."""

import argparse
import hashlib
import json
import os
import subprocess
import sys
from html import escape
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
CLI = ROOT / "skills/organic-chemistry-graph/scripts/ochem.mjs"
CASES = {
    "substitution": "亲核取代 · 自动原子映射",
    "fischer-esterification": "Fischer 酯化",
    "aldol-condensation": "羟醛缩合",
    "alkene-hbr-addition": "烯烃加 HBr",
    "diels-alder": "Diels–Alder 环加成",
    "eas-bromination": "芳环溴代",
}


def node(*args):
    result = subprocess.run(
        ["node", *args],
        cwd=ROOT,
        encoding="utf-8",
        stdout=subprocess.PIPE,
        check=False,
        env={**os.environ, "OCG_RDKIT_PYTHON": sys.executable, "OCG_OFFLINE": "1"},
    )
    if result.returncode:
        raise SystemExit(result.stdout[:1500] or "Node command failed")
    return json.loads(result.stdout)


def landing(wheel):
    cards = []
    for name, title in CASES.items():
        base = "examples/" + name
        mech = f'<a href="{base}/mechanism.html">逐帧机理</a>' if name != "substitution" else ""
        cards.append(f"""<article><h2>{escape(title)}</h2><img src="{base}/schemes/1.svg" alt="{escape(title)}">
          <nav><a href="app.html#reaction/{name}">编辑反应图</a><a href="{base}/report.html">分析报告</a>{mech}<a href="{base}/schemes/1.rsk" download>.rsk</a>
          <a href="{base}/workflow.json" download>工作流 JSON</a></nav></article>""")
    return f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>有机反应研究 · {VERSION}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{{margin:auto;max-width:1120px;padding:4vw;background:#f5f4ee;color:#1e302e;font:16px/1.6 system-ui,sans-serif}}
header{{border-bottom:2px solid #21443b;padding-bottom:26px}}h1{{font-size:clamp(28px,5vw,48px);margin:8px 0}}
small{{color:#256351;letter-spacing:.1em}}p{{max-width:60em}}a{{color:#185c4b;text-underline-offset:4px}}
main{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr));gap:20px;margin:28px 0}}
article,details{{padding:22px;background:white;border:1px solid #dddcd5;border-radius:14px}}
h2{{font-size:19px;margin:0}}img{{width:100%;height:160px;object-fit:contain;margin:10px 0}}
nav{{display:flex;align-items:center;flex-wrap:wrap;gap:14px;font-size:14px}}
nav a:first-child,header a{{color:white;background:#195543;padding:7px 12px;border-radius:7px;text-decoration:none}}
summary{{cursor:pointer}}pre{{white-space:pre-wrap;overflow-wrap:anywhere}}
</style><header><small>ORGANIC CHEMISTRY GRAPH　/　{VERSION}</small><h1>反应与机理研究</h1>
<p>点击「编辑反应图」直接修改结构，查看守恒检查和分类。浏览和绘图均在本地完成，另存 .rsk 可保留布局。</p>
<a href="app.html#reaction">打开离线工作台 →</a></header><main>{"".join(cards)}</main>
<details><summary>如何复跑或分析自己的反应</summary>
<p>浏览示例无需安装。要复跑，在解压后的目录打开终端，使用 Python 3.10 以上版本。首次安装需要网络。已有 Node.js 18 或更新版本时可移除 node 扩展。</p>
<pre>python -m pip install "./{wheel}[node,mapping,reshiki]"
ochem research --input examples/substitution/workflow.json -o replay.zip
ochem research --verify replay.zip</pre>
<p>将工作台下载的 workflow.json 放在本目录，或在 ReShiki 保存一个单反应方案。</p>
<pre>ochem research --input workflow.json -o my-report.zip
ochem research --input scheme.rsk --nmr --reshiki -o edited.zip</pre>
<p>类别与自动映射均为模型推测。NMR 位移采用 ReShiki 的 HOSE 环境估计，参考 nmrshiftdb2，详见各报告。</p>
</details></html>"""


def checked_example(source, name):
    """Reuse a previously generated local example only after checking its file list and digests."""
    folder = source / "examples" / name
    manifest = (folder / "manifest.json").read_bytes()
    details = json.loads(manifest)
    if details.get("schema") != "ocg-archive/1":
        raise ValueError("Unsupported research archive")
    example = {"manifest.json": manifest}
    for rel, checksum in details["sha256"].items():
        path = (folder / rel).resolve()
        if not path.is_relative_to(folder.resolve()) or path.relative_to(folder.resolve()).as_posix() != rel:
            raise ValueError(f"Unexpected example path: {rel}")
        content = path.read_bytes()
        if hashlib.sha256(content).hexdigest() != checksum:
            raise ValueError(f"Example checksum mismatch: {name}/{rel}")
        example[rel] = content
    return example


def build(wheel, dest, reuse=None):
    if not wheel.name.startswith(f"organic_chemistry_reaction-{VERSION}-") or not wheel.is_file():
        raise SystemExit("Build the matching wheel first")
    archive = Path(str(dest) + ".zip")
    if dest.exists() or archive.exists():
        raise SystemExit(f"Choose a new output directory: {dest}")
    if reuse and (reuse / wheel.name).read_bytes() != wheel.read_bytes():
        raise SystemExit("Reusing examples requires an identical wheel")
    subprocess.run(["node", "tools/sync.mjs", "--check"], check=True, cwd=ROOT)
    with TemporaryDirectory(prefix="ocg-kit-") as tmp:
        root = Path(tmp)
        schemes = {}
        files = {
            "index.html": landing(wheel.name).encode(),
            wheel.name: wheel.read_bytes(),
        }
        for name in (
            "LICENSE",
            "LICENSE-CC-BY-SA-4.0.txt",
            "LICENSING",
            "docs/research.md",
            "docs/embedded-editor.md",
            "data/reaction-families.csv",
        ):
            files[name] = (ROOT / name).read_bytes()
        for name in CASES:
            spec = ROOT / "topics" / name / "spec.json"
            if reuse:
                example = checked_example(reuse, name)
                inputs = json.loads(example["workflow.json"])
                if name != "substitution" and inputs["spec"] != json.loads(spec.read_text(encoding="utf-8")):
                    raise SystemExit(f"Changed mechanism: {name}")
            else:
                bundle = root / f"{name}.zip"
                args = ["CCBr.[OH-]>>CCO.[Br-]", "--map"] if name == "substitution" else ["--spec", spec]
                node(CLI, "research", *args, "--reshiki", "--nmr", "-o", bundle)
                if not node(CLI, "research", "--verify", bundle)["ok"]:
                    raise SystemExit(f"Invalid demo archive: {name}")
                with ZipFile(bundle) as z:
                    example = {entry: z.read(entry) for entry in z.namelist()}
            result = json.loads(example["report.json"])
            record = result["records"][0]
            if not (result["ok"] and record["reshiki"]["verified"] and result["versions"]["ocg"] == VERSION):
                raise SystemExit(f"Invalid demo: {name}")
            schemes[name] = {"drawing": example["schemes/1.rsk"].decode(), "reaction": record["mapping"]["reaction"]}
            for entry, data in example.items():
                files[f"examples/{name}/{entry}"] = data
            print(name, record["prediction"]["label"], record["mapping"]["source"])
        (root / "schemes.json").write_text(json.dumps(schemes), encoding="utf-8")
        app = node("tools/build-app.mjs", "--kit", "--out", root)["html"]
        files["app.html"] = (ROOT / app).read_bytes()
        for item in (ROOT / "third_party/reshiki/licenses").iterdir():
            if item.is_file():
                files["licenses/reshiki/" + item.name] = item.read_bytes()
        files["SHA256SUMS"] = "".join(
            f"{hashlib.sha256(v).hexdigest()}  {k}\n" for k, v in sorted(files.items())
        ).encode()
        dest.mkdir(parents=True)
        with ZipFile(archive, "x") as z:
            for rel, data in sorted(files.items()):
                path = dest / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
                z.writestr(ZipInfo(rel), data, compress_type=ZIP_DEFLATED)
    print(dest / "index.html")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wheel", type=Path)
    parser.add_argument("--reuse", type=Path, help="Verified examples from your local kit for UI-only rebuilds")
    parser.add_argument("--out", type=Path, default=ROOT / "dist" / f"Reaction-Research-{VERSION}")
    args = parser.parse_args()
    build(args.wheel.resolve(), args.out.resolve(), args.reuse)
