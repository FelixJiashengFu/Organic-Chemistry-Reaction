---
name: organic-chemistry-graph
description: 把有机反应机理画成逐帧核验过的单文件交互 HTML（骨架式 SVG、红色弯箭头、⊕/⊖、孤对电子、追踪圈），并用脚本核对每个结构的价键与电子账、每一步的元素/电荷/电子守恒、以及弯箭头推出的键级变化是否与下一帧一致。也能单独分析 SMILES（分子式、分子量、不饱和度、自由基）、画结构式 SVG、检查守恒并自动配平、由相邻两帧推出弯箭头、起草机理规格、核对构型翻转或保持，把核验过的机理导出成 ChemDraw 可编辑的 CDXML 并读回比对，或读出 .mol/.sdf/.rxn/.cdxml/.cdx 里的结构。用户说“画机理”“弯箭头”“反应机理图解”“推电子”“这一步电荷守恒吗”“画个结构式”“检查这个反应配平”“帮我配平”“arrow pushing”“draw the mechanism”“导出 ChemDraw / cdxml”，或给出一道有机机理题、合成路线题时使用。
license: AGPL-3.0-only（代码）与 CC-BY-SA-4.0（文字），见 LICENSING
metadata:
  version: 2.10.0
  homepage: https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/
---

# Organic Chemistry Graph｜有机化学图解

“每一根弯箭头，都要对得上原子账。” 这个 skill 提供一个零依赖的机理引擎（`scripts/ochem.mjs`，Node ≥ 18 或 Deno），以及本库的绘图规则。

## 何时用哪个命令

| 需求 | 命令 |
|---|---|
| 核对一个结构 / SMILES | `node scripts/ochem.mjs analyze "<SMILES>"` |
| 官能团、TPSA、IR 与 pKa 参考 | `node scripts/ochem.mjs groups "<SMILES>"` |
| 比较两个分子相似度与差异 | `node scripts/ochem.mjs compare "<SMILES_A>" "<SMILES_B>"` |
| 画一个结构式 | `node scripts/ochem.mjs render "<SMILES>" -o out.svg [--hl 1:purple] [--maps]` |
| 比较映射与模拟示踪 | `node scripts/ochem.mjs check "CC(=O)O.CCO>>CC(=O)OCC.O" --explain`。从 `center.mapping.analysis` 读取不同方案的代价、共同位点和原子去向。改用 `--probe 4 --probe-index 1` 可按第二个方案假设 O4 的去向后加标重算。这是条件模拟，不能作为独立实验验证。 |
| 核验整条机理并导出第 2 帧 | `node scripts/ochem.mjs frame spec.json --frame 2 -o step.svg` |
| 自动映射与反应中心 | `node scripts/ochem.mjs check "CCBr.[OH-]>>CCO.[Br-]"`。读取 `center.mapping.source` 与 `reaction`，再看 `center.bonds` 和 `atoms`。已有编号原样保留。只有 `complete` 表示守恒且图中原子都有对应。自动映射每侧最多 2048 个显式原子，有搜索预算。`symmetryCollapsed` 表示合并了对称等价编号。自动推断须复核，尤其是 `ambiguous` 或 `truncated` 为真时。加 `--no-map` 可关闭推断。 |
| 检查反应式配平 | `node scripts/ochem.mjs check "反应物>>产物"`（如 `"CC(=O)O.OCC>>CC(=O)OCC.O"`；带试剂写 `"反应物>试剂>产物"`）；不守恒时 `suggestion` 给出补法 |
| 自动配平，找漏掉的小分子 | `node scripts/ochem.mjs balance "CC(=O)O.OCC>>CC(=O)OCC"`；氧化还原加 `--acid` 或 `--base` |
| 核对构型翻转 / 保持、E/Z（需要 RDKit） | `node scripts/ochem.mjs stereo "C[C@@H:1](Br)CC.[OH-]>>C[C@H:1](O)CC.[Br-]" --expect inversion` |
| 起草机理规格（弯箭头自动推出） | `node scripts/ochem.mjs draft "[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]" -o spec.json` |
| 由相邻两帧推出弯箭头 | `node scripts/ochem.mjs arrows spec.json --frame 1`（不写 `--frame` 时每一步都推） |
| 核验整条机理 | `node scripts/ochem.mjs verify spec.json` |
| 生成机理页 | `node scripts/ochem.mjs page spec.json -o out.html`（核验通过时页内带 `.cdxml` 下载） |
| 导出 ChemDraw 可编辑文件 | `node scripts/ochem.mjs cdxml spec.json -o out.cdxml [--frame 2,3] [--check]`；单个分子把 spec.json 换成 SMILES |
| 读 MOL / SDF / RXN / ChemDraw / Office 文件里的结构 | `node scripts/ochem.mjs read library.sdf`（前三种内置，其余需要 ChemDraw Skill） |
| 一次处理很多分子或反应 | `node scripts/ochem.mjs batch --op analyze --input molecules.csv --column smiles -o out.jsonl` |
| 调用 ChemDraw Skill 的其他功能 | `node scripts/ochem.mjs chemdraw <cdx.py 参数>`，如 `chemdraw doctor --text` |

