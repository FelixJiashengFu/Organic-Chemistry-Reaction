"""Build, validate and pack six worked examples alongside the offline app and wheel."""

import argparse
import hashlib
import json
import os
import runpy
import subprocess
import sys
from html import escape
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
CLI = ROOT / "skills/organic-chemistry-graph/scripts/ochem.mjs"
# Use the same local template and stylesheet as individual research archives.
REPORT = runpy.run_path(str(CLI.with_name("research_bundle.py")))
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


KIT_STYLE = """
header p{max-width:58%;margin-bottom:24px}
.intro{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:32px 4px 16px}
.intro span{font-size:14px;color:var(--sub)}
main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}
article .row{gap:14px}
article nav{gap:6px 16px;font-size:14px}
article nav .primary{margin-right:auto;padding:8px 16px}
article .index{border-right:1px solid var(--edge);padding:0 14px 0 4px}
article img{height:clamp(136px,13vw,166px)}
.tools{margin-top:24px}.tools p{max-width:55em}
.tools nav{margin-top:6px}.tools summary{font-size:16px}
.glass-art{position:absolute;z-index:-1;top:50%;right:0;width:42%;max-height:125%;transform:translateY(-50%)}
.actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px 22px}
@media(max-width:920px){article nav .primary{margin-right:0}article .row{gap:10px}article .index{padding-right:10px}}
@media(max-width:790px){main{grid-template-columns:minmax(0,1fr);gap:16px}article nav .primary{margin-right:auto}}
@media(max-width:620px){.glass-art{width:200px;right:-22px;top:0;opacity:.62}
header p{max-width:100%}header h1{max-width:9em}article nav{gap:8px 14px}
article nav .primary{margin-right:0;padding:8px 14px}.intro{margin-top:24px}.intro span{font-size:12px}}
@media(max-width:420px){.glass-art{display:none}article img{height:120px}.actions{gap:14px}.intro span{display:none}}
@media print{.glass-art{display:none}}
"""

# A purely decorative optical motif. The scheme thumbnails below come from verified reaction files.
ART = """
<svg class="glass-art" viewBox="0 0 480 300" fill="none" aria-hidden="true">
<defs>
 <linearGradient id="edge" x1="0" x2=".6" y2="1">
  <stop stop-color="#fff"/><stop offset=".48" stop-color="#a6fcff" stop-opacity=".28"/>
  <stop offset=".65" stop-color="#2a94ef" stop-opacity=".45"/><stop offset="1" stop-color="#fff"/>
 </linearGradient>
 <radialGradient id="orb" cx=".31" cy=".21" r=".82">
  <stop stop-color="#fff" stop-opacity=".94"/><stop offset=".32" stop-color="#abfcff" stop-opacity=".55"/>
  <stop offset=".74" stop-color="currentColor" stop-opacity=".52"/>
  <stop offset=".9" stop-color="currentColor" stop-opacity=".94"/><stop offset="1" stop-color="#9efaff"/>
 </radialGradient>
 <g id="lens">
  <circle r="59" fill="url(#orb)" stroke="url(#edge)" stroke-width="2"/>
  <path d="M-47 -27A55 55 0 0 1 21 -50" stroke="white" stroke-width="4" stroke-linecap="round" opacity=".8"/>
  <path d="M-12 49Q33 53 48 17" stroke="#fff" stroke-width="2.2" opacity=".8" stroke-linecap="round"/>
 </g>
</defs>
<ellipse cx="242" cy="146" rx="175" ry="78" stroke="url(#edge)" stroke-width="13" transform="rotate(-29 242 146)"/>
<ellipse cx="244" cy="144" rx="187" ry="90" stroke="white" stroke-width="1.6" transform="rotate(-29 244 144)" opacity=".62"/>
<use href="#lens" transform="translate(105 105) scale(.5)" color="#09aeaf"/>
<use href="#lens" transform="translate(321 74) scale(.88)" color="#009dae"/>
<use href="#lens" transform="translate(218 160) scale(1.55)" color="#0067e4"/>
<use href="#lens" transform="translate(309 210) scale(.79)" color="#00a6a7"/>
<use href="#lens" transform="translate(356 163) scale(.25)" color="#0067e4"/>
</svg>
"""


