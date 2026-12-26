# 原子去向与多环映射 · Atom tracing and ring mapping

**v2.10.0** · [长链示例 · Try 2,048 atoms](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/index.html?example=large#reactions) · [实测与复现 · Benchmarks](mapping-210.md). From the repository root, run the CLI with Node.js 18+ or install the Python package in a virtual environment.

## 酯化中的两个氧 · Two oxygen destinations

在本地工作台或离线应用中输入 `CC(=O)O.CCO>>CC(=O)OCC.O`。点选结构图中的氧原子，或在「追踪原子」里选择 O4。点击某一方案即可查看两侧的紫色追踪圈。工作台自带的酯化示例把乙醇写成 `OCC`，因此其中的醇氧编号为 O5。下表按本文输入中的 `CCO` 编号。

| 方案 · Option | 断键 · Broken | 成键 · Formed | O4 去向 | O7 去向 | 编辑代价 · Cost |
| --- | --- | --- | --- | --- | ---: |
| 1 | C2–O4 | C2–O7 | 水 · H₂O | 酯 · C₄H₈O₂ | 34 |
| 2 | C6–O7 | O4–C6 | 酯 · C₄H₈O₂ | 水 · H₂O | 34 |

两个方案都涉及 O4 和 O7，但氧的氢数变化方向相反，完全相同的原子状态变化和键变化都是 0 项。代价由断键 12、成键 12 和两个附带氢数变化合计 10 构成。可以展开「编辑代价」查看分项。图编辑代价用于排列候选，不表示能量、置信度或反应发生的概率。

Select an atom in either drawing to follow its map number through the alternatives. Both options involve O4 and O7. The corresponding H-count changes run in opposite directions. The common **sites** therefore do not imply common **edits**. The order of the displayed candidates follows the existing ranking conventions.

### 模拟同位素 · Hypothetical labels

选中 O4 后点击「模拟 ¹⁸O 标记」。引擎假设 O4 到达当前候选指定的产物位置，在两端加入相同同位素，去掉两侧的原子编号，再从头计算。切换到第二个候选后，标记从水移到酯氧上。原输入和试剂栏保持不变。反例可选择 C1，给不发生分歧的位点加标后，两个氧来源仍然并列。

The simulation assumes a destination on both sides. Its output cannot independently establish an atom's origin. To assess an observation, enter the measured isotopic labels in the original reaction. An existing mass label is never replaced. The optional teaching labels are ²H, ¹³C, ¹⁵N, ¹⁸O or ¹⁷O, ³⁴S or ³³S, ³⁷Cl and ⁸¹Br. A mass already used for that element on the reaction sides is skipped. Only explicit graph atoms have map numbers. Inferred mappings are required for a simulation.

## 接口 · Interfaces

```sh
node skills/organic-chemistry-graph/scripts/ochem.mjs check "CC(=O)O.CCO>>CC(=O)OCC.O" --explain
node skills/organic-chemistry-graph/scripts/ochem.mjs check "CC(=O)O.CCO>>CC(=O)OCC.O" --probe 4 --probe-index 1
```

```python
from organic_chemistry_reaction import map_reaction

rxn = "CC(=O)O.CCO>>CC(=O)OCC.O"
mapping = map_reaction(rxn, explain_mapping=True)
a = mapping.analysis
if a is not None:
    print(a.common_maps, a.variable_maps)  # (4, 7) (2, 6)
    print(a.products)                       # ('C4H8O2', 'H2O')
    print(a.destinations[3].components)     # (1, 0)
    print([c.cost.total for c in a.candidates])  # [34, 34]

trial = map_reaction(rxn, probe_map=4, probe_index=1).analysis.probe
print(trial.reaction)                 # unnumbered SMILES with 18O in the ester
print(trial.center.mapping.ambiguous)  # False
```

```js
import { mapReaction, isotopeProbe } from './core/index.js';
const mapping = mapReaction('CC(=O)O.CCO>>CC(=O)OCC.O', { explainMapping: true });
const probe = isotopeProbe(mapping, 4, 1);
console.log(probe.reaction, probe.center.status);
```

| 接口 · Surface | 比较候选 · Compare | 按第二个候选模拟 O4 · Probe option 2 |
| --- | --- | --- |
| JavaScript / `ochem batch` options | `explainMapping: true` | `probeMap: 4, probeIndex: 1` |
| Python `check`, `reaction_center`, `map_reaction` | `explain_mapping=True` | `probe_map=4, probe_index=1` |
| MCP `check_reaction` | `"explain_mapping": true` | `"probe_map": 4, "probe_index": 1` |
| CLI `ochem check` | `--explain` | `--probe 4 --probe-index 1` |

The default response remains compact. Successful inference with explanation enabled returns `center.mapping.analysis` (or `mapping.analysis` from the direct API). A probe implies explanation. Input maps are preserved, including partial maps, and never receive a fabricated minimum-cost certificate. Requests to probe an unavailable map, unsupported element, existing isotope or nonexistent option fail explicitly.

- **索引约定**。自动编号从 1 开始。数组下标从 0 开始，0 为首选方案，1 为第一个备选。网页显示的方案序号、产物组分和组分内位置从 1 开始。
- **Candidate order.** `candidates` follows the primary mapping, then `alternatives`. Each record contains `maps`, `bonds`, `atoms` and a seven-term `cost`. The `hydrogen` term counts attached H differences. Bonds to explicit hydrogen appear in the bond terms. Aromatic representation changes can contribute even when an equivalent Kekulé shift is suppressed in the displayed center.
- **Scope.** `commonMaps` and `variableMaps` distinguish always-active and sometimes-active positions. `commonBonds` and `commonAtoms` require identical before/after changes. Python uses snake_case. All comparisons apply only to the displayed candidates. Check `truncated` before drawing conclusions.
- **Destinations.** `right`, `components` and `positions` are parallel, zero-based arrays in candidate order. They index the entire product graph, the connected product component, and the position within that component. Products follow input atom order. Two components with the same formula may have different indices. The example uses the actual graph components, including ring closures across dots.
- **Export.** The app writes `ocg-mapping/1` JSON containing the original reaction, zero-based `selectedIndex`, `tracedMap`, and the mapping. When a simulation is open, `analysis.probe` also includes its hypothetical reaction and recomputed center. No reaction data needs to leave the browser.

## 多环求解 · Ring projection

对于圈秩至少为 2 的输入，引擎可选取互不重叠、没有弦的 3 到 10 元环，尝试同时匹配各环及其他原子。局部最小代价只给出下界。只有当所有局部解能使用互不重叠的目标原子，而且跨片段的连接也满足要求，才接受整图解。它们还要用原始计分规则复算。若环不适用、局部枚举未完成或下界无法达到，则继续有界的通用搜索。

1. **Exact score shift.** Let `W` be the total weight of all bonds on one side, using the same gap cost at both endpoints of any matched bond. For a bijection, insertion cost minus deletion cost equals `W(product) − W(reactant)`. Charge deletions twice and add that constant. Apply the same telescoping idea to attached H. All local terms remain nonnegative. Prices on scarce target vertices sum to another constant since a bijection uses each exactly once.
2. **Local lower bounds.** If a cycle loses at most one of its edges, the rest embeds as a simple path. Enumerate all possible cuts and path images. Two deletions already cost at least twice the sum of the two cheapest edge weights. A shortage of available outside neighbors forces extra lost incidences. Take the maximum of the per-site and distinct-neighbor deficits so no incidence is counted twice.
3. **Certification.** The fast pass requires local minima strictly below the two-cut bound and with no compulsory external losses. To attain their sum, each block must choose a minimum row, its image must be disjoint from every other image, and external bonds must survive at their original orders. If the unassigned source is connected, its remaining product vertices must also be connected. Separated copies are merged only after an exact symmetry check. The original objective is recomputed for every returned ring solution.
4. **Limits.** The pass shares the existing work budget. It can decline a case, including fused systems, isotope constraints and edits that need multiple cuts per ring. A reaction can still exceed the overall budget even well below 2,048 explicit atoms per side. Uncertified assignments are withheld.

## 大分子与碳链重排 · Large graphs and carbon chains

超过 256 个原子的结构在工作台中按局部邻域显示。省略号标出延伸的键，不增加原子或改变键级。可以输入映射号，或从下拉框切换所追踪的原子。配对、代价和 JSON 仍覆盖完整的反应图。

The `method` field reports `branch_and_bound`, `ring_projection` or `chain_projection`. The chain pass covers a neutral, unmarked, saturated carbon path versus a tree with one three-way junction. An optimal edit removes one edge, inserts one and changes two hydrogen counts. It costs 34. The two edges must share an endpoint to attain that hydrogen bound. Detach each arm next to the junction and reconnect it at either other leaf. This enumerates all six arrangements before merging equal arms and path reversals. The engine checks the original score on every retained assignment.

[测试范围、未解决的案例与复现命令 · Coverage, unresolved cases and reproduction](mapping-210.md)