路径相对于本 skill 目录。Deno：`deno run -A scripts/ochem.mjs …`。每个命令的选项：`ochem <命令> --help`；写错或多余的参数会报错，不会被忽略。命令输出 JSON，都能用 `-o` 写进文件（`research` 的 `-o` 是 `.zip`）；不带 `-o` 时 `render`、`frame` 输出 SVG 文本，`cdxml <SMILES>` 输出 CDXML 文本。`-o` 的上级目录不存在时自动创建，输出里的 `bytes` 是实际写入文件的字节数。退出码：0 成功，1 用法或输入错误，2 核验未通过 / 反应不守恒 / 配不平 / 推不出箭头 / 预期的构型没得到检验（此时 stdout 仍是完整的 JSON 报告）。

写 SMILES 的地方也可以给 `.mol` / `.sdf` 文件（多个结构时加 `--record N`），写反应的地方也可以给 `.rxn` 文件。内置解析器只读连接方式：楔形键没有读入，`warnings` 或 `source.notes` 里会说明，照实转述；要构型时用 `read --chemdraw`，或让用户给带 `@` 的 SMILES。

需要 NVKChem 图时，在本地 CLI 的 `render`、`frame` 或 `page` 后追加 `--nvkchem`。用 Python ≥ 3.10 安装 `nvkchem==1.0.6`，可用 `OCG_NVKCHEM_PYTHON` 指定解释器。`frame` 从 1 开始编号。`page --nvkchem` 内嵌可切换的 OCG 和 NVKChem 图，支持离线下载每帧 SVG。机理核验失败时不可用 `--force` 跳过。二配位 Br⁺ 的上游校验差异会单独提示。

本地 stdio MCP 的 `render_structure`、`build_mechanism_page` 支持 `"renderer": "nvkchem"`。生成双视图时不传 `force`，检查返回的 `rendererWarnings`。默认使用 `ocg`，HTTP 和 SSE 只支持 `ocg`。

## 与 ChemDraw Skill 的分工

仓库 `chemdraw/` 里合并了 ChemDraw Skill（同时提供 `chemdraw`、`chemdraw-figures` 两个 skill）。本 skill 管**机理成不成立**：电子账、弯箭头核验、交互页面；需要**出版级、可在 ChemDraw 里改的图**时交给它：

- 用户要 `.cdxml`、要在 ChemDraw 里改、要交作业 / 投稿用的图：先 `verify` 通过，再 `cdxml … --check`。`--check` 用 ChemDraw Skill 把每个结构读回、按 InChIKey 与规格比对；报告 `matched/expected` 和失败项，不要说“已核对”除非 `ok` 为 true。带 `note` 的项是读回时从二维几何多出的 E/Z（规格没写立体），照实转述。
- 期刊 / 课题组样式（ACS 1996、JACS、Angew……）、从图片或 PDF 识别结构、Markush、Office 里的 ChemDraw 对象、HRMS / NMR 报告：改用 `chemdraw` skill（或 `ochem chemdraw …`），按它的 SKILL.md 走。
- 用户给了 ChemDraw 文件、要据此写机理：`read` 拿到每个结构的 SMILES 和电子账，再加映射号写进规格。
- `cdxml --check`、`chemdraw`，以及用 `read` 读 `.cdxml` / `.cdx` / Office 文件，需要 ChemDraw Skill 的 Python 运行环境（`.mol` / `.sdf` / `.rxn` 不需要）；缺失时命令会报出安装方法（仓库根目录 `npm run chemdraw:install`），先问用户再装。导出本身不需要。

