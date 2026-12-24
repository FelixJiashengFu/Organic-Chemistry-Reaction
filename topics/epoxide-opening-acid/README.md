# 环氧化物的酸性开环：2,2-二甲基环氧乙烷 + 甲醇

2,2-二甲基环氧乙烷在酸性甲醇中 **开环**，得到 2-甲氧基-2-甲基-1-丙醇，4 帧、6 根弯箭头。环氧质子化后，甲醇 O6（青圈）从离去氧的背面进攻取代 **较多** 的 C1（紫圈），与碱性条件的区域选择相反；琥珀圈追踪留在 CH₂ 上成为羟基的 O3。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/epoxide-opening-acid/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：4 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `epoxide-opening-acid.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；4 帧总组成恒为 C₆H₁₇O₃⁺（76 个电子）；3 步键级增减与每对电子的去向全部由弯箭头推出，与下一帧对上 |
| 文献 | 介于 SN1 与 SN2 之间的开环机理，见 Parker 与 Isaacs 的综述 (1959) 与 Clayden 第 24 章 |
| 教学示意 | 用质子化的甲醇代表少量强酸；C1 不是立体中心，背面进攻的立体结果只在说明里解释；烯丙醇与异丁醛副产物没有画 |

## 核验（22 / 22）

- 10 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 6 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 3 次帧间守恒：元素、电荷、电子总数；
- 3 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——O3–H4 成 / O5–H4 断；O6–C1 成 / C1–O3 断；O5–H7 成 / O6–H7 断。

## 参考文献

1. R. E. Parker, N. S. Isaacs, Mechanisms of Epoxide Reactions. *Chem. Rev.* **1959**, 59, 737–799. <https://doi.org/10.1021/cr50028a006>
2. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 24 (Regioselectivity). <https://doi.org/10.1093/hesc/9780199270293.003.0024>
