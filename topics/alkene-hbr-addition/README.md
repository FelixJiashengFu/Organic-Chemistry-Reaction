# 烯烃亲电加成：丙烯 + HBr → 2-溴丙烷

不对称烯烃丙烯与 HBr 按 **Markovnikov 规则** 发生离子型亲电加成生成 2-溴丙烷的 3 帧分步机理，3 根成对弯箭头。紫圈追踪含氢较多的端碳 C1，青圈追踪稳定正电荷的仲碳 C2，琥珀圈追踪离去并再亲核进攻的 Br4。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/alkene-hbr-addition/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：3 帧的物种（显式映射质子 `[H:3]`）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；3 帧体系总组成恒为 C₃H₇Br（60 个电子）；2 步键级增减与电子对去向全部由弯箭头推出并与下一帧对照通过 |
| 文献 | Markovnikov 区域选择性与超共轭稳定仲碳正离子，见 Markovnikov (1870) 与 Clayden 第 19 章 |
| 教学示意 | 省略溶剂作用；反马氏过氧化物自由基机理在要点中说明 |

## 核验（12 / 12）

- 5 个物种：逐原子价层与形式电荷自洽；
- 3 根弯箭头：π 键质子化明确写为 `to: ["ene:1", "hbr:3"]`，消除歧义；
- 2 次帧间守恒与弯箭头电子账：0 错误、0 提醒。

## 参考文献

1. V. Markovnikov, Ueber die Abhängigkeit der verschiedenen Vertretbarkeit des Radicalwasserstoffs in den isomeren Buttersäuren. *Justus Liebigs Ann. Chem.* **1870**, 153, 228–259.
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 19.
