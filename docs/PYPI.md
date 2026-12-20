# Organic Chemistry Reaction · 有机化学图解

**Every curved arrow must balance the atom and electron ledger.**
**每一根弯箭头，都要对得上原子账。**

A zero-dependency engine that checks organic reaction mechanisms frame by frame (valence, element, charge and electron conservation, and the bond changes each curved arrow implies), draws skeletal structures as SVG, writes self-contained offline mechanism pages and editable ChemDraw CDXML, and serves all of it to AI agents through an MCP server (21 tools, 3 prompts) and an Agent Skill.

零依赖的有机反应机理引擎：逐帧核对价键，核对元素、电荷与电子守恒，以及每根弯箭头推出的键级变化是否与下一帧一致；把结构式画成 SVG，生成可离线打开的单文件机理页和 ChemDraw 可编辑的 CDXML，并通过 MCP 服务器（21 个工具、3 个提示词）和 Agent Skill 提供给 AI 智能体。

![Mechanism studio / 机理工作台](https://raw.githubusercontent.com/FelixJiashengFu/Organic-Chemistry-Reaction/main/docs/assets/app-studio.png)

[Live site · 在线目录](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/) · [GitHub](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction) · [English README](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/README.en.md) · [中文说明](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/README.md)

**Version 2.3.0** ships an offline classifier, RDKit verification, optional Chython mapping and ReShiki exports. The [standalone app and six worked examples](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/tag/v2.3.0) include the interactive canvas. This Python package provides the CLI, API, MCP server and Skill.

**2.3.0** 新增离线反应分类、RDKit 复核、可选原子映射与 ReShiki 导出。需要拖拽绘图时请下载 [独立 App 或六案例研究包](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/tag/v2.3.0)。本安装包提供命令行、Python 接口、MCP 服务及 Skill。

## Install · 安装

```bash
pip install organic-chemistry-reaction
```

The engine is JavaScript and runs on **Node.js ≥ 18**. If Node is not on your PATH, install it together with the package:

引擎是 JavaScript，需要 **Node.js ≥ 18**。电脑上没有 Node 时，可以连同 Node 一起装：

```bash
pip install "organic-chemistry-reaction[node]"
```

Node is looked up in this order: the `OCG_NODE` environment variable, `node` on PATH, then the `[node]` extra.
查找顺序：环境变量 `OCG_NODE` → PATH 里的 `node` → `[node]` 附带的 Node。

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
```

`ochem stereo`, `ochem research` and their MCP equivalents use the optional RDKit dependency. Install it with `pip install "organic-chemistry-reaction[rdkit]"`.

`ochem stereo`、`ochem research` 及对应 MCP 工具需要 RDKit。安装 `[mapping,reshiki]` 可同时启用自动映射和可编辑反应图。

### Local research bundle · 离线研究包

```bash
python -m pip install "organic-chemistry-reaction[mapping,reshiki]"
ochem research "CCBr.[OH-]>>CCO.[Br-]" --map --reshiki --nmr -o example.zip
ochem research --verify example.zip
```

The ZIP includes a replayable workflow, a report, predictions and editable ReShiki schemes. The model ranks 12 teaching families from known reaction endpoints. Review automatic atom assignments and predicted NMR shifts before use. See the [workflow guide](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/docs/research.md).

解压后打开 `report.html`，用 ReShiki 编辑 `schemes/1.rsk`。模型只对已有产物的反应做分类。原子映射和 NMR 预测需复核。

Every command prints JSON (`render` and `frame` print SVG when there is no `-o`). Exit codes: 0 success, 1 usage or input error, 2 verification failed or reaction not conserved (the full JSON report is still printed).

所有命令输出 JSON（`render`、`frame` 不带 `-o` 时输出 SVG）。退出码：0 成功，1 用法或输入错误，2 核验未通过或反应不守恒（仍输出完整 JSON 报告）。

The mechanism spec format is described in the bundled [`spec-format.md`](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/mcp/docs/spec-format.md); a full worked example (Fischer esterification, 42/42 checks) is [`example-spec.json`](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/mcp/docs/example-spec.json).

## From Python · 在 Python 里调用

```python
from organic_chemistry_reaction import ochem

mol = ochem("analyze", "CCO")
print(mol["formula"])                       # C2H6O
report = ochem("check", "CC(=O)O.OCC>>CC(=O)OCC.O")
svg = ochem("render", "c1ccccc1O")          # SVG text
```

`ochem(...)` returns the parsed JSON report (or SVG text) and raises `OchemError` on a usage or input error. `run_ochem([...])` gives you the raw `subprocess.CompletedProcess`.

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
cp -r "$(python -m organic_chemistry_reaction --skill-dir)" ~/.claude/skills/organic-chemistry-graph
```

`python -m organic_chemistry_reaction` prints the version, the Node in use and every bundled path.

## Optional extras · 可选功能

- **NVKChem renderer**: `pip install "organic-chemistry-reaction[nvkchem]"`, then `ochem render "CC(=O)O" --nvkchem -o acetic.svg`. The package points the renderer at the Python it is installed in.
  **NVKChem 画风**：装上 `[nvkchem]` 后可用 `--nvkchem`，会自动使用本包所在的 Python。
- **ChemDraw readback** (`ochem cdxml --check`, `ochem read`, `ochem chemdraw …`) needs the ChemDraw Skill runtime from the [GitHub repository](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction#chemdraw-skill); set `OCG_CHEMDRAW_CDX` to its `cdx.py`. Exporting CDXML itself needs nothing extra.
  **ChemDraw 读回核对**需要仓库里 ChemDraw Skill 的运行环境；导出 CDXML 本身不需要。

## License · 许可

Code is [AGPL-3.0-only](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSE); prose and figures (README, docs, SKILL.md) are [CC BY-SA 4.0](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSE-CC-BY-SA-4.0.txt). [LICENSING](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSING) lists which files fall under which. Anyone who runs a modified version as a network service must offer its source to that service's users.

代码采用 AGPL-3.0-only，文字与图示采用 CC BY-SA 4.0，逐文件划分见 LICENSING。把修改后的版本作为网络服务提供时，须向用户提供对应源码。
