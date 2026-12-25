# Wittig 反应：亚甲基三苯基膦 + 苯甲醛 → 苯乙烯

从三苯基膦和溴甲烷制备 **叶立德**，再与苯甲醛反应，把 C=O 换成 C=C，得到苯乙烯和三苯基氧膦，5 帧、8 根弯箭头。按不含锂盐时的现代看法，经 **[2+2] 环加成与逆 [2+2]** 走过氧磷杂四元环，不画游离的甜菜碱。紫圈与青圈追踪双键两端的 C1 与 C3，琥珀圈追踪被磷带走的 O4。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/wittig-olefination/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：5 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `wittig-olefination.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；试剂分批进出：第 2 帧加入正丁基锂后为 C₂₃H₂₇BrLiP（218 个电子），第 3 帧加入苯甲醛、移走丁烷后恒为 C₂₆H₂₃BrLiOP（240 个电子）；4 步键级增减全部由弯箭头推出，与下一帧对上 |
| 文献 | 反应与机理，见 Wittig 与 Schöllkopf (1954)、Byrne 与 Gilheany 的综述 (2013) 与 Clayden 第 27 章 |
| 教学示意 | 正丁基锂画成分开的离子；Li⁺ 与 Br⁻ 不参与成键变化，列为隐藏物种，只参加守恒核对 |

## 核验（25 / 25）

- 9 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 8 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 4 次帧间守恒：元素、电荷、电子总数；
- 4 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——P2–C1 成 / C1–Br6 断；C7–H5 成 / C1–H5 断；C1–C3 与 P2–O4 成；C1=C3 与 P2=O4 生成 / P2–C1、C3–O4 断。

## 参考文献

1. G. Wittig, U. Schöllkopf, Über Triphenyl-phosphin-methylene als olefinbildende Reagenzien (I. Mitteil.). *Chem. Ber.* **1954**, 87, 1318–1330. <https://doi.org/10.1002/cber.19540870919>
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 27 (Sulfur, silicon, and phosphorus in organic chemistry). <https://doi.org/10.1093/hesc/9780199270293.003.0027>
3. P. A. Byrne, D. G. Gilheany, The modern interpretation of the Wittig reaction mechanism. *Chem. Soc. Rev.* **2013**, 42, 6670. <https://doi.org/10.1039/c3cs60105f>
