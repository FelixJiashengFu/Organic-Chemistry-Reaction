# organic-chemistry-graph-mcp

有机化学机理图解与核验的 MCP 服务器。零依赖，Node ≥ 18（Deno、Bun 也能跑）。本地 stdio 24 个工具，HTTP / SSE 23 个（少 `research_reaction`）。

- **分析分子**：SMILES → 分子式、分子量、不饱和度（与共振式写法无关，约定见结果里的 `notes`）、电子总数、逐原子电子账，抓出价键错误；
- **官能团与化学信息学（本地零依赖）**：识别 30+ 种有机官能团、Ertl TPSA、HBD/HBA、可旋转键、Fsp³、Lipinski 五规则、逐原子杂化、潜在立体中心、教学参考 IR 吸收峰与参考 pKa 区间，以及 Morgan 圆形指纹 Tanimoto 相似度与结构对比；
- **开源公共化学服务（免 API Key）**：集成 EMBL-EBI OPSIN（系统 IUPAC 名 → SMILES 算法解析）与 NCBI PubChem PUG REST / PUG View（化合物名称/CID/InChIKey 查询、XLogP、别名、GHS 安全象形图与 H/P 语句、2D 相似物检索），自动经本地引擎复算核验；可用 `OCG_OFFLINE=1` 一键关闭联网；
- **画结构式**：骨架式 SVG（⊕/⊖、孤对、单电子、追踪圈）；
- **反应守恒与配平**。`check_reaction` 核对元素、同位素、电荷、电子与映射号。对两侧都没有编号的守恒反应，默认尝试离线推断原子对应关系。`balance_reaction` 求系数、建议补充缺少的小分子，也能按酸碱介质配平氧化还原半反应。
- **核验机理**：逐帧电子账 + 守恒 + 按弯箭头推算下一帧的键级变化与每对电子的去向（非键电子增减），与画出的结构对照；
- **起草机理**：`draft_mechanism` 把映射 SMILES 变成规格草稿，`suggest_arrows` 由相邻两帧推出弯箭头；
- **生成页面**：单文件、离线可开的交互机理页（核验通过时页内带 ChemDraw `.cdxml` 下载）；
- **ChemDraw**：`export_cdxml` 把机理或分子导出为可编辑 CDXML（弯箭头、孤对、⊕/⊖、追踪圈原位保留），本地可用合并进来的 ChemDraw Skill 读回比对；`read_structure_file` 读出 MOL / SDF / RXN（内置解析器，不需要 Python，远程用 `text` 传内容）与本机 `.cdxml` / `.cdx` / Office 文件里的结构并逐个做电子账核对；
- **查专题**：`list_topics` / `get_topic` / `search` / `fetch`（兼容 ChatGPT 连接器）；写规格前用 `get_style_guide` 读格式说明。

```bash
node server.mjs                              # stdio
node server.mjs --http --port 8848           # Streamable HTTP：/mcp；旧版 SSE：/sse
```

启动选项只有 `--stdio`（默认）、`--http`（或 `--sse`）、`--port`、`--host`、`--version`、`--help`。写错的选项或端口会给一行说明并以 1 退出，不会当成 stdio 启动。

Claude Code 里接入（名字要写在 `--env` 前面：`--env` 能跟多个值，会把后面的名字也当成 `KEY=value`）：

```bash
claude mcp add --scope user organic-chemistry-graph --env OCG_OUTPUT_DIR=/你的目录 -- node /ABS/PATH/mcp/server.mjs
```

Windows PowerShell 里把 `--` 写成带引号的 `'--'`：npm 装的 `claude.ps1` 会把裸的 `--` 当成 PowerShell 自己的参数结束符吞掉（或改用 `claude.cmd`）。

仓库根目录的 `node tools/install.mjs --mcp-only` 会按本机绝对路径打印各家客户端的配置（路径已加好引号；Windows 上默认按 PowerShell 打印，`--shell posix|powershell` 可指定）。

## 可选的 NVKChem 绘图

本地 stdio 客户端可以给 `render_structure` 或 `build_mechanism_page` 传 `"renderer": "nvkchem"`。默认的 `ocg` 无需 Python。HTTP 和 SSE 只支持 `ocg`，包括启用远程写文件时。

