# 硼氢化–氧化：丙烯 → 1-丙醇（反马氏）

丙烯经 **硼氢化–氧化** 得到反马氏的 1-丙醇，7 帧、9 根弯箭头。B–H 从双键同一面协同加成，硼落在取代较少的 C1（紫圈），氢 H4（琥珀圈）落在 C2；随后 C1 带着电子对从硼 **1,2-迁移** 到过氧化氢提供的 O5（青圈），构型保持。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/hydroboration-oxidation/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：7 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `hydroboration-oxidation.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；第 2 帧加入 HOO⁻ 与水之后，总组成恒为 C₉H₂₄BO₃⁻（108 个电子）；6 步键级增减与每对电子的去向全部由弯箭头推出，与下一帧对上 |
| 文献 | 区域选择性与同面加成，见 Brown 与 Zweifel (1960、1961) 与 Clayden 第 19 章 |
| 教学示意 | BH₃ 的前两次加成没有画，三根 C–B 键只跟踪第一根的氧化；丙烯的产物没有立体中心，同面加成与构型保持只在说明里解释 |

## 核验（39 / 39）

- 18 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 9 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 6 次帧间守恒：元素、电荷、电子总数；
- 6 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——C1–B3、H4–C2 成 / B3–H4 断；O5–B3 成；C1–O5 成 / C1–B3、O5–O6 断；O6–B3 成；B3–O5 断；O5–H8 成 / O9–H8 断。

## 参考文献

1. H. C. Brown, G. Zweifel, Hydroboration. VII. Directive Effects in the Hydroboration of Olefins. *J. Am. Chem. Soc.* **1960**, 82, 4708–4712. <https://doi.org/10.1021/ja01502a063>
2. H. C. Brown, G. Zweifel, Hydroboration. IX. The Hydroboration of Cyclic and Bicyclic Olefins—Stereochemistry of the Hydroboration Reaction. *J. Am. Chem. Soc.* **1961**, 83, 2544–2551. <https://doi.org/10.1021/ja01472a028>
3. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 19 (Electrophilic addition to alkenes). <https://doi.org/10.1093/hesc/9780199270293.003.0019>
