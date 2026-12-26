# 历史性能对照 · Historical engine benchmarks

[v2.10.0 正式版与 v2.9.0 对照 · Release comparison](mapping-210.md)

本次历史对照使用 v2.9.0 标签中的 `core/` 和开发提交 `ade1986`。两者接收同一批输入。复现此表时请在 `ade1986` 的独立检出目录中运行。v2.10.0 已解决表中八个相连六元环超预算的案例，详见[多环对照和原子追踪](mapping-inspector.md)。

The reference is the v2.9.0 tag. The second timing column records development commit `ade1986`. To repeat these historical measurements, run the commands in a separate checkout of that commit. Later changes to the ring search are measured separately.

## 耗时 · Latency

Windows x64, Node.js v24.24.0. Each workload runs once for validation and then warms up in batches. The table shows the median of 11 timed batches of at least 30 ms each, in milliseconds per call. Order alternates between engines. The family batch is measured as one call over all 210 rows. Timings include parsing and result construction. Startup time and browser painting are excluded.

下表各项先核对完整输出，再比较速度。不同机器和后台负载会影响绝对耗时。大环、长链和重复酰胺是有意选取的压力样例，不能把它们的倍数当成日常操作的整体提速。

| 相同结果的任务 · Identical output | v2.9.0 ms | 开发版 · Dev ms | 倍数 · Ratio |
| --- | ---: | ---: | ---: |
| 210 条教学反应 · 210 reaction checks | 48.480 | 25.505 | 1.90× |
| 256 原子取代 · Substitution | 12.276 | 1.315 | 9.34× |
| 256 原子酯化，保留两个候选 · Esterification, both alternatives | 76.878 | 1.594 | 48.24× |
| 256 原子双键迁移 · Double-bond shift | 65.793 | 1.186 | 55.48× |
| 阿司匹林描述符 · Aspirin descriptors | 0.406 | 0.059 | 6.87× |
| 256 碳直链描述符 · Chain descriptors | 11.428 | 0.320 | 35.72× |
| 256 元单环描述符 · Single macrocycle descriptors | 114.881 | 0.363 | 316.84× |
| 129 原子重复酰胺 · Repeated amide descriptors | 20.947 | 0.191 | 109.64× |
| 分子对比 · Molecule comparison | 0.726 | 0.114 | 6.36× |
| 100 组分分析 · Mixture analysis | 0.787 | 0.207 | 3.81× |
| 绘制带编号的 256 原子反应物 · Render mapped reactants | 8.906 | 3.692 | 2.41× |
| 256 原子两帧差异 · Mapped frame delta | 1.282 | 0.967 | 1.33× |
| 256 原子推电子建议 · Arrow suggestions | 45.014 | 8.099 | 5.56× |
| Fischer 酯化专题绘制与核验 · Draw and verify a mechanism | 26.918 | 8.924 | 3.02× |

## 哪些输入有了不同的结果 · Coverage and ties

| 输入 · Input | v2.9.0 | 开发版 · Development |
| --- | --- | --- |
| 取代反应中有六个相同苯分子 · Six benzene spectators | 4 candidates, truncated | 1 candidate, 0.308 ms |
| 40 碳直链变单支链 · One branch, 40 carbons | `search_limit` | 4 shown, truncated, 0.902 ms |
| 256 碳直链变单支链 · One branch, 256 carbons | `search_limit` | 4 shown, truncated, 8.095 ms |
| 32 碳直链变十个支链 · Ten branches, 32 carbons | `search_limit` | 4 shown, truncated, 0.853 ms |
| 八个相连六元环换成带侧链的五元环 · Multi-ring stress case | `search_limit`, 198.143 ms | `search_limit`, 124.618 ms |

超过四个不等价的最低代价方案时，最多展示四个并标记 `truncated`。若只能证明最小代价，无法完成全部候选枚举，也会标注截断。仍不能证明最小代价时不输出推测的原子对应关系。显式原子上限依旧是每侧 256 个。两端已有的原子编号不会被自动改写。

The search still examines at most one million candidate pairs in each direction. A minimum-cost score can be certified before all ties are known. Check `ambiguous` and `truncated` together. A failed search yields no inferred mapping. The timings above are reported separately because outcomes differ or neither engine found a certified solution.

## 正确性检查 · Correctness controls

