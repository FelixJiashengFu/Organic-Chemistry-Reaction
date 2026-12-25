"""Reproducible research archive. This helper and verification need only the Python standard library."""

import base64
import csv
import hashlib
import io
import json
import re
import sys
import zlib
from html import escape
from pathlib import Path
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile, ZipInfo

SCHEMA = "ocg-archive/1"
LIMIT = 96 * 1024 * 1024
REQUIRED = {"report.json", "report.html", "workflow.json", "summary.csv", "molecules.csv"}
ALLOWED = REQUIRED | {
    "manifest.json",
    "mechanism.html",
    "mechanism.cdxml",
    "predicted-nmr.csv",
    "ATTRIBUTION.txt",
}
GENERATED = re.compile(
    r"(?:figures/\d+\.svg|schemes/\d+\.(?:rsk|cdxml|svg|rxn)|nmr/\d+-p\d+-(?:1H|13C)\.(?:rsk|svg))"
)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def document(obj):
    return json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n"


def table(columns, rows):
    def cell(x):
        # Keep formulas inert when the CSV is opened in a spreadsheet. JSON preserves originals.
        if isinstance(x, str) and x.lstrip().startswith(("=", "+", "-", "@")):
            return "'" + x
        return x

    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(columns)
    writer.writerows([cell(x) for x in row] for row in rows)
    return stream.getvalue()


def tables(records):
    summary, molecules, shifts = [], [], []
    props = [
        "smiles",
        "formula",
        "charge",
        "exactMassDa",
        "mw",
        "tpsaA2",
        "logP",
        "hbd",
        "hba",
        "rotatableBonds",
    ]
    for row in records:
        mapping = row.get("mapping", {})
        pred = row.get("prediction") or {}
        summary.append(
            [
                row["id"],
                row["reaction"],
                row["ok"],
                row.get("balance", {}).get("balanced"),
                row.get("rdkitBalanced"),
                pred.get("label"),
                pred.get("reason"),
                mapping.get("source"),
                mapping.get("complete"),
                mapping.get("reaction"),
                row.get("error") or ", ".join(row["problems"]),
            ]
        )
        for role, species in row.get("molecules", {}).items():
            for j, m in enumerate(species, 1):
                molecules.append([row["id"], role, j, *[m[p] for p in props]])
        for product in row.get("nmr", []):
            for spec in product["predictions"]:
                for shift in spec["rows"]:
                    shifts.append(
                        [
                            row["id"],
                            product["product"],
                            product["smiles"],
                            spec["solvent"],
                            spec["nucleus"],
                            shift["atom"],
                            shift["ppm"],
                            shift["sd"],
                            shift["references"],
                            shift["broad"],
                            shift["note"],
                            spec["method"],
                            spec["credit"],
                        ]
                    )
    files = {
        "summary.csv": table(
            [
                "id",
                "reaction",
                "ok",
                "ocgBalanced",
                "rdkitBalanced",
                "family",
                "abstention",
                "mapSource",
                "mapComplete",
                "mappedReaction",
                "issues",
            ],
            summary,
        ),
        "molecules.csv": table(["id", "role", "index", *props], molecules),
    }
    if shifts:
        files["predicted-nmr.csv"] = table(
            [
                "id",
                "product",
                "smiles",
                "solvent",
                "nucleus",
                "atom",
                "predictedPpm",
                "sd",
                "references",
                "broad",
                "note",
                "method",
                "credit",
            ],
            shifts,
        )
    return files


