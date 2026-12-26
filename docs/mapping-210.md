# v2.10.0 自动原子映射 · Automatic atom mapping

[试用 2048 个原子 · Try 2,048 atoms](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/index.html?example=large#reactions) · [原子去向与接口 · Tracing and APIs](mapping-inspector.md) · [计时原始数据 · Timing samples](benchmarks/engine-2.10.0.json)

## 先看反应中心 · Inspect a center

```python
from organic_chemistry_reaction import reaction_center

chain = "C" * 2046
rxn = chain + "Br.[OH-]>>" + chain + "O.[Br-]"
center = reaction_center(rxn, probe_map=2048)
print(center.matched, center.maps)                  # 2048 (2046, 2047, 2048)
print(center.mapping.analysis.probe.isotope)        # 18
print(center.mapping.analysis.probe.center.matched)  # 2048
```

工作台只画出长链上的局部环境。跳到 O2048 可看到 C2046–Br2047 断裂和 C2046–O2048 形成。跳到 1024 可查看未改变的链中段。省略号保留边界处的连接。导出的 JSON 包含 2048 对原子，原子编号从 1 开始，数组下标从 0 开始。同位素模拟在两端放置同一标记，演示假设如何约束结果。判断真实原子来源需要独立证据。

Select map 2048 to see the substitution, or 1024 for the unchanged chain interior. The local drawing retains boundary bonds as continuations. All 2,048 pairs remain in the export. A hypothetical isotope constrains both endpoints. Supply observed isotope positions directly in the input to analyze real labeling data.

## 验证范围 · What was checked

| 固定输入 · Fixed inputs | v2.9.0 | v2.10.0 |
| --- | ---: | ---: |
| 酰基转移、环醚开环的首选编辑吻合 · Primary transfer and opening edits | 482 / 576 | 576 / 576 |
| 上述输入的不同并列假设 · Inputs retaining competing assignments | 188 | 188 |
| 其他顺序扰动反应成功配对 · Other reordered controls mapped | 570 / 570 | 570 / 570 |
| 上述输入的候选截断 · Truncated candidate lists | 114 | 0 |
| 多环缩扩环成功配对 · Linked ring controls mapped | 0 / 168 | 168 / 168 |
| 人工参考的首选编辑严格一致 · Exact primary edits on teaching steps | 57 / 60 | 57 / 60 |
| 允许对称换号 · Symmetry-adjusted primary edits | 60 / 60 | 60 / 60 |
| 等价取代基产生的手性中心误报 · False positive CHF centers | 76 / 750 | 0 / 750 |

**测试局限。** 576 条输入包含 573 个不同的反应字符串，代表 216 个按方向区分的模板组合。输入的顺序、方向和结构彼此相关。这里检查的是与构造规则和原稿的符合程度。样例用于开发，不能据此估计真实实验或未知反应的准确率。环测试衡量能否在预算内求出配对。60 步教学题只覆盖每侧 5 至 28 个显式原子。

**How the controls work.** [The independent generator](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/blob/v2.10.0/tests/rdkit_mapping.py) writes new atom and component orders with RDKit 2026.09.3. Six acyl groups, three heteroatoms and four pairs of alkyl groups are run in both directions with two traversals each. Four cyclic ether sizes, three incoming heteroatoms and six alkyl groups use four traversals each. A hit requires the prescribed broken and formed bonds plus the two associated H-count changes. Either symmetry-equivalent end of a cyclic ether is accepted. Both versions mapped all 576 inputs. Each of the 94 earlier primary misses had the requested assignment among its alternatives. The improvement concerns ranking. Related rewrites and development controls cannot estimate real-world accuracy.

The 168 ring inputs cover seven initial ring sizes (4–10), three lengths (3, 8 and the largest fitting the original 256-atom limit), four rewritten traversals and both directions. Each of the two returned candidates has one insertion and one deletion per ring and costs 34 per ring. The 570 other inputs combine 19 substrates, six transformations and five spectator sets. The 750 stereochemistry negatives test perception separately. The 60 hand-numbered steps are rescored with a single symmetry operation for all edits on each reactant side. See [the teaching benchmark](research.md#反应中心的离线自动映射).

## 运行时间 · Local latency

Windows x64, Node.js 24.24.0. Median milliseconds per call over 11 alternating batches of at least 30 ms per engine after warm-up. The 210-reaction workload measures one whole batch. Timing includes parsing, mapping and result construction. It excludes process startup, network requests, browser painting and optional explanations. Sample timings vary with the host.

| 任务 · Workload | v2.9.0 ms | v2.10.0 ms | 耗时比 · Old/new |
| --- | ---: | ---: | ---: |
| 256 原子取代 · Substitution | 16.574 | 0.969 | 17.10× |
| 256 原子酯化，两种配对 · Esterification, two options | 92.952 | 1.180 | 78.75× |
| 256 原子双键迁移 · Double-bond shift | 70.637 | 0.756 | 93.40× |
| 210 条教学反应 · Teaching batch | 49.489 | 27.056 | 1.83× |
| 256 原子直链转单支链 · Single branch | search_limit | 1.142 | — |
| 252 原子相连六元环 · Linked rings | search_limit | 31.089 | — |
| 2048 原子取代 · Substitution | size_limit | 9.580 | — |
| 2048 原子酯化 · Esterification | size_limit | 13.932 | — |
| 2048 原子直链转单支链 · Single branch | size_limit | 9.830 | — |
| 2044 原子，含 340 个苯环组分 · Repeated spectators | size_limit | 31.275 | — |
| 2046 原子，341 个相连六元环 · Linked rings | size_limit | 302.038 | — |

每种结构单独比较，旧版未求解的项目不报加速倍数。210 条的候选集合相同，首选顺序可能变化。两版对 `mixed-branches-budget` 的 38 原子复杂支链输入都返回 `search_limit`。这些时间是本机测量值，与其他机器、浏览器或进程启动耗时可能相差很大。

## 算法与保护 · Search and limits

- **容量。** 每侧 2048 个显式图原子，包括单独写出的 H。附带氢和中间试剂不计入。超过上限时守恒检查仍运行，已有编号不受自动映射上限限制。MCP 的 `check_reaction` 最多接收 65,536 个字符。分类器、绘图和可选外部模型各有独立限制。
- **搜索。** 主搜索使用显式栈。相同的小组分按完整的带根邻接表归组，仅在整组尚未使用时跳过等价根。每个方向允许 `max(1_000_000, 1200 × n)` 个候选检查单位，其中环搜索至多使用 `max(250_000, 800 × n)`。不同原子环境间的代价表最多分配 131,072 对。无法在预算内确认最低代价时返回 `search_limit`。
- **评分。** 枚举先比较图编辑代价。同分时优先保留碳骨架、两端都饱和的烷基 C–O、C–N、C–S 键，再尽量减少碳上氢数的变化。保留最多四个不同方案，检查 `truncated` 判断是否还有未列出的可能。标记同位素和原有映射优先。
- **性能。** 只提高常数的试验在 2048 原子的取代、酯化输入上出现调用栈溢出。重复旁观组分也会耗尽搜索预算。最终实现使用迭代搜索、重复片段的邻接证明、共享环索引及反向并查集。碳链、环求解的返回值均用原计分函数复算。普通反应直接复用电子状态和邻接表，芳香键可能因编号改变凯库勒式时重新解析。
- **Correctness boundaries.** Matching requires valid, balanced, unnumbered sides with identical element and isotope inventories. Search checks exact transition-graph equivalence before merging mappings. Symmetry checks have separate budgets and can conservatively leave equivalents unmerged. Stereo markers are retained without claiming stereochemical inference. Supplied map numbers are never completed or overwritten. A minimum edit score ranks endpoint graphs and cannot prove a reaction path.

## 复现 · Reproduce

使用 Node.js 18+。生成对照和独立复核需要 Python 3.10+ 和 RDKit。使用新的基线目录，从仓库根目录运行。For exact reproduction use the versions listed above and a checkout containing the v2.9.0 tag.

```sh
git clone --local --branch v2.9.0 --single-branch . ../baseline290
python tests/rdkit_mapping.py > ../controls.json
node tools/benchmark-engine.mjs --baseline ../baseline290 --controls ../controls.json --rounds 11 --json > ../timings.json
node tools/benchmark-mapping.mjs --baseline ../baseline290 --json > ../mapping.json
python tools/benchmark-mapping-symmetry.py ../mapping.json
node tools/check-mapping-optima.mjs 24000
node tools/check-ring-optima.mjs 256
node --test tests/auto-map.test.mjs tests/map-equivalence.test.mjs tests/rdkit-parity.test.mjs
```

The two exhaustive checks cover 32,054 small graphs and 3,594 ring and fallback cases. Each counts element- and isotope-preserving bijections independently of the mapper. The separate 2,048-atom checks validate capacities, known edits, original-score recomputation and mapped-SMILES replay.
