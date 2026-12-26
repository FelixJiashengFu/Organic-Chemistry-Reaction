# Organic Chemistry Reaction · 有机化学图解

**Every curved arrow must balance the atom and electron ledger.**
**每一根弯箭头，都要对得上原子账。**

A zero-dependency engine that checks organic reaction mechanisms frame by frame (valence, element, charge and electron conservation, and the bond changes each curved arrow implies), draws skeletal structures as SVG, writes self-contained offline mechanism pages and editable CDXML, and serves all of it to AI agents through an MCP server (24 tools, 3 prompts) and an Agent Skill.

零依赖的有机反应机理引擎：逐帧核对价键，核对元素、电荷与电子守恒，以及每根弯箭头推出的键级变化是否与下一帧一致；把结构式画成 SVG，生成可离线打开的单文件机理页和 可编辑的 CDXML，并通过 MCP 服务器（24 个工具、3 个提示词）和 Agent Skill 提供给 AI 智能体。

**[New in 2.8.0](https://pypi.org/project/organic-chemistry-reaction/2.8.0/)** · Paste unnumbered reaction SMILES to get an offline atom mapping proposal and see which bonds and charges change. Try **SN2 · Auto-map** in the app or **SN2 · 自动映射** in the [online Playground](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/#reactions).

**2.8.0 新增离线自动原子映射**。在[在线工作台](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/#reactions)选择「SN2 · 自动映射」，输入未编号的反应 SMILES，查看建议的原子配对、成键、断键和形式电荷变化。

![Inferred SN2 mapping and net changes · SN2 自动映射与净变化](https://raw.githubusercontent.com/FelixJiashengFu/Organic-Chemistry-Reaction/v2.8.0/docs/assets/auto-map-en.png)

[Live site · 在线目录](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/) · [GitHub](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction) · [English README](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/README.en.md) · [中文说明](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/README.md)

[Practice arrow pushing](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/) in English or Chinese across 67 exercises. The [offline trainer, app and six-example kit](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/tag/v2.8.0) are separate downloads.

打开[推电子练习](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/)即可试做 67 道双语题。[离线练习页、独立 App 与六案例研究包](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/tag/v2.8.0)可单独下载。[更新说明](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/v2.8.0/CHANGELOG.md)

## Install · 安装

Use Python 3.10+ with Node.js 18+ on your PATH. 已安装 Node.js 18 以上版本时，使用 Python 3.10 以上版本运行以下命令。

```bash
python -m pip install organic-chemistry-reaction==2.8.0
```

To include Node in the installation, use the following command instead. 也可以使用下方命令同时安装 Node。

```bash
python -m pip install "organic-chemistry-reaction[node]==2.8.0"
```

The engine checks `OCG_NODE` first, then `node` on PATH, then the `[node]` extra.
引擎先查环境变量 `OCG_NODE`（路径或命令名），再查 PATH 里的 `node`，最后查 `[node]` 附带的 Node。

## Offline atom mapping · 离线自动原子映射

```bash
ochem check "CCBr.[OH-]>>CCO.[Br-]"
ochem check "[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-:2]" --no-map
```

```python
from organic_chemistry_reaction import check, map_reaction, reaction_center

rxn = "CCBr.[OH-]>>CCO.[Br-]"
center = check(rxn).center
print(center.status, center.matched, center.maps)  # complete 4 (2, 3, 4)
print(center.mapping.source)                       # inferred
print(center.mapped_reaction)
# [CH3:1][CH2:2][Br:3].[OH-:4]>>[CH3:1][CH2:2][OH:4].[Br-:3]
for bond in center.bonds:
    print(bond.kind, bond.maps, bond.before, bond.after)

print(reaction_center(rxn, auto_map=False).status)  # unmapped
print(map_reaction("C=C.BrBr>>BrCCBr").ambiguous)   # True
```

For bromoethane and hydroxide, C2–Br3 breaks and C2–O4 forms. The negative formal charge moves from O4 to Br3. The engine matches four atoms, of which three change. Use `reaction_center(rxn)` for the center alone or `map_reaction(rxn)` for the mapping.

在溴乙烷与氢氧根的例子中，C2–Br3 断裂，C2–O4 形成，负电荷从 O4 转移到 Br3。引擎为 4 个原子配对，其中 3 个发生变化。需要单独读取反应中心或映射时，可分别调用 `reaction_center(rxn)` 和 `map_reaction(rxn)`。

| Python | Result · 结果 |
| --- | --- |
| `center.mapping.source`, `center.mapping.reason` | `inferred` (自动推断), `provided` (输入提供) or `none` (未获得映射). Check `reason` for skipped searches. 跳过映射时可查看原因。 |
| `center.mapped_reaction`, `center.mapping.reaction` | The same mapped reaction SMILES, or `None` if unavailable. 两者都返回带编号的反应式，无法映射时为 `None`。 |
| `center.mapping.pairs` | Each pair includes `map`, `el` and zero-based indices `left` and `right`. 每对原子记录映射号、元素及两侧从 0 开始的原子索引。 |
| `center.mapping.ambiguous`, `center.mapping.alternatives`, `center.mapping.truncated` | Tied optima set `ambiguous` to true. The engine returns up to three equal-cost alternatives in addition to the primary reaction. `truncated` flags possible omissions. 最优解可能不唯一，主方案外最多列出 3 个等代价方案。若 `truncated` 为真，列表可能不全。 |
| `center.matched`, `center.maps` | Count of shared atom maps and tuple of changed map numbers. 前者是共有映射号数量，后者是参与变化的映射号元组。 |
| `center.bonds` | Tuple of `BondChange` records with `kind`, endpoint `maps` and bond orders `before` and `after`. 每项记录变化类型、两端的映射号和前后键级，0 表示无键。 |
| `center.atoms` | Tuple of `AtomChange` records with `map`, `el`, `isotope` and states `before` and `after`. Each state has `charge`, `h`, `nonbonding` and `unpaired`. H counts exclude separate H atoms. Unknown electron counts are `None`. 每项含映射号、元素、同位素及前后的形式电荷、附带氢数、非键电子数和未配对电子数。氢数不含单独列出的 H 原子，无法确定的电子数为 `None`。 |

**Check coverage and ambiguity separately.** `status=complete` means full mapping and balance. Symmetric atoms can still give several optimal assignments. A `partial` result can miss changes. With `unmapped` there are no shared map numbers. With `invalid` a structure or map failed validation. Empty results in either case are inconclusive.

**分开查看覆盖范围和歧义。** `status=complete` 表示映射完整且反应式守恒，仍可能因对称原子出现多个最优方案。`partial` 可能遗漏变化。`unmapped` 表示没有共有的映射号，`invalid` 表示结构或映射有误，后两种情况下无法判断变化。

**When inference runs.** Both sides must be valid, balanced and unnumbered. The engine preserves even partial input maps without filling gaps. Each side may contain up to 64 explicit atom vertices with identical element and isotope inventories. A separate `[H]` counts as one vertex, so `[H]O[H]>>O` returns `atom_inventory` despite balancing.

**推断条件。** 仅当反应式守恒、结构有效、反应物和产物均未编号时才尝试。已有编号原样保留，不补齐部分映射。每侧最多 64 个显式原子节点，元素与同位素必须逐一对应。单独列出的 `[H]` 算一个节点，因此 `[H]O[H]>>O` 虽然守恒，仍会返回 `atom_inventory`。

The bounded search minimizes a graph edit score based on bond, H count and charge changes. If it cannot certify the exact minimum within budget, it returns `search_limit` without an assignment. The mapped text preserves the middle reagent field and stereo markers. A minimum score cannot establish atom origins, mechanism or stereochemistry.

引擎在搜索预算内求解最小图编辑代价，计入键、附带氢数及电荷的变化。若无法确认已达到最低代价，会返回 `search_limit`，不提供配对。输出保留中间试剂字段和立体标记。最优评分无法证明实际原子来源、机理或立体构型。

| Interface · 接口 | Mapping by default · 默认尝试映射 | Supplied maps only · 只使用现有编号 |
| --- | --- | --- |
| Python | `check(rxn).center`, `reaction_center(rxn)`, `map_reaction(rxn)` | `check(rxn, auto_map=False)`, `reaction_center(rxn, auto_map=False)` |
| JavaScript | `mapReaction(rxn)`, `checkReaction(rxn).center` | `reactionCenter(rxn, { autoMap: false })` |
| CLI | `ochem check <reaction>` | `ochem check <reaction> --no-map` |
| MCP | `check_reaction` | Pass `"auto_map": false` to `check_reaction` |

Built-in mapping runs offline without a model. The optional `ochem research --map` workflow uses Chython. 内置映射无需额外模型。研究包中的 `ochem research --map` 使用可选的 Chython 模型。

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

`ochem stereo`, `ochem research` and their MCP equivalents use the optional RDKit dependency. Install it with `pip install "organic-chemistry-reaction[rdkit]==2.8.0"`.

`ochem stereo`、`ochem research` 及对应 MCP 工具需要 RDKit。安装 `[mapping,reshiki]` 可同时启用自动映射和可编辑反应图。

### Local research bundle · 离线研究包

```bash
python -m pip install "organic-chemistry-reaction[mapping,reshiki]==2.8.0"
ochem research "CCBr.[OH-]>>CCO.[Br-]" --map --reshiki --nmr -o example.zip
ochem research --verify example.zip
```

The ZIP includes a replayable workflow, a report, predictions and editable RSK schemes. The model ranks 20 teaching families from known reaction endpoints. Review automatic atom assignments and predicted NMR shifts before use. See the [workflow guide](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/docs/research.md).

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

- **NVKChem renderer**: `pip install "organic-chemistry-reaction[nvkchem]==2.8.0"`, then `ochem render "CC(=O)O" --nvkchem -o acetic.svg`. The package points the renderer at the Python it is installed in.
  **NVKChem 画风**：装上 `[nvkchem]` 后可用 `--nvkchem`，会自动使用本包所在的 Python。
- **ChemDraw readback** (`ochem cdxml --check`, `ochem read` for `.cdx` / `.cdxml` / Office files, `ochem chemdraw …`) needs the ChemDraw Skill runtime from the [GitHub repository](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction#chemdraw-skill); set `OCG_CHEMDRAW_CDX` to its `cdx.py`. Exporting CDXML itself needs nothing extra.
  **ChemDraw 读回核对**需要仓库里 ChemDraw Skill 的运行环境；导出 CDXML 本身不需要。

## License · 许可

Code is [AGPL-3.0-only](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSE); prose and figures (README, docs, SKILL.md) are [CC BY-SA 4.0](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSE-CC-BY-SA-4.0.txt). [LICENSING](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSING) lists which files fall under which. Anyone who runs a modified version as a network service must offer its source to that service's users.

代码采用 AGPL-3.0-only，文字与图示采用 CC BY-SA 4.0，逐文件划分见 LICENSING。把修改后的版本作为网络服务提供时，须向用户提供对应源码。