BRAND = "Organic Chemistry Graph · 有机化学图解"
STYLE = """
:root{color-scheme:light dark;--ink:#073466;--sub:#3d5b79;--blue:#0067e4;--link:#005bc7;--aqua:#09aeaf;
--sea:#006e76;--warning:#963720;--background:#e5f3ff;--sky:#f8fcff;--mist:#b3eeee;--deep:#bdd8ff;
--panel:#fafdffb8;--soft:#e7f4ff9e;--rim:#fffffff2;--edge:#2063a525;--highlight:#fff9;
--shade:0 16px 44px -28px #0e4a9970,0 2px 6px #285d960a;--radius:26px;
--mono:ui-monospace,'SFMono-Regular',Consolas,monospace}
@media(prefers-color-scheme:dark){:root{--ink:#edf8ff;--sub:#b0c8e0;--link:#89c7ff;--sea:#7aebde;
--warning:#ffbaa7;--background:#061930;--sky:#071b34;--mist:#084951;--deep:#123b71;
--panel:#0c294bc4;--soft:#8ecbff12;--rim:#d1ecff42;--edge:#b2ddff2d;--highlight:#b4ddff16;
--shade:0 22px 44px -30px #020f21a6,0 2px 7px #040f1b40}}
*{box-sizing:border-box}
html{background:var(--background)}
body{position:relative;isolation:isolate;min-height:100vh;max-width:1160px;margin:auto;
padding:clamp(18px,4vw,54px) clamp(14px,3.8vw,44px);color:var(--ink);
font:15px/1.65 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;
font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
body::before{content:'';position:fixed;inset:0;z-index:-2;background:
radial-gradient(ellipse at 93% 5%,var(--mist),transparent 43%),
radial-gradient(ellipse at 60% 55%,var(--sky),transparent 56%),
radial-gradient(ellipse at 10% 80%,var(--deep),transparent 51%),
linear-gradient(155deg,var(--sky),var(--background) 60%,var(--mist))}
body::after{content:'';position:fixed;inset:0;z-index:-1;pointer-events:none;background:
radial-gradient(ellipse 80% 45% at 100% -5%,transparent 79%,#5ebdff24 87%,var(--highlight) 89%,transparent 90%),
radial-gradient(ellipse 75% 92% at 0% 78%,transparent 71%,#6bf6ed16 83%,var(--highlight) 84%,transparent 85%);filter:blur(4px)}
header,article,.tools{position:relative;background:linear-gradient(145deg,var(--highlight),transparent 50%),var(--panel);
border:1px solid var(--rim);border-radius:var(--radius);box-shadow:inset 0 0 0 1px var(--edge),var(--shade);
backdrop-filter:saturate(135%) blur(22px);-webkit-backdrop-filter:saturate(135%) blur(22px)}
header{padding:clamp(22px,4vw,44px);overflow:hidden;isolation:isolate}
header::after{content:'';position:absolute;inset:0;z-index:-2;background:
radial-gradient(ellipse at 98% 110%,#25cdcb55,transparent 48%),
linear-gradient(112deg,transparent 42%,#368fff20 76%,#00ccd633)}
.brand{display:flex;gap:10px;align-items:center;margin:0 0 20px;color:var(--sub);font-size:14px;font-weight:600}
.brand svg{width:30px;height:30px;flex:none}
.brand small{margin-left:auto;font-size:12px;font-family:var(--mono)}
h1,h2,p{margin:0}
h1{font-size:clamp(30px,4vw,44px);line-height:1.16;letter-spacing:-.03em}
h2{font-size:clamp(18px,2vw,22px);line-height:1.4;overflow-wrap:anywhere}
header p{max-width:39em;margin:12px 0 20px;color:var(--sub)}
a{color:var(--link);text-underline-offset:4px;text-decoration:none}
a:hover{text-decoration:underline}a:focus-visible,summary:focus-visible{outline:3px solid var(--link);outline-offset:4px}
nav,footer,.row{display:flex;align-items:center;gap:12px 18px;flex-wrap:wrap}
nav,footer,summary,.note{font-size:14px}
nav a{display:inline-flex;align-items:center;min-height:36px;font-weight:550}
.primary{display:inline-flex;align-items:center;gap:16px;justify-content:center;border-radius:99px;
background:linear-gradient(#1979ed,var(--blue) 58%,#005acc);color:#fff;padding:9px 18px;
font-weight:600;box-shadow:inset 0 1px 1px #ffffff8c,inset 0 -1px 1px #06376a54,0 5px 14px -5px #0067e475}
.primary:hover{text-decoration:none;filter:brightness(1.06)}
article,.tools{padding:clamp(16px,2.5vw,26px);min-width:0}
article img{display:block;object-fit:contain;width:100%;height:clamp(146px,15vw,185px);
background:#fff;border-radius:16px;border:1px solid #07346615;padding:12px;margin:18px 0;color:#073466}
.index{display:inline-flex;align-items:center;gap:8px;color:var(--sea);font:600 13px var(--mono)}
.index:before{content:'';width:7px;height:7px;border-radius:50%;background:var(--aqua);box-shadow:0 0 0 4px #09aeaf18}
.note,footer{color:var(--sub)}
footer{margin:22px 4px 0;justify-content:space-between}
summary{cursor:pointer;font-weight:600}summary::marker{color:var(--link)}
details[open]>summary{margin-bottom:12px}
@media(max-width:620px){:root{--radius:21px}.brand{gap:8px;font-size:12px}.brand svg{width:25px}.brand small{display:none}
nav,footer{gap:6px 14px}nav a{min-height:40px}article img{padding:6px}}
@media(prefers-reduced-transparency:reduce){header,article,.tools{background:var(--sky);backdrop-filter:none}}
@media print{html,body,header,article,.tools{color:#111;background:#fff;box-shadow:none;backdrop-filter:none}
body::before,body::after,header::after{display:none}article{break-inside:avoid}body{padding:0}}
"""


