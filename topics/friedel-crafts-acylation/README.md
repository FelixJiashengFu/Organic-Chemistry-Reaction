# Friedel–Crafts 酰基化：苯 + 乙酰氯 → 苯乙酮

苯与乙酰氯在 AlCl₃ 作用下生成苯乙酮的 **亲电芳香取代**：AlCl₃ 拉走氯得到 **酰基正离子**，苯环进攻、去质子恢复芳香性，产物酮再与 AlCl₃ 结合，6 帧、8 根弯箭头。紫圈追踪酰基碳 C1，青圈追踪被取代的环碳 C5，琥珀圈追踪 Al4。产物会占住 AlCl₃，所以用量要超过一当量。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/friedel-crafts-acylation/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：6 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `friedel-crafts-acylation.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；6 帧总组成恒为 C₈H₉AlCl₄O（146 个电子）；5 步键级增减与每对电子的去向全部由弯箭头推出，与下一帧对上 |
| 文献 | 反应范围见 Calloway 的综述 (1935)，机理见 Clayden 第 21 章 |
| 教学示意 | 苯环写成固定的凯库勒式，便于指明 π 键；芳鎓离子只画一个共振式；加冰水和盐酸的后处理没有画出 |

## 核验（33 / 33）

- 15 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 8 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 5 次帧间守恒：元素、电荷、电子总数；
- 5 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——Cl3–Al4 成；C1–Cl3 断、C1–O2 升为三键；C5–C1 成、C5=C6 与 C1≡O2 各降一级；Cl3–H11 成 / Al4–Cl3、C5–H11 断；O2–Al4 成。

## 参考文献

1. N. O. Calloway, The Friedel-Crafts Syntheses. *Chem. Rev.* **1935**, 17, 327–392. <https://doi.org/10.1021/cr60058a002>
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 21 (Electrophilic aromatic substitution). <https://doi.org/10.1093/hesc/9780199270293.003.0021>
