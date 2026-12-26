# Changelog · 更新说明

## 2.10.0 · 2026-12-26

- 离线自动映射支持每侧 2048 个显式原子，原上限为 256。长链图可按原子编号定位。分支搜索、环匹配和对称性检查使用显式栈，重复组分共享经过验证的配对信息。MCP 的 `check_reaction` 接受最多 65,536 个字符，便于回读带编号反应。
- 同分方案优先保留碳骨架、烷基与 O/N/S 的连接。576 条酰基转移与环醚开环构造样例中，首选编辑吻合数由 482 提高到 576，188 条仍有不同的并列假设。另有 60 步内部教学参考，严格一致 57 步、允许对称换号后一致 60 步。
- The offline mapper now supports 2,048 explicit atoms per side. New chain and ring searches certify minimum edit costs for eligible rearrangements. Local views on large structures follow a chosen map number while JSON exports retain every atom pair. [Benchmarks and limits · 测量与限制](docs/mapping-210.md)

- 工作台和独立应用可以点选原子，查看它在不同映射方案中的产物位置。可模拟指定的同位素去向并导出 JSON。新功能同时支持 Python、CLI、批处理与 MCP。已有编号仍按原样保留。
- 多环缩扩环增加有界的局部匹配和整体复核。覆盖 4 至 10 元环的 168 条构造样例中，完成映射的从 v2.9.0 的 0 条增至 168 条。未能确认最低代价时仍然返回 `search_limit`。
- Follow an atom across alternatives, inspect edit costs and test a hypothetical isotope label. The new ring pass checks whether local minimum-cost paths can coexist in a single assignment. [Methods and limits · 方法和边界](docs/mapping-inspector.md)

- 自动映射按已固定的键、跨越搜索边界的键和剩余键分别计算最低代价。在 256 碳的直链变单支链样例上，可在原搜索预算内返回经验证的并列候选。相同旁观分子的写法、方向和排列可以不同。
- 分子描述符在一次调用内共享环、官能团和邻接信息。潜在立体中心的判断追踪远端支链和同位素，消除部分芳环和笼状结构的编号歧义。单环识别和弯箭头绘制减少了重复计算。
- The mapper tracks unavoidable edits across the search frontier and checks interchangeable fragments before expanding them. Molecular perception now resolves distant substituents and isotope labels, with fewer repeated graph traversals. [Benchmarks and limits · 测试与限制](docs/engine-performance.md)

## 2.9.0 · 2026-12-26

- 自动映射上限从每侧 64 个显式原子提高至 256 个。搜索同时使用两侧的原子环境和键数下界，必要时从产物侧重试。预算内无法确认最低代价时仍会明确跳过。
- 显式氢转移和未配对电子变化分别评分。仅在证明对称等价时合并编号方案。Python 使用 `symmetry_collapsed`，JavaScript、CLI 和 MCP 使用 `symmetryCollapsed`。合并后仍有并列候选才标记 `ambiguous`。
- 实测 210 条教学反应中有并列方案的从 179 条减少至 23 条。60 步内部参考中，首选反应中心严格匹配从 48 步提高至 57 步，允许对称等价编号后从 58 步提高至 60 步。[复现方法与局限](docs/research.md)
- The offline mapper now accepts up to 256 explicit atoms per side. It scores explicit hydrogen transfers and unpaired electrons separately, groups proven symmetry equivalents and retries difficult searches from the product side.
- The app and playground distinguish interchangeable numbering from competing changes, and allow scrolling to inspect long structures. The bounded solver can decline difficult inputs. Internal reference agreement does not establish experimental atom origins.

## 2.8.0 · 2026-12-26

### 中文

