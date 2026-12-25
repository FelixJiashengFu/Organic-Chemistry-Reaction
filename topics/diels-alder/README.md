# Diels–Alder [4+2] 环加成：1,3-丁二烯 + 丙烯醛

共轭二烯烃 1,3-丁二烯与缺电子亲双烯体丙烯醛发生协同 **[4+2] 环加成** 生成环己-3-烯-1-甲醛的 3 帧机理。第 1 帧展示优势 **s-trans** 构象旋转至反应活性 **s-cis** 构象；第 2 帧由 3 根协同闭环弯箭头一次形成两根 σ 键并重排一根 π 键。紫/青圈标出二烯端碳 C1/C4，琥珀/蓝圈标出亲双烯体烯碳 C5/C6。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/diels-alder/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：3 帧的物种（含 s-cis 活性构象坐标对象）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；3 帧体系总组成恒为 C₇H₁₀O（60 个电子）；[4+2] 协同步骤的 3 根闭环弯箭头推出 2 成 3 断/重排，与产物逐键对照通过 |
| 文献 | Woodward–Hoffmann 热允许 [4πs+2πs] 协同环加成与 FMO 解释，见 Diels & Alder (1928) 与 Clayden 第 34 章 |
| 教学示意 | 第 1 → 2 帧为 s-trans → s-cis 单键构象旋转（`checkArrows: false`）；第 2 帧采用理想化平面 s-cis 坐标 |

## 核验（11 / 11）

- 5 个物种：逐原子价层与形式电荷自洽；
- 3 根闭环弯箭头：全部写明成键两端 `to: [端点, X]`；
- 2 次帧间守恒与协同电子账：0 错误、0 提醒。

## 参考文献

1. O. Diels, K. Alder, Synthesen in der hydroaromatischen Reihe. *Justus Liebigs Ann. Chem.* **1928**, 460, 98–122.
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 34.
