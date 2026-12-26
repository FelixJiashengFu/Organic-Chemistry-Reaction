# 机理规格（spec）格式

一个 JSON 对象描述一条机理；每一帧是体系在某一时刻的完整快照，弯箭头画在“将要发生变化”的那一帧上。

```jsonc
{
  "id": "fischer-esterification",          // 文件名 / URL 用，小写连字符
  "title": "Fischer 酯化：乙酸 + 乙醇 → 乙酸乙酯",
  "title_en": "Fischer esterification",     // 可选
  "summary": "一段导语，支持 **粗体** 和 `代码`",
  "highlight": { "1": "purple", "4": "teal" },  // 映射号 → 追踪圈颜色（purple/teal/amber/blue），各帧通用
  "bondLength": 38,                          // 可选，像素
  "frames": [
    {
      "title": "羰基氧质子化",
      "layer": "literature",                 // user | exact | literature | schematic
      "caption": "这一帧的讲解",
      "species": [                           // 体系里画出来的全部物种，从左到右排
        { "id": "acid", "smiles": "C[C:1](=[O:2])[OH:3]", "label": "乙酸 acetic acid",
          "flipX": true,                     // 可选：水平翻转；还有 flipY、rotate（度）
          "at": [4, 0]                       // 可选：手动放置中心（单位 = 键长）
        },
        { "id": "h3o", "smiles": "[H:9][OH2+:5]", "label": "H₃O⁺" }
      ],
      "arrows": [
        { "from": "acid:2", "to": "h3o:9" },                    // 孤对 → 原子：O2–H9 成键，O2 少 2 个非键电子
        { "from": ["h3o:9", "h3o:5"], "to": "h3o:5" }           // 键 → 自己的一端（异裂）：电子对留给 O5
        // 键 → 新键位置写成 [端, X]：{ "from": ["ene:1", "ene:2"], "to": ["ene:1", "hbr:3"] } 即 C1 端与 H3 成键
      ],
      "hidden": [{ "smiles": "[Cl-]", "label": "抗衡离子" }],     // 可选：不画但参与守恒
      "enter": ["O"],                        // 可选：从上一帧到这一帧新加入体系的物种（SMILES）
      "exit": [],                            // 可选：从上一帧到这一帧离开体系的物种
      "conserve": true,                      // 可选：false 跳过与上一帧的守恒检查（必须在 caption 里说明理由；报告会记作 skipped）
      "checkArrows": true,                   // 可选：false 跳过本帧箭头的键级 / 电子去向推算（同上）
      "photochemical": false                 // 可选：true 表示光化学步骤，不再提醒“偶数对电子一步绕成一圈”（如 [2+2]）
    }
  ],
  "notes": "要点总结",
  "glossary": [{ "zh": "质子化", "en": "protonation", "note": "动词 protonate" }],
  "references": [{ "text": "J. Clayden et al., Organic Chemistry, 2nd ed., OUP, 2012, Ch. 10.", "url": "https://..." }]
}
```

## 原子引用
- `物种id:映射号`（推荐），如 `acid:2`；或 `物种id#原子序号`（SMILES 中的出现顺序，从 0 开始）。
- 键：两个原子引用组成的数组，如 `["h3o:9", "h3o:5"]`。
- 弯箭头 `from` 是电子对现在的位置（原子 = 孤对，键 = 成键电子），`to` 是它去的位置（原子 = 成为孤对，键位置 `[P, X]` = 成为 P–X 键）。可选 `bend`（像素，正负决定鼓出方向，只影响画面）、`kind`（`"pair"` 默认 / `"single"` 单电子，画成鱼钩）和 `transfer`（只用于 `kind: "single"`：`true` = 单电子转移，电子直接到 `to` 那个原子上，不成键）。
- 四种合法写法与各自的记账（详见 [conventions.md](conventions.md) §3）：
  | `from` | `to` | 键级 | 非键电子 |
  |---|---|---|---|
  | 原子 `S` | 原子 `X`，或键 `[S, X]` | S–X +1 | S −2 |
  | 键 `[A, B]` | 它自己的一端 `A` | A–B −1 | A +2 |
  | 键 `[A, B]` | 键位置 `[B, X]`（与源键共用 B） | A–B −1，B–X +1 | 不变 |
- `kind: "single"` 的写法相同，记账各减半（键级 ±½，非键电子 ±1）：生成或断开一根键要两根单电子箭头。均裂：`{"from": ["b:1", "b:2"], "to": "b:1", "kind": "single"}` 加一根同样的指向 `b:2`；单电子转移：`{"from": "na:1", "to": "k:2", "kind": "single", "transfer": true}`。
- **键 `[A, B]` → 原子 `X`（X 不是 A 或 B）会报错**：写成 `to: [B, X]`，先写源键中与 X 成新键的那一端，再写 X。引用的物种都必须在本帧里。