- **小图穷举**。在固定种子生成的图和手选样例中，32,054 次检查全部通过。独立枚举反应两侧的配对和各自的自同构，共访问 49,115,190 个完整排列，验证最小代价、等价类、并列与截断。10,223 个输入具有多个不等价最优解，其中 776 个超过展示上限。
- **原子顺序**。RDKit 2026.09.3 改写 19 个底物、6 类形式变换、5 组旁观分子的排列，共 570 条。两个版本均完成 570 条。报告并列并截断的从 114 条降至 0 条。开发版逐项核对了预先定义的变化键、电荷和氢数，允许互换等价的两个 Br。独立测试仍要求 Fischer 酯化的两种氧来源都可查看。
- **立体中心**。15 对相同取代基，每对写成 50 种 SMILES。旧版把中间 CHF 误报为手性中心 76 次，新版 0 次。另有远端支链、同位素、邻位与对位等正例和反例。该功能只判断潜在位点，不指定绝对构型或双键构型。
- **手工标注的教学步骤**。同一批 60 步，主方案按原编号严格匹配 57 步，允许反应物对称换号后匹配 60 步。改变两侧组分顺序复测分别为 55 步和 60 步，与 v2.9.0 一致。参阅[既有方法和排除标准](research.md#反应中心的离线自动映射)。

All checks use internal or synthetic examples. Generated graphs test the scoring algorithm. They do not establish experimental atom origins, reaction feasibility or accuracy on unseen chemistry. The 750 symmetric controls measure false positives at one designated carbon. They do not measure the recall of all possible stereocenters. The independent RDKit check on hand-mapped steps allows one reactant symmetry operation to explain all edits in a step.

## 实现要点 · Implementation

1. **Search bounds.** Atoms match by element and isotope. Within each pool, differences in attached hydrogen, charge, unpaired electrons and aromaticity are priced independently across successive value levels. The absolute count imbalance at each level is a lower bound on the number of crossings. Large numbers of distinct values fall back to direct scoring.
2. **Bond edits.** Fixed–fixed edges pay their actual cost. Edges with one fixed endpoint are grouped by that endpoint and the other atom's identity. Remaining edges are grouped by element and isotope pair. Splitting a bucket with surplus `D` into parts with surplus `d` and `D-d` adds `gap × (abs(d) + abs(D-d) - abs(D))`. The sum cannot decrease. All unmatched buckets vanish at a complete assignment. Degree excess gives a second lower bound, combined by maximum to avoid counting an edit twice.
3. **Symmetry.** A branch is redundant if the unused product fragments can be exchanged while fixing every assigned vertex and preserving the boundary bonds. An exact rooted graph comparison checks this before expansion. Local colors alone never prove a merge. When a proof runs out of work or stereomarkers are present, keep the candidates.
4. **Molecular perception.** Each descriptor call reuses its own ring, adjacency, electron and functional-group data. No cached result outlives that call. An iterative bridge traversal isolates cyclic edges, and a simple ring needs only one shortest-path traversal. Stereocenter detection refines substituent classes to stability, accounting for isotopes, perceived aromatic bonds and the number of incident cyclic bonds. Morgan model features retain their original encoding.
5. **SVG.** Label placement skips distant obstacles. Curved arrows keep their original tie order, skipping candidates only when the penalties already incurred preclude improvement.

## 复现 · Reproduction

从仓库根目录运行。基线目录请选择新路径。计时阶段请关闭其他占用 CPU 的任务。带 RDKit 的步骤使用装有 RDKit 的 Python 环境。PowerShell 7 或 POSIX shell 均可使用以下命令。

```sh
git clone --local --branch v2.9.0 --single-branch . ../baseline290
node tools/benchmark-engine.mjs --baseline ../baseline290 --rounds 11
node tools/check-mapping-optima.mjs 24000
node --test tests/auto-map.test.mjs tests/map-equivalence.test.mjs tests/perception-stereocenters.test.mjs
```

For the optional randomized and symmetry controls, use a Python installation with RDKit. The Node parity test uses `OCG_RDKIT_PYTHON` when set. Check that its RDKit tests actually ran. The JSON timings include every batch sample and both sets of control counts.

```sh
python tests/rdkit_mapping.py > ../orders.json
node --test tests/rdkit-parity.test.mjs
node tools/benchmark-engine.mjs --baseline ../baseline290 --controls ../orders.json --rounds 11 --json > ../timings.json
node tools/benchmark-mapping.mjs --baseline ../baseline290 --json > ../mapping.json
python tools/benchmark-mapping-symmetry.py ../mapping.json
```