- `ochem check`、Python、JavaScript、MCP 和工作台默认尝试为未编号反应离线匹配原子。输入 `CCBr.[OH-]>>CCO.[Br-]` 即可定位 C2–Br3 断裂和 C2–O4 成键。无需下载映射模型。
- 返回可复用的映射 SMILES、两侧原子索引、来源和至多三个同分备选。App 和工作台能在图上对比不同方案。原有编号即使不全也原样保留。
- **兼容性**。需要 v2.7 的只读编号行为时，用 `ochem check --no-map`、Python 或 MCP 的 `auto_map=False`、JavaScript 的 `autoMap:false`。研究包的 `ochem research --map` 继续使用独立的 Chython 模型。
- **边界**。每侧至多 64 个显式原子节点。不守恒、显式原子清单不同或未能在预算内证实最低代价时跳过自动映射。推断的配对不能证明原子来源或实际机理。详见[方法与限制](docs/research.md)。

### English

- Paste unnumbered reaction SMILES into the workbench, or use Python `reaction_center`, JavaScript `reactionCenter`, CLI or MCP. The offline engine proposes atom maps and reports net changes without an external model.
- Python `map_reaction` and JavaScript `mapReaction` return reusable mapped SMILES, atom pairs, provenance and up to three equal-cost alternatives. Compare candidates in the app and playground.
- **Compatibility**. Existing maps, including partial ones, take precedence. To use only supplied maps, pass `--no-map`, `auto_map=False` in Python, `auto_map: false` in MCP or `autoMap: false` in JavaScript. The optional Chython research workflow is separate.
- **Scope**. Each side may contain up to 64 explicit graph atoms. The search requires conservation and matching element and isotope inventories. It declines when it cannot establish the minimum cost within its budget. A proposed assignment does not establish atom origins or a physical pathway.

## 2.7.0 · 2026-12-26

### 中文

- 新增反应中心分析。Python 的 `reaction_center(rxn)` 与 `check(rxn).center`、JavaScript 的 `reactionCenter(rxn)`、CLI 的 `ochem check`、批处理和 MCP 的 `check_reaction` 共用同一引擎。列出成键、断键、键级、形式电荷、附带氢数、非键电子和未配对电子的变化。
- 工作台和 App 在反应两侧标出变化位置，按连通分量分隔物种。映射不全时只比较共同编号的原子。无共有编号、同位素错配或编号重复时不推测原子对应关系。
- 隐藏、进场和离场的物种参与价键与映射检查。跨帧复用编号须保留元素和同位素。单电子不能直接当作孤对。只标记旁观离子时，弯箭头建议会检查未编号片段的变化。
- 配平引擎使用精确有理数判断必需物种能否同时取得正系数。系数不唯一时提供不同的守恒示例。修正重复补全式、同位素丢失及只配出介质自身反应的问题。

### English

- Compare net changes in mapped reactions using Python `reaction_center(rxn)` or `check(rxn).center`, JavaScript `reactionCenter(rxn)`, CLI and batch checks, or MCP `check_reaction`. Reports include bond edits, formal charges, attached hydrogens, nonbonding and unpaired electrons.
- The app and playground highlight the same mapped sites on both sides. Partial coverage is explicit. The engine does not assign missing maps or infer a mechanism or stereochemistry from endpoint changes.
- Verification now checks hidden, entering and exiting species and tracks isotope identity across gaps. Arrow suggestions check for changes outside the mapped atoms before reporting an unchanged step.
- Balancing now checks positive feasibility with exact rational arithmetic, supplies examples for ambiguous systems and handles tracers, repeated completions and solvent-only artifacts more reliably.

## 2.6.0 · 2026-12-26

- 新增中英文离线推电子练习。19 个专题提供 67 道练习、143 根参考箭头，支持逐根查看、键级与形式电荷对照、提示和本地错题复习。入口在专题库、工作台和独立 App。
- 补齐 4 个专题的英文规格。修正羟醛缩合、烯烃加 HBr 和 Diels–Alder 讲解中的电子总数，调整 SN2 中叠氮根的朝向。NVKChem 现在保留鱼钩方向，仅在单电子转移时使用虚线。
- Added offline arrow practice in English and Chinese with 67 exercises, 143 reference arrows, per-arrow explanations and local review. The library, playground and app link to the trainer.
- Completed four English topic specifications, corrected three electron totals and reoriented the SN2 donor. NVKChem now preserves fishhook orientation and reserves dashed arrows for explicit single-electron transfer.

