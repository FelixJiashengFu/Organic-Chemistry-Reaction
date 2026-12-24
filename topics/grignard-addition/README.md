# Grignard 加成：CH₃MgBr + 苯甲醛 → 1-苯基乙醇

甲基溴化镁对苯甲醛的 **亲核加成**，加酸水后处理得到 1-苯基乙醇，4 帧、6 根弯箭头。紫圈追踪作亲核试剂的甲基碳 C1，青圈追踪羰基碳 C3，琥珀圈追踪最后成为醇羟基的 O4。酸水在第 3 帧才进场：它是单独的第二步操作。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/grignard-addition/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：4 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `grignard-addition.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；加成阶段总组成恒为 C₈H₉BrMgO（112 个电子），第 3 帧加入 H₃O⁺ 后恒为 C₈H₁₂BrMgO₂⁺（122 个电子）；3 步键级增减全部由弯箭头推出，与下一帧对上 |
| 文献 | 格氏试剂的组成与加成机理，见 Ashby (1967) 与 Clayden 第 9 章 |
| 教学示意 | 第 2 帧把加成与 O–Mg 成键拆开画，实际上两件事同时进行；只画 RMgX，省略 Schlenk 平衡与醚的配位 |

## 核验（21 / 21）

- 9 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 6 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 3 次帧间守恒：元素、电荷、电子总数；
- 3 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——C1–C3 成 / C1–Mg2 断、C3=O4 降为单键；O4–Mg2 成；O4–H5 成 / O6–H5、O4–Mg2 断。

## 参考文献

1. E. C. Ashby, Grignard reagents. Compositions and mechanisms of reaction. *Q. Rev. Chem. Soc.* **1967**, 21, 259. <https://doi.org/10.1039/qr9672100259>
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 9 (Using organometallic reagents to make C–C bonds). <https://doi.org/10.1093/hesc/9780199270293.003.0009>