## 画机理的流程

1. **读规则**：先读 [references/conventions.md](references/conventions.md)（弯箭头、追踪圈、分层、术语）和 [references/spec-format.md](references/spec-format.md)（规格 JSON）。可参考完整示例 [assets/fischer-esterification.json](assets/fischer-esterification.json)。
2. **核对结构**：对起始物、每个中间体、产物跑 `analyze`；对总反应跑 `check`，不守恒就用 `balance` 找出漏了什么。不要凭记忆写分子式。能把每一帧写成带映射号的 SMILES 时，先用 `draft "帧1>>帧2>>帧3" -o spec.json` 起草，再补标题、讲解和文献；已有各帧、只差箭头时用 `arrows`。
3. **写规格**：
   - 每帧列出体系里的 **全部** 物种（含催化剂、水、抗衡离子），守恒才能逐帧算平；
   - 参与成键 / 断键的原子都加 **映射号**，转移的 H 写成显式 `[H:n]`；映射号整条机理不变；
   - 弯箭头：`from` 是这对电子现在的位置——孤对（`"物种:映射号"`）或键（`["物种:a","物种:b"]`）；`to` 是去处——一个原子（孤对出发：与这个原子成键；键出发：只能是键自己的一端，电子对成为它的孤对）或键位置 `[P, X]`（成为 P–X 键，原来没有键就是新键）。
   - **从键出发、去与别的原子 X 成键，必须写 `to: [端点, X]`**：先写源键里与 X 成新键的那一端，再写 X。例：丙烯 C1=C2 的 π 电子进攻 HBr 的 H3、H 加到 C1：`{"from": ["ene:1","ene:2"], "to": ["ene:1","hbr:3"]}`；写成 `"to": "hbr:3"` 看不出是哪一端成键，`verify` 直接报错（不按画面远近去猜）。异裂（离去基团带走电子）写 `to` = 键里拿走电子的那一端，如 `{"from": ["s:2","s:3"], "to": "s:3"}`。完整写法表见 conventions.md §3；
   - 单电子（自由基）步骤用 `"kind": "single"`，画成鱼钩，`verify` 逐个电子推算：一根键生成或断开要两根，写法与成对箭头相同；单电子转移（Na → 酮）另写 `"transfer": true`。例子见 conventions.md §3“单电子箭头”；
   - 一个物种若确实是自由基：SMILES 没有声明自由基的写法，`[CH3]` 这样写，`analyze` / `verify` 会给 warning（未声明的单电子）。要消掉它，把该物种改成对象格式并在原子上写 `radical`（单电子数；三线态卡宾写 2），如 `{"id": "me", "mol": {"atoms": [{"el": "C", "h": 3, "radical": 1}], "bonds": []}}`；
   - 每帧标 `layer`（user / exact / literature / schematic），文献依据写进 `references`，不编造。
4. **核验**：`verify`，逐条修 error。它按箭头推算每一步、对两帧都画出的每个映射原子对照两件事：**映射原子之间每根键的键级变化**，和 **每个原子非键电子的变化（每对电子最后落在哪个原子上）**；没被箭头碰到的原子必须不变。常见 error：漏了 H 的映射号、从键出发却写成 `to: 原子`、异裂箭头指反（C–Br 的电子给了 C，下一帧却画 Br⁻）、没画箭头就改了某个碳上的氢数、下一帧电荷没改、忘了把离去的水写进下一帧。warning 要么修掉，要么在 caption 里解释。没有编号的部分也会比：骨架悄悄变了报 error，悄悄转移质子报 warning。`summary.skipped` 大于 0 说明有步骤没有核对（`checkArrows: false`、`conserve: false`、最后一帧的箭头），看 `coverage.skipped` 的原因并如实告诉用户。
5. **生成**：`page`。输出位置：用户指定的路径；否则 `$OCG_OUTPUT_DIR`；否则当前目录。生成后告诉用户路径和“核验 x/x 通过”。
6. **看版面**：结构挤在一起或箭头绕远路时，调物种顺序、`flipX`/`flipY`/`rotate`/`at`、箭头 `bend`，再生成一次。这些只改画面，不改变核验结论（核验只看 `from` / `to` 和结构本身）。能截图就截图检查。

## 只问化学、不需要页面时