## 2.5.0 · 2026-12-24

### 中文

**新增**

- **14 个机理专题，共 22 个**：SN1、SN2、E1、E2、环氧化物酸性开环、Grignard、Wittig、Claisen、Michael、Cannizzaro、Friedel–Crafts 酰基化、硼氢化–氧化、自由基溴代、Beckmann。共 64 帧、106 根弯箭头，370 / 370 项核验通过。每个专题都有离线页面、ChemDraw 文件和核验报告。
- **自动配平**：`ochem balance` 求化学计量数，补出漏写的小分子（标 `*`），并可按酸性或碱性介质配平氧化还原。仓库的 210 个教学反应里，130 个有两种以上产物；藏掉最小的产物后，凡是清单收录的小分子（112 个）都补回为第一个答案，其余的会提议同组成的小分子（2 个）或说明还差什么组成（16 个）。独立 App 在反应不守恒时也会给出建议。
- **弯箭头建议**：`ochem arrows` 和 `ochem draft` 由相邻两帧的键与电子变化推出弯箭头，列出备选并自动核验。19 份专题规格的 68 步里，67 步有答案且通过核验。
- **不装 ChemDraw 也能读 MOL、SDF 和 RXN**（V2000 与 V3000）。RDKit 写出的 2836 个测试结构全部能读入。
- **带类型的 Python 接口**：`analyze`、`check`、`balance`、`verify`、`draft`、`render` 等函数共用一个引擎进程，简单的调用每次约 0.2 毫秒（原来约 65 毫秒）。Jupyter 里直接显示结构图。`ochem()` 用法不变。
- **`ochem batch`**：一个进程处理整张 CSV 或 SDF，某一行出错不影响其他行。
- **MCP 服务器**增至 24 个工具（远程 23 个），新增 `balance_reaction`、`suggest_arrows`、`draft_mechanism`，参数逐项检查，可以取消，慢查询不再堵住其他调用。
- 反应分类由 12 类增至 20 类，把握不足时拒绝回答。

**修正**

- **自由基步骤真正得到核验。** 2.4.0 遇到单电子箭头就跳过整步，却算作通过。现在每根鱼钩箭头按一个电子记账，审查用的 7 个错误自由基步骤全部被拦下，5 个正确步骤照常通过。
- **比较整帧，不只比较带编号的原子。** 以前正丙基变成异丙基不会被发现。
- **报告写明哪些项目没有核验**，不再把跳过的项目算作通过。
- **立体化学检查改为比较空间排列**，不再比较 R/S 标签。没有可判断的中心时，`--expect inversion` 不再返回“通过”。
- 稠环芳烃（芘、苝、晕苯等）、砜和磺酰胺的杂化、多种 N/O 环境的 TPSA、酮与硫酯等官能团，以及碳烯和氮烯的未成对电子都已改正。元素表补上了镧系、Hf、Ta、Re 等元素。
- 核验结果不再随芳环 SMILES 的书写顺序变化。
- 规格文件的 `id` 不能再把文件写到输出目录之外。

**升级时请注意**

- 以前能通过的规格现在可能报错：自由基步骤少画了鱼钩箭头、没有编号的原子未画箭头就换了连接、最后一帧的箭头推出不可能的结构。`checkArrows: false` 仍可关闭某一帧的箭头核对，但报告会写明。
- `ochem` 不再忽略不认识的选项，会返回退出码 1。
- `ochem stereo` 在预期无法判断时返回退出码 2。
- MCP 工具不再把字符串 `"true"` 当作布尔值。
- `ochem read` 读 `.mol` 和 `.sdf` 时改用内置读取器，结果里不再有 InChI、InChIKey 和构型标记；需要时加 `--chemdraw` 走原来的路线。

