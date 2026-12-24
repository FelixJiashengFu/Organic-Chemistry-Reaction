# Claisen 缩合：2 乙酸乙酯 → 乙酰乙酸乙酯

两分子乙酸乙酯在乙醇钠作用下缩合成乙酰乙酸乙酯：**烯醇负离子** 进攻另一分子的酯羰基，再排出乙氧基，6 帧、14 根弯箭头。紫圈追踪亲核的 α 碳 C3，青圈追踪受进攻的羰基碳 C6，琥珀圈追踪离去的乙氧基氧 O8。第 4 步把 β-酮酯去质子，拉动前面不利的平衡，所以碱要用足一当量。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/claisen-condensation/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：6 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `claisen-condensation.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；加酸之前总组成恒为 C₁₀H₂₁O₅⁻（122 个电子），第 5 帧加入 H₃O⁺ 后恒为 C₁₀H₂₄O₆（132 个电子）；5 步键级增减与每对电子的去向全部由弯箭头推出，与下一帧对上 |
| 文献 | 反应见 Claisen 与 Lowman (1887)，机理与平衡分析见 Clayden 第 26 章 |
| 教学示意 | β-酮酯负离子只画一个共振式；加酸时直接画 C-质子化，省略先生成烯醇的途径；Na⁺ 不参与成键变化，没有画出 |

## 核验（43 / 43）

- 19 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 14 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 5 次帧间守恒：元素、电荷、电子总数；
- 5 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——O1–H2 成 / C3–H2 断；C3–C6 成；C6–O8 断；O8–H9 成 / C3–H9 断；C3–H10 成 / O11–H10 断（各步另有 C=C 与 C=O 的 π 键增减）。

## 参考文献

1. L. Claisen, O. Lowman, Ueber eine neue Bildungsweise des Benzoylessigäthers. *Ber. Dtsch. Chem. Ges.* **1887**, 20, 651–654. <https://doi.org/10.1002/cber.188702001149>
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 26 (Reactions of enolates with carbonyl compounds: the aldol and Claisen reactions). <https://doi.org/10.1093/hesc/9780199270293.003.0026>
