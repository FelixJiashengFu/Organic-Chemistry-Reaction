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
ALLOWED = REQUIRED | {"manifest.json", "mechanism.html", "mechanism.cdxml", "predicted-nmr.csv"}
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


STYLE = """
*{box-sizing:border-box}body{background:#f6f5f1;color:#22242a;margin:auto;padding:3vw;max-width:1060px;
font:16px/1.55 system-ui,'Microsoft YaHei',sans-serif}h1,h2{line-height:1.25;margin:.4em 0}
header,article{margin-bottom:20px;padding:clamp(16px,3vw,36px);border:1px solid #dfded6;border-radius:14px;background:white}
header{background:#173e38;color:white}header b,header small{color:#addec8}
header strong{font-size:26px;margin-right:4px}header p{margin:16px 0 0}small{letter-spacing:.08em}
a{color:#176657}h2 span{font-weight:500;color:#1c7355;font-size:15px;float:right}span.bad{color:#b63b21}
img{display:block;width:100%;max-height:260px;object-fit:contain}code,div,summary,h2{overflow-wrap:anywhere}
code{color:#465562}section{padding:12px 0 0;border-top:1px solid #ddd}summary{cursor:pointer}
p{margin:.65em 0}.note{font-size:14px;color:#5d6469}details{margin-top:12px}
table{width:100%;text-align:left;font-size:14px;border-collapse:collapse}td,th{padding:5px;border-bottom:1px solid #eee}
@media print{article{break-inside:avoid}header{color:black;background:white}}
"""


def report_html(report, files):
    s = report["summary"]
    html = [
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">""",
        f"<title>反应研究报告 · Reaction report</title><style>{STYLE}</style>",
        "<header><small>ORGANIC CHEMISTRY GRAPH &nbsp; / &nbsp; OFFLINE</small><h1>反应研究报告</h1>",
        (
            f"<p><strong>{s['passed']}/{s['total']}</strong> 通过检查　<strong>{s['classified']}</strong> 已分类　"
            f"<strong>{s['mappedByModel']}</strong> 模型映射</p></header>"
        ),
        (
            '<p class="note">通过表示守恒与已执行的检查无错误。反应类别和自动映射供复核，不能证明机理、产率或可行性。'
            "隐式氢不计入映射覆盖率。分子性质和 NMR 位移为计算或预测值。</p>"
        ),
    ]
    if "verification" in report:
        v = report["verification"]["summary"]
        html.append(
            f"<p>机理检查 {v['passed']}/{v['total']} · 警告 {v['warnings']}　"
            '<a href="mechanism.html">逐帧查看机理</a>　<a href="mechanism.cdxml">ChemDraw</a></p>'
        )
    for i, r in enumerate(report["records"], 1):
        check = "<span>通过</span>" if r["ok"] else '<span class="bad">需复核</span>'
        html.append(
            f"<article><small>REACTION {i:02}</small><h2>{check}{escape(r['id'])}</h2><code>{escape(r['reaction'])}</code>"
        )
        if "error" in r:
            html.append(f"<p>{escape(r['error'])}</p></article>")
            continue
        fig = files.get(f"schemes/{i}.svg") or files[f"figures/{i}.svg"]
        image = base64.b64encode(fig.encode()).decode()
        html.append(f'<img alt="反应结构式" src="data:image/svg+xml;base64,{image}"><section>')
        pred = r["prediction"] or {}
        label = pred.get("label") or pred.get("reason") or "未分类"
        mapping = r["mapping"]
        html.append(
            f"<b>{escape(label.replace('_', ' '))}</b>　·　{escape(mapping['source'])}　"
            f"配对 {mapping['paired']} 个原子（反应物 {mapping['reactantAtoms']}，产物 {mapping['productAtoms']}）"
        )
        if r.get("reshiki", {}).get("verified"):
            html.append(
                f'<p><a href="schemes/{i}.rsk">ReShiki 可编辑图</a>　<a href="schemes/{i}.cdxml">CDXML</a>'
                f'　<a href="schemes/{i}.rxn">RXN</a></p>'
            )
        if mapping["source"] == "chython":
            html.append(
                '<p class="note">自动映射推测的原子来源可能有误。请逐个核对反应中心，尤其是等价原子和质子转移。</p>'
            )
        if r.get("reshiki", {}).get("error"):
            html.append(f"<p>{escape(r['reshiki']['error'])}</p>")
        for msg in r["problems"] + [x["msg"] for x in r["balance"]["issues"] + r["stereo"]["issues"]]:
            html.append(f"<p>{escape(msg)}</p>")
        if mapping["bonds"]:
            html.append(
                "<p>"
                + "　".join(
                    f"#{b['maps'][0]}–#{b['maps'][1]}　{b['before']} → {b['after']}" for b in mapping["bonds"]
                )
                + "</p>"
            )
        html.append(
            "<details><summary>分子性质与映射</summary><code>" + escape(mapping["reaction"]) + "</code>"
        )
        html.append("<table><tr><th>组分</th><th>分子式</th><th>精确质量 / Da</th><th>TPSA / Å²</th></tr>")
        for role, molecules in r["molecules"].items():
            for m in molecules:
                html.append(
                    f"<tr><td>{role}</td><td>{escape(m['formula'])}</td><td>{m['exactMassDa']}</td><td>{m['tpsaA2']}</td></tr>"
                )
        html.append("</table></details>")
        for product in r.get("nmr", []):
            if product.get("error"):
                html.append(f"<p>NMR · {escape(product['error'])}</p>")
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
                    html.append(f'<a href="{key}">打开化学位移标注图</a>')
                html.append(
                    '<p class="note">位点按单个产物编号，与反应映射编号独立。破折号表示缺少参考数据。</p>'
                    "<table><tr><th>位点</th><th>δ / ppm</th><th>标准差</th><th>参考数</th><th>备注</th></tr>"
                )
                for x in spec["rows"]:
                    ppm = x["ppm"] if x["ppm"] is not None else "—"
                    sd = x["sd"] if x["sd"] is not None else "—"
                    note = x["note"] or ("参考值分散" if x["broad"] else "")
                    html.append(
                        f"<tr><td>#{x['atom']}</td><td>{ppm}</td><td>{sd}</td><td>{x['references'] or 0}</td>"
                        f"<td>{escape(note)}</td></tr>"
                    )
                html.append("</table>")
                html.append(
                    f'<p class="note">{escape(spec["limitations"])} {escape(spec["credit"])}</p></details>'
                )
        html.append("</section></article>")
    html.append(
        '<footer class="note">模型 '
        + escape(report["model"]["id"])
        + "<br>"
        + " · ".join(
            f"{escape(k)} {escape(v)}" for k, v in report["versions"].items() if not k.endswith("Sha256")
        )
        + "<p>解压后可在本地复跑　<code>ochem research --input workflow.json -o replay.zip</code></p></footer></html>"
    )
    return "".join(html)


def allowed(name):
    return name in ALLOWED or GENERATED.fullmatch(name)


def create(request):
    report, files = request["report"], request["files"]
    files.update(tables(report["records"]))
    files["workflow.json"] = document(request["workflow"])
    files["report.json"] = document(report)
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
        except (BadZipFile, ValueError, TypeError, KeyError, RuntimeError, EOFError, zlib.error) as exc:
            result = {"ok": False, "error": str(exc)}
    else:
        result = create(req)
    print(json.dumps(result))