**局限**：引擎仍不保存 R/S 和 E/Z，图中没有楔形键，遇到带构型标记的 SMILES 会明确提示。配平和箭头建议只说明账目对得上，不能证明反应或机理成立。专题页面本身仍是中文。

### English

**Added**

- **14 mechanism topics, 22 in all**: SN1, SN2, E1, E2, acidic epoxide opening, Grignard, Wittig, Claisen, Michael, Cannizzaro, Friedel–Crafts acylation, hydroboration–oxidation, radical bromination and Beckmann. 64 frames, 106 curved arrows, 370 of 370 checks passed. Each has an offline page, a ChemDraw file and a report.
- **Automatic balancing**: `ochem balance` finds the coefficients, proposes missing small molecules (marked `*`) and balances redox reactions in acid or base. Of the repository's 210 teaching reactions, 130 have two or more products. With the smallest one hidden, every product in the list of small molecules (112) came back as the first answer; for the others it proposed an isomer (2) or said which formula is missing (16). The offline app also shows suggestions for an unbalanced reaction.
- **Curved-arrow suggestions**: `ochem arrows` and `ochem draft` derive arrows from the bond and electron changes between frames, list the alternatives and verify the result. 67 of the 68 steps in the 19 topic specifications get an answer that verifies.
- **MOL, SDF and RXN files without ChemDraw** (V2000 and V3000). All 2,836 test structures written by RDKit are read.
- **Typed Python API**: `analyze`, `check`, `balance`, `verify`, `draft`, `render` and more share one engine process, so a simple call takes about 0.2 ms instead of about 65 ms. Structures display in Jupyter. `ochem()` works as before.
- **`ochem batch`**: one process for a whole CSV or SDF file; a bad row fails alone.
- **MCP server** with 24 tools (23 remotely). New: `balance_reaction`, `suggest_arrows`, `draft_mechanism`. Arguments are checked, calls can be cancelled, and a slow lookup no longer blocks the others.
- Reaction classification covers 20 families instead of 12 and abstains when unsure.

**Fixed**

- **Radical steps are really verified.** 2.4.0 skipped every step with a single-electron arrow and counted it as passed. Each fishhook now moves one electron in the ledger. All 7 wrong radical steps from the audit are rejected, and the 5 correct ones still pass.
- **The whole frame is compared, not only numbered atoms.** Before, n-propyl could turn into isopropyl unnoticed.
- **The report says what was not checked** and no longer counts skipped checks as passed.
- **The stereochemistry check compares geometry**, not R/S labels. `--expect inversion` no longer passes when there is no centre to judge.
- Corrected: fused aromatics such as pyrene, perylene and coronene; hybridisation of sulfones and sulfonamides; TPSA of many N and O environments; functional groups such as ketone and thioester; unpaired electrons of carbenes and nitrenes. The element table now has the lanthanides, Hf, Ta, Re and others.
- Verification no longer depends on the order in which an aromatic ring is written.
- The `id` of a specification can no longer place files outside the output folder.

**When you upgrade**

- Specifications that passed before may fail now: radical steps with missing fishhooks, unnumbered atoms that change their connections without an arrow, and arrows on the last frame that lead to an impossible structure. `checkArrows: false` still turns the arrow check off for a frame, but the report says so.
- `ochem` returns exit code 1 for unknown options instead of ignoring them.
- `ochem stereo` returns exit code 2 when the expectation cannot be tested.
- MCP tools no longer accept the string `"true"` as a boolean.
- `ochem read` uses the built-in reader for `.mol` and `.sdf`, so the result has no InChI, InChIKey or stereo marks; `--chemdraw` keeps the old route.

**Limits**: the engine still does not store R/S or E/Z and draws no wedge bonds; it says so when a SMILES has stereo marks. Balanced equations and suggested arrows show that the bookkeeping works, not that a reaction or mechanism is real. The topic pages are in Chinese.

Earlier versions: see the [releases](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases). · 更早的版本见 [Releases](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases)。