使用 Python ≥ 3.10 安装 [NVKChem](https://github.com/SBP359/NVKChem)（`python -m pip install nvkchem==1.0.6`）。客户端可在服务的环境变量中指定解释器。下面的示例参数可传给 `render_structure`。结果中的 `rendererWarnings` 会列出绘图校验提醒，空数组表示没有提醒。

```json
{"smiles":"CC(=O)O","renderer":"nvkchem","save_path":"acetic.svg"}
```

`build_mechanism_page` 保留原有规格参数，选择同一渲染器即可获得双视图离线 HTML。整份规格必须通过核验，不能搭配 `force`。返回的 `summary` 是 OCG 检查结果，`rendererWarnings` 单独列出 NVKChem 提醒和帧号，例如二配位 Br⁺ 的价态规则差异。未安装依赖时工具会明确报错。

## 反应中心与原子映射

将以下参数传给 `check_reaction`，即可在本地或远程模式下查看净键变化，无需 Python。

```json
{"reaction":"CBr.[OH-]>>CO.[Br-]"}
```

这个例子中，程序依次将反应物里的 C、Br、O 编为 1、2、3。`center.bonds` 显示 C1–Br2 断开、C1–O3 形成。`center.mapping.pairs` 中的 `left` 和 `right` 是原反应式两侧分别从 0 开始的原子序号，所以溴的对应关系为 `{"map":2,"left":1,"right":2,"el":"Br"}`。

- `center.mapping.source` 为 `provided` 时使用原有映射号，哪怕只标了一部分也不会自动补写。只想使用输入中的编号时，传入 `"auto_map": false`，命令行对应 `ochem check --no-map "CBr.[OH-]>>CO.[Br-]"`。
- `inferred` 表示从分子图近似推断。可用 `center.mapping.reaction` 查看带编号的反应式。示踪原子的实际去向仍需实验或人工确认。
- `none` 表示没有给出映射，原因见 `center.mapping.reason` 和 `note`。两侧图中的元素与同位素必须逐一对应，因此即使总分子式守恒，一侧把氢写成独立原子、另一侧把它并入隐含氢，也可能无法推断。

**如何看待多个候选**

在 `C=C.BrBr>>BrCCBr` 中，交换对称等价原子的编号可以得到多种写法。引擎将它们合并，因此 `center.mapping.symmetryCollapsed` 为真，`ambiguous` 为假，`alternatives` 为空。

`check_reaction` 可按需返回 `center.mapping.analysis`。传入 `{"reaction":"CC(=O)O.CCO>>CC(=O)OCC.O","explain_mapping":true}`，在 `commonMaps` 查看各方案都会涉及的位点，在 `commonBonds` 和 `commonAtoms` 查看完全相同的变化。`destinations` 按首选、备选顺序列出原子的产物组分和位置，均从 0 计数。若 `truncated` 为真，这些比较只覆盖已列出的候选。

传入 `{"reaction":"CC(=O)O.CCO>>CC(=O)OCC.O","probe_map":4,"probe_index":1}` 可按第二个候选假设 O4 的去向。`analysis.probe` 含加标后的无编号反应及重新计算的反应中心。模拟使用了这个假设，不能独立证明它。

对于 `CC(=O)O.CCO>>CC(=O)OCC.O`，两种等代价的配对会把酯中与乙基相连的氧分别追溯到乙醇或乙酸，因此 `ambiguous` 仍为真。请对照 `alternatives` 查看其他候选。`truncated` 为真时，候选列表可能不完整。

**规模与搜索预算**

自动推断每侧最多支持 2048 个分子图原子。单独写出的氢原子也计入，隐含氢和中间试剂栏不计入。超过上限时，`center.mapping.reason` 为 `size_limit`。预算内无法确认最低代价配对时，原因为 `search_limit`。两种情况下仍返回守恒检查结果，`center.mapping.reaction` 为 `null`，可以手动补充编号后重新检查。

`center.status` 为 `complete` 仅表示映射覆盖两侧分子图且反应守恒，不能证明该对应关系唯一，也不能确定机理或构型。`partial` 时变化可能遗漏，`unmapped` 或 `invalid` 时不要把空的变化列表解读为没有反应。此功能独立于 `research_reaction` 的可选 Chython 映射。

## 配平、起草与弯箭头

三个工具都离线、只读，本地远程都有。

```json
{"reaction":"CC(=O)O.OCC>>CC(=O)OCC"}
```

传给 `balance_reaction`，得到 `status: "completed"` 与 `C2H4O2 + C2H6O → C4H8O2 + H2O*`。带 `*`（`added: true`）的物种是程序补的建议。`medium` 设为 `"acid"` 或 `"base"` 时可以用 H₂O、H⁺ / HO⁻ 和电子配平半反应，`extra: false` 时只调系数。它只保证守恒，不判断反应能不能发生；`not_unique` 表示反应式可以拆成几个独立反应，要先拆开。

```json
{"reaction":"[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]","title":"SN2"}
```

传给 `draft_mechanism`，得到带弯箭头、已核验的规格草稿，可以直接交给 `build_mechanism_page`。多步写成 `帧1>>帧2>>帧3`。没推出箭头的帧列在 `unresolved`，`steps` 里说明原因（多半是有原子没编映射号，或两帧之间缺中间体）。已有规格、只缺箭头时用 `suggest_arrows`（规格参数与 `verify_mechanism` 相同，可用 `frame` 只看一帧）。推出的箭头只与画出的两帧自洽，不是反应真的这样走的证据；`alternatives` 里是同样对得上的其他写法（最多列 5 种，总数见 `alternativesTotal`）。

小写芳香环（`c1ccccc1`）的单双键位置由程序排，箭头却要指明是哪一根双键。需要固定时，结果里带 `rewrite`，例如 `[{"frame":"before","id":"ph","smiles":"[CH:1]1=[CH:2]…"}]`：先把这一帧（`before`）或下一帧（`after`）里那个物种的 SMILES 换成给出的凯库勒式，再放箭头。一次问整份规格时，每一步的 `rewrite` 都要照着换，各步的箭头合起来才对得上。`rewrite` 里的 SMILES 不含立体标记。

## 反应研究

`classify_reaction` 使用包内的教学模型，不需要 Python。传入 `{"reaction":"CC(=O)O.CCO>>CC(=O)OCC.O"}` 即可查看类别和最近样例。若 `label` 为 null，以 `reason` 为准。

`research_reaction` 仅限本地 stdio。传入 `{"reaction":"CCBr.[OH-]>>CCO.[Br-]","map":true,"nmr":true}` 可查看 RDKit 描述符、键变化、构型检查及 ReShiki 位移预测。两个布尔选项默认关闭，可用 `expect` 指定预期构型。使用 `OCG_RDKIT_PYTHON` 指定安装了相应扩展的解释器。它不接受文件路径，ZIP 由 `ochem research` 命令生成。后台模型运行时不联网。自动映射需要人工复核。

## 可选的立体化学检查

`check_reaction` 和 `verify_mechanism` 只读分子图的连接方式，不读 SMILES 里的 `@` / `@@` 与 `/` `\`，所以构型翻转和构型保持在它们眼里完全一样。要判构型就用 `check_stereochemistry`：它按原子映射号把两侧的立体中心对上，用 RDKit 读出的手性比较几何。

使用 Python ≥ 3.10 安装 [RDKit](https://www.rdkit.org/)（`python -m pip install rdkit`，BSD-3-Clause），或 `pip install "organic-chemistry-reaction[rdkit]"`。客户端可用 `OCG_RDKIT_PYTHON` 指定解释器。未安装时，研究分析和立体检查会提示安装。

```json
{"reaction":"[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@@H:2]([OH:6])[CH2:4][CH3:5].[Br-:3]","expect":"inversion"}
```

返回三类结论：参与成键或断键的中心有没有按 `expect` 翻转 / 保持；没参与反应的中心有没有悄悄变（这类一律报 `error`，与 `expect` 无关）；两侧都标了的顺反双键 `E`/`Z` 有没有动。结果里还带一份 `check_reaction` 的守恒结论，映射号对不上时构型本来也无从比起。

判定比的是几何，不是两侧的 `R`/`S` 或 `E`/`Z`：取代基换掉以后优先级顺序可能跟着变，几何没动标签却变了（反之亦然）。工具把中心的四个取代基一一对上再比手性；换掉的那一个在两边都当成同一个占位原子（`method` 为 `dummy-aligned`）。没编映射号的取代基按结构对应（`matchedBy` 为 `structure`），对不上时 `verdict` 是 `unknown`，`reason` 说明原因，不猜。写了 `inversion` 或 `retention` 却没有东西可判时，`ok` 为 `false`、`undetermined` 为 `true`。`before` / `after` 里的标签只供显示。

命令行同样可用：`ochem stereo "<反应 SMILES>" --expect inversion`，退出码 0 通过、2 未通过。

## ChemDraw 导出与读回

`export_cdxml` 接受与 `verify_mechanism` 相同的规格参数（或一个 `smiles`），可用 `frames` 只导出某几帧。导出在本服务器里完成，不需要 Python，HTTP / SSE 也能用（结果里返回 CDXML 文本）。

本地 stdio 模式下传 `"check": true`，会调用仓库 `chemdraw/` 里的 ChemDraw Skill（`cdxml_toolkit`）把文件里的每个结构读回，与规格逐个比对 InChIKey；不一致时结果带 `isError`。`read_structure_file` 读 `.cdxml` / `.cdx` / Office 文件也走这条路。运行环境用仓库根目录的 `npm run chemdraw:install` 安装，`npm run chemdraw:doctor` 查看状态。

```json
{"spec_path":"/ABS/PATH/topics/eas-bromination/spec.json","frames":[2,3],"check":true,"output_path":"eas.cdxml"}
```

## 读 MOL / SDF / RXN

`read_structure_file` 有两种用法：本机给 `path`，或者（本地远程都行）把文件内容放在 `text` 里。

```json
{"text":"ethanol\n  test\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.0000    0.0000    0.0000 C   0  0\n    2.0000    0.0000    0.0000 O   0  0\n  1  2  1\n  2  3  1\nM  END\n"}
```

结果里 `reader: "ocg"` 表示由内置解析器读出。它只读连接方式：楔形键、顺反和 InChIKey 都没有，有立体中心或可顺反的双键时会写在 `warnings` 里。SDF 里的坏记录单独报错，不影响其余记录；一次最多读 200 个结构。RXN 还会给出反应 SMILES 与守恒结论。

本机的 `.mol` / `.sdf` 在装了 ChemDraw Skill 时仍由它读（`reader: "chemdraw-skill"`，多给 InChIKey），没装或读不出来时改用内置解析器。

## 协议行为

- **参数检查**：每次调用先按该工具的 `inputSchema` 检查类型、枚举与必填项，不合格时返回 `isError` 并说明应该怎么写，例如 `force 必须是布尔值 true 或 false（不加引号），收到字符串 "false"`。`null` 等于没传；没填的参数发成空字符串 `""` 也一样。不认识的参数不报错，在结果的 `argumentWarnings` 里提醒。
- **并发**：stdio 上的工具调用互不等待，谁先完成谁先回应，要按 `id` 对应；`ping`、`tools/list` 这类消息仍按到达顺序回应。后一个调用要用到前一个写出的文件时，请等前一个的回应。联网查询同时最多 3 个。
- **取消**：收到 `notifications/cancelled` 后停止该次调用、不写文件、不再回应（stdio 与旧版 SSE）。正在等 Python 子进程的调用停不下来，会在时限内跑完，结果丢弃。`/mcp` 没有会话，取消通知会被忽略。
- **结果 schema**：协商到 2025-06-18 或更新版本的客户端，会在 `tools/list` 里看到 12 个工具的 `outputSchema`（`analyze_molecule`、`check_reaction`、`classify_reaction`、`compare_molecules`、`check_stereochemistry`、`verify_mechanism`、`balance_reaction`、`suggest_arrows`、`draft_mechanism`、`read_structure_file`、`search`、`fetch`）。HTTP 按 `MCP-Protocol-Version` 请求头判断。
- **版本头**：`/mcp` 请求的 `MCP-Protocol-Version` 不在支持范围内时回 400（`initialize` 除外，它在正文里协商版本）；没带这个头时照常处理。
- **远程只读模式**：`build_mechanism_page` 与 `export_cdxml` 忽略 `output_path`，把内容附在结果里，并在 `warnings` 里说明。

## 环境变量

| 环境变量 | 作用 |
|---|---|
| `OCG_NVKCHEM_PYTHON` | 装有 `nvkchem==1.0.6` 的 Python 可执行文件绝对路径。未设置时优先使用仓库根目录的 `.venv`，再查找 `python`（Windows）或 `python3`（其他系统）。仅本地 stdio 选择 NVKChem 时使用 |
| `OCG_RDKIT_PYTHON` | 装有 `rdkit` 的 Python 可执行文件绝对路径，供 `check_stereochemistry` 和 `research_reaction` 使用。查找顺序与上一项相同 |
| `OCG_CHEMDRAW_CDX` | 可选。合并进来的 ChemDraw Skill 的 `cdx.py` 路径。未设置时依次查找仓库里的 `chemdraw/skill/chemdraw/scripts/cdx.py`、`~/.claude/skills/chemdraw`、`~/.agents/skills/chemdraw`。本地 stdio 的 `export_cdxml`（`check: true`）与 `read_structure_file` 使用；导出 CDXML 本身不需要 |
| `OCG_CHEMDRAW_PYTHON` | 可选。运行 `cdx.py` 的 Python（默认 `python3`，Windows 为 `python`）；`cdx.py` 会自行切换到 ChemDraw Skill 的运行环境（`npm run chemdraw:install` 安装） |
| `OCG_OUTPUT_DIR` | 生成的 HTML / SVG / CDXML 写到哪里（默认 `~/OrganicChemistryGraph`）。`output_path` / `save_path` 必须落在这个目录里（相对路径以它为基准），指到目录外的路径、`..`、经符号链接逃出去的写法都会被拒绝 |
| `OCG_ALLOW_ANY_PATH` | `1` 时允许 `output_path` / `save_path` 指向 `OCG_OUTPUT_DIR` 以外（只建议本机 stdio 使用） |
| `OCG_TOKEN` | HTTP 模式的令牌：请求头 `Authorization: Bearer <令牌>`，或地址里的 `?token=<令牌>`（claude.ai、ChatGPT 这类不能自定义请求头的平台用后者；SSE 会把它带进返回的 `/messages` 地址）。除健康检查 `/`、`/health` 外都要过令牌（设了令牌时，不带令牌访问健康检查只回 `{"ok":true}`，不回版本与工具列表）。公网暴露时必须设置 |
| `OCG_HTTP_WRITE` | `1` 时 HTTP 模式也写文件（默认只把 HTML / SVG 放在返回结果里） |
| `OCG_ALLOWED_HOSTS` | 没设 `OCG_TOKEN` 时 HTTP 模式接受的 `Host`，逗号分隔（`mcp.example.com`、`*.trycloudflare.com`、`host:8443`；`*` 不检查）。没设令牌、监听本机地址时默认只接受 `127.0.0.1` / `localhost` / `[::1]` 加本端口，其余 403（防 DNS 重绑定）。**设了 `OCG_TOKEN` 就不检查 `Host`**，隧道 / 反向代理的外部域名直接可用（见 [`docs/platforms.md`](../docs/platforms.md) 第 4 节） |
| `OCG_TOOL_TIMEOUT_MS` | 重计算工具（`analyze_molecule`、`analyze_functional_groups`、`compare_molecules`、`render_structure`、`check_reaction`、`classify_reaction`、`research_reaction`、`check_stereochemistry`、`verify_mechanism`、`build_mechanism_page`、`export_cdxml`、`read_structure_file`、`balance_reaction`、`suggest_arrows`、`draft_mechanism`）单次调用的时限，毫秒，默认 `15000`。这些工具在 worker 线程里跑，超时就终止该线程并返回 `isError`，服务器其余部分不受影响 |
| `OCG_ALLOWED_ORIGINS` | 允许跨域调用的浏览器来源，逗号分隔（`*` 任意来源）。默认只放行本机来源（localhost、127.x.x.x、[::1]，任意端口）；不带 `Origin` 的请求（命令行客户端、平台的服务器端连接器）不受影响 |
| `OCG_OFFLINE` | `1` 时禁用所有外部联网查询工具（`name_to_smiles`、`lookup_compound`、`get_compound_safety`、`search_similar_compounds`），适合纯离线或内网环境 |
| `OCG_NET_TIMEOUT_MS` | 外部开源化学服务（OPSIN / PubChem）单次请求超时毫秒数，默认 `10000` |
| `OCG_PUBCHEM_BASE` | 自定义 PubChem REST 基础地址（默认 `https://pubchem.ncbi.nlm.nih.gov/rest`），可用于内网镜像或本地测试 |
| `OCG_OPSIN_BASE` | 自定义 EMBL-EBI OPSIN 基础地址（默认 `https://www.ebi.ac.uk/opsin/ws`），可用于内网镜像或本地测试 |

写文件：`build_mechanism_page` / `render_structure` / `export_cdxml` 遇到同名文件默认报错、原文件不动，确认覆盖要传 `overwrite: true`。

输入上限（超出时工具直接返回错误）：SMILES ≤ 500 字符、`check_reaction` ≤ 65,536 个字符，其他单条反应 SMILES ≤ 2000 字符、`render_structure` 与机理规格里的单个分子 ≤ 150 个原子（`analyze_molecule`、`check_reaction` 不受绘图上限约束）；机理规格 ≤ 1,000,000 字符、≤ 60 帧、每帧各类物种 ≤ 30 个、弯箭头 ≤ 60 根、原子总数 ≤ 4000、绘制规模 Σn² ≤ 50,000；HTTP 请求体 ≤ 4 MB（413）、批量请求 ≤ 50 条；HTTP 模式下排队等计算的调用 > 64 个时回“服务器正忙”；`draft_mechanism` ≤ 20,000 字符、≤ 40 帧；`read_structure_file` 的文本 ≤ 2,000,000 字符。

支持的协议版本：2025-11-25、2025-06-18、2025-03-26、2024-11-05（按客户端请求协商）。

部署：Streamable HTTP（`/mcp`）无状态，可以放在多实例负载均衡或无服务器平台后面；旧版 SSE（`/sse` + `/messages`）的会话记在进程内存里，且要保持长连接，只能单实例（或粘性会话）部署。

各家平台（Claude、ChatGPT、Codex、Cursor、VS Code、Gemini CLI、Windsurf、Cline、Zed、Trae、通义灵码、Qoder、CodeBuddy、文心快码、Kimi、Cherry Studio、Dify、扣子、百炼、魔搭……）的配置见 [`../docs/platforms.md`](../docs/platforms.md)。

## 开源化学 MCP 生态配合建议

本服务器已直接内置零依赖的 **EMBL-EBI OPSIN** + **NCBI PubChem PUG REST / PUG View** + **本地 Ertl TPSA / 官能团 / IR / Morgan Tanimoto**，无需 Python 或 API Key 即可满足绝大多数有机学习与实验预习需求。若需要更重的 RDKit / 机器学习 / 构象能力，可按需搭配以下开源 MCP 服务器（详见 [`../docs/platforms.md`](../docs/platforms.md) 第 6 节）：

- **`OSU-NLP-Group/ChemMCP`**：提供逆合成/前向合成预测与部分性质模型；
- **`tandemai-inc/rdkit-mcp-server`**：完整的 Python RDKit 绑定（3D 构象生成、SMARTS 复杂子结构批处理、分子力场优化）；
- **`molML/ChemLint`**：面向 QSAR / 分子数据集清洗、Bemis–Murcko 骨架聚类与活性悬崖分析；
- **`Augmented-Nature/PubChem-MCP-Server`**：更深入的 PubChem 生物活性（BioAssay）与专利文献检索。

`lib/` 是仓库根目录 `core/` 的副本、`docs/` 与 `catalog.json` 由 `node tools/sync.mjs` 生成，不要直接改。
