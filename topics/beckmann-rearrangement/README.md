# Beckmann 重排：(E)-苯乙酮肟 → 乙酰苯胺

(E)-苯乙酮肟在酸中重排成乙酰苯胺的 **Beckmann 重排**，7 帧、14 根弯箭头。与 –OH 处于 **反位** 的苯基 C4（琥珀圈）带着电子对从 C1（紫圈）迁移到 N2（青圈），同时失水生成腈鎓离子；水加上去，再经两步质子转移互变异构成酰胺，酸最后再生。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/beckmann-rearrangement/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：7 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `beckmann-rearrangement.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；7 帧总组成恒为 C₈H₁₂NO₂⁺（82 个电子）；6 步键级增减与每对电子的去向全部由弯箭头推出，与下一帧对上 |
| 文献 | 反应见 Beckmann (1886)，反位迁移与竞争的断裂反应见 Clayden 第 36 章 |
| 教学示意 | 用 H₃O⁺ 代表浓硫酸等活化试剂；立体化学不在 `verify` 的核对范围内，肟的 E 构型另用 RDKit 核对，图中 –OH 与苯基画在 C=N 的两侧 |

## 核验（41 / 41）

- 15 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 14 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 6 次帧间守恒：元素、电荷、电子总数；
- 6 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——O3–H5 成 / O6–H5 断；C4–N2 成 / C1–C4、N2–O3 断、C1=N2 升为三键；O6–C1 成；O3–H8 成 / O6–H8 断；N2–H8 成 / O3–H8 断；O3–H9 成 / O6–H9 断。

## 参考文献

1. E. Beckmann, Zur Kenntniss der Isonitrosoverbindungen. *Ber. Dtsch. Chem. Ges.* **1886**, 19, 988–993. <https://doi.org/10.1002/cber.188601901222>
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 36 (Participation, rearrangement, and fragmentation). <https://doi.org/10.1093/hesc/9780199270293.003.0036>