def brand(version):
    return f"""<div class="brand">
<svg aria-hidden="true" viewBox="0 0 32 32" fill="none">
<path d="M5 11 16 5 27 11V23L16 29 5 23Z" stroke="currentColor" stroke-width="2.4"/>
<path d="M9 13v8l7 4" stroke="#09aeaf" stroke-linecap="round" stroke-width="2.4"/>
<circle cx="5" cy="11" r="4" fill="#0067e4"/><circle cx="27" cy="23" r="4" fill="#09aeaf"/>
</svg>{BRAND}<small>v{escape(str(version))}</small></div>"""


REPORT_STYLE = """
body{max-width:1030px}
header{display:flex;gap:20px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.stats{display:flex;gap:clamp(16px,3vw,32px);color:var(--sub);font-size:13px;align-self:stretch}
.stats div{display:flex;flex-direction:column;justify-content:center}
.stats b{font-size:clamp(24px,3.2vw,34px);line-height:1.3;color:var(--ink);letter-spacing:-.035em}
.intro{margin:20px 4px}
article{margin:20px 0 0}
article img{height:clamp(180px,23vw,280px);margin:14px 0}
.row{justify-content:space-between;gap:8px}
h2{margin:5px 0 8px}
.status{padding:4px 12px;background:#09aeaf18;border-radius:99px;font-size:13px;color:var(--sea);font-weight:650}
.bad{background:#ef73671c;color:var(--warning)}
.source,.note{overflow-wrap:anywhere}
code{display:block;font:13px/1.65 var(--mono);padding:10px 14px;background:var(--soft);border-radius:12px;
border:1px solid var(--edge);overflow-wrap:anywhere;color:var(--sub);user-select:all}
article p,.tools p{margin:10px 0}
nav{margin:12px 0}
details{border-top:1px solid var(--edge);padding:14px 0 0;margin-top:14px}
.details-table{overflow:auto;margin-top:12px}
table{width:100%;text-align:left;border-collapse:collapse;font-size:14px}
td,th{padding:9px;border-bottom:1px solid var(--edge)}
th{white-space:nowrap;font-size:13px;color:var(--sub);background:var(--soft)}
td{overflow-wrap:anywhere}td:last-child{min-width:80px}
.bonds{display:flex;flex-wrap:wrap;gap:6px}
.bonds span{background:var(--soft);border-radius:9px;font:13px/1.7 var(--mono);padding:4px 10px}
@media(max-width:620px){.stats{width:100%;justify-content:space-between}article img{height:auto;min-height:120px}
th,td{font-size:12px;padding:7px 5px}}
"""


