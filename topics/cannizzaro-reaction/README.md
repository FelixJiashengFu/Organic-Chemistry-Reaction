# Cannizzaro 歧化：2 苯甲醛 + HO⁻ → 苯甲酸根 + 苯甲醇

两分子苯甲醛在浓碱中 **歧化** 成苯甲酸根和苯甲醇，4 帧、7 根弯箭头。HO⁻ 先加到一分子醛上，加合物把 **负氢** H1（琥珀圈）连同一对电子从 C2（紫圈）直接交给另一分子醛的 C5（青圈），不经过溶剂。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/cannizzaro-reaction/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：4 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `cannizzaro-reaction.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；4 帧总组成恒为 C₁₄H₁₃O₃⁻（122 个电子）；3 步键级增减与每对电子的去向全部由弯箭头推出，与下一帧对上 |
| 文献 | 反应见 Cannizzaro (1853)，重水实验见 Fredenhagen 与 Bonhoeffer (1937)，机理见 Swain 等 (1979) |
| 教学示意 | 画单负离子加合物给出负氢；碱很浓时还有更快的双负离子途径，只在说明里提到 |

## 核验（22 / 22）

- 9 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 7 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 3 次帧间守恒：元素、电荷、电子总数；
- 3 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——O4–C2 成；H1–C5 成 / C2–H1 断；O8–H6 成 / O4–H6 断（各步另有 C=O 的 π 键增减）。

## 参考文献

1. S. Cannizzaro, Ueber den der Benzoësäure entsprechenden Alkohol. *Justus Liebigs Ann. Chem.* **1853**, 88, 129–130. <https://doi.org/10.1002/jlac.18530880114>
2. H. Fredenhagen, K. F. Bonhoeffer, Untersuchungen über die Cannizzarosche Reaktion in schwerem Wasser. *Z. Phys. Chem.* **1937**, 181A, 379–391. <https://doi.org/10.1515/zpch-1937-18138>
3. C. G. Swain, A. L. Powell, W. A. Sheppard, C. R. Morgan, Mechanism of the Cannizzaro reaction. *J. Am. Chem. Soc.* **1979**, 101, 3576–3583. <https://doi.org/10.1021/ja00507a023>
