# 反应研究工作流 · Reaction research

在浏览器打开单文件 App 的 **反应与对比** 或本地 `playground/index.html#reactions`。输入反应物和产物即可离线查看反应类别、近邻与相似度。点击样例可在 App 中载入，也可以下载 `workflow.json` 交给本地命令行。首次安装 Python 扩展时下载依赖，分析时不需要 API 密钥或网络。

The browser classifies a reaction with known endpoints. Use the CLI to cross-check structures, map atoms, export an editable scheme and estimate product chemical shifts. Model inference runs locally after installation.

## 快速上手

只想改图时，在研究包首页点击任一示例的「编辑反应图」即可在[内置画布](embedded-editor.md)里修改原生方案。画布、分类和结构核验都可离线使用。下列 Python 步骤用于重新计算描述符、自动映射、NMR 或生成新研究包。

在源码根目录使用 Python 3.10+ 和 Node.js 18+。推荐 Python 3.12。没有 Node 时在方括号中加入 `node`。只做 RDKit 复核可只装 `.[rdkit]`。

```bash
python -m pip install ".[mapping,reshiki]"
ochem classify "CC(=O)O.CCO>>CC(=O)OCC.O"
ochem research "CCBr.[OH-]>>CCO.[Br-]" --map --reshiki --nmr -o study.zip
ochem research --verify study.zip
ochem research --spec topics/fischer-esterification/spec.json --reshiki --nmr -o fischer.zip
```

解压 `study.zip`。打开 `report.html` 查看断键、成键、分子性质和 NMR 位移。在工作台的结构画布修改 `schemes/1.rsk`，另存为 `edited.rsk`。在解压目录可以重新检查编辑结果或复跑原始工作流。

```bash
ochem research --input edited.rsk --reshiki --nmr -o edited.zip
ochem research --input workflow.json -o replay.zip
```

ReShiki 导入需要含单个反应方案的原生文件。再次生成时会重新布局，原图的文字框、配色与坐标不会作为工作流输入保存。程序先读回原生图，再用 RDKit 逐侧比较含同位素、立体和原子编号的规范 SMILES。读回不符时报告失败，保留原始输入。该验证仅覆盖 `.rsk` 的结构往返。

### 批量输入

`--input` 接受 JSON 数组、每行一条的 JSONL 或如下工作流对象。每条记录可用 SMILES 字符串简写。ID 可省略，默认使用从 1 开始的序号。每批最多 100 条，每条最多 2000 个字符。输入文件上限为 4 MiB。模型限制每侧 300 个原子，自动映射限制反应总计 300 个显式原子。

```json
{
  "schema": "ocg-workflow/1",
  "map": true,
  "reshiki": true,
  "nmr": true,
  "reactions": [
    {"id": "A", "reaction": "CCBr.[OH-]>>CCO.[Br-]"},
    {"id": "B", "reaction": "[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@@H:2]([OH:6])[CH2:4][CH3:5].[Br-:3]", "expect": "inversion"}
  ]
}
```

`map`、`reshiki`、`nmr` 默认关闭。可分别用同名命令行开关启用。启用 `reshiki` 必须提供 `-o`。命令行拒绝覆盖已有文件。文件结构错误、重复 ID、选项错误或缺依赖返回 1。单条化学检查失败写入该条记录，保留同批其余结果，进程返回 2。无错误时返回 0。工作流核验通过不表示模型已给出分类或构型已知，请检查 `prediction.reason`、`mapping.complete` 和 `stereo.summary`。

### 运行结果

| 文件 | 用途 |
| --- | --- |
| `report.html`、`report.json` | 离线报告、原始反应、规范结构、两套守恒检查、键与电荷变化、模型邻居、版本和模型哈希 |
| `summary.csv`、`molecules.csv` | 每条反应与每个组分的明细。精确质量单位为 Da，TPSA 为 Å²，logP 采用 RDKit Crippen 模型。可能触发表格公式的文本加前导单引号，原值见 JSON |
| `figures/N.svg` | RDKit 生成的结构预览，省略中间栏试剂与映射编号 |
| `schemes/N.rsk`、`.svg`、`.rxn`、`.cdxml` | 启用 `--reshiki` 时生成的可编辑反应方案与交换格式 |
| `predicted-nmr.csv`、`nmr/` | 启用 `--nmr` 时生成的产物预测值、位点参考数、标准差和可用位移标注图 |
| `mechanism.html`、`mechanism.cdxml` | `--spec` 输入通过逐帧核验后生成的机理页和带弯箭头的可编辑文件 |
| `workflow.json`、`manifest.json` | 可复跑输入与各文件 SHA-256。校验不解压或执行内容。哈希用于检查损坏，不能认证发布者身份 |

## 方法与限制