FAMILIES = {
    "acyl_amination": "酰氯氨解或胺解",
    "aldol_condensation": "羟醛缩合",
    "alkene_halogenation": "烯烃加卤素",
    "aromatic_halogenation": "芳环卤代",
    "dehydration": "醇脱水",
    "dehydrohalogenation": "脱卤化氢",
    "diels_alder": "Diels–Alder 环加成",
    "ester_hydrolysis": "酯水解",
    "esterification": "酯化",
    "hydration": "烯烃水合",
    "hydrohalogenation": "烯烃加卤化氢",
    "substitution": "亲核取代",
    "no_change": "未检测到结构指纹变化",
    "ambiguous": "候选类别难以区分",
    "out_of_domain": "与教学样例相似度较低",
}
PROBLEMS = {
    "balance_or_maps": "请检查元素、同位素、电荷和映射编号。",
    "stereochemistry": "请检查反应前后的立体构型。",
    "stereo_undetermined": "现有信息不足以确认预期的立体构型。",
    "reshiki_roundtrip": "可编辑图读回与输入不符，未导出该方案。",
    "nmr_unavailable": "部分位移无法预测，详见分析数据。",
}


def attribution(report):
    """Retain dependency versions and complete reference data credit outside the presentation layer."""
    entries = [
        BRAND,
        "运行环境与模型 · Software and model",
        document(report["versions"]),
        str(report["model"]["id"]),
        "复跑命令 · Run from the extracted report directory",
        "ochem research --input workflow.json -o replay.zip",
    ]
    references = set()
    for r in report["records"]:
        for product in r.get("nmr", []):
            for spec in product["predictions"]:
                reference = "\n".join(
                    str(spec[k])
                    for k in ("method", "data_version", "conditions", "limitations", "credit", "data_access")
                    if spec.get(k)
                )
                if reference and reference not in references:
                    entries.extend(("", "NMR 参考数据 · Reference data", reference))
                    references.add(reference)
    return "\n".join(entries) + "\n"


