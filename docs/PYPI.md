# Organic Chemistry Reaction · 有机化学图解

**Every curved arrow must balance the atom and electron ledger.**
**每一根弯箭头，都要对得上原子账。**

A zero-dependency engine that checks organic reaction mechanisms frame by frame (valence, element, charge and electron conservation, and the bond changes each curved arrow implies), draws skeletal structures as SVG, writes self-contained offline mechanism pages and editable CDXML, and serves all of it to AI agents through an MCP server (24 tools, 3 prompts) and an Agent Skill.

这套零依赖引擎逐帧核对价键、元素、电荷与电子守恒，并检查每根弯箭头推出的键级变化是否与下一帧一致。它可以把结构式画成 SVG，生成可离线打开的单文件机理页和可编辑的 CDXML。AI 智能体可通过 MCP 服务器（24 个工具、3 个提示词）和 Agent Skill 调用这些功能。

**[New in 2.10.0](https://pypi.org/project/organic-chemistry-reaction/2.10.0/)** · The offline mapper accepts up to 2,048 explicit atoms per side. [Try a long-chain substitution](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/index.html?example=large#reactions), compare tied mappings or simulate an isotope destination. The search is bounded. A label you supply as a hypothesis cannot establish an experimental atom origin.

**2.10.0 将自动映射上限提高到每侧 2048 个显式原子。** 在[长链取代示例](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/index.html?example=large#reactions)中跳转到 O2048，查看成键位置。也可以对比酯化中的两种氧来源，模拟同位素标记并导出映射。搜索仍有预算限制，模拟标记仅用于检验假设。

![Long-chain substitution with 2,048 atoms per side · 2048 原子长链取代](https://raw.githubusercontent.com/FelixJiashengFu/Organic-Chemistry-Reaction/v2.10.0/docs/assets/mapping-2100-en.png)

[Live site · 在线目录](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/) · [GitHub](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction) · [English README](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/README.en.md) · [中文说明](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/README.md)

[Practice arrow pushing](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/) in English or Chinese across 67 exercises. The [offline trainer, app and six-example kit](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/tag/v2.10.0) are separate downloads.

打开[推电子练习](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/)即可试做 67 道双语题。[离线练习页、独立 App 与六案例研究包](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/tag/v2.10.0)可单独下载。[更新说明](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/v2.10.0/CHANGELOG.md)

## Install · 安装

Use Python 3.10+ with Node.js 18+ on your PATH. 已安装 Node.js 18 以上版本时，使用 Python 3.10 以上版本运行以下命令。

```bash
python -m pip install organic-chemistry-reaction==2.10.0
```

To include Node in the installation, use the following command instead. 也可以使用下方命令同时安装 Node。

```bash
python -m pip install "organic-chemistry-reaction[node]==2.10.0"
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

ethene = map_reaction("C=C.BrBr>>BrCCBr")
print(ethene.symmetry_collapsed, ethene.ambiguous)  # True False
ester = map_reaction("CC(=O)O.CCO>>CC(=O)OCC.O")
print(ester.ambiguous)                              # True
print(ester.reaction, *ester.alternatives, sep="\n")

chain = "C" * 2046
large = reaction_center(chain + "Br.[OH-]>>" + chain + "O.[Br-]")
print(large.matched, large.maps)                    # 2048 (2046, 2047, 2048)

trace = map_reaction("CC(=O)O.CCO>>CC(=O)OCC.O", probe_map=4, probe_index=1)
print(trace.analysis.destinations[3].components)     # (1, 0)
print(trace.analysis.probe.center.mapping.ambiguous)  # False
```

For bromoethane and hydroxide, C2–Br3 breaks and C2–O4 forms. The negative formal charge moves from O4 to Br3. The engine matches four atoms, of which three change. Use `reaction_center(rxn)` for the center alone or `map_reaction(rxn)` for the mapping.

在溴乙烷与氢氧根的例子中，C2–Br3 断裂，C2–O4 形成，负电荷从 O4 转移到 Br3。引擎为 4 个原子配对，其中 3 个发生变化。需要单独读取反应中心或映射时，可分别调用 `reaction_center(rxn)` 和 `map_reaction(rxn)`。

[Benchmarks and reproduction · 实测与复现](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/v2.10.0/docs/mapping-210.md) · [Atom tracing · 示踪与接口](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/v2.10.0/docs/mapping-inspector.md)

| Python | Result · 结果 |
| --- | --- |
| `center.mapping.source`, `center.mapping.reason` | `inferred` (自动推断), `provided` (输入提供) or `none` (未获得映射). Check `reason` for skipped searches. 跳过映射时可查看原因。 |
| `center.mapped_reaction`, `center.mapping.reaction` | The same mapped reaction SMILES, or `None` if unavailable. 两者都返回带编号的反应式，无法映射时为 `None`。 |
| `center.mapping.pairs` | Each pair includes `map`, `el` and zero-based indices `left` and `right`. 每对原子记录映射号、元素及两侧从 0 开始的原子索引。 |
| `center.mapping.symmetry_collapsed` | True when the engine has proved assignments interchangeable and grouped them. 为真时，引擎已证明部分映射等价并将其合并。JavaScript 和 MCP 使用 `center.mapping.symmetryCollapsed`。 |
| `center.mapping.ambiguous`, `center.mapping.alternatives`, `center.mapping.truncated` | `ambiguous` is true if several equally scored optima remain after grouping. The engine lists up to three alternatives. `truncated` flags possible omissions. 合并后仍保留多个等代价最优方案时，`ambiguous` 为真。主方案外最多列出 3 个备选。若 `truncated` 为真，列表可能不全。 |
| `center.mapping.analysis` | With `explain_mapping=True`, successful inference includes edit costs, common and variable sites, and destination indices for each returned candidate. 可按需返回已列出方案的代价、共同位点、可变位点和原子去向。 |
| `center.mapping.analysis.probe` | `probe_map=4, probe_index=1` assumes the second candidate's destination for atom 4 and repeats the search after labeling. 这是假设模拟，不能作为真实原子来源的独立证据。 |
| `center.matched`, `center.maps` | Count of shared atom maps and tuple of changed map numbers. 前者是共有映射号数量，后者是参与变化的映射号元组。 |
| `center.bonds` | Tuple of `BondChange` records with `kind`, endpoint `maps` and bond orders `before` and `after`. 每项记录变化类型、两端的映射号和前后键级，0 表示无键。 |
| `center.atoms` | Tuple of `AtomChange` records with `map`, `el`, `isotope` and states `before` and `after`. Each state has `charge`, `h`, `nonbonding` and `unpaired`. H counts exclude separate H atoms. Unknown electron counts are `None`. 每项含映射号、元素、同位素及前后的形式电荷、附带氢数、非键电子数和未配对电子数。氢数不含单独列出的 H 原子，无法确定的电子数为 `None`。 |

**Check coverage and ambiguity separately.** Ethene bromination and Fischer esterification both return `status=complete`, indicating full mapping and balance. Exchanging equivalent carbon or bromine atoms in ethene bromination gives one grouped result. Esterification remains ambiguous because two assignments disagree on which oxygen entered the water. A `partial` result can miss changes. With `unmapped` there are no shared map numbers. With `invalid` a structure or map failed validation. Empty results in either case are inconclusive.

**分开查看覆盖范围和歧义。** 乙烯加溴和 Fischer 酯化都返回 `status=complete`，表示映射完整且反应式守恒。乙烯加溴中，交换等价碳或溴的编号只得到一种反应图。酯化中，两种方案给出了水中氧原子的不同来源，所以 `ambiguous` 仍为真。`partial` 可能遗漏变化。`unmapped` 表示没有共有的映射号，`invalid` 表示结构或映射有误，后两种情况下无法判断变化。

**When inference runs.** Both sides must be valid, balanced and unnumbered. The engine preserves even partial input maps without filling gaps. Explicit atoms must match by element and isotope. A separate `[H]` counts as one vertex, so `[H]O[H]>>O` returns `atom_inventory` despite balancing. The long-chain example pairs 2,048 atoms. Above 2,048 explicit atoms per side the mapper returns `size_limit`. Even smaller cases can return `search_limit` without an assignment if the engine cannot certify the minimum cost within its search budget.

**推断条件。** 仅当反应式守恒、结构有效、反应物和产物均未编号时才尝试。已有编号原样保留，不补齐部分映射。显式原子必须按元素与同位素逐一对应。单独列出的 `[H]` 算一个节点，因此 `[H]O[H]>>O` 虽然守恒，仍会返回 `atom_inventory`。上面的长链示例匹配了 2048 个原子。单侧超过 2048 个显式原子时返回 `size_limit`，上限内也可能因无法在预算内确认最低代价而返回 `search_limit`，此时不提供配对。

Breaking and forming bonds to explicit H atoms costs less than changing heavy-atom connectivity. For `[H]Cl.N>>[Cl-].[H][NH3+]`, the mapper tracks H1 from Cl2 to N3. It skips symmetry grouping when stereo markers are present or equivalence cannot be proved within budget. Output preserves the reagent field and stereo markers. The score cannot establish actual atom origins, mechanism or stereochemistry.

显式氢参与的成键与断键代价低于重原子之间的成键与断键。例如 `[H]Cl.N>>[Cl-].[H][NH3+]` 中，H1 从 Cl2 转移到 N3。输入含立体标记或无法在预算内证明等价时，跳过对称合并。输出保留试剂字段和立体标记。最优评分无法证明实际原子来源、机理或立体构型。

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

`ochem stereo`, `ochem research` and their MCP equivalents use the optional RDKit dependency. Install it with `pip install "organic-chemistry-reaction[rdkit]==2.10.0"`.

`ochem stereo`、`ochem research` 及对应 MCP 工具需要 RDKit。安装 `[mapping,reshiki]` 可同时启用自动映射和可编辑反应图。

### Local research bundle · 离线研究包

```bash
python -m pip install "organic-chemistry-reaction[mapping,reshiki]==2.10.0"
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

- **NVKChem renderer**: `pip install "organic-chemistry-reaction[nvkchem]==2.10.0"`, then `ochem render "CC(=O)O" --nvkchem -o acetic.svg`. The package points the renderer at the Python it is installed in.
  **NVKChem 画风**：装上 `[nvkchem]` 后可用 `--nvkchem`，会自动使用本包所在的 Python。
- **ChemDraw readback** (`ochem cdxml --check`, `ochem read` for `.cdx` / `.cdxml` / Office files, `ochem chemdraw …`) needs the ChemDraw Skill runtime from the [GitHub repository](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction#chemdraw-skill); set `OCG_CHEMDRAW_CDX` to its `cdx.py`. Exporting CDXML itself needs nothing extra.
  **ChemDraw 读回核对**需要仓库里 ChemDraw Skill 的运行环境；导出 CDXML 本身不需要。

## License · 许可

Code is [AGPL-3.0-only](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSE); prose and figures (README, docs, SKILL.md) are [CC BY-SA 4.0](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSE-CC-BY-SA-4.0.txt). [LICENSING](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/main/LICENSING) lists which files fall under which. Anyone who runs a modified version as a network service must offer its source to that service's users.

代码采用 AGPL-3.0-only，文字与图示采用 CC BY-SA 4.0，逐文件划分见 LICENSING。把修改后的版本作为网络服务提供时，须向用户提供对应源码。
