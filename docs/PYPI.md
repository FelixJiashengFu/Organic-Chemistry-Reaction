# Organic Chemistry Reaction · 有机化学图解

**Every curved arrow must balance the atom and electron ledger.**
**每一根弯箭头，都要对得上原子账。**

A zero-dependency engine that checks organic reaction mechanisms frame by frame (valence, element, charge and electron conservation, and the bond changes each curved arrow implies), draws skeletal structures as SVG, writes self-contained offline mechanism pages and editable CDXML, and serves all of it to AI agents through an MCP server (24 tools, 3 prompts) and an Agent Skill.

零依赖的有机反应机理引擎：逐帧核对价键，核对元素、电荷与电子守恒，以及每根弯箭头推出的键级变化是否与下一帧一致；把结构式画成 SVG，生成可离线打开的单文件机理页和 可编辑的 CDXML，并通过 MCP 服务器（24 个工具、3 个提示词）和 Agent Skill 提供给 AI 智能体。

![Organic Chemistry Graph · 有机化学图解](https://raw.githubusercontent.com/FelixJiashengFu/Organic-Chemistry-Reaction/main/docs/assets/app-home.png)

[Live site · 在线目录](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/) · [GitHub](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction) · [English README](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/README.en.md) · [中文说明](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/README.md)

**Version 2.5.0** adds a typed Python API on one running engine, `ochem batch` for whole tables, automatic balancing, curved-arrow suggestions, built-in MOL / SDF / RXN reading and electron-by-electron checks of radical steps. For the drawing canvas download the [standalone app or six-example kit](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/tag/v2.5.0). [Changelog](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/CHANGELOG.md)

**2.5.0** 新增共用一个引擎进程的带类型 Python 接口、处理整张表的 `ochem batch`、自动配平、弯箭头建议、内置的 MOL / SDF / RXN 读取，自由基步骤也逐电子核验。需要交互绘图时请下载 [独立 App 或六案例研究包](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/tag/v2.5.0)。[更新说明](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/CHANGELOG.md)

## Install · 安装

```bash
pip install organic-chemistry-reaction
```

The engine is JavaScript and runs on **Node.js ≥ 18**. If Node is not on your PATH, install it together with the package:

引擎是 JavaScript，需要 **Node.js ≥ 18**。电脑上没有 Node 时，可以连同 Node 一起装：

```bash
pip install "organic-chemistry-reaction[node]"
```

Node is looked up in this order: the `OCG_NODE` environment variable (a path or a command name), `node` on PATH, then the `[node]` extra.
查找顺序：环境变量 `OCG_NODE`（路径或命令名）→ PATH 里的 `node` → `[node]` 附带的 Node。

## Command line · 命令行

```bash
ochem analyze "COc1ccccc1C(=O)O"            # formula, MW, unsaturation, per-atom electron ledger
ochem groups  "CC(=O)Oc1ccccc1C(=O)O"       # functional groups, TPSA, IR bands, pKa ranges
ochem compare "CCO" "COC"                   # Morgan fingerprint Tanimoto similarity
ochem check   "CC(=O)O.OCC>>CC(=O)OCC.O"    # element / charge balance
ochem classify "CCBr.[OH-]>>CCO.[Br-]"       # offline model, no extra dependencies
ochem stereo  "C[C@@H:1](Br)CC.[OH-]>>C[C@H:1](O)CC.[Br-]" --expect inversion   # needs the [rdkit] extra
ochem render  "CC(=O)O" -o acetic.svg       # skeletal-formula SVG
ochem verify  spec.json                     # check a whole mechanism, frame by frame
ochem page    spec.json -o mechanism.html   # single-file offline mechanism page
ochem cdxml   spec.json -o mechanism.cdxml  # editable ChemDraw file
ochem balance "CC(=O)O.OCC>>CC(=O)OCC"      # coefficients; * marks a proposed species
ochem draft   "[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]" -o sn2.json   # spec with arrows
ochem analyze library.sdf --record 3        # .mol, .sdf and .rxn need no ChemDraw
ochem batch --op analyze --input molecules.csv --column smiles -o out.jsonl   # one result per line; also .sdf
```

`ochem stereo`, `ochem research` and their MCP equivalents use the optional RDKit dependency. Install it with `pip install "organic-chemistry-reaction[rdkit]"`.

`ochem stereo`、`ochem research` 及对应 MCP 工具需要 RDKit。安装 `[mapping,reshiki]` 可同时启用自动映射和可编辑反应图。

### Local research bundle · 离线研究包

```bash
python -m pip install "organic-chemistry-reaction[mapping,reshiki]"
ochem research "CCBr.[OH-]>>CCO.[Br-]" --map --reshiki --nmr -o example.zip
ochem research --verify example.zip
```

The ZIP includes a replayable workflow, a report, predictions and editable RSK schemes. The model ranks 12 teaching families from known reaction endpoints. Review automatic atom assignments and predicted NMR shifts before use. See the [workflow guide](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/docs/research.md).

解压后打开 `report.html`，在工作台画布中编辑 `schemes/1.rsk`。模型只对已有产物的反应做分类。原子映射和 NMR 预测需复核。

Commands print JSON; `batch` prints one JSON reply per line. Three print the drawing itself when there is no `-o`: `render` and `frame` print SVG, and `cdxml` with a SMILES prints CDXML. Exit codes: 0 success, 1 usage or input error, 2 verification failed, reaction not conserved or some rows of a batch failed (the full output is still printed).

命令输出 JSON，`batch` 一行一个 JSON 回复。有三个命令不带 `-o` 时直接输出图：`render`、`frame` 输出 SVG，`cdxml` 后面写 SMILES 时输出 CDXML。退出码：0 成功，1 用法或输入错误，2 核验未通过、反应不守恒，或 batch 里有的行失败（仍输出完整结果）。

The mechanism spec format is described in the bundled [`spec-format.md`](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/mcp/docs/spec-format.md); a full worked example (Fischer esterification, 42/42 checks) is [`example-spec.json`](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/mcp/docs/example-spec.json).

## From Python · 在 Python 里调用

```python
import organic_chemistry_reaction as ocr

ocr.analyze("CCO").formula                             # 'C2H6O'
ocr.check("CC(=O)O.OCC>>CC(=O)OCC.O").balanced         # True
ocr.balance("CC(=O)O.OCC>>CC(=O)OCC").equations[0]     # 'C2H4O2 + C2H6O → C4H8O2 + H2O*'
report = ocr.verify("spec.json")                       # shows all frames in a notebook
report.raise_if_failed()
html = ocr.page("spec.json")
for m in ocr.analyze_many(smiles_list, errors="return"): ...
```

These functions share one Node process, so a simple call takes about 0.2 ms instead of 65 ms or more. They have full type hints and raise `ChemInputError` for input the engine rejects. Use `Engine(timeout=…)` for a time limit or a second process.

`ochem(...)` runs any command and returns its parsed JSON report, or a string if the command prints text (SVG, CDXML, `--help`, the reply lines of `batch`). It raises `OchemError` on a usage or input error and `subprocess.TimeoutExpired` after `timeout` seconds. `run_ochem([...])` gives you the raw `subprocess.CompletedProcess`.

这些函数共用一个 Node 进程，简单的调用每次约 0.2 毫秒，而不是 65 毫秒以上；类型标注完整，输入有误时抛 `ChemInputError`。需要时限或另开进程时用 `Engine(timeout=…)`。`ochem(...)` 可运行任何命令，返回解析好的 JSON；命令输出文本（SVG、CDXML、`--help`、`batch` 的逐行回复）时返回字符串。

## MCP server · MCP 服务器

```bash
# Claude Code
claude mcp add --scope user organic-chemistry-graph --env OCG_OUTPUT_DIR=/your/output/dir -- organic-chemistry-reaction-mcp

# Any client that takes a command (JSON config)
{ "mcpServers": { "organic-chemistry-graph": { "command": "organic-chemistry-reaction-mcp", "env": { "OCG_OUTPUT_DIR": "/your/output/dir" } } } }

# Streamable HTTP (/mcp) + SSE (/sse) for web connectors; set OCG_TOKEN before exposing it
organic-chemistry-reaction-mcp --http --port 8848
```

With [uv](https://docs.astral.sh/uv/) there is nothing to install first: `uvx --from organic-chemistry-reaction organic-chemistry-reaction-mcp`. The command `organic-chemistry-graph-mcp` is the same server, under the name the npm package uses. All settings (`OCG_OUTPUT_DIR`, `OCG_OFFLINE`, `OCG_TOKEN` …) are listed in [docs/platforms.md](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/docs/platforms.md), with configs for 20+ clients.

用 uv 时可以不装直接运行：`uvx --from organic-chemistry-reaction organic-chemistry-reaction-mcp`。`organic-chemistry-graph-mcp` 是同一个服务器（npm 包里的名字）。全部环境变量与 20 多个客户端的配置见 docs/platforms.md。

## Agent Skill

The `organic-chemistry-graph` skill is included. To install it for Claude Code:

本包自带 `organic-chemistry-graph` skill，装到 Claude Code：

```bash
python -m organic_chemistry_reaction --install-skill
```

Run it again after an upgrade: it replaces the earlier copy as a whole, including changes you made in it. For another agent, name its skills folder: `--install-skill ~/.agents/skills`. `--skill-dir` prints where the bundled copy is.

升级后再运行一次即可更新，会整体替换旧副本（包括你改过的内容）。

`python -m organic_chemistry_reaction` prints the version, the Node in use and every bundled path.

## Optional extras · 可选功能

- **NVKChem renderer**: `pip install "organic-chemistry-reaction[nvkchem]"`, then `ochem render "CC(=O)O" --nvkchem -o acetic.svg`. The package points the renderer at the Python it is installed in.
  **NVKChem 画风**：装上 `[nvkchem]` 后可用 `--nvkchem`，会自动使用本包所在的 Python。
- **ChemDraw readback** (`ochem cdxml --check`, `ochem read` for `.cdx` / `.cdxml` / Office files, `ochem chemdraw …`) needs the ChemDraw Skill runtime from the [GitHub repository](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction#chemdraw-skill); set `OCG_CHEMDRAW_CDX` to its `cdx.py`. Exporting CDXML itself needs nothing extra.
  **ChemDraw 读回核对**需要仓库里 ChemDraw Skill 的运行环境；导出 CDXML 本身不需要。

## License · 许可

Code is [AGPL-3.0-only](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSE); prose and figures (README, docs, SKILL.md) are [CC BY-SA 4.0](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSE-CC-BY-SA-4.0.txt). [LICENSING](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSING) lists which files fall under which. Anyone who runs a modified version as a network service must offer its source to that service's users.

代码采用 AGPL-3.0-only，文字与图示采用 CC BY-SA 4.0，逐文件划分见 LICENSING。把修改后的版本作为网络服务提供时，须向用户提供对应源码。