def report_html(report, files):
    s = report["summary"]
    html = [
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">""",
        f"<title>反应研究报告 · {BRAND}</title><style>{STYLE}{REPORT_STYLE}</style>",
        brand(report["versions"]["ocg"]),
        '<header><h1>反应研究报告</h1><div class="stats">',
        f"<div><b>{s['passed']}/{s['total']}</b>通过检查</div>",
        f"<div><b>{s['classified']}</b>已分类</div>",
        f"<div><b>{s['mappedByModel']}</b>自动映射</div></div></header>",
        (
            '<p class="intro note">通过表示已执行的检查未发现错误。类别和自动映射仍需复核，不能证明机理、产率或可行性。'
            "隐式氢不计入映射覆盖率。分子性质与位移均为计算或预测值。</p>"
        ),
    ]
    if "verification" in report:
        v = report["verification"]["summary"]
        html.append(
            f'<div class="tools row"><b>机理核验 {v["passed"]}/{v["total"]}　警告 {v["warnings"]}</b>'
            '<nav><a class="primary" href="mechanism.html">逐帧查看机理 →</a>'
            '<a href="mechanism.cdxml" download>下载机理 CDXML</a></nav></div>'
        )
    for i, r in enumerate(report["records"], 1):
        check = '<span class="status">通过</span>' if r["ok"] else '<span class="status bad">需复核</span>'
        pred = r.get("prediction") or {}
        family = FAMILIES.get(pred.get("label") or pred.get("reason"), "未分类")
        title = family if r["id"] == str(i) else escape(r["id"]) + " · " + family
        html.append(
            f'<article><div class="row"><small class="index">反应 {i:02}</small>{check}</div>'
            f"<h2>{title}</h2><code>{escape(r['reaction'])}</code>"
        )
        if "error" in r:
            html.append("<p>无法完成这条反应的分析。请检查结构与映射编号，具体原因见分析数据。</p></article>")
            continue
        fig = files.get(f"schemes/{i}.svg") or files[f"figures/{i}.svg"]
        image = base64.b64encode(fig.encode()).decode()
        html.append(f'<img alt="反应结构式" src="data:image/svg+xml;base64,{image}"><section>')
        mapping = r["mapping"]
        source = {"chython": "自动映射", "provided": "使用输入编号", "none": "未映射"}[mapping["source"]]
        html.append(
            f"<b>{source}</b>　已配对 {mapping['paired']} 个原子（反应物 {mapping['reactantAtoms']}，产物 {mapping['productAtoms']}）"
        )
        if r.get("reshiki", {}).get("verified"):
            html.append(
                f'<nav><a class="primary" href="schemes/{i}.rsk" download>可编辑方案 .rsk</a>'
                f'<a href="schemes/{i}.svg" download>SVG</a><a href="schemes/{i}.cdxml" download>CDXML</a>'
                f'<a href="schemes/{i}.rxn" download>RXN</a></nav>'
            )
        if mapping["source"] == "chython":
            html.append('<p class="note">请逐个核对自动映射的反应中心，尤其是等价原子和质子转移。</p>')
        for problem in r["problems"]:
            html.append(f"<p>{PROBLEMS.get(problem, '请在分析数据中核对详细原因。')}</p>")
        for issue in r["balance"]["issues"] + r["stereo"]["issues"]:
            html.append(f"<p>{escape(issue['msg'])}</p>")
        if mapping["bonds"]:
            changes = "".join(
                f"<span>#{b['maps'][0]}–#{b['maps'][1]}　{b['before']} → {b['after']}</span>"
                for b in mapping["bonds"]
            )
            html.append(f'<p class="note">键级变化</p><div class="bonds">{changes}</div>')
        html.append(
            "<details><summary>分子性质与映射</summary><code>" + escape(mapping["reaction"]) + "</code>"
        )
        html.append(
            '<div class="details-table"><table><tr><th>组分</th><th>分子式</th><th>精确质量 / Da</th><th>TPSA / Å²</th></tr>'
        )
        for role, molecules in r["molecules"].items():
            caption = {"reactants": "反应物", "agents": "试剂", "products": "产物"}[role]
            for m in molecules:
                html.append(
                    f"<tr><td>{caption}</td><td>{escape(m['formula'])}</td><td>{m['exactMassDa']}</td><td>{m['tpsaA2']}</td></tr>"
                )
        html.append("</table></div></details>")
        for product in r.get("nmr", []):
            if product.get("error"):
                html.append(f"<p>产物 {product['product']} 的位移预测未完成，详见分析数据。</p>")
            for spec in product["predictions"]:
                key = f"nmr/{i}-p{product['product']}-{spec['nucleus']}.rsk"
                coverage = spec["coverage"]
                count = f"{coverage['matched']}/{coverage['sites']} 个位点有参考值"
                if not coverage["matched"]:
                    count = "无可用参考值"
                html.append(
                    f"<details><summary>产物 {product['product']} · {spec['nucleus']} NMR 预测 · {escape(spec['solvent'])} · {count}</summary>"
                    f"<p><code>{escape(product['smiles'])}</code></p>"
                )
                if key in files:
                    html.append(f'<a href="{key}" download>下载化学位移标注图 .rsk</a>')
                html.append(
                    '<p class="note">位点按单个产物编号，与反应映射编号独立。破折号表示缺少参考数据。</p>'
                    '<div class="details-table"><table><tr><th>位点</th><th>δ / ppm</th><th>标准差</th><th>参考数</th><th>备注</th></tr>'
                )
                for x in spec["rows"]:
                    ppm = x["ppm"] if x["ppm"] is not None else "—"
                    sd = x["sd"] if x["sd"] is not None else "—"
                    note = x["note"] or ("参考值分散" if x["broad"] else "")
                    html.append(
                        f"<tr><td>#{x['atom']}</td><td>{ppm}</td><td>{sd}</td><td>{x['references'] or 0}</td>"
                        f"<td>{escape(note)}</td></tr>"
                    )
                html.append("</table></div>")
                html.append(
                    '<p class="note">二维邻域预测无法区分全部立体环境，标准差仅描述参考值的离散程度。'
                    '<a href="ATTRIBUTION.txt">数据来源、许可与预测限制</a></p></details>'
                )
        html.append("</section></article>")
    html.append(
        '<footer><nav><a href="report.json" download>分析数据 JSON</a><a href="summary.csv" download>结果汇总 CSV</a>'
        '<a href="workflow.json" download>工作流 JSON</a></nav><a href="ATTRIBUTION.txt">运行环境与数据来源</a></footer></html>'
    )
    return "".join(html)