## 核验通过的条件
1. 每个物种能解析，电子账无 error；
2. 每帧都画得出来，图形坐标没有 NaN / Infinity（否则页面显示“核验未通过”）；
3. 箭头引用的原子都在本帧、写法无歧义；出发的原子确有足够的孤对（或负电荷、单电子、金属的 d 电子），出发的键确实存在；
4. 相邻两帧（考虑 hidden / enter / exit）元素、电荷、电子总数守恒；
5. 两帧都有的每个映射原子：箭头推出的键级变化 = 下一帧实际键级变化；箭头推出的非键电子变化 = 下一帧实际变化（没被箭头碰到的原子不许变，金属也算）；与未编号原子 / 隐含氢之间的键不变。单电子箭头同样逐个电子推算；
6. 没有编号的部分骨架不变：正丙基悄悄变成异丙基、两个取代基互换位置都会报错；
7. 最后一帧若画了箭头，推出的结构价层要成立；
8. 同一映射号不改元素或同位素。即使中间帧没有画出该编号，再次出现时也要保持原身份，否则会报 `map_identity`。映射号应为可精确表示的非负整数。每一步的左侧（前一帧、隐藏物种及进场物种）和右侧（后一帧、隐藏物种及离场物种）各自不能有重复编号。

核验只读分子图，与版面无关：`flipX` / `flipY` / `rotate` / `at`、物种顺序、SMILES 书写顺序都不改变结论。

warning 不阻止生成页面，但要么修掉，要么在 caption 里解释。常见的 warning：箭头涉及没有映射号的原子（该步只核对了映射原子之间的键级）；某帧没画箭头、下一帧却变了；只有成对箭头的步骤里出现未声明的自由基；箭头从小写芳香 SMILES 的键出发；没有编号的部分有氢、电荷或键级的变化；偶数对电子一步绕成一圈。

## 核验报告
`verify` 输出 `{ ok, summary, checks, frames, coverage }`（MCP 的 `verify_mechanism` 会精简）：
- `ok`：没有 error。`summary`：`{ total, passed, errors, warnings, skipped }`；`total` 含 skipped，`passed` 不含。
- `checks[]`：`{ name, ok, level, detail, frame, code? }`，`level` 为 `pass` / `error` / `warning` / `skipped`，`frame` 从 0 起。新加的核验项带 `code`：`forbidden_loop`、`unmapped_changed`、`conserve_false`、`check_arrows_false`、`last_frame`。
- `coverage`：哪些核验真的做过。
  ```jsonc
  {
    "complete": false,                       // 每一步的每一项都比过才是 true
    "steps": [{ "from": 1, "to": 2, "parse": "checked", "atoms": "checked", "conservation": "checked",
                "arrowBonds": "skipped", "arrowElectrons": "skipped", "unmapped": "skipped" }],  // 帧号从 1 起；最后一帧画了箭头时另有一条 "to": null
    "skipped": [{ "from": 1, "to": 2, "check": "arrowBonds", "reason": "check_arrows_false", "detail": "规格写了 checkArrows: false" }],
    "stereo": "not_checked"                  // 规格里写了 @ 或 / \ 但核验不读构型；没写就是 "none"
  }
  ```
  `reason` 还可能是 `parse_error`、`hidden_error`、`conserve_false`、`duplicate_maps`、`arrow_error`、`unmapped_arrow_atoms`、`not_conserved`、`uncounted_metal`、`last_frame`。`checked` 只表示比过，对不对看 `checks`。

## 写规格的步骤
1. 先用 `analyze` 逐个核对每个结构的 SMILES 与分子式；用 `check` 核对总反应 `反应物>>产物`，不守恒时用 `balance` 找漏掉的物种。
2. 给所有会成键 / 断键的原子编映射号，包括转移的 H（显式 `[H:n]`）。映射号在整条机理里保持不变。
   - 各帧都写得出来时，`ochem draft "帧1>>帧2>>帧3" -o spec.json` 直接生成规格：每帧是点号隔开的映射 SMILES，弯箭头由相邻两帧推出并核验。草稿的标题、讲解是占位内容，`layer` 一律是 `schematic`，写完再改。
   - 已有规格、只差箭头时，`ochem arrows spec.json --frame N` 给出第 N 帧的 `arrows`，可直接粘进规格。推算只看两帧的键和电子，规格里已画的箭头不参与；推不出时 `reason` 说明原因：`unmapped` 有变化的原子没编号（见 `unmapped`），`no_single_step` 中间缺一帧，`not_conserved` 两帧的电子数对不上。结果带 `rewrite` 时，先把列出的物种换成给出的凯库勒式，箭头才对得上。
3. 每帧写全体系（催化剂、水、抗衡离子），让守恒能逐帧算平。
4. `verify` → 按报错改 → 全部通过后 `page` 生成单文件 HTML。
5. 版面不好看时调 `flipX` / `flipY` / `rotate` / `at` / 物种顺序 / 箭头 `bend`——这些只改画面，不改核验结论。