- **结构与守恒**。OCG 检查元素、同位素、电子、电荷及映射号。[RDKit](https://www.rdkit.org/docs/GettingStartedInPython.html) 独立解析每个组分，在补氢后复算元素、同位素和形式电荷。试剂栏保留在记录中，不计入平衡或分类。机理总反应包含首末帧的隐藏物种、中途加入和离开的物种。仅有 2–60 帧且物种提供 SMILES 的规格可进入研究流程。
- **原子映射**。仅当反应未带编号且 RDKit 核对平衡时，`--map` 使用 [Chython 的 ONNX 预训练模型](https://pypi.org/project/chython-rxnmap/2.0/)。模型文件随扩展安装。记录模型哈希、依赖版本和原始注意力分数。该分数未经概率校准。已有编号全部保留，包括部分映射。只比较两侧配对原子之间的键，芳香键记作 1.5。隐式氢没有映射号。自动映射即便通过结构检查，也可能把等价原子或羧酸的两个氧分配到不同去向。判断示踪或质子转移请显式标号并核对机理。
- **构型**。`--expect` 支持 `any`、`inversion`、`retention` 和 `racemize`。默认报告可判断的中心和 E/Z 变化。指定预期却没有可判定的反应中心时报告 `stereo_undetermined`。单份结构不能确认消旋。
- **产物 NMR**。[ReShiki 0.18.0 Python API](https://reshiki.com/developer/python/) 基于 nmrshiftdb2 的 CDCl₃ 参考数据，在 HOSE 局部环境中取中位数。只处理含碳产物。位点编号对应单个产物标注图，与全反应映射号独立。缺参考数据时保留空值。标准差描述匹配参考数据的离散程度。预测不能替代实验或区分全部立体环境。报告保留上游的来源、条件与限制。编辑结构后需重新计算标注。
- **适用范围**。反应分类只使用已知反应两端，不预测产物、实验条件、反应机理或产率。模型未覆盖的类别也可能误入相近类别。人工复核优先。

## 反应中心的离线自动映射

`ochem check "CCBr.[OH-]>>CCO.[Br-]"` 和 Python 的 `reaction_center` 默认使用内置映射。上文 `ochem research --map` 仍走独立的 Chython 流程。两条路径各自保留来源，结果可以不同。

- 反应两端完全无编号、价键通过检查、守恒且两侧图中显式原子的元素与同位素清单一致时才搜索。试剂栏原样保留。每侧至多 2048 个原子节点，附带氢数不单独编号。
- 只在相同元素和同位素之间建立一一对应。增删一根含显式氢的键计 5，其他键计 12。已有键每改变一级计 4，附带氢数每变 1 计 5，形式电荷计 1，未配对电子计 2。芳香标记变化计 6，芳香键与显式键之间变化计 2。小写芳香键之间忽略凯库勒式单双键位置。分值只用于排列候选，不代表能量或概率。
- 分支定界使用不同元素组合的键数差、原子状态分布和已固定的连接计算下界。先查窄分数范围，再逐步放宽。每个方向的主搜索预算为 `max(1,000,000, 1200 × n)`，n 为每侧显式原子数。环匹配会扣减同一个预算。必要时改从产物侧搜索，反转后仍按原反应物编号。未能证实最低代价时返回 `search_limit`，复杂的小分子也可能触发限制。详见[v2.10.0 搜索方法和性能对照](mapping-210.md)。
- 只在能同时保留反应前后元素、同位素、氢数、电荷、原子状态及键连接的置换下合并候选。无法证明等价时保留候选，包括涉及立体标记的情况。先合并后限为四个同分方案。对称代表优先使用较小的变化位点编号，同分候选依次比较碳骨架、饱和 C–O、C–N、C–S 连接的保留程度和碳上氢数变化。这些显示规则不能证明原子来源。
- 由左侧原子在输入中的顺序从 1 开始编号。输出沿用原子顺序、支链、环号及立体标记，复用已检查的状态表，若编号会影响芳香体系的凯库勒式则重新读入核对。用 `--no-map` 或 Python 的 `auto_map=False` 可只看输入编号。

v2.10.0 会在适用时匹配互不重叠的环或枚举碳链重排。使用 `--explain` 可查看求解方法、评分和已列出候选之间的分歧。`--probe` 根据指定假设给两端加入同位素，再去掉编号重新做映射。只在已知真实标记数据时才能据此约束原子来源。[方法、样例和复现](mapping-inspector.md)

### 2.9.0 历史对照 · Historical mapping benchmark

[查看 v2.10.0 实测与局限 · Latest comparison](mapping-210.md)

从 19 份专题的 68 个相邻步骤中选出 17 个专题的 60 步。排除 1 个无箭头步骤、2 个自定义分子图步骤和 5 个进出场物种变化步骤。每侧 5–28 个显式原子。去掉原子映射号后预测，再按原反应物编号比较所有变化键及原子状态（电荷、附带氢、非键电子和未配对电子）。只要有一处不同，整步就不算严格命中。未返回映射也算未命中。

| 同一批内部样例 | 2.8.0 | 2.9.0 |
| --- | ---: | ---: |
| 首选反应中心，严格按原编号 | 48/60 | 57/60 |
| 首选反应中心，允许 RDKit 确认的反应物对称换号 | 58/60 | 60/60 |
| 反转两侧物种排列后，严格按原编号 | 48/60 | 55/60 |
| 反转物种排列后，允许对称换号 | 56/60 | 60/60 |
| 独立的 210 条反应分类样例中，返回映射的条数 | 210 | 210 |
| 上述 210 条中，报告并列候选的条数 | 179 | 23 |

RDKit 2026.09.3 独立枚举反应物自身匹配，保留显式氢和手性约束。每步必须用同一次换号同时解释全部键和原子状态。每例最多 96 个匹配，未触及 10,000 上限。新版本修正了 Cannizzaro 氢转移和溴代链增长两处非对称差异。其他严格命中的提升主要来自等价编号的选择。反转物种顺序是同一批输入的敏感性检查。210 条分类样例没有人工原子对应真值，仅用于统计覆盖和并列。另用每侧 65、80、128、256 个原子的长链取代、加成和酯化做容量测试。

These are internal regression cases used during development. Exact agreement depends on the chosen atom numbering. The RDKit check allows a single symmetry operation to reconcile all edits in one step. Neither result estimates experimental accuracy on unseen or large reactions.

在 v2.9.0 仓库根目录运行以下命令复现该历史对照。基线目录应为新路径，对称复核需要 RDKit。

```bash
git clone --local --branch v2.8.0 --single-branch . ../baseline280
node tools/benchmark-mapping.mjs --baseline ../baseline280 --json > mapping.json
python tools/benchmark-mapping-symmetry.py mapping.json
node --test tests/auto-map.test.mjs tests/map-equivalence.test.mjs
```

## 离线分类模型与复现

仓库自编的 [210 条教学净反应](../data/reaction-families.csv) 覆盖 20 类，其中亲核取代有 20 条，其余每类 10 条。例子表达形式上的结构变化，不附实验观测。反应类别描述净变化，例如亲核取代未细分 SN1 与 SN2。正反方向配对放入同一组，训练前检查规范输入、守恒、空指纹及重复指纹。

半径 2 的 OCG Morgan 指纹按反应两侧各折叠到 4096 位。将消失与新增位分开放入 8192 维向量。这个实现保留方向，但忽略原子编号、同位素、立体标记和重复片段次数。差分表示参考 [Probst、Schwaller 与 Reymond 的 DRFP 论文](https://doi.org/10.1039/D1DD00006C)，这里的特征与 DRFP 不可直接互换。用 Tanimoto 核、独热目标和 [scikit-learn KernelRidge](https://scikit-learn.org/stable/modules/generated/sklearn.kernel_ridge.KernelRidge.html) 拟合，正则系数 0.25。JSON 只保存参考例、特征、系数和元数据，网页与命令行共用一份推断代码。

以 CSV 的 group 进行 [LeaveOneGroupOut](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.LeaveOneGroupOut.html) 验证。10 次各留出 21 条，未拒判前命中 203/210，宏平均 F1 为 0.9674。最近相似度低于 0.25、第一名得分低于 0.30 或前两名得分差小于 0.06 时拒判。应用阈值后覆盖 185/210，其中 182 条命中。阈值为教学用启发式设置，同系物可跨组，未使用独立文献数据或骨架外推测试。该结果仅描述内部样例。

```bash
python -m pip install ".[train]"
python tools/train-reaction-model.py --check
python tools/train-reaction-model.py --data data/reaction-families.csv --out local-model.json
ochem classify "CCBr.[OH-]>>CCO.[Br-]" --model local-model.json
```

自定义 CSV 使用 `group,label,reaction` 三列，至少两类、2–50 组，每类至少跨两组。训练使用稠密核矩阵，最多 2000 条。替换仓库模型时同时维护类别翻译，运行 `npm run sync`、`npm run build:playground`、`npm run build:app` 和 `npm test`。

## API 与分发

```python
from organic_chemistry_reaction import ochem

prediction = ochem("classify", "CCBr.[OH-]>>CCO.[Br-]")
report = ochem("research", "CCBr.[OH-]>>CCO.[Br-]", "--map", "--nmr")
print(prediction["label"], report["records"][0]["mapping"]["bonds"])
```

MCP 的 `classify_reaction` 可用于 stdio、HTTP 与 SSE。`research_reaction` 只在本地 stdio 提供，接受 `reaction`、`map`、`nmr` 和 `expect`，不读写用户文件。需要为 Python 环境指定路径时使用 `OCG_RDKIT_PYTHON`。冷启动较慢时可调整 `OCG_TOOL_TIMEOUT_MS`。

从源码构建六个可离线浏览的例子、独立 App 和安装包。安装和构建需要网络，浏览和计算均可离线进行。

```bash
python -m pip install build ".[mapping,reshiki,train]"
python -m build --outdir dist/packages
python tests/test_research.py -v
python tools/build-research-kit.py dist/packages/organic_chemistry_reaction-2.10.0-py3-none-any.whl
```

开发参考还包括 Kassis, T., Agarwal, V., He, Y., Patel, D., & Brueckner, A. M. (2026). [Scientific Agent Skills](https://doi.org/10.48550/arXiv.2609.00065) 中的 RDKit 操作指南。