直接用 `analyze` / `check` 的结果回答，并说明数字来自脚本计算（例如“分子式 C₈H₈O₃，MW 152.149，不饱和度 5”）。

- **不饱和度（`unsaturation`）与共振式写法无关**：同一分子换一种共振式、把形式电荷画在别的原子上，数值不变（DMSO 写 `CS(C)=O` 或 `C[S+](C)[O-]` 都是 0）。普通中性分子就是 环数 + π 键数；有扩展价层的高价原子时再减去超出八隅体的电子对数，可以是负数（SF₆ −2）。`ringsPlusPi` 是图上直接数的 环 + π 键（随画法变），不要拿它当不饱和度报。
- 输出里的 `notes` 说明本次用到的约定（离子、自由基、负值、同位素、过渡金属等情况怎么记）；引用这些数字时把相应的说明一起转述。
- **配平与箭头都只是记账**：`balance` 里 `added: true`（式子里带 `*`）的物种是程序补上的提议，`arrows` / `draft` 推出的箭头只说明与画出的两帧一致。两者都不是反应会发生、或按这条路径走的证据；`reason` 是 `ambiguous` 时把 `alternatives` 一并给用户看，`unmapped` 时补映射号，`no_single_step` 时补中间那一帧。
- **构型**：`stereo` 比几何，不比 R/S 或 E/Z 标签（换掉一个取代基，优先级会跟着变）。给立体中心和它的取代基都编上映射号；没编的按结构对应（`matchedBy: "structure"`），对不上就是 `unknown` 加 `reason`。`undetermined: true` 表示写了预期却没有东西可判，这时 `ok` 为 false，不要说“构型已核对”。
- 同位素标记写 `[13C]`、`[2H]`：`formula` 里会写成 `[13C]H4` 这样，`elementalFormula` 是不分同位素的元素组成，`isotopes` 是标记原子计数，分子量按同位素精确质量算。

## 离线分类与研究包

对已知反应物和产物用 `node scripts/ochem.mjs classify "CCBr.[OH-]>>CCO.[Br-]"` 查看反应类别与近邻。看 `label` 和 `reason`，拒判时保留不确定性。相似度和排名分数不能用作产率或成功率。

安装了 RDKit 的环境可以运行 `node scripts/ochem.mjs research --spec assets/fischer-esterification.json -o study.zip`。按需加 `--map`（Chython ONNX，仅未编号反应）、`--reshiki`（可编辑方案）和 `--nmr`（预测含碳产物的氢谱、碳谱）。用 `research --verify study.zip` 复核完整性。给出自动映射时标明推测性质，结合显式质子检查，不从映射直接推断弯箭头。引用位移时保留核种、溶剂、参考数及来源。

## 已有专题

[references/catalog.json](references/catalog.json) 列出库里已有的专题（Birch 还原–烷基化、RuO₄ 芳环降解、Fischer 酯化……）及在线地址；用户问到这些反应时先指给他们看。

## 也有 MCP 服务器

同一引擎还打包成 MCP 服务器（仓库 `mcp/`），本地 stdio 共 24 个工具（HTTP 23 个）：
- 本地核心：`analyze_molecule`、`analyze_functional_groups`、`compare_molecules`、`render_structure`、`check_reaction`、`balance_reaction`、`draft_mechanism`、`suggest_arrows`、`verify_mechanism`、`build_mechanism_page`
- 立体化学：`check_stereochemistry`（需要 RDKit）
- 离线反应分类 `classify_reaction` 和研究分析 `research_reaction`（后者仅 stdio，需要 RDKit）
- ChemDraw：`export_cdxml`（本地可加 `check`）、`read_structure_file`（MOL / SDF / RXN 文本本地远程都能读；本机文件仅 stdio）
- 专题检索：`list_topics`、`get_topic`、`get_style_guide`、`search`、`fetch`
- 开源公共服务（OPSIN / PubChem，免 Key）：`name_to_smiles`、`lookup_compound`、`get_compound_safety`、`search_similar_compounds`

如果当前环境已经连上这个 MCP，优先调用 MCP 工具；否则用本 skill 的脚本。MCP 的 `build_mechanism_page` / `render_structure` / `export_cdxml` 只往 `OCG_OUTPUT_DIR` 里写文件（`output_path` / `save_path` 写相对路径），同名文件已存在时报错：先问用户，确认后再传 `overwrite: true`。
