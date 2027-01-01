<div align="center">

<img src="docs/assets/logo.svg" width="96" alt="Organic Chemistry Graph">

# Organic Chemistry Graph · 有机化学图解

**每一根弯箭头，都要对得上原子账**

从反应物出发，亲手补齐弯箭头，再逐个原子核对成键、断键和电荷变化。也可以在画布上编辑反应图，分享离线机理页。

**简体中文** · [English](README.en.md)

<p align="center"><a href="https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction#start-of-content" title="打开仓库后，点击右上角的 Star"><img src=".github/star-zh.svg" width="182" height="36" alt="在 GitHub 点星 · Organic-Chemistry-Reaction"></a></p>

[![Engine](https://img.shields.io/badge/engine-v2.10.0-0067e4)](package.json)
[![Live Site](https://img.shields.io/badge/online-GitHub%20Pages-0067e4)](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/)
[![License](https://img.shields.io/badge/license-AGPL--3.0%20%2B%20CC%20BY--SA%204.0-0067e4)](LICENSING)
![Runtime](https://img.shields.io/badge/runtime-Node%20%E2%89%A5%2018%20%7C%20Deno%20%7C%20Browser-9e2f1f)
[![MCP](https://img.shields.io/badge/MCP-24%20tools%20%2B%203%20prompts-0067e4)](mcp/README.md)
[![CDXML](https://img.shields.io/badge/CDXML-editable-0067e4)](#cdxml)
![Core dependencies](https://img.shields.io/badge/%E6%A0%B8%E5%BF%83%E4%BE%9D%E8%B5%96-0-3a7d5c)
![No API Key Needed](https://img.shields.io/badge/API%20key-optional-3a7d5c)

**[在线练习推电子](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/) · [下载离线练习页](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Practice-2.10.0.html) · [单文件 App](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0.html) · [macOS 安装包](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0-macOS.dmg) · [六案例研究包](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Studio-2.10.0.zip) · [PyPI 2.10.0](https://pypi.org/project/organic-chemistry-reaction/2.10.0/)**

[在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/) · [下载 App](#独立-app) · [改图与分类](#在画布上修改并核对反应) · [专题图库](#专题图库) · [快速开始](#快速开始) · [核心能力](#核心能力) · [工作原理](#工作原理) · [CDXML](#cdxml) · [MCP 与开源生态](#mcp-与开源生态) · [课程资料](#课程资料) · [本库规则](#本库规则)

**v2.10.0 · [追踪 2048 个原子](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/index.html?example=large#reactions)**　点选长链上的原子，比较反应前后的连接，或在不同候选之间追踪同一个氧。自动映射每侧可处理的显式原子从 256 个提高到 2048 个。[原子映射和限制](#反应中心分析) · [更新说明](CHANGELOG.md)

<a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/index.html?example=large#reactions"><img src="docs/assets/mapping-2100-zh.png" width="960" alt="2048 原子的长链取代，局部视图显示 C2046 与 Br2047 断键、与 O2048 成键"></a>

</div>

---

## 这是什么

**Organic Chemistry Graph** 把有机化学反应机理与合成路线做成**离线可开的单文件交互页**。页内的骨架结构式、形式电荷、单电子、2D 动画与 3D 球棍模型全部由脚本现画成 SVG；页面画出的每一个结构都会被核验脚本重新读回，逐原子检查价键与非键电子、补齐隐含氢算分子式，并逐帧核对元素、电荷与弯箭头的电子去向。

| 你想怎么用 | 入口 | 需要什么 |
| --- | --- | --- |
| **练习推电子** | [从 SN2 开始](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/#sn2-azide-inversion) · [离线练习页](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Practice-2.10.0.html) | 浏览器直接练习，或下载 HTML 后双击打开。无需登录或安装 |
| **从案例开始改图** | [六案例研究包](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Studio-2.10.0.zip) | 解压后打开 `index.html`，在任一案例上点「编辑反应图」 |
| **自己画结构和反应** | [单文件 HTML](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0.html) · [macOS App](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0-macOS.dmg) | 支持 WebGL 2 或 WebGPU 的桌面浏览器，或 macOS 13+ 原生应用 |
| **直接看反应机理与动画** | [在线专题目录](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/)（[本地索引](index.html)） | 现代浏览器即可，单文件下载后离线可看 |
| **下载机理矢量图** | [试读 Diels–Alder 第 2 帧](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/diels-alder/?view=nvkchem#s2) | 选择 **精绘**，点击 **下载本帧 SVG**。5 个专题共 23 帧，离线可用 |
| **画结构式、算性质与写机理页** | [结构式与机理工作台](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/)（[`playground/`](playground/index.html)） | 浏览器本地算 SMILES / TPSA / 官能团 / IR / pKa / Morgan 对比并导出页面 |
| **接进 AI 智能体协作** | [MCP 服务器（24 工具）](mcp/README.md) · [Agent Skill](skills/organic-chemistry-graph/SKILL.md) | Node ≥ 18（或 Deno / Bun）；可选免 Key 联网查 OPSIN & PubChem |
| **编辑 CDXML 与期刊排版** | 每个专题的 `.cdxml` · `ochem cdxml` · [ChemDraw Skill](chemdraw/README.zh-cn.md) | 导出零依赖；读回核对、期刊样式、图片识别结构等需要 Python 运行环境（`npm run chemdraw:install`） |
| **接进命令行或本地脚本** | `ochem` 命令行（[`core/`](core/) 零依赖引擎） | Node ≥ 18；零第三方 npm 运行时依赖 |

三条不会让步的原则：

- **绝对离线**：所有专题页、工作台与核心引擎零 CDN、零在线字体、零第三方运行时依赖；HTML 构建脚本发现外链资源会直接拒绝输出。
- **结构与电子账必复算**：脚本从实际绘图数据重算价键、电子总数、相邻帧原子/电荷守恒，并按每根弯箭头的 `from` / `to` 逐原子对照键级变化，绝不画“好看但价键不对”的示意图。
- **分层标注清楚**：明确区分用户原图、脚本精确核验、文献依据与教学理想化示意，不把教学示意写成实测数据。

---

## 反应中心分析

打开[在线工作台](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/#reactions)或 App 的「反应与对比」，试试这三个例子。输入框始终保留原式，下方可以复制当前方案的映射 SMILES。

- **乙烯加溴** · `C=C.BrBr>>BrCCBr` 中，交换等价碳或溴的编号仍得到相同的反应图。引擎合并这些方案，显示碳碳键级由 2 降为 1、Br–Br 断裂和两根 C–Br 键形成。
- **Fischer 酯化** · 粘贴 `CC(=O)O.CCO>>CC(=O)OCC.O`，用「比较映射」切换方案。观察水中的氧来自乙酸羟基还是乙醇。两种配对的图编辑代价相同，仅凭反应式无法确定实际来源。
- **SN2 · 自动映射** · `CCBr.[OH-]>>CCO.[Br-]` 共有 4 个原子得到匹配，青圈标出其中 3 个发生变化的原子。C2–Br3 断裂，C2–O4 形成，负电荷从 O4 转移到 Br3。

用 Python 3.10 以上版本安装 [PyPI 2.10.0](https://pypi.org/project/organic-chemistry-reaction/2.10.0/)。下方命令同时安装 Node 运行时，已有 Node.js 18 以上版本时可省略 `[node]`。

```bash
python -m pip install "organic-chemistry-reaction[node]==2.10.0"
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
```

第一条 `ochem check` 命令默认尝试自动映射。第二条命令对已编号的溴甲烷示例使用 `--no-map`，只检查输入中的编号。Python 可通过 `reaction_center(rxn)` 单独查看反应中心，或通过 `map_reaction(rxn)` 单独读取映射。要关闭自动映射，给 `check` 或 `reaction_center` 传入 `auto_map=False`。

JavaScript 可用 `mapReaction(rxn)`、`reactionCenter(rxn)` 或 `checkReaction(rxn).center`。只使用已有编号时调用 `reactionCenter(rxn, { autoMap: false })`。MCP 的 `check_reaction` 在 `center.mapping` 中返回映射，传入 `"auto_map": false` 可关闭推断。

| Python 反应中心字段 | 含义 |
| --- | --- |
| `mapping.source`、`mapping.reason` | 来源为 `inferred`（自动推断）、`provided`（输入提供）或 `none`（未获得映射）。用 `reason` 查看跳过原因。 |
| `mapped_reaction`、`mapping.reaction` | 两者返回同一条带编号的反应式。没有可用映射时返回 `None`。 |
| `mapping.pairs` | 每项记录映射号 `map`、元素 `el` 及两侧从 0 开始的原子索引 `left` 和 `right`。 |
| `mapping.symmetry_collapsed` | 为真时，引擎已证明部分编号可以互换并合并了等价方案。JavaScript 和 MCP 中的字段为 `center.mapping.symmetryCollapsed`。 |
| `mapping.ambiguous`、`mapping.alternatives`、`mapping.truncated` | 合并后仍保留多个等代价最优方案时，`ambiguous` 为真。主方案之外最多列出 3 条备选反应式。若 `truncated` 为真，备选列表可能不全。 |
| `matched`、`maps` | 前者是两侧共有的映射号数量，后者是参与变化的原子映射号元组。 |
| `bonds` | `BondChange` 元组。每项给出两端的 `maps`、变化类型 `kind` 和前后键级 `before`、`after`。0 表示无键。 |
| `atoms` | `AtomChange` 元组。每项含 `map`、`el`、`isotope` 和前后状态 `before`、`after`。状态记录形式电荷 `charge`、附带氢数 `h`、非键电子数 `nonbonding` 和未配对电子数 `unpaired`。氢数不含单独列出的 H 原子，无法确定的电子数为 `None`。 |

**分开看覆盖范围与歧义。** 乙烯加溴和酯化都返回 `status=complete`，表示映射完整且反应式守恒。乙烯加溴的等价方案合并后，`ambiguous` 为假。酯化保留两种氧来源，`ambiguous` 为真。`partial` 只能比较部分变化，`unmapped` 表示没有可比编号，`invalid` 表示结构或映射校验失败。后两种情况下，空结果不能说明反应没有变化。

**自动映射的范围**

- 仅当反应物和产物均未编号、结构有效且反应式守恒时才尝试。已有编号原样保留，不补齐部分映射。两侧显式原子的元素与同位素必须逐一对应。单独写出的 `[H]` 算一个节点，因此 `[H]O[H]>>O` 虽然守恒，仍会返回 `atom_inventory`。
- 上面的长链反应有 2046 个碳、1 个溴和 1 个氧，恰好达到每侧 **2048 个显式原子**的自动映射上限。超过上限返回 `size_limit`。在预算内无法证实最低代价时返回 `search_limit`，两者都会保留守恒结果。工作台对超过 256 个原子的结构显示局部邻域，省略号标出延伸的键。输入映射号可以跳转，导出的 JSON 仍含全图配对。
- 引擎给显式氢参与的断键和成键分配较低代价，减少把氢转移误判为重原子基团迁移的情况。例如 `[H]Cl.N>>[Cl-].[H][NH3+]` 中，H1 从 Cl2 转移到 N3。图编辑代价用于排列候选，不能证明实际反应机理。
- 只有在重新编号后两侧的原子状态和键都能对应时，才合并候选。无法在预算内证明等价，或输入带有立体标记时，保留候选。输出保留试剂字段及 `@`、`@@`、`/`、`\` 标记。映射不推断立体构型。内置算法可离线使用，无需模型。`ochem research --map` 单独调用可选的 Chython 映射模型。

**首选方案如何变化。** 图编辑代价相同时，先比较碳骨架的保留程度，再考虑烷基与 O、N、S 的连接以及碳上氢数变化。比如 `C1CO1.CO>>OCCOC` 的首选方案会打开环上的 C–O 键，同时保留碳碳键。另一种同分解释仍可查看。实测同位素和用户编号优先。

### 追踪原子去向

在[工作台](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/#reactions)的「Fischer 酯化」中点选氧原子。两个同分方案都涉及这两个氧，但它们在酯和水中的去向相反。点击方案可切换结构图，选择「模拟 ¹⁸O 标记」可按当前去向加标、清除两侧编号后重新搜索。这里的去向是人为假设，不能证明真实的氧来源。

```bash
ochem check "CC(=O)O.CCO>>CC(=O)OCC.O" --explain
ochem check "CC(=O)O.CCO>>CC(=O)OCC.O" --probe 4 --probe-index 1
```

在 576 条构造的酰基转移与环醚开环输入中，首选方案的键变化和氢数变化符合预设的从 **482 条提高到 576 条**。两版均保留 188 条的并列候选。另有 168 条多环测试从 0 条完成映射提高到 168 条。60 步教学参考保持 57 步严格一致、60 步在对称换号后相符。输入包含相同反应的不同写法，结果不能外推为未知反应的实验准确率。

[原子去向与接口](docs/mapping-inspector.md) · [v2.10.0 性能、对照与复现](docs/mapping-210.md) · [教学参考方法](docs/research.md#反应中心的离线自动映射)

## 推电子练习

<a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/"><img src="docs/assets/practice-zh.png" width="960" alt="推电子练习中文版，显示带编号的分子结构、原子与化学键选项以及答题进度"></a>

[在线打开练习页](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/)，或在 App 侧栏选择「推电子练习」。阅读带练习的专题时，点「练习本专题」即可从对应步骤开始。图中数字是原子编号，可直接点结构式，也可以用键盘操作原子和键按钮。

| 试做一题 | 在结构式上怎么选 | 观察什么 |
| --- | --- | --- |
| [SN2 取代](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/#sn2-azide-inversion) | 点 N5，再点 C1。点 C1–Br2 键的中点，再点 Br2。 | N5 的孤对形成新键，离去的 Br2 带走原键的电子对。两根箭头属于同一步，输入顺序不限。 |
| [丙烯加 HBr](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/#alkene-hbr-addition) | 点 C1=C2 键的中点，选 H3，再选与 H3 成键的 C1。 | 比较两个烯碳，判断正电荷留在哪一端。 |
| [自由基溴代](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/#radical-bromination) | 从 Br3–Br4 键的中点出发，分别向 Br3 和 Br4 各画一根鱼钩箭头。 | 均裂后两个溴原子各得一个电子。 |

**核对答案。** 展开「对照目标帧」比较结构。完成后，点任一箭头单独查看它的作用，再核对两帧共同显示的编号原子之间的键级变化和各自的形式电荷变化。题库共 143 根参考箭头，其中 10 根是单电子鱼钩。

**重做错题。** 答错、使用提示或查看答案都会将题目加入「错题本」。独立完成一次即可移出。进度保存在当前浏览器，存储不可用时只在本次打开期间保留。

**判题范围。** 练习取自 19 个通过核验的机理规格。其余 3 个手绘专题和只改变构象的步骤不出题。如果同一组电子来源和去向有多种配对，核验通过的画法都可接受。电子账相符仍不足以证明实际反应路径或立体化学。

<details>
<summary>从源码构建并测试练习页</summary>

修改专题或界面后运行 `npm run build:practice` 生成 [`practice/index.html`](practice/index.html)，运行 `npm run build:app` 构建完整 App。运行 `npm test` 检查题库及页面是否同步。装有 Playwright 和 Chromium 时，运行 `node tools/check-practice-browser.mjs` 断网遍历题库并测试 App 跳转。

</details>

## 在画布上修改并核对反应

[下载六案例研究包](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Studio-2.10.0.zip)，解压后打开 `index.html`。在 Diels–Alder 环加成案例上点「编辑反应图」，试着删除一根键再撤销，观察顶部的守恒状态和分类变化。点「核对反应」把反应 SMILES 送回工作台，逐项检查元素、同位素、电荷和原子映射号。

<p align="center"><img src="docs/assets/canvas-zh.png" width="940" alt="离线 结构画布中的 Diels–Alder 反应，顶部工具栏显示守恒结果和反应分类"></p>

- **保留布局。** 导出 `.rsk` 保存文字、箭头和坐标。下次在画布上点「打开文件」继续编辑。手绘反应要先在箭头的 **Reaction roles** 中指定反应物和产物。
- **查找相似样例。** [网页工作台](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/#reactions) 和 App 都能对已知反应物与产物进行离线分类，覆盖 20 个教学类别。绘图画布随独立 App 和研究包提供。工作台和顶部工具栏支持中英文，编辑器内部控件为英文，研究包首页和报告为中文。
- **判断预测的适用范围。** [内置模型](skills/organic-chemistry-graph/assets/reaction-model.json)对 210 条教学反应按 10 组轮流留出验证。应用判定阈值后，模型为 185 条给出类别，其中 182 条正确，另 25 条未判定。结果仅反映这组内部样例的表现。自动原子映射和 NMR 预测需复核，缺少参考数据的位点保留空值。

### 复跑一次分析

使用 Python 3.10 或更高版本。下方命令从 GitHub Releases 安装 v2.10.0 的 wheel，并安装 Node 运行时、原子映射、绘图和谱图扩展。已有 Node.js 18 或更高版本时可去掉 `node`。

```bash
python -m pip install "organic-chemistry-reaction[node,mapping,reshiki] @ https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/organic_chemistry_reaction-2.10.0-py3-none-any.whl"
ochem classify "CCBr.[OH-]>>CCO.[Br-]"
ochem research "CCBr.[OH-]>>CCO.[Br-]" --map --reshiki --nmr -o study.zip
ochem research --verify study.zip
```

解压 `study.zip` 后打开 `report.html`，查看 RDKit 核验、成键与断键、产物 ¹H 和 ¹³C 位移预测及可编辑文件。在解压目录运行 `ochem research --input workflow.json -o replay.zip` 即可复跑。压缩包校验只能确认文件完整性，化学解释仍需人工判断。

[编辑器说明](docs/embedded-editor.md) · [方法与验证范围](docs/research.md) · [Python 安装包](https://pypi.org/project/organic-chemistry-reaction/)

## 专题图库

<table>
  <tr>
    <td width="33%" align="center">
      <a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-steps/">
        <img src="topics/birch-anisic-acid-steps/preview.png" alt="Birch 还原–烷基化分步机理页截图">
      </a>
      <br>
      <sub><b><a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-steps/">Birch 还原–烷基化（11 帧）</a></b> · 核验 92/92</sub>
    </td>
    <td width="33%" align="center">
      <a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-animation/">
        <img src="topics/birch-anisic-acid-animation/preview.png" alt="Birch 2D 机理动画页截图">
      </a>
      <br>
      <sub><b><a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-animation/">Birch 2D 机理动画（13 幕）</a></b> · 核验 74/74</sub>
    </td>
    <td width="33%" align="center">
      <a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/ruo4-phenyl-to-cooh/">
        <img src="topics/ruo4-phenyl-to-cooh/preview.png" alt="RuO4 芳环降解 2D 与 3D 机理页截图">
      </a>
      <br>
      <sub><b><a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/ruo4-phenyl-to-cooh/">RuO₄ 芳环降解（2D + 3D）</a></b> · 76/76 + 43/43</sub>
    </td>
  </tr>
</table>

当前仓库共收录 **22 个完整核验专题**（全部在真实浏览器与核验脚本下通过检查）：

| 专题 | 反应路线与内容亮点 | 形式与核验 | 在线 / 源码 |
| --- | --- | --- | --- |
| **Birch 还原–烷基化分步机理** | 邻甲氧基苯甲酸 → 2-丁基环己-2-烯酮；串联还原烷基化、烯醇醚水解、β-酮酸脱羧与异构化，19 根弯箭头，紫/青追踪 C1 与 C2 | 手绘引擎 · 11 帧 · **92/92** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-steps/) · [`topics/birch-anisic-acid-steps/`](topics/birch-anisic-acid-steps/) |
| **Birch 2D 全程机理动画** | 同一合成路线的连续动态演示；试剂进场、弯箭头逐笔画出、成断键插值与副产物离场，可暂停与拖拽进度条 | 2D 动画 · 13 幕 · **74/74** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-animation/) · [`topics/birch-anisic-acid-animation/`](topics/birch-anisic-acid-animation/) |
| **RuO₄ 催化芳环氧化降解** | 环己基苯 → 环己甲酸（Sharpless 条件 `RuCl₃ / NaIO₄`）；三次 [3+2] 环加成–碎裂、α-酮酸氧化脱羧、Ru 价态与 28 电子账 | 2D **76/76** + 3D 球棍 **43/43** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/ruo4-phenyl-to-cooh/) · [`topics/ruo4-phenyl-to-cooh/`](topics/ruo4-phenyl-to-cooh/) |
| **Fischer 酸催化酯化（PADPED）** | 乙酸 + 乙醇 → 乙酸乙酯；标准六步质子化/加成/消除（12 根弯箭头），青圈追踪乙醇氧留存，首个 Spec 驱动生成专题 | 引擎生成 · 7 帧 · **42/42** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/fischer-esterification/) · [`topics/fischer-esterification/`](topics/fischer-esterification/) |
| **羟醛缩合与 E1cb 脱水** | 乙醛 → 巴豆醛；碱催化 α-去质子、烯醇负离子亲核加成与 E1cb 消除得共轭 α,β-不饱和醛（14 根弯箭头） | 引擎生成 · 6 帧 · **39/39** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/aldol-condensation/) · [`topics/aldol-condensation/`](topics/aldol-condensation/) |
| **亲电芳香取代：苯的溴代** | 苯 + Br₂ / FeBr₃ → 溴苯；Lewis 酸活化 Br₂、Wheland σ-络合物形成、[FeBr₄]⁻ 夺质子恢复 6π 芳香性 | 引擎生成 · 4 帧 · **21/21** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/eas-bromination/) · [`topics/eas-bromination/`](topics/eas-bromination/) |
| **Diels–Alder [4+2] 环加成** | 1,3-丁二烯 + 丙烯醛 → 环己-3-烯甲醛；s-trans 到 s-cis 构象翻转与协同闭环，示范成键端点 `to: [端, X]` 写法 | 引擎生成 · 3 帧 · **11/11** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/diels-alder/) · [`topics/diels-alder/`](topics/diels-alder/) |
| **烯烃亲电加成与马氏规则** | 丙烯 + HBr → 2-溴丙烷；对比演示 π 键质子化指向仲碳正离子中间体形成与 Br⁻ 捕获，3 根弯箭头全对照 | 引擎生成 · 3 帧 · **12/12** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/alkene-hbr-addition/) · [`topics/alkene-hbr-addition/`](topics/alkene-hbr-addition/) |
| **SN2 与构型翻转** | (R)-2-溴丁烷 + N₃⁻ → (S)-2-叠氮丁烷；背面进攻，一步完成，R 变成 S（2 根弯箭头） | 引擎生成 · 2 帧 · **8/8** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/sn2-azide-inversion/) · [`topics/sn2-azide-inversion/`](topics/sn2-azide-inversion/) |
| **SN1 溶剂解** | 叔丁基溴 + 水 → 叔丁醇；先电离成碳正离子，再被水捕获（4 根弯箭头） | 引擎生成 · 4 帧 · **23/23** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/sn1-tert-butyl-bromide/) · [`topics/sn1-tert-butyl-bromide/`](topics/sn1-tert-butyl-bromide/) |
| **E2 反式消除** | meso-1,2-二溴-1,2-二苯乙烷 → (E)-1-溴-1,2-二苯乙烯；反式共平面与立体专一（3 根弯箭头） | 引擎生成 · 2 帧 · **10/10** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/e2-anti-elimination/) · [`topics/e2-anti-elimination/`](topics/e2-anti-elimination/) |
| **E1 脱水** | 1-甲基环己醇 → 1-甲基环己烯；三级碳正离子与 Zaitsev 规则（5 根弯箭头） | 引擎生成 · 4 帧 · **21/21** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/e1-dehydration/) · [`topics/e1-dehydration/`](topics/e1-dehydration/) |
| **环氧化物酸性开环** | 2,2-二甲基环氧乙烷 + 甲醇 → 2-甲氧基-2-甲基-1-丙醇；进攻取代较多的碳（6 根弯箭头） | 引擎生成 · 4 帧 · **22/22** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/epoxide-opening-acid/) · [`topics/epoxide-opening-acid/`](topics/epoxide-opening-acid/) |
| **Grignard 加成** | CH₃MgBr + 苯甲醛 → 1-苯基乙醇；加成与酸水后处理分两步（6 根弯箭头） | 引擎生成 · 4 帧 · **21/21** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/grignard-addition/) · [`topics/grignard-addition/`](topics/grignard-addition/) |
| **Wittig 反应** | 亚甲基三苯基膦 + 苯甲醛 → 苯乙烯；[2+2] 与逆 [2+2]，经氧磷杂四元环（8 根弯箭头） | 引擎生成 · 5 帧 · **25/25** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/wittig-olefination/) · [`topics/wittig-olefination/`](topics/wittig-olefination/) |
| **Claisen 缩合** | 2 乙酸乙酯 → 乙酰乙酸乙酯；加成–消除，最后的去质子拉动平衡（14 根弯箭头） | 引擎生成 · 6 帧 · **43/43** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/claisen-condensation/) · [`topics/claisen-condensation/`](topics/claisen-condensation/) |
| **Michael 加成** | 丙二酸二乙酯 + 甲基乙烯基酮；共轭加成到 β 碳，得 1,5-二羰基化合物（10 根弯箭头） | 引擎生成 · 4 帧 · **26/26** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/michael-addition/) · [`topics/michael-addition/`](topics/michael-addition/) |
| **Cannizzaro 歧化** | 2 苯甲醛 + HO⁻ → 苯甲酸根 + 苯甲醇；负氢直接转移（7 根弯箭头） | 引擎生成 · 4 帧 · **22/22** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/cannizzaro-reaction/) · [`topics/cannizzaro-reaction/`](topics/cannizzaro-reaction/) |
| **Friedel–Crafts 酰基化** | 苯 + 乙酰氯 / AlCl₃ → 苯乙酮；酰基正离子与芳鎓离子（8 根弯箭头） | 引擎生成 · 6 帧 · **33/33** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/friedel-crafts-acylation/) · [`topics/friedel-crafts-acylation/`](topics/friedel-crafts-acylation/) |
| **硼氢化–氧化** | 丙烯 → 1-丙醇；反马氏、同面加成，碳从硼迁移到氧（9 根弯箭头） | 引擎生成 · 7 帧 · **39/39** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/hydroboration-oxidation/) · [`topics/hydroboration-oxidation/`](topics/hydroboration-oxidation/) |
| **自由基溴代** | 异丁烷 + Br₂（光照）→ 叔丁基溴；单电子箭头逐键核对（10 根弯箭头） | 引擎生成 · 5 帧 · **36/36** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/radical-bromination/) · [`topics/radical-bromination/`](topics/radical-bromination/) |
| **Beckmann 重排** | (E)-苯乙酮肟 → 乙酰苯胺；与 –OH 反位的苯基迁移（14 根弯箭头） | 引擎生成 · 7 帧 · **41/41** | [在线阅读](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/beckmann-rearrangement/) · [`topics/beckmann-rearrangement/`](topics/beckmann-rearrangement/) |

---

## 独立 App

独立 App 集成 22 个机理专题、推电子练习、分子工作台、结构画布和机理工作室。练习、绘图、核验和导出都能离线完成。数据库查询与远程模型调用默认关闭。

<p align="center"><img src="docs/assets/app-reaction-zh.png" width="920" alt="深色反应工作台，展示反应式、守恒检查和反应分类"></p>

<table><tr>
<td width="50%"><img src="docs/assets/app-library.png" alt="机理专题页：专题卡片，封面是带弯箭头的机理帧（截图为较早版本）"></td>
<td width="50%"><img src="docs/assets/app-studio.png" alt="机理工作室：左侧编辑机理规格 JSON，右侧逐帧核验并导出"></td>
</tr></table>

| 形式 | 在 [Releases](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/tag/v2.10.0) 下载 | 说明 |
| --- | --- | --- |
| **macOS App** | [通用 DMG](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0-macOS.dmg) · [ZIP](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0-macOS.zip) | 支持 Apple 芯片和 Intel，需 macOS 13+。使用临时签名，未经 Apple 公证。 |
| **完整 App** | [Organic-Chemistry-Graph-2.10.0.html](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0.html) | 下载后用新版桌面浏览器打开，包含练习与专题原文，绘图引擎按需加载。 |
| **独立练习页** | [Organic-Chemistry-Practice-2.10.0.html](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Practice-2.10.0.html) | 只需这一个文件即可离线完成 67 道题，内含中英文解析。 |
| **研究包** | [Organic-Chemistry-Studio-2.10.0.zip](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Studio-2.10.0.zip) | 包含 App、六套可编辑反应图、五个逐帧机理、报告、工作流输入与 Python 安装包。 |

App 里能做的事：

- **概览**：逐帧轮播 Fischer 酯化，快速分析一个 SMILES。
- **机理专题**：按类别和关键词筛选 22 个专题，在 App 内阅读，下载 HTML 或 ChemDraw `.cdxml`。
- **推电子练习**可按专题和步骤选题，也可随机抽题。完成后点「阅读完整专题」回到对应机理帧。
- **分子工作台**：骨架式、分子式、不饱和度、逐原子电子账、官能团、TPSA、参考 IR 与 pKa；导出 SVG 或 ChemDraw。
- **反应与对比**支持守恒核对、[反应中心分析](#反应中心分析)及双分子 Morgan 相似度计算。
- **机理工作室**：编辑机理规格 JSON，逐帧核验；通过后导出离线页面、每帧 SVG 和 CDXML。内置 19 个专题规格和一个“箭头画反”的错误示范。

App 界面默认跟随系统语言，点侧栏底部的 `EN` / `中文` 随时切换，macOS 上也可以用菜单 **显示 › 语言**。全部 19 个练习专题的逐帧说明、物种标签和提示都有**中文和英文**。模型起草和讲解用当前界面的语言。引擎的核验报告、参考 IR 与 pKa 表和原专题页正文目前只有中文。

### 联网与模型（可选，默认关闭）

两项功能都在 **联网与模型** 页手动打开；关着的时候 App 不发出任何网络请求，概览页会显示本次会话一共发了多少个请求。

| 功能 | 做什么 | 发出去的内容 | 哪个版本有 |
| --- | --- | --- | --- |
| **化学数据库查询** | 分子工作台可以按名称查结构（先用 [OPSIN](https://www.ebi.ac.uk/opsin/) 解析 IUPAC 系统命名，查不到再问 [PubChem](https://pubchem.ncbi.nlm.nih.gov/)），并用 PubChem 的记录核对分子式、分子量、TPSA 和氢键供体/受体数 | 只有你输入的名称或 SMILES；不需要账号 | macOS App 与单文件 HTML |
| **模型 API** | 机理工作室里描述一个反应，模型起草机理规格，引擎逐帧核验；没通过就把核验报告交回模型修改，最多 3 轮。也可以让模型讲解当前这一步 | 反应描述、机理规格和核验报告，发给你自己设置的服务 | 只有 macOS App |

模型来源有两种：

- **Claude**：填 [Claude Console](https://platform.claude.com/) 的 API 密钥，默认模型 `claude-opus-5-5`。用官方接口时会打开服务端后备（`fallbacks: "default"`）：主模型因安全分类拒答时，由后备模型接着完成，结果里会注明。
- **OpenAI 兼容接口**：填接口地址、模型名和密钥，可接 DeepSeek、通义千问、Kimi、豆包、智谱 GLM、OpenAI 等，设置页有这些服务的地址预设。本机的 Ollama 这类服务不需要密钥。

密钥只存在 macOS 钥匙串里，并和接口地址绑定：换了地址要重新保存。请求由 App 的原生代码发出，密钥保存后界面读不回来；接口地址必须是 https，http 只允许本机（localhost、127.0.0.1）。App 没有开发者签名，更新 App 后第一次读钥匙串时系统可能弹窗询问，点 **始终允许** 即可。模型 API 按用量计费，费用由你的服务商收取。

> **第一次打开 macOS App**：App 没有 Apple 开发者签名，系统会拦下。到 **系统设置 › 隐私与安全性**，在页面底部点 **仍要打开**；或在终端运行 `xattr -dr com.apple.quarantine "/Applications/Organic Chemistry Graph.app"`。

从源码构建：`npm run build:app` 生成单文件版，`npm run build:app:mac` 另出 macOS App、`.zip` 与 `.dmg`（需要 Xcode 命令行工具）。产物都在 `dist/`。界面源码在 [`app/`](app/)。

---

## 快速开始

### 方式一：浏览器直接使用（零安装）

| 入口 | 在线地址 | 用途 |
| --- | --- | --- |
| **专题总目录** | [felixjiashengfu.github.io/Organic-Chemistry-Reaction](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/) | 按反应类型与关键词检索全部 22 个可离线下载的单文件机理页 |
| **推电子练习** | […/practice/](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/) | 选择原子或键补齐弯箭头，逐步看解析，重做错题 |
| **结构式与机理工作台** | […/playground/](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/) | 输入 SMILES 实时出图与算物性/IR/pKa，双分子对比、机理规格在线核验与 HTML 导出 |
| **MCP 与开源服务专页** | […/mcp/](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/mcp/) | 浏览 24 个工具说明、一键复制各客户端配置与外部开源化学 MCP 选型 |
| **CHMB42 课程归档** | […/courses/chmb42/](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/courses/chmb42/) | 查看 UTSC 有机化学 II 大纲、红外讲义、历年期末真题与实验资料 |

### 方式二：接入 AI 智能体（MCP + Agent Skill）

先克隆仓库并运行安装辅助脚本（建议先加 `--dry-run` 预览安装位置与配置）：

```bash
git clone https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction.git
cd Organic-Chemistry-Reaction
node tools/install.mjs --dry-run   # 预览安装路径与各平台 MCP 配置
node tools/install.mjs             # 安装 Agent Skill 并输出本机绝对路径配置
```

常用终端智能体接入命令（20+ 客户端的 JSON/TOML/HTTP 详细接入指南见 [`docs/platforms.md`](docs/platforms.md)）：

```bash
# Claude Code（注意服务名需写在 --env 之前）
claude mcp add --scope user organic-chemistry-graph --env OCG_OUTPUT_DIR=/你的目录 -- node /ABS/PATH/mcp/server.mjs

# OpenAI Codex CLI
codex mcp add organic-chemistry-graph --env OCG_OUTPUT_DIR=/你的目录 -- node /ABS/PATH/mcp/server.mjs

# Gemini CLI（注意 --env 放在命令末尾）
gemini mcp add --scope user organic-chemistry-graph node /ABS/PATH/mcp/server.mjs --env OCG_OUTPUT_DIR=/你的目录
```

装好后可以直接对智能体说：

> 把乙酸与乙醇的 Fischer 酯化机理拆成标准帧，检查每一根弯箭头的电子账并导出单文件 HTML；顺便查一下乙酸乙酯的 GHS 安全注意事项和主要红外特征峰。

如需给网页端连接器（如 Claude.ai / ChatGPT / Dify / 扣子）使用 Streamable HTTP（`/mcp`）或旧版 SSE（`/sse`）：

```bash
node mcp/server.mjs --http --port 8848
```

### 方式三：命令行 `ochem` 与本地校验

```bash
node skills/organic-chemistry-graph/scripts/ochem.mjs analyze "COc1ccccc1C(=O)O"
node skills/organic-chemistry-graph/scripts/ochem.mjs groups  "CC(=O)Oc1ccccc1C(=O)O"
node skills/organic-chemistry-graph/scripts/ochem.mjs compare "CCO" "COC"
node skills/organic-chemistry-graph/scripts/ochem.mjs check   "CC(=O)O.OCC>>CC(=O)OCC.O"
node skills/organic-chemistry-graph/scripts/ochem.mjs stereo  "C[C@H:1](Br)CC.[OH-]>>C[C@@H:1](O)CC.[Br-]" --expect inversion
node skills/organic-chemistry-graph/scripts/ochem.mjs page    topics/fischer-esterification/spec.json -o /tmp/fischer.html
node skills/organic-chemistry-graph/scripts/ochem.mjs cdxml   topics/fischer-esterification/spec.json -o /tmp/fischer.cdxml

npm test               # 未安装 NVKChem 或 RDKit 时跳过实际调用 Python 的可选测试
```

### 方式四：用 pip 安装（PyPI）

用 Python 3.10 以上版本从 [PyPI](https://pypi.org/project/organic-chemistry-reaction/2.10.0/) 安装。按本机是否已有 Node 选择一条安装命令。

```bash
python -m pip install organic-chemistry-reaction==2.10.0          # 电脑上已有 Node ≥ 18
python -m pip install "organic-chemistry-reaction[node]==2.10.0"  # 连同 Node 一起装

ochem analyze "COc1ccccc1C(=O)O"                  # 与 node …/ochem.mjs 完全相同的命令行
organic-chemistry-reaction-mcp                    # MCP 服务器（stdio；--http 为远程模式）
python -m organic_chemistry_reaction              # 版本、所用的 Node、skill 目录
```

Python 里可以直接调用带类型的函数，例如 `import organic_chemistry_reaction as ocr` 后 `ocr.analyze("CCO").formula`；`ochem("analyze", "CCO")` 仍返回解析好的 JSON。包里带的是与本仓库相同的 `mcp/` 与 skill 文件，说明见 [docs/PYPI.md](docs/PYPI.md)。

### 可选的 NVKChem 绘图与导出

Fischer 酯化、羟醛缩合、苯溴代、Diels–Alder 和丙烯加成的单文件页面已内嵌两套矢量图。读者无需安装 Python。原有手绘动画和工作台使用 OCG 渲染器。

本地 [MCP](mcp/README.md) 的 `render_structure` 和 `build_mechanism_page` 支持传 `"renderer": "nvkchem"`，分别生成 NVKChem SVG 和双视图 HTML。默认使用 `ocg`，HTTP / SSE 只支持 `ocg`。

要在本地生成新图，使用 Python 3.10 以上和 [NVKChem 1.0.6](https://github.com/SBP359/NVKChem)（MIT）。在仓库根目录运行以下命令，也可以用 `OCG_NVKCHEM_PYTHON` 指定装好该包的 Python 可执行文件。

```bash
uv venv .venv --python 3.12
uv pip install nvkchem==1.0.6
node skills/organic-chemistry-graph/scripts/ochem.mjs render "CC(=O)O" --nvkchem -o dist/acetic.svg
node skills/organic-chemistry-graph/scripts/ochem.mjs frame topics/diels-alder/spec.json --frame 2 --nvkchem -o dist/cycloaddition.svg
node skills/organic-chemistry-graph/scripts/ochem.mjs page topics/fischer-esterification/spec.json --nvkchem -o dist/fischer.html
npm run build:topics:nvkchem
```

`frame` 从 1 开始编号。发布双视图请用 `build:topics:nvkchem`，原来的 `build:topics` 和 `build:fischer` 会写出仅含 OCG 的页面。NVKChem 读取 OCG 排好版的同一份分子图，不重复解析 SMILES。立体标记 `@`、`/`、`\` 仍沿用 OCG 的二维处理，不推断立体构型。

机理先通过 OCG 电子账和守恒检查，再由 NVKChem 校验绘图场景。任一错误都会停止导出，唯一的兼容例外是 **二配位 Br⁺**。NVKChem 1.0.6 对它使用中性 Br 的键级上限 1。苯溴代第 2 帧保留原结构，并在图下和 SVG 描述中标明差异。页面核验计数来自 OCG。

### 可选的立体化学检查（RDKit）

`check` 和 `verify` 只读分子图的连接方式，不读 SMILES 里的 `@` / `@@` 与 `/` `\`。所以同一条 SN2，构型翻转和构型保持在它们眼里完全一样：

```bash
ochem check "C[C@@H](Br)CC.[OH-]>>C[C@H](O)CC.[Br-]"     # 构型翻转，化学正确 → balanced: true
ochem check "C[C@@H](Br)CC.[OH-]>>C[C@@H](O)CC.[Br-]"    # 构型保持，化学错误 → balanced: true
```

`groups` 的 `stereocenters` 按拓扑等价类找出潜在手性中心，并列出 SMILES 里明写了构型的原子（`specifiedAtoms`），但引擎不保存构型本身；带 `@`、`/`、`\` 的输入会标出 `stereoIgnored`。也就是说，一份机理规格可以把守恒算得分毫不差、构型却画反了，而核验一句都不会说。

`ochem stereo` 与 MCP 工具 `check_stereochemistry` 补上这一层：按原子映射号把两侧的立体中心对上，比较取代基的空间排列；结构由 RDKit 读入，R/S 标签只供显示。用 Python 3.10 以上安装 [RDKit](https://www.rdkit.org/)（BSD-3-Clause），或 `pip install "organic-chemistry-reaction[rdkit]==2.10.0"`；也可以用 `OCG_RDKIT_PYTHON` 指定解释器。

```bash
pip install "organic-chemistry-reaction[rdkit]==2.10.0"
ochem stereo "[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@@H:2]([OH:6])[CH2:4][CH3:5].[Br-:3]" --expect inversion
# → "ok": true, centers: [{ "map": 2, "before": "S", "after": "R", "method": "dummy-aligned", "verdict": "pass" }]
# 产物改成 [C@H:2]（构型保持）→ "ok": false，退出码 2
```

`--expect` 取 `inversion`（背面进攻的 SN2）、`retention`（邻基参与、两次翻转）、`racemize`（SN1，只报事实）或 `any`（默认，只报事实）。返回三类结论：

| 结论 | 判定 |
| --- | --- |
| 参与成键或断键的立体中心 | 有没有按 `--expect` 翻转 / 保持 |
| 没参与反应的立体中心 | 有没有悄悄变——**一律报 `error`，与 `--expect` 无关** |
| 两侧都标了构型的顺反双键 | `E`/`Z` 有没有动 |

结果里还带一份 `check` 的守恒结论：映射号对不上时构型本来也无从比起。退出码 0 通过、2 未通过，与 `check`、`verify` 一致。

**为什么不是简单比两侧的 R/S。** 取代基换掉以后优先级顺序可能跟着变，几何没动标签却变了，反之亦然。例如 `CH3-CHBr-CH2OH` 上的 Br 换成 CN：反应物里 Br 排第一，产物里 CH2OH 升到第一、CN 退到第二，两个优先级互换，于是**构型保持**的那一步看上去像翻转。所以工具比的是几何：把中心两侧的四个取代基一一对上（先按映射号，没编号的按结构），换掉的那一个两侧当成同一个占位原子（`method` 为 `dummy-aligned`），再看排列变没变。对不上时判 `unknown` 并给出 `reason`；标签只供显示。

离线分类与核心引擎可独立运行。立体检查和研究分析需要 RDKit。

---

## 核心能力

| | 能力 | 说明 |
| --- | --- | --- |
| ⚛️ | **零依赖化学图引擎** | `core/` 纯 ES 模块（Node ≥ 18 / Deno / 浏览器通用）：解析 SMILES（含电荷、原子映射、同位素 `[13C]`/`[2H]` 与芳香自动凯库勒化），输出分子式、分子量、单同位素质量、共振式无关不饱和度、总电子数及逐原子非键电子检查。 |
| 🎯 | **逐原子弯箭头核验** | 按每根弯箭头的 `from` / `to` 推算下一帧每个映射原子的键级变化与孤对电子转移，并与下一帧画出的实际结构对照——自动抓出箭头指反、超八隅体、隐藏 H 迁移或自由基电子数奇偶不符。 |
| 🔬 | **立体化学护栏（可选）** | `ochem stereo` 与 MCP 的 `check_stereochemistry` 按映射号把两侧的立体中心对上，用 RDKit 的 CIP 规则判定反应中心是否按预期翻转 / 保持、旁观中心有没有悄悄变、双键 `E`/`Z` 有没有动——补上电子账看不见的那一层。取代基优先级互换时先用哑原子对齐再比，不会把构型保持误判成翻转。 |
| 🧪 | **30+ 官能团与波谱描述符** | `core/descriptors.js` 内置 Hückel 芳香性判定、30+ 官能团精确识别、Ertl TPSA、HBD/HBA、可旋转键、Fsp³、Lipinski 五规则、逐原子杂化、WL 潜在立体中心、教学参考 IR 峰位与 pKa 区间，以及 Morgan 指纹 Tanimoto 相似度对比。 |
| 🌐 | **免 Key 开源化学检索** | MCP 内置 EMBL-EBI OPSIN（IUPAC 系统名 → SMILES）与 NCBI PubChem PUG REST / View（物性、XLogP、GHS 象形图与 H/P 语句、2D 相似结构检索），返回前自动经本地引擎复算核验；支持 `OCG_OFFLINE=1` 一键断网纯本地运行。 |
| 🎨 | **单文件离线 HTML / SVG** | 内置深浅色自适应骨架式 SVG 渲染器（⊕/⊖ 徽章、成对孤对电子、单点自由基、紫/青/琥珀原子追踪圈）与单文件交互页生成器，输出 HTML 可直接发给学生或同事双击离线打开。 |
| ⚗️ | **ChemDraw 可编辑导出** | `core/cdxml.js` 把核验通过的机理逐帧写成 CDXML：结构、红色弯箭头（含单电子鱼钩）、孤对电子、绑定原子的 ⊕/⊖ 与追踪圈都在原位，质子转移里的 H 保留为独立原子；合并进来的 ChemDraw Skill 再把每个结构读回，按 InChIKey 与规格逐一比对。 |
| 🖥️ | **浏览器工作台 Playground** | 在线页面无需构建或命令行，直接在浏览器内绘制结构、检查反应守恒、比较双分子相似度、分析 IR/pKa、编辑 JSON 规格并一键下载可交互机理页。 |

---

## 工作原理

```mermaid
flowchart LR
    I["<b>输入</b><br/>SMILES / 反应式<br/>机理 Spec JSON / 化合物名"] --> C["<b>core/ 零依赖核心引擎</b><br/>smiles · chem · descriptors<br/>layout · mechanism · svg · page"]
    C --> V{"<b>自动复算核验</b><br/>价键 · 守恒 · 弯箭头电子账"}
    V -- "逐原子匹配通过" --> O1["<b>单文件离线机理页</b><br/>HTML + 自绘 SVG · 紫/青追踪圈"]
    V -- "工作台实时交互" --> O2["<b>Playground & ochem CLI</b><br/>结构绘图 · TPSA/IR/pKa · 导出 SVG"]
    V -- "智能体调度" --> O3["<b>24 工具 MCP & Agent Skill</b><br/>+ 免 Key OPSIN / PubChem 复算"]
```

<details>
<summary><b>不饱和度约定与弯箭头书写细则（引擎校验核心逻辑）</b></summary>

- **不饱和度（`unsaturation`）与共振式写法无关**：同一分子换一种共振式或将形式电荷画在邻近原子上，返回值不变（例如 DMSO 写成 `CS(C)=O` 与 `C[S+](C)[O-]` 均为 `0`）。普通中性分子等价于 `环数 + π 键数`；存在扩展价层的高价中心原子（如 S、P）时，自动扣除超出八隅体的电子对数（故 DMSO 为 `0`、SF₆ 为 `−2`）。若涉及离子、自由基或同位素等特殊约定，结果的 `notes` 会逐条说明；图上直接数的 `环 + π 键` 另记录在 `ringsPlusPi`。
- **弯箭头四条核心约束**：
  1. 红色弯箭头始终代表**一对电子**的流向：起点 `from` 必须真正带有电子对（孤对、形式负电荷或成键电子对），指向接受电子的原子或新键。
  2. 从键 `[A, B]` 出发与另一个原子 `X` 成新键时，**必须写明源键中哪一端成键**：`to: [B, X]`（先写原键上发起成键的端点，例如丙烯 π 键 C1 进攻 HBr 的 H 写为 `from: ["ene:1", "ene:2"], to: ["ene:1", "hbr:3"]`）；只写单原子 `to: "hbr:3"` 会因成键归属不明确被核验脚本报错拒绝。
  3. 核验结论完全由 `from` / `to` 与相邻帧原子映射推导，与坐标布局无关，并与下一帧的键级及非键电子增减逐一比对。
  4. 单电子步骤用鱼钩箭头（`kind: "single"`，半边箭头），一根鱼钩移动一个电子；单电子转移画成虚线鱼钩；原子追踪统一使用紫 / 青 / 琥珀追踪圈。Birch 专题的手绘页保留原来的 `e⁻` 小球。完整细则见 [`conventions.md`](skills/organic-chemistry-graph/references/conventions.md) 第 3 节。

</details>

---

## CDXML

<a id="chemdraw-skill"></a>[`chemdraw/`](chemdraw/) 是合并进来的 [ChemDraw Skill](https://github.com/ZiChenWang114514/chemdraw-skill)（作者 ZiChenWang114514，用 `git subtree` 并入，保留上游的目录结构与测试）。它用 `cdxml_toolkit` 生成和检查可编辑的 ChemDraw 文件：按 28 种期刊与课题组样式（JACS、Angew、Nature、Science……）出图、从结构图片或 PDF 识别结构（DECIMER 等 OCSR）、Markush、Excel 驱动的 SAR / 底物范围表、化学计量，以及 Word / PowerPoint 里的 ChemDraw 对象。详细说明见 [`chemdraw/README.zh-cn.md`](chemdraw/README.zh-cn.md)。

两边的分工：本库负责**机理是否成立**（逐原子电子账、弯箭头核验、交互页面），ChemDraw Skill 负责**出版级的可编辑图**。两者通过 CDXML 衔接：

```bash
# 核验通过的机理 → ChemDraw 文件，并用 ChemDraw Skill 把每个结构读回比对
node skills/organic-chemistry-graph/scripts/ochem.mjs cdxml topics/eas-bromination/spec.json -o eas.cdxml --check
# 只导出第 2、3 帧；单个分子也可以
node skills/organic-chemistry-graph/scripts/ochem.mjs cdxml topics/diels-alder/spec.json --frame 2,3 -o da.cdxml
node skills/organic-chemistry-graph/scripts/ochem.mjs cdxml "CC(=O)Oc1ccccc1C(=O)O" -o aspirin.cdxml
# 反过来：读出 .cdxml / .cdx / .mol / .sdf / Office 文件里的结构，逐个做电子账核对，再写进机理规格
node skills/organic-chemistry-graph/scripts/ochem.mjs read drawing.cdxml
# 直接使用 ChemDraw Skill 的全部命令（cdx.py）
node skills/organic-chemistry-graph/scripts/ochem.mjs chemdraw doctor --text
node skills/organic-chemistry-graph/scripts/ochem.mjs chemdraw draw --name aspirin aspirin-acs.cdxml
```

- 导出本身零依赖，浏览器、Deno 里也能用；`npm run build:cdxml` 为每个专题生成 `topics/<id>/<id>.cdxml`，`ochem page` 生成的页面顶部带“⬇ ChemDraw (.cdxml)”下载按钮（内嵌在单文件里，离线可用）。
- `--check`、`read`、`chemdraw` 需要 ChemDraw Skill 的 Python 运行环境：`npm run chemdraw:install`（同时把 `chemdraw`、`chemdraw-figures` 两个 Skill 装进 `~/.claude/skills` 与 `~/.agents/skills`），或 `node tools/install.mjs --with-chemdraw`。`npm run chemdraw:doctor` 查看状态。原生 PNG 渲染与 Office 嵌入还需要本机装有 ChemDraw 桌面版。
- 导出按标签字号等比缩放坐标，孤对、电荷与箭头端点相对标签的位置与网页一致；在 ChemDraw 里可用 *File › Apply Document Settings from* 套用 ACS Document 1996 等样式。规格没有写立体时，读回会从二维几何推出 E/Z，核对时按连接性与质子化状态比较并注明。
- 更新上游：`git subtree pull --prefix=chemdraw https://github.com/ZiChenWang114514/chemdraw-skill.git main --squash`。合并后对上游做的改动只有两处：`chemdraw/package.json`（声明 CommonJS，免得根目录的 `"type": "module"` 影响 `chemdraw/site/*.js`）与 `chemdraw/tests/test_runtime_baseline.py`（识别子目录前缀）。上游测试在 `chemdraw/` 里运行：`npm run test:chemdraw`。

---

## MCP 与开源生态

`mcp/server.mjs` 提供 **24 个 MCP 工具**与 **3 个工作流提示模板**（本地 stdio 24 个，HTTP / SSE 23 个。`research_reaction` 仅限本地 stdio；远程的 `read_structure_file` 只接受 `text`），支持 stdio、Streamable HTTP（`/mcp`）与 SSE（`/sse`），内置工作线程超时隔离与 `OCG_OUTPUT_DIR` 路径沙箱保护。完整环境变量（如 `OCG_TOKEN`、`OCG_OFFLINE`、`OCG_TOOL_TIMEOUT_MS`、`OCG_PUBCHEM_BASE`、`OCG_OPSIN_BASE`）与安全细节见 [`mcp/README.md`](mcp/README.md)。

<details>
<summary><b>查看全部 24 个 MCP 工具与 3 个提示模板</b></summary>

| 分类 | 工具 / 提示名 | 功能说明 | 联网 |
| --- | --- | --- | --- |
| **分子与光谱** | `analyze_molecule` | SMILES → 分子式、分子量、不饱和度、总电子数、逐原子非键电子与价键诊断 | 离线 |
| | `analyze_functional_groups` | 30+ 官能团、Ertl TPSA、HBD/HBA、Lipinski、杂化、立体中心、参考 IR 与 pKa | 离线 |
| | `compare_molecules` | 基于 Morgan 圆形指纹的 Tanimoto 相似度、分子式差分与结构关系判定 | 离线 |
| | `render_structure` | 按本库画风生成骨架式 SVG（浅色/深色、孤对/自由基/电荷与追踪圈） | 离线 |
| **反应与机理** | `check_reaction` | 检查反应守恒，列出原子和键的净变化。默认尝试为未编号反应配对，`auto_map: false` 可关闭推断 | 离线 |
| | `balance_reaction` | 求化学计量数，补出漏写的小分子，可按酸性 / 碱性介质配平氧化还原 | 离线 |
| | `classify_reaction` | 本地分类、最近教学样例与拒判原因 | 离线 |
| | `research_reaction` | RDKit 双重检查、分子性质、键变化，可选 Chython 映射和 产物 NMR 预测 | 本地 stdio |
| | `check_stereochemistry` | 按映射号比对两侧构型：反应中心是否按预期翻转 / 保持、旁观中心有无变动、双键 `E`/`Z` 有无改变（需 `rdkit`） | 离线 |
| | `verify_mechanism` | 逐帧电子账、守恒与弯箭头键级/孤对变化对照核验 | 离线 |
| | `suggest_arrows` | 由相邻两帧的键与电子变化推出弯箭头，列出全部备选 | 离线 |
| | `draft_mechanism` | 由 `帧1>>帧2>>帧3` 起草带弯箭头的机理规格并核验 | 离线 |
| | `build_mechanism_page` | 核验规格并导出单文件、离线可开的交互式 HTML 机理页 | 离线 |
| **ChemDraw** | `export_cdxml` | 把核验通过的机理（全部或指定帧）或单个 SMILES 导出为可编辑 CDXML；本地可加 `check` 用 ChemDraw Skill 读回比对 | 离线 |
| | `read_structure_file` | 读取 `.mol` / `.sdf` / `.rxn`（内置，可直接传文本），以及 `.cdxml` / `.cdx` / Office 文件（仅本地，需 ChemDraw Skill 运行环境），逐个做电子账核对 | 离线 |
| **专题与检索** | `list_topics` / `get_topic` | 列出或读取仓库内 22 个已核验专题的元数据、README 与规格 | 离线 |
| | `get_style_guide` | 返回本库绘图风格规范与机理 JSON 规格说明 | 离线 |
| | `search` / `fetch` | ChatGPT 深度研究兼容连接器，检索专题、文档与工具规则 | 离线 |
| **开源化学服务** | `name_to_smiles` | EMBL-EBI OPSIN（主）与 PubChem（备）将系统 IUPAC 名解析为经本地核验的 SMILES | 可选 |
| | `lookup_compound` | 查询 NCBI PubChem CID、规范 SMILES、InChIKey、XLogP 与别名，并本地复算描述符 | 可选 |
| | `get_compound_safety` | 从 PubChem PUG View 读取 GHS 危险象形图、警示词、H/P 安全防范语句 | 可选 |
| | `search_similar_compounds` | 基于 PubChem 2D 结构检索相似化合物并汇总基础物性 | 可选 |
| **提示模板** | `draw_mechanism` / `spectroscopy_and_structure` / `lab_safety_prep` | 分别引导 AI 执行标准机理拆解、官能团波谱解析与实验安全/化学计量预习 | — |

</details>

若你的场景需要 3D 构象搜索、SMARTS 批处理、逆合成或大规模 QSAR 数据清洗，可在客户端里按需搭配以下开源化学 MCP 项目（配置模板见 [`docs/platforms.md`](docs/platforms.md) 第 6 节）：

- [`OSU-NLP-Group/ChemMCP`](https://github.com/OSU-NLP-Group/ChemMCP) — 逆合成 / 前向反应预测与机器学习性质模型
- [`tandemai-inc/rdkit-mcp-server`](https://github.com/tandemai-inc/rdkit-mcp-server) — Python RDKit 全功能绑定（3D 构象生成、力场优化、SMARTS 批处理）
- [`molML/ChemLint`](https://github.com/molML/ChemLint) — 分子数据集清洗、Bemis–Murcko 骨架分析与活性悬崖检测
- [`Augmented-Nature/PubChem-MCP-Server`](https://github.com/Augmented-Nature/PubChem-MCP-Server) — 更深入的 PubChem BioAssay 生物活性与专利文献检索

### 可以搭配的开源化学工具

项目内置核验与渲染，提供可选的结构复核、自动映射和 NMR 预测。下表列出已有集成及可配合使用的其他工具。许可证一栏是读各仓库 `LICENSE` 原文与 PyPI 元数据得到的，版本为 2026 年 12 月的状态。

| 补的短板 | 工具 | 许可证 | 怎么接 |
| --- | --- | --- | --- |
| 分子性质与立体化学 | [RDKit](https://www.rdkit.org/) | BSD-3-Clause | `ochem stereo` 与 `ochem research` |
| 研究包可选映射 | [Chython ONNX](https://pypi.org/project/chython-rxnmap/) | LGPL-3.0-or-later | `ochem research --map` 对未编号反应本地推理，保留用户给出的编号 |
| 绘图与位移估计 | [ReShiki](third_party/reshiki/README.md) | 原创代码采用 MIT 选项，数据和第三方组件另计 | 内置画布、`--reshiki` 与 `--nmr` |
| 其他映射工具 | [RXNMapper](https://github.com/rxn4chemistry/rxnmapper) | MIT | 自动给反应编映射号，输出可直接喂给 `ochem check`（它会校映射号两侧元素是否一致）与机理规格 |
| 外部反应命名工具 | [rxn-insight](https://github.com/schwallergroup/rxn-insight) | MIT | 一次调用给出反应类别与名称（酯化、硝化、Suzuki、Diels–Alder 等），可直接填规格的 `title` / `title_en`；内部已带 RXNMapper |
| 真实文献条件与产率 | [Open Reaction Database](https://github.com/open-reaction-database/ord-schema) | 代码 Apache-2.0，**数据 CC BY-SA 4.0** | 数据许可与本库文字部分一致。数据以 parquet 形式托管在 Hugging Face 镜像上，可按需只下载一部分 |
| 逆合成路线 | [AiZynthFinder](https://github.com/MolecularAI/aizynthfinder) | MIT | 规划多步路线，再逐步交给本库出图。**要 Python 3.10–3.12**，不能和 RXNMapper 共用 3.13 环境，需单独环境或 Docker |
| 能垒与反应路径 | [GFN2-xTB](https://github.com/grimme-lab/xtb) | LGPL-3.0-or-later | 当 CLI 子进程调用，不构成合并作品。PyPI 上的包停在 2022 年且无 cp313 轮子，请用 GitHub release 二进制或 conda-forge |
| 严格的过渡态搜索 | [autodE](https://github.com/duartegroup/autodE) | MIT | 构象搜索 + NEB + 频率确认，比手工扫描严谨。只在 conda-forge 上，PyPI 装不到 |

**三条已经踩过的坑。**

1. **RXNMapper 装上会直接报错。** 它自带的权重是 PyTorch 1.6 以前的旧 pickle 格式，而 torch ≥ 2.6 默认 `weights_only=True`，加载时抛 `UnpicklingError`。把权重转成 safetensors 即可（ALBERT 的 embedding 是共享张量，`save_file` 之前要先 `detach().clone()`），或者把 `torch` 钉在 2.6 以下。
2. **RXNMapper 不映射氢。** 它只处理重原子，隐式氢拿不到编号；而本库的规格要求转移的质子写成显式 `[H:n]`。所以它的输出够用来做 `check`（整体配平），但不足以直接生成机理规格，质子那一步要另行补号。
3. **xTB 不开溶剂模型会算出完全错误的能垒。** 同一条 SN2（溴乙烷 + 氢氧根），气相松弛扫描单调升到 **+56 kcal/mol**——第一步优化就把 C–Br 从 1.94 Å 拉断到 3.63 Å，整条曲线算的根本不是 SN2；加一个 `--alpb water` 之后，起点 C–Br 1.94 Å、中段 C–O 2.19 Å / C–Br 2.50 Å（标准的 SN2 过渡态）、终点 C–O 1.40 Å，得到 ΔE‡ ≈ **3.9 kcal/mol**、ΔE ≈ **−58 kcal/mol**。另外 `xtb --path` 对分子间反应不收敛，带约束的松弛扫描更稳。半经验方法的绝对值不可信，这个数只用来给两条竞争路径排序。

**两类许可证不兼容的数据，别并进仓库。** 本库是 AGPL-3.0-only 加 CC BY-SA 4.0，ShareAlike 与 NonCommercial / NoDerivatives 互不兼容：

- [IUPAC Digitized pKa Dataset](https://github.com/IUPAC/Dissociation-Constants) 是 **CC BY-NC 4.0**（禁商用）。要 pKa 预测可改用 [Uni-pKa](https://github.com/dptech-corp/Uni-pKa)（Apache-2.0）。
- [RMechDB / PMechDB](https://deeprxn.ics.uci.edu/pmechdb) 是 **CC BY-NC-ND**。它们把每条基元步存成带「箭头码」的平衡 SMIRKS，概念上和本库的 `arrows` 字段几乎一一对应，但 NC 与 ND 两条都挡住了收录，只能自行下载作参考核对。
- 原子映射模型 [LocalMapper](https://github.com/snu-micc/LocalMapper) 是 **CC BY-NC-SA 4.0**，同样不能用。

**编排顺序。** 映射 → 本库守恒与映射号检查 → 立体检查 → 逐帧电子账 → 出图；pKa、能垒、文献佐证只在出现争议时按需触发，不挡在出图前面。慢的那两类（逆合成、xTB）应做成异步作业，别做成同步阻塞调用，也别让模型对每一步都算一遍。

---

## 课程资料

| 目录 | 内容 | 在线访问 |
| --- | --- | --- |
| [`courses/chmb42`](courses/chmb42/) | UTSC CHMB42 有机化学 II：教学大纲（2026 夏、2015 冬）、CHMB41 复习清单、第 4 讲红外光谱讲义、2010 / 2018 / 2019 / 2022 夏季期末真题与三套答案、第 11 周 FSG 杂环练习、实验 4（苯偶酰还原）Seminar、实验报告模板与本人报告、研究信息图（18 份 PDF / Word） | [`courses/chmb42/index.html`](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/courses/chmb42/) |

---

## 本库规则

1. **页面不得依赖在线资源**：不引用 CDN、在线字体或第三方库（中文使用本地系统字体栈），结构式与动画全部用页内脚本画成 SVG；单个 `index.html` 下载后即可离线打开（参考文献外链除外），`build.mjs` 发现外链资源会拒绝构建。
2. **结构与守恒必须可复算**：每个画出的结构均由 `verify.mjs` / 核心引擎重读并检查价键、形式电荷、自由基奇偶、守恒及结构化学判断。
3. **弯箭头约定严格明确**：双边弯箭头表示双电子转移，从键进攻新原子时需写出 `[成键端, 目标原子]`；单电子步骤用半边的鱼钩箭头，一根移动一个电子；追踪原子使用紫 / 青 / 琥珀圈。
4. **分层标注**：严格区分用户原图、脚本核验结果、文献来源与教学示意，不将理想化模型伪装成实验测量值。
5. **术语中英对照**：正文中重要名词与动作均附英文术语对照，并在页末汇总术语表。
6. **分支规范**：仓库仅维护 `main` 分支（或合并 PR 后立即清理临时分支），源文件一律通过 `.gitattributes` 保持 LF 换行。

<details>
<summary><b>仓库目录结构</b></summary>

```text
Organic-Chemistry-Graph/
├── index.html                                   目录总页（浅色 / 深色自适应）
├── README.md / README.en.md                     中英双语说明文档
├── .nojekyll / .gitattributes                   GitHub Pages 配置与全局 LF 约束
├── package.json                                 npm test / sync / build:topics / build:practice / build:playground
├── core/                                        零依赖机理引擎（elements / smiles / chem / layout / descriptors / mechanism / svg / page）
├── docs/
│   ├── assets/logo.svg · hero-preview.svg       品牌图标与首屏双栏展示图
│   └── platforms.md                             20+ AI 客户端 MCP / Skill 接入文档
├── playground/index.html                        浏览器结构式与机理工作台（tools/build-playground.mjs 生成）
├── practice/                                    推电子练习源码与单文件 index.html
├── mcp/                                         MCP 服务器（server.mjs / index.html / lib / docs / catalog.json）
├── skills/organic-chemistry-graph/              Agent Skill（SKILL.md / scripts/ochem.mjs / references / assets）
├── tools/                                       sync.mjs / build-playground.mjs / pack-skill.mjs / install.mjs
├── tests/                                       node --test（核心、描述符、机理、渲染、MCP、CLI、NVKChem）
├── courses/chmb42/                              UTSC CHMB42 课程原始归档与索引页
└── topics/                                      22 个完整核验专题（3 个手绘定制页 + 19 个引擎 Spec 驱动专题）
    ├── birch-anisic-acid-steps/                 11 帧分步机理（92/92，含 preview*.png 与 source/）
    ├── birch-anisic-acid-animation/             13 幕 2D 机理动画（74/74，含 preview*.png 与 source/）
    ├── ruo4-phenyl-to-cooh/                     11 帧 2D + 9 幕 3D 动画（76/76 + 43/43）
    ├── fischer-esterification/                  PADPED 酯化机理（42/42，spec.json → index.html）
    ├── aldol-condensation/                      羟醛缩合与 E1cb 脱水（39/39，spec.json → index.html）
    ├── eas-bromination/                         苯的亲电溴代机理（21/21，spec.json → index.html）
    ├── diels-alder/                             Diels–Alder 协同 [4+2] 环加成（11/11，spec.json → index.html）
    └── alkene-hbr-addition/                     丙烯 + HBr 马氏加成（12/12，spec.json → index.html）
```

</details>

<details>
<summary><b>本地同步、工作台构建与手工专题独立核验命令</b></summary>

修改 `core/` 或专题 `README.md` / `spec.json` 后运行以下同步与构建命令（`npm test` 会自动校验同步状态）：

```bash
node tools/sync.mjs          # 同步 core/ 副本到 mcp/lib 与 skill，并重建 catalog.json
node tools/build-playground.mjs
npm run build:practice       # 从专题规格生成中英文推电子练习页
npm run build:topics:nvkchem # 生成引擎专题的双视图 HTML 与 verification.json
npm test
```

三个独立手绘定制专题支持用 [Deno](https://deno.com) 2（或 `node`）在各自目录内单独核验、构建及浏览器验收（需本机安装 Chromium / Chrome / Edge）：

```bash
cd topics/birch-anisic-acid-steps   # 或 birch-anisic-acid-animation、ruo4-phenyl-to-cooh（含 verify3d.mjs）
deno install
deno run -A source/verify.mjs       # 结构与守恒核验 → verification.json
deno run -A source/build.mjs        # 生成单文件离线 index.html
deno run -A source/qa-browser.mjs   # 真实浏览器逐帧渲染检查 → qa-browser.json & preview*.png
```

</details>

---

## 许可证

本仓库与 [ChemDraw Skill](https://github.com/ZiChenWang114514/chemdraw-skill)（作者 ZiChenWang114514）合并发布，沿用它的两种 copyleft 许可，分工写在 [LICENSING](LICENSING)：

- **代码**（`core/`、`mcp/`、`skills/*/scripts/`、`tools/`、`tests/`、页面内嵌脚本，以及 `chemdraw/` 中的代码）按 [AGPL-3.0-only](LICENSE) 发布。把修改后的版本作为网络服务提供时，须向用户提供源码。
- **文字与图示**（README、文档、SKILL.md、专题规格与页面文字、`chemdraw/` 中的提示词与风格卡）按 [CC BY-SA 4.0](LICENSE-CC-BY-SA-4.0.txt) 发布。
- [ReShiki 0.18.0](third_party/reshiki/README.md) 的原创代码采用 MIT 许可选项。字体、数据和其他第三方组件保留[各自的许可条款](third_party/reshiki/licenses/NOTICE)。
- [`courses/`](courses/) 下的课程资料版权仍归原作者与所在学校所有，不在上述许可范围内；`chemdraw/toolkit/` 中上游 cdxml-toolkit 的原始代码保留 MIT 许可，其余第三方材料见 [`chemdraw/LICENSING`](chemdraw/LICENSING)。

合并之前发布的 v1.0.0 及更早版本已按 MIT 发布，那些副本仍可按 MIT 使用。
