# Michael 加成：丙二酸二乙酯 + 甲基乙烯基酮

丙二酸二乙酯的稳定碳负离子对甲基乙烯基酮的 **共轭加成（1,4-加成）**，得到 1,5-二羰基化合物，4 帧、10 根弯箭头。紫圈追踪亲核碳 C1，青圈追踪受进攻的 β 碳 C6，琥珀圈追踪接收电子的羰基氧 O9。乙氧负离子最后再生，只需催化量。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/michael-addition/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：4 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `michael-addition.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；4 帧总组成恒为 C₁₃H₂₃O₆⁻（150 个电子）；3 步键级增减与每对电子的去向全部由弯箭头推出，与下一帧对上 |
| 文献 | 反应见 Michael (1887)，1,4- 与 1,2-加成的选择见 Clayden 第 22 章 |
| 教学示意 | 负电荷只画一个共振式；第 3 帧从乙醇取回的质子编号 H2 只为记账，溶液里质子交换很快 |

## 核验（26 / 26）

- 10 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 10 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 3 次帧间守恒：元素、电荷、电子总数；
- 3 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——O5–H2 成 / C1–H2 断；C1–C6 成；C7–H2 成 / O5–H2 断（各步另有 π 键增减）。

## 参考文献

1. A. Michael, Ueber die Addition von Natriumacetessig- und Natriummalonsäureäthern zu den Aethern ungesättigter Säuren. *J. Prakt. Chem.* **1887**, 35, 349–356. <https://doi.org/10.1002/prac.18870350136>
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 22 (Conjugate addition and nucleophilic aromatic substitution). <https://doi.org/10.1093/hesc/9780199270293.003.0022>
