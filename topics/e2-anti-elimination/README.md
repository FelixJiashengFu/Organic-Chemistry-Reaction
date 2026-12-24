# E2 消除的反式共平面要求：meso-1,2-二溴-1,2-二苯乙烷 → (E)-1-溴-1,2-二苯乙烯

meso-1,2-二溴-1,2-二苯乙烷在碱作用下一步协同消除，专一地生成 **(E)-1-溴-1,2-二苯乙烯**，2 帧、3 根弯箭头。H4 与 Br1 必须 **反式共平面**，所以底物的构型决定烯烃的几何（立体专一）。紫圈是失去 Br 的 C2，青圈是失去 H 的 C3，琥珀圈是离去的 Br1。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/e2-anti-elimination/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：2 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `e2-anti-elimination.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；两帧总组成恒为 C₁₄H₁₃Br₂O⁻（176 个电子）；2 成 2 断由 3 根弯箭头推出，与产物逐键对上 |
| 文献 | 反式消除与立体专一性，见 Pfeiffer (1904)、Cristol (1947) 与 Clayden 第 17 章 |
| 教学示意 | 立体化学不在 `verify` 的核对范围内：反应物画成平面式，H4 与 Br1 分列 C–C 键两侧表示反式；产物按坐标绘制，是真实的 E 构型。meso → E 的关系另用 RDKit 三维构象核对。导出的 CDXML 里，烯烃是 E 型，反应物没有楔形键 |

## 核验（10 / 10）

- 5 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 3 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 1 次帧间守恒：元素、电荷、电子总数；
- 1 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——O6–H4 成 / C3–H4 断；C2=C3 生成 π 键 / C2–Br1 断。

## 参考文献

1. P. Pfeiffer, Beitrag zur Stereochemie der Kohlenstoffverbindungen speziell der ungesättigten Systeme. *Z. Phys. Chem.* **1904**, 48U, 40–62. <https://doi.org/10.1515/zpch-1904-4803>
2. S. J. Cristol, The Kinetics of the Alkaline Dehydrochlorination of the Benzene Hexachloride Isomers. The Mechanism of Second-Order Elimination Reactions. *J. Am. Chem. Soc.* **1947**, 69, 338–342. <https://doi.org/10.1021/ja01194a054>
3. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 17 (Elimination reactions). <https://doi.org/10.1093/hesc/9780199270293.003.0017>
