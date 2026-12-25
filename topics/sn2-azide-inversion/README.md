# SN2 取代与构型翻转：(R)-2-溴丁烷 + N₃⁻ → (S)-2-叠氮丁烷

叠氮根从 C–Br 键的背面进攻，C–N 键生成与 C–Br 键断裂一步完成的 **SN2** 机理，2 帧、2 根弯箭头，外加构型由 R 到 S 的 **Walden 翻转**。紫圈追踪受进攻的 C1，青圈追踪进来的 N5，琥珀圈追踪离去的 Br2。

在线阅读：<https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/sn2-azide-inversion/>

## 文件

| 文件 | 内容 |
|---|---|
| `spec.json` | 机理规格：2 帧的物种（带原子映射号）、弯箭头、讲解、分层、术语、参考文献 |
| `index.html` | 由 `ochem page` 生成的单文件页面，离线可开 |
| `sn2-azide-inversion.cdxml` | 全部帧的 ChemDraw 可编辑文件 |
| `verification.json` | 由 `ochem verify` 生成的逐项核验结果 |

## 分层

| 层 | 内容 |
|---|---|
| 精确（脚本核验） | 每个物种的分子式与电子账；两帧总组成恒为 C₄H₉BrN₃⁻（90 个电子）；1 成 1 断的键级增减由 2 根弯箭头推出，与产物逐键对上 |
| 文献 | 背面进攻与构型翻转，见 Walden (1896)、Cowdrey 等 (1937) 与 Clayden 第 15 章 |
| 教学示意 | 立体化学不在 `verify` 的核对范围内：图和导出的 CDXML 都没有楔形键，R → S 以名称和 SMILES 为准，另用 `ochem stereo` 核对（见下） |

## 核验（8 / 8）

- 4 个物种：逐原子非键电子 ≥ 0、价层与形式电荷自洽；
- 2 根弯箭头：出发的原子或键确有电子可给，写法无歧义；
- 1 次帧间守恒：元素、电荷、电子总数；
- 1 次弯箭头电子账：箭头推出的变化 = 下一帧实际画出的变化——N5–C1 成键 / C1–Br2 断键，电子对从 N5 流入、随 Br2 流出。

## 核对构型翻转

```bash
node skills/organic-chemistry-graph/scripts/ochem.mjs stereo "[N-:5]=[N+:6]=[N-:7].C[C@@H:1]([Br:2])CC>>C[C@H:1]([N:5]=[N+:6]=[N-:7])CC.[Br-:2]" --expect inversion
```

需要装有 RDKit 的 Python。

## 参考文献

1. P. Walden, Ueber die gegenseitige Umwandlung optischer Antipoden. *Ber. Dtsch. Chem. Ges.* **1896**, 29, 133–138. <https://doi.org/10.1002/cber.18960290127>
2. W. A. Cowdrey, E. D. Hughes, C. K. Ingold, S. Masterman, A. D. Scott, Reaction kinetics and the Walden inversion. Part VI. Relation of steric orientation to mechanism in substitutions involving halogen atoms and simple or substituted hydroxyl groups. *J. Chem. Soc.* **1937**, 1252. <https://doi.org/10.1039/jr9370001252>
3. J. Clayden, N. Greeves, S. Warren, *Organic Chemistry*, 2nd ed., Oxford University Press, 2012, Ch. 15 (Nucleophilic substitution at saturated carbon). <https://doi.org/10.1093/hesc/9780199270293.003.0015>
