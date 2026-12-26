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

- 反应两端完全无编号、价键通过检查、守恒且两侧图中显式原子的元素与同位素清单一致时才搜索。试剂栏原样保留。每侧至多 64 个原子节点，附带氢数不单独编号。
- 只在相同元素和同位素之间建立一一对应。代价为增删一根键 12，已有键每改变一级 4，附带氢数每变 1 计 5，形式电荷每变 1 计 1。芳香标记变化计 6，芳香键与显式键之间变化计 2。小写芳香键之间忽略凯库勒式单双键位置。数字用于排序，不是能量、概率或实验证据。
- 分支定界按已确定的变化和相邻元素清单估算下界。最多考察 400,000 次原子配对。预算用尽且未证实最低代价时返回 `search_limit`，不输出猜测。保留至多四个同分方案，优先展示保留较多烷基 C–O 键的候选。对称原子也可产生并列。合成路线、同位素示踪和立体化学结论仍需独立复核。
- 由左侧原子在输入中的顺序从 1 开始编号。输出沿用原子顺序、支链、环号及立体标记，重新读入所得 SMILES 核对映射与守恒。用 `--no-map` 或 Python 的 `auto_map=False` 可只看输入编号。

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
python tools/build-research-kit.py dist/packages/organic_chemistry_reaction-2.8.0-py3-none-any.whl
```

开发参考还包括 Kassis, T., Agarwal, V., He, Y., Patel, D., & Brueckner, A. M. (2026). [Scientific Agent Skills](https://doi.org/10.48550/arXiv.2609.00065) 中的 RDKit 操作指南。
