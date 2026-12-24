# SN1 溶剂解：叔丁基溴 + 水 → 叔丁醇

叔丁基溴在水中溶剂解生成叔丁醇的 **SN1** 机理：C–Br 键异裂（决速步）、水捕获 **碳正离子**、去质子，4 帧、4 根弯箭头。紫圈追踪 C1，它依次是四面体碳、平面碳正离子、四面体碳；青圈追踪进来的水氧 O3，琥珀圈追踪离去的 Br2。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/sn1-tert-butyl-bromide/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：4 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `sn1-tert-butyl-bromide.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；4 帧总组成恒为 C₄H₁₃BrO₂（88 个电子）；3 步键级增减与每对电子的去向全部由弯箭头推出，与下一帧对上 |
| 文献 | 单分子电离机理与溶剂效应，见 Hughes 与 Ingold (1935) 与 Clayden 第 15 章 |
| 教学示意 | 离子画成分开的，省略紧密离子对；同一碳正离子的 E1 副反应只在说明里提到 |

## 核验（23 / 23）

- 13 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 4 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 3 次帧间守恒：元素、电荷、电子总数；
- 3 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——C1–Br2 断；O3–C1 成；O5–H4 成 / O3–H4 断。

## 参考文献

1. E. D. Hughes, C. K. Ingold, Mechanism of substitution at a saturated carbon atom. Part IV. A discussion of constitutional and solvent effects on the mechanism, kinetics, velocity, and orientation of substitution. *J. Chem. Soc.* **1935**, 244. <https://doi.org/10.1039/jr9350000244>
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 15 (Nucleophilic substitution at saturated carbon). <https://doi.org/10.1093/hesc/9780199270293.003.0015>
