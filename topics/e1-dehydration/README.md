# E1 脱水：1-甲基环己醇 → 1-甲基环己烯

1-甲基环己醇在酸中失水生成 1-甲基环己烯的 **E1** 机理：羟基质子化、失水得到三级 **碳正离子**（教材里的决速步）、失去 β-氢形成双键，4 帧、5 根弯箭头。紫圈追踪带过 –OH 的 C1，青圈追踪失去质子的 C3，琥珀圈追踪离去的氧 O2；H₃O⁺ 最后再生。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/e1-dehydration/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：4 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `e1-dehydration.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；4 帧总组成恒为 C₇H₁₇O₂⁺（74 个电子）；3 步键级增减与每对电子的去向全部由弯箭头推出，与下一帧对上 |
| 文献 | E1 机理与 Zaitsev 选择性，见 Saytzeff (1875) 与 Clayden 第 17 章；稀酸里的决速步见 Boyd 等 (1960) |
| 教学示意 | 用 H₃O⁺ 代表浓硫酸或磷酸；次要产物亚甲基环己烷只在说明里提到 |

## 核验（21 / 21）

- 10 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 5 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 3 次帧间守恒：元素、电荷、电子总数；
- 3 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——O2–H5 成 / O4–H5 断；C1–O2 断；O4–H6 成 / C3–H6 断、C1=C3 生成 π 键。

## 参考文献

1. A. Saytzeff, Zur Kenntniss der Reihenfolge der Anlagerung und Ausscheidung der Jodwasserstoffelemente in organischen Verbindungen. *Justus Liebigs Ann. Chem.* **1875**, 179, 296–301. <https://doi.org/10.1002/jlac.18751790304>
2. R. H. Boyd, R. W. Taft, A. P. Wolf, D. R. Christman, Studies on the Mechanism of Olefin-Alcohol Interconversion. The Effect of Acidity on the O¹⁸ Exchange and Dehydration Rates of t-Alcohols. *J. Am. Chem. Soc.* **1960**, 82, 4729–4736. <https://doi.org/10.1021/ja01502a068>
3. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 17 (Elimination reactions). <https://doi.org/10.1093/hesc/9780199270293.003.0017>
