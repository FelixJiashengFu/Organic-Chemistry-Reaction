# 自由基溴代：异丁烷 + Br₂（光照）→ 叔丁基溴

异丁烷光照溴代生成叔丁基溴的 **自由基链式反应**：引发、两步链增长、终止，5 帧、10 根 **单电子箭头**（鱼钩）。紫圈追踪被溴代的三级碳 C1，青圈追踪被溴原子夺走的 H2。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/radical-bromination/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：5 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `radical-bromination.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；5 帧总组成恒为 C₄H₁₀Br₄（174 个电子）；单电子箭头也逐键、逐原子核对：一根箭头移动一个电子，成键或断键各用两根，4 步全部与下一帧对上 |
| 文献 | 溴代对三级氢的选择性，见 Russell 与 Brown (1955) 与 Clayden 第 37 章 |
| 教学示意 | 只走一轮链增长就终止，是为了让账目闭合；真实体系里一次引发可以走很多轮 |

## 核验（36 / 36）

- 18 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 10 根弯箭头（全部是单电子箭头）：出发的原子或键确有电子可给，写法无歧义；
- 4 次帧间守恒：元素、电荷、电子总数；
- 4 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——Br3–Br4 均裂；Br3–H2 成 / C1–H2 断；C1–Br5 成 / Br5–Br6 断；Br4–Br6 成。

## 参考文献

1. G. A. Russell, H. C. Brown, The Photobromination of Branched-chain Hydrocarbons; the Dark Reaction of Bromine with Tertiary Alkyl Bromides. *J. Am. Chem. Soc.* **1955**, 77, 4025–4030. <https://doi.org/10.1021/ja01620a020>
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 37 (Radical reactions). <https://doi.org/10.1093/hesc/9780199270293.003.0037>