def allowed(name):
    return name in ALLOWED or GENERATED.fullmatch(name)


def create(request):
    report, files = request["report"], request["files"]
    files.update(tables(report["records"]))
    files["workflow.json"] = document(request["workflow"])
    files["report.json"] = document(report)
    files["ATTRIBUTION.txt"] = attribution(report)
    files["report.html"] = report_html(report, files)
    content = {name: text.encode("utf-8") for name, text in files.items()}
    manifest = {"schema": SCHEMA, "sha256": {k: digest(v) for k, v in sorted(content.items())}}
    content["manifest.json"] = document(manifest).encode()
    if not all(map(allowed, content)) or sum(map(len, content.values())) > LIMIT or len(content) > 4096:
        raise ValueError("Unexpected archive contents or size limit exceeded. Split the batch.")
    output = io.BytesIO()
    with ZipFile(output, "w") as z:
        for name, data in sorted(content.items()):
            z.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
    dest = Path(request["dest"])
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("xb") as stream:
        stream.write(output.getvalue())
    return {"written": str(dest), "bytes": output.tell(), "sha256": digest(output.getvalue())}


def verify(filename):
    # Read and hash in place, never extract or open any payload.
    if Path(filename).stat().st_size > LIMIT + 1024 * 1024:
        raise ValueError("Archive too large")
    with ZipFile(filename) as z:
        names = set(z.namelist())
        if (
            len(names) != len(z.infolist())
            or len(names) > 4096
            or not all(map(allowed, names))
            or not names.issuperset(REQUIRED | {"manifest.json"})
            or sum(f.file_size for f in z.infolist()) > LIMIT
            or z.getinfo("manifest.json").file_size > 1024 * 1024
        ):
            raise ValueError("Unexpected, duplicate, missing or oversized files")
        manifest = json.loads(z.read("manifest.json"))
        expected = manifest["sha256"]
        if (
            manifest["schema"] != SCHEMA
            or not isinstance(expected, dict)
            or expected.keys() != names - {"manifest.json"}
        ):
            raise ValueError("Manifest does not match archive entries")
        failed = [name for name, checksum in expected.items() if digest(z.read(name)) != checksum]
        return {"ok": not failed, "checked": len(expected), "failed": failed}


if __name__ == "__main__":
    req = json.load(sys.stdin)
    if "verify" in req:
        try:
            result = verify(req["verify"])
        except (BadZipFile, OSError, ValueError, TypeError, KeyError, RuntimeError, EOFError, zlib.error) as exc:
            result = {"ok": False, "error": str(exc)}
    else:
        result = create(req)
    print(json.dumps(result))