def landing():
    cards = []
    for index, (name, title) in enumerate(CASES.items(), 1):
        base = "examples/" + name
        mech = f'<a href="{base}/mechanism.html">逐帧机理</a>' if name != "substitution" else ""
        cards.append(f"""<article><div class="row"><small class="index">{index:02}</small><h2>{escape(title)}</h2></div>
          <img src="{base}/schemes/1.svg" alt="{escape(title)}反应式">
          <nav aria-label="{escape(title)}"><a class="primary" href="app.html#reaction/{name}">编辑反应图</a>
          <a href="{base}/report.html">分析报告</a>{mech}<a href="{base}/schemes/1.rsk" download>下载 .rsk</a>
          <a href="{base}/workflow.json" download>工作流 JSON</a></nav></article>""")
    return f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>{REPORT["BRAND"]}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<style>{REPORT["STYLE"]}{KIT_STYLE}</style>
{REPORT["brand"](VERSION)}
<header>{ART}<h1>反应与机理研究</h1>
<p>在画布上绘制反应，核对两侧的原子与电荷。选择下方示例，查看成键、断键和产物的 NMR 位移预测。</p>
<div class="actions"><a class="primary" href="app.html#reaction">打开离线工作台 →</a>
<a href="#examples">浏览示例</a></div></header>
<div class="intro" id="examples"><h2>反应示例</h2><span>共 {len(CASES)} 例 · 保存 .rsk 可保留布局</span></div>
<main>{"".join(cards)}</main>
<details class="tools"><summary>如何复跑工作流或分析自己的反应</summary>
<p>浏览示例和编辑结构均可离线进行。复跑分析时，下载示例的工作流 JSON，或从工作台导出自己的工作流。
将文件放在解压目录，按安装指南运行本地分析。首次安装需要联网。</p>
<nav><a href="INSTALL.txt" download>下载安装指南</a><a href="data/reaction-families.csv" download>下载教学样例 CSV</a></nav>
</details>
<footer><span>反应分类与位移均为预测结果，使用前请复核。</span>
<a href="ATTRIBUTION.txt">数据来源、许可与致谢</a></footer></html>"""


def install_guide(wheel):
    return f"""{REPORT["BRAND"]} · {VERSION}

从解压目录打开终端，使用 Python 3.10 以上版本。以下安装命令需要联网。
本机已有 Node.js 18 或更新版本时可以移除 node 扩展。

python -m pip install "./{wheel}[node,mapping,reshiki]"

复跑示例并校验压缩包

ochem research --input examples/substitution/workflow.json -o replay.zip
ochem research --verify replay.zip

使用工作台导出的 workflow.json 或单反应文件 scheme.rsk

ochem research --input workflow.json -o my-report.zip
ochem research --input scheme.rsk --nmr --reshiki -o edited.zip

解压后打开 report.html。模型分数与自动映射需要人工复核。
NMR 数据缺少相近参考环境时，相关位点的位移留空。数据与软件来源见 ATTRIBUTION.txt。
"""


def refresh_presentation(example, report):
    """Render up-to-date local views after verifying a previously built example."""
    images = {k: v.decode("utf-8") for k, v in example.items() if k.endswith((".svg", ".rsk"))}
    example["report.html"] = REPORT["report_html"](report, images).encode()
    example["ATTRIBUTION.txt"] = REPORT["attribution"](report).encode()
    hashes = {k: hashlib.sha256(v).hexdigest() for k, v in sorted(example.items()) if k != "manifest.json"}
    example["manifest.json"] = REPORT["document"]({"schema": REPORT["SCHEMA"], "sha256": hashes}).encode()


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
            "index.html": landing().encode(),
            "INSTALL.txt": install_guide(wheel.name).encode(),
            "ATTRIBUTION.txt": (ROOT / "third_party/reshiki/README.md").read_bytes(),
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
            if reuse:
                refresh_presentation(example, result)
            schemes[name] = {
                "drawing": example["schemes/1.rsk"].decode(),
                "reaction": record["mapping"]["reaction"],
            }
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
    parser.add_argument(
        "--reuse", type=Path, help="Verified examples from your local kit for UI-only rebuilds"
    )
    parser.add_argument("--out", type=Path, default=ROOT / "dist" / f"Reaction-Research-{VERSION}")
    args = parser.parse_args()
    build(args.wheel.resolve(), args.out.resolve(), args.reuse)
