# 碱催化羟醛缩合：乙醛 → 巴豆醛

两分子乙醛在稀碱（OH⁻）催化下经 **羟醛加成** 生成 β-羟基醛，加热后经 **E1cb 消除** 脱水得到共轭 α,β-不饱和醛（巴豆醛）的 6 帧分步机理，14 根成对弯箭头。紫圈追踪亲核 α-碳 C1，青圈追踪亲电端羰基碳 C4，琥珀圈追踪随 OH⁻ 离去的 β-羟基氧 O5。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/aldol-condensation/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：6 帧的物种（带原子映射号的 SMILES）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；6 帧体系总组成恒为 C₄H₉O₃⁻（58 个电子）；5 步键级增减与每对电子去向全部由弯箭头推出并与下一帧对照通过 |
| 文献 | 羟醛加成与 E1cb 脱水机理，见 Clayden 第 26 章与 Wurtz (1872) |
| 教学示意 | 结构的二维排布由引擎自动布局；省略质子交换的溶剂水桥 |

## 核验（39 / 39）

- 15 个物种：逐原子非键电子 ≥ 0、价层不超过八隅体、形式电荷与键数自洽；
- 14 根弯箭头：出发原子/键电子数充足、写法无歧义；
- 5 次帧间守恒与弯箭头电子账：0 错误、0 提醒。

## 参考文献

1. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 26.
2. C. A. Wurtz, Sur un aldéhyde-alcool. *Bull. Soc. Chim. Fr.* **1872**, 17, 436–442.
