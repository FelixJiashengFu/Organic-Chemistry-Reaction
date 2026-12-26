#!/usr/bin/env node
// Organic Chemistry Graph 命令行：分析分子、画结构式、查反应守恒与配平、推弯箭头、核验机理、生成单文件机理页。
// 默认零依赖；Node ≥ 18 或 Deno（deno run -A ochem.mjs …）。--nvkchem 另需 Python 与 NVKChem；
// cdxml --check、read（ChemDraw 与 Office 文件）、chemdraw 调用仓库 chemdraw/ 里的 ChemDraw Skill（需其 Python 运行环境）。
//
// 退出码一律用 process.exitCode 设置、不调用 process.exit()：macOS 上 stdout 接管道时是异步写，
// 写完立刻 exit 会把超过管道缓冲（64 KiB）的输出截断，智能体拿到的 JSON 就解析不了。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  analyze, renderMolecule, standaloneSVG, checkReaction, verifyMechanism, validateSpec, buildPage, externalResources, descriptors,
  compareMolecules, mechanismToCDXML, moleculeToCDXML, writeSmiles, toMol, parseHighlight, balanceReaction, suggestSteps, draftMechanism, readStructure, stereocenters, VERSION,
} from './lib/index.js';

// ───────── 帮助 ─────────
// 每个命令一项：usage 原样进总帮助，more 只在 “ochem <命令> --help” 里出现；args 是位置参数的说明，options 里值为 true 的选项后面要跟一个值。
const OUT = '-o 文件      把结果写进文件（上级目录自动创建），屏幕只报告写到哪里';
const STRUCTURE = 'SMILES 的位置也可以写 .mol / .sdf 文件；.sdf 里有多个结构时用 --record N 选第 N 个（从 1 开始）。';
const REACTION = '反应 SMILES 的位置也可以写 .rxn 文件。';
const COMMANDS = {
  analyze: {
    args: ['SMILES'], options: { '-o': true, '--record': true },
    usage: '  ochem analyze <SMILES>                     分子式、分子量、不饱和度、逐原子电子账',
    more: `选项:\n  ${OUT}\n  --record N   .sdf 里的第 N 个结构\n\n${STRUCTURE}\n例：ochem analyze "COc1ccccc1C(=O)O"\n很多分子请用 ochem batch。`,
  },
  groups: {
    args: ['SMILES'], options: { '-o': true, '--record': true },
    usage: '  ochem groups  <SMILES>                     官能团、Ertl TPSA、Lipinski、杂化、IR 与 pKa 参考',
    more: `选项:\n  ${OUT}\n  --record N   .sdf 里的第 N 个结构\n\n${STRUCTURE}\n例：ochem groups "CC(=O)Oc1ccccc1C(=O)O"`,
  },
  compare: {
    args: ['第一个 SMILES', '第二个 SMILES'], options: { '-o': true },
    usage: '  ochem compare <SMILES_A> <SMILES_B>        Morgan 指纹 Tanimoto 相似度与结构对比',
    more: `选项:\n  ${OUT}\n\nSMILES 的位置也可以写 .mol 文件。\n例：ochem compare "CCO" "COC"`,
  },
  render: {
    args: ['SMILES'], options: { '-o': true, '--hl': true, '--maps': false, '--no-lp': false, '--nvkchem': false, '--record': true },
    usage: '  ochem render  <SMILES> [-o a.svg] [--hl 1:purple,4:teal] [--maps] [--no-lp] [--nvkchem]',
    more: `选项:
  -o 文件      写成独立的 .svg；不写时把 SVG 文本输出到屏幕
  --hl 圈      追踪圈 “映射号:颜色”，用逗号隔开；颜色 purple / teal / amber / blue，省略时 purple
  --maps       标出原子映射号
  --no-lp      不画孤对电子
  --nvkchem    用 NVKChem 绘制（需要 Python ≥ 3.10 与 nvkchem==1.0.6）
  --record N   .sdf 里的第 N 个结构

${STRUCTURE}文件里的坐标会用来排版。
例：ochem render "[CH3:1][C:2](=O)[OH:4]" --hl 1:purple,4:teal -o acetic.svg`,
  },
  check: {
    args: ['反应 SMILES'], options: { '-o': true, '--no-map': false, '--explain': false, '--probe': true, '--probe-index': true },
    usage: `  ochem check   <反应 SMILES> [--no-map] [--explain] [--probe N [--probe-index I]]  检查守恒与反应中心，写成 "反应物>>产物" 或 "反应物>试剂>产物"
                                             例：ochem check "CBr.[OH-]>>CO.[Br-]"`,
    more: `选项:
  --no-map     关闭自动映射，仍核对输入中已有的映射号
  --explain    自动映射成功时输出 center.mapping.analysis，比较已显示方案的代价、共同变化和原子去向
  --probe N    包含解释，并假设编号 N 按指定方案转移，在两侧加同位素后去掉编号重新映射。模拟不能验证该假设
  --probe-index I    要模拟的方案下标，从 0 开始，默认 0。必须配合 --probe
  ${OUT}

默认尝试离线原子映射。只有守恒且两侧均无编号时才尝试推断，部分编号也会原样保留。
不守恒时退出码 2，结果里的 suggestion 给出怎样才能配平（补上的物种只是提议）。
center 列出共同映射原子的净成键、断键、键级和原子状态变化。partial 只覆盖部分，unmapped 或 invalid 时不能判断。
center.mapping.source 为 provided（输入给定）、inferred（近似推断）或 none（未映射）。
推断结果见 center.mapping.reaction。symmetryCollapsed 为 true 时已合并对称等价的编号。
ambiguous 为 true 时仍有等代价候选，见 alternatives。truncated 为 true 时可能未列全。complete 只表示覆盖完整且守恒。
自动推断每侧最多 2048 个分子图原子，单独写出的氢也计入。超出上限时 center.mapping.reason 为 size_limit。
若搜索预算内无法确认最低代价的配对，原因为 search_limit。两种情况都保留守恒结果，请补充映射号后重试。
例：ochem check "[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-:2]"
check 不看 @ / @@ 与 / \\；构型翻转还是保持请用 ochem stereo。${REACTION}`,
  },
  balance: {
    args: ['反应 SMILES'], options: { '-o': true, '--acid': false, '--base': false, '--no-extra': false },
    usage: `  ochem balance <反应 SMILES> [--acid | --base] [--no-extra]
                                             自动配平：求系数，缺小分子时给出补法；--acid / --base 按半反应补 H₂O、H⁺ / HO⁻、e⁻
                                             例：ochem balance "CC(=O)O.OCC>>CC(=O)OCC"`,
    more: `选项:
  --acid       酸性介质：可补 H₂O、H⁺，仍不平时再补 e⁻
  --base       碱性介质：可补 H₂O、HO⁻，仍不平时再补 e⁻
  --no-extra   只求系数，不添加任何物种
  ${OUT}

结果的 status：already_balanced 本来就平；balanced 改系数、或把催化剂一类净变化为零的物种（spectators）移到箭头上即可；completed 补了物种（added: true，式子里带 *）；
not_unique 系数不唯一；impossible 配不平。后两种退出码 2。
配平只是记账：能配平不说明反应会发生，补上的物种是提议，请对照实际反应。${REACTION}
例：ochem balance "CCO.[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]>>CC(=O)O.[Cr+3]" --acid`,
  },
  classify: {
    args: ['反应 SMILES'], options: { '-o': true, '--model': true },
    usage: '  ochem classify <反应 SMILES> [--model 文件]  离线反应分类、近邻和拒判原因',
    more: `选项:
  --model 文件   用自己训练的模型（见 docs/research.md）
  ${OUT}

label 为 null 时看 reason（拒判原因）。相似度和排名分数不是产率或成功率。${REACTION}
例：ochem classify "CCBr.[OH-]>>CCO.[Br-]"`,
  },
  research: { // 参数由 workflow.mjs 检查
    usage: `  ochem research <反应 SMILES> [--expect inversion|retention|racemize|any] [选项]
  ochem research --input <批量.json|批量.jsonl|反应.rsk> [选项]
  ochem research --spec <机理.json> [选项]     核验机理后分析总反应
  ochem research --verify <结果.zip>           离线校验工作流包
    选项：--map 用 Chython 补全无编号反应，--nmr 预测含碳产物的 ¹H/¹³C 位移
          -o 新文件.zip 打包结果，--reshiki 同时导出可编辑的 .rsk 反应图
    依赖：pip install "organic-chemistry-reaction[mapping,reshiki]"，基础分析只需要 [rdkit]`,
    more: `写了 --expect 却没有可判定的反应中心时，problems 里有 stereo_undetermined，退出码 2。
例：ochem research "CCBr.[OH-]>>CCO.[Br-]" --map -o study.zip`,
  },
  stereo: {
    args: ['反应 SMILES'], options: { '-o': true, '--expect': true },
    usage: `  ochem stereo  <反应 SMILES> [--expect inversion|retention|racemize|any]
                                             按映射号比对两侧构型：参与反应的中心是否按预期翻转 / 保持，
                                             旁观的中心有没有悄悄变，顺反双键的 E/Z 有没有动。需要 Python 与 rdkit
                                             例：ochem stereo "C[C@@H:1](Br)CC.[OH-]>>C[C@H:1](O)CC.[Br-]" --expect inversion`,
    more: `选项:
  --expect 预期   inversion 翻转、retention 保持、racemize 消旋、any 只报事实（默认）
  ${OUT}

比的是几何，不是 R/S 或 E/Z 标签：换掉一个取代基，优先级会跟着变，标签靠不住。结果里的 R/S 与 E/Z 只供显示。
立体中心必须编映射号；它的取代基最好也编上，没编的按结构对应，对不上就判 unknown 并说明原因（reason）。
写了 inversion 或 retention 却没有东西可判时 undetermined 为 true、ok 为 false、退出码 2。`,
  },
  arrows: {
    args: ['spec.json 路径'], options: { '-o': true, '--frame': true },
    usage: `  ochem arrows  <spec.json> [--frame N]      由相邻两帧反推弯箭头（从第 N 帧到下一帧；不写 --frame 时每一步都推）
                                             例：ochem arrows spec.json --frame 2`,
    more: `选项:
  --frame N    只推第 N 帧（从 1 开始）；最后一帧后面没有下一帧，不能推
  ${OUT}

规格里已经画的箭头不参与推算。steps 每项的 arrows 可直接写进那一帧；reason 是 ambiguous 时看 alternatives；
unmapped 列出还缺映射号的原子；no_single_step 多半是中间缺一帧；有 rewrite 时先把那几个物种换成给出的凯库勒式（各步的写法彼此一致，要用就全部照换）。
推不出箭头的步骤使退出码为 2。
推出的箭头只说明与画出的两帧一致，不是反应真按这条路径走的证据。`,
  },
  draft: {
    args: ['"帧1>>帧2>>…"'], options: { '-o': true, '--title': true, '--force': false },
    usage: `  ochem draft   "帧1>>帧2>>帧3" [-o spec.json] [--title 标题]
                                             由一串带映射号的 SMILES 起草机理规格，弯箭头自动推出并核验
                                             例：ochem draft "[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]" -o sn2.json`,
    more: `选项:
  -o 文件      把规格写进文件，屏幕只给出每一步的结论；规格的 id 取自文件名。文件已存在时报错
  --title 文   规格的标题
  --force      覆盖已有的 -o 文件

每一帧写出体系里的全部物种，用点号隔开；会变化的原子（含转移的 H）都要编映射号。也可以给一个带映射号的 .rxn 文件。
有哪一步推不出箭头（unresolved）时草稿照样写出，退出码 2：按 steps 里的说明补映射号或加一帧。
草稿的标题、讲解和分层是占位内容；推出的箭头只说明与画出的帧一致，不是反应路径的证据。`,
  },
  verify: {
    args: ['spec.json 路径'], options: { '-o': true },
    usage: '  ochem verify  <spec.json> [-o report.json] 逐帧核验机理规格',
    more: `选项:\n  ${OUT}\n\n有 error 时退出码 2；warning 不影响退出码。coverage 说明哪些核验真的做过：complete 为 false 时看 skipped 里的原因。
规格与报告的写法见 references/spec-format.md。`,
  },
  frame: {
    args: ['spec.json 路径'], options: { '-o': true, '--frame': true, '--nvkchem': false },
    usage: '  ochem frame   <spec.json> --frame N [-o step.svg] [--nvkchem]  核验整条机理并导出第 N 帧（从 1 开始）',
    more: `选项:
  --frame N    第几帧，从 1 开始（必写）
  -o 文件      写成独立的 .svg；不写时把 SVG 文本输出到屏幕
  --nvkchem    用 NVKChem 绘制

核验没通过时不输出图，退出码 2。`,
  },
  page: {
    args: ['spec.json 路径'], options: { '-o': true, '--home': true, '--force': false, '--nvkchem': false },
    usage: '  ochem page    <spec.json> [-o out.html] [--home URL] [--nvkchem | --force]  生成单文件离线机理页',
    more: `选项:
  -o 文件      输出文件；不写时是 $OCG_OUTPUT_DIR（或当前目录）/<spec.id>.html
  --home URL   页首返回链接的地址
  --nvkchem    页内另嵌一套 NVKChem 图，可切换
  --force      核验没通过也输出（不能与 --nvkchem 同用）

核验没通过时不输出文件，退出码 2。`,
  },
  cdxml: {
    args: ['spec.json 路径或 SMILES'], options: { '-o': true, '--frame': true, '--no-lp': false, '--check': false, '--record': true },
    usage: `  ochem cdxml   <spec.json | SMILES> [-o out.cdxml] [--frame 1,3] [--no-lp] [--check]
                                             导出 ChemDraw 可编辑的 CDXML（弯箭头、孤对、⊕/⊖、追踪圈原位保留）；
                                             --check 用 ChemDraw Skill 把每个结构读回，按 InChIKey 与规格比对`,
    more: `选项:
  -o 文件      输出文件；规格不写时是 $OCG_OUTPUT_DIR（或当前目录）/<spec.id>.cdxml，SMILES 不写时输出文本
  --frame 1,3  只导出这几帧（仅规格）
  --no-lp      不画孤对电子
  --check      用 ChemDraw Skill 读回并比对（需要它的 Python 运行环境）
  --record N   .sdf 里的第 N 个结构

${STRUCTURE}`,
  },
  read: {
    args: ['文件路径'], options: { '-o': true, '--chemdraw': false },
    usage: `  ochem read    <file.mol|.sdf|.rxn|.cdxml|.cdx|.docx|.pptx>  读出文件里每个结构的 SMILES，并逐个做电子账核对；
                                             .mol / .sdf / .rxn 由内置解析器读，其余格式需要 ChemDraw Skill`,
    more: `选项:
  --chemdraw   .mol / .sdf 也交给 ChemDraw Skill 读（另给 InChI、InChIKey 与立体构型）
  ${OUT}

内置解析器只读连接方式：楔形键等没读入的内容写在 warnings 里。坏记录在 structures 里带 error，不影响其他记录；
一个也没读出来时退出码 1。.rxn 另给 reaction（反应 SMILES）与 balance。`,
  },
  batch: {
    usage: `  ochem batch   [--op 操作 --input 表格]      一个进程处理许多分子、反应或机理：一行一个 JSON 请求，一行一个回复
                                             例：ochem batch --op analyze --input molecules.csv --column smiles -o out.jsonl`,
  },
  chemdraw: {
    usage: '  ochem chemdraw <cdx.py 的参数…>            直接调用合并进来的 ChemDraw Skill，如 ochem chemdraw doctor --text',
  },
};
const HELP = `ochem ${VERSION} — Organic Chemistry Graph

用法:
${Object.values(COMMANDS).map(c => c.usage).join('\n')}

  每个命令的选项与例子：ochem <命令> --help
  SMILES 的位置也可以写 .mol / .sdf 文件，反应 SMILES 的位置也可以写 .rxn 文件（stereo 与 research 除外）。

  --nvkchem 使用 NVKChem 绘制 SVG，page 会内嵌两套可切换的图。需要 Python ≥ 3.10 与 nvkchem==1.0.6。
  stereo 需要 Python ≥ 3.10 与 rdkit（pip install "organic-chemistry-reaction[rdkit]"）；check 不看构型，stereo 才看。
  核验失败时 frame 和 page 不输出文件。仅原生 page 支持 --force 强制输出。

  未给 -o 时：page 写到 $OCG_OUTPUT_DIR（或当前目录）/<spec.id>.html；-o 的上级目录不存在时自动创建。
  cdxml 的规格未给 -o 时写到 $OCG_OUTPUT_DIR（或当前目录）/<spec.id>.cdxml；SMILES 未给 -o 时输出 CDXML 文本。
  命令输出 JSON，都能用 -o 写进文件（research 的 -o 是 .zip）；不带 -o 时 render、frame 输出 SVG 文本，cdxml <SMILES> 输出 CDXML 文本。
  退出码：0 成功；1 用法或输入错误；2 核验未通过 / 反应不守恒 / 预期的构型没得到检验 / 配不平或推不出箭头。`;
const commandHelp = name => `用法:\n${COMMANDS[name].usage}\n${COMMANDS[name].more ? `\n${COMMANDS[name].more}\n` : ''}`.trimEnd();

class UsageError extends Error { constructor(msg) { super(msg); this.name = 'UsageError'; } }

// ───────── 参数 ─────────
const argv = process.argv.slice(2);
const cmd = argv[0] === 'describe' ? 'groups' : argv[0];
let args = [], opts = {};
const has = name => name in opts;

// 按 COMMANDS 的表读参数：不认识的、重复的、多出来的一律报错，不悄悄忽略
function parseArguments(rest) {
  const { args: wanted, options } = COMMANDS[cmd], found = [], o = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith('-') || a === '-') { found.push(a); continue; }
    if (!Object.hasOwn(options, a) || a in o) {
      const hint = cmd === 'check' && a === '--expect' ? '；check 不看构型，请用 ochem stereo … --expect' : `；可用的选项：ochem ${cmd} --help`;
      throw new UsageError(`${cmd} 的参数无效或重复：${a}${hint}`);
    }
    if (!options[a]) { o[a] = true; continue; }
    const v = rest[++i];
    // 选项写了但后面没有值（或紧跟另一个选项）时报错，而不是把 true 当成路径
    if (v == null || v === '' || (v.startsWith('-') && v.length > 1)) throw new UsageError(`${a} 后面要写一个值`);
    o[a] = v;
  }
  wanted.forEach((what, i) => { if (!found[i]) throw new UsageError(`${cmd} 需要 ${what}`); });
  if (found.length > wanted.length) {
    const many = ['analyze', 'groups', 'check'].includes(cmd) ? '；很多分子或反应请用 ochem batch' : '';
    throw new UsageError(`${cmd} 多出了参数 “${found[wanted.length]}”：只需要 ${wanted.join('、')}${many}（SMILES 要用引号括起来）`);
  }
  return [found, o];
}

// 从 1 开始的序号
function ordinal(name, max, what = '') {
  const v = opts[name];
  if (!/^[1-9]\d*$/.test(v) || +v > max) throw new UsageError(`${name} 应为 1 到 ${max} 之间的整数${what}`);
  return Number(v);
}

// ───────── 输入 ─────────
const isMol = p => /\.(mol|sdf|sd)$/i.test(p), isRxn = p => /\.rxn$/i.test(p);
// 这些扩展名都不是合法的 SMILES：当成文件名来说明，不报“无法识别的字符”
function notSMILES(arg) {
  if (/\.(cdxml?|docx|pptx|xlsx?|pdf)$/i.test(arg)) throw new UsageError(`${arg} 是文件，这里要写 SMILES：先用 ochem read 读出里面的结构`);
  if (/\.(csv|tsv|smi|smiles|txt|jsonl?)$/i.test(arg)) throw new UsageError(`${arg} 是文件，这里要写 SMILES：表格和清单用 ochem batch，机理规格用 ochem verify`);
}

function readText(p) {
  let stat;
  try { stat = fs.statSync(p); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw new Error(`文件不存在：${p}`); throw e; }
  if (stat.isDirectory()) throw new Error(`${p} 是文件夹，不是文件`);
  return fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''); // 有的 Windows 编辑器会在开头加 BOM
}

function readSpec(p) {
  const text = readText(p);
  try { return JSON.parse(text); } catch (e) { throw new Error(`${p} 不是有效的 JSON：${e.message}`); }
}

const readRecords = p => readStructure(readText(p), { format: isRxn(p) ? 'rxn' : /\.mol$/i.test(p) ? undefined : 'sdf', tolerant: true });

// 分子参数：SMILES 原样返回；.mol / .sdf 读成分子对象（带坐标），source 记下来历和没读入的内容
function structure(arg) {
  if (isRxn(arg)) throw new UsageError(`${cmd} 需要一个分子，${arg} 是反应；可用 ochem read 看里面的每个结构`);
  if (!isMol(arg)) {
    if (has('--record')) throw new UsageError('--record 只用于 .sdf 文件');
    notSMILES(arg);
    return { input: arg };
  }
  const { records } = readRecords(arg);
  if (records.length > 1 && !has('--record')) throw new UsageError(`${arg} 里有 ${records.length} 个结构：${'--record' in COMMANDS[cmd].options ? '用 --record N 选一个，或' : `${cmd} 不能选第几个，请给单个结构的文件，或先`}用 ochem read 全部读出`);
  const n = has('--record') ? ordinal('--record', records.length) : 1, r = records[n - 1];
  if (r.error || !r.mol) throw new Error(`${arg}${records.length > 1 ? ` 第 ${n} 个结构` : ''}：${r.error || '没有结构'}`);
  return { input: r.mol, source: { file: path.resolve(arg), ...(records.length > 1 ? { record: n } : {}), ...(r.name ? { name: r.name } : {}), ...(r.notes?.length ? { notes: r.notes } : {}) } };
}

// 反应参数：反应 SMILES 原样返回；.rxn 读成反应 SMILES
function reactionInput(arg) {
  if (isMol(arg)) throw new UsageError(`${cmd} 需要一个反应，${arg} 是分子文件；反应请给 .rxn 文件或 "反应物>>产物"`);
  if (!isRxn(arg)) { notSMILES(arg); return { reaction: arg }; }
  const { reaction, records } = readRecords(arg), notes = records.flatMap(r => r.notes || []);
  return { reaction, source: { file: path.resolve(arg), reaction, ...(notes.length ? { notes } : {}) } };
}

// ───────── 输出 ─────────
// 下游（如 head）先关了读端：没有东西可写了，安静结束，退出码照旧
process.stdout.on('error', e => { if (e.code === 'EPIPE' || e.code === 'EOF') process.exit(); throw e; });
const out = o => process.stdout.write(typeof o === 'string' ? o + '\n' : JSON.stringify(o, null, 2) + '\n');

// 写文件前先建好上级目录，返回绝对路径与实际写入的字节数。
function writeOut(p, content) {
  const abs = path.resolve(p);
  if (args.some(a => fs.existsSync(a) && fs.existsSync(abs) && fs.realpathSync(a) === fs.realpathSync(abs))) throw new UsageError('-o 不能和输入是同一个文件');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return { written: abs, bytes: Buffer.byteLength(content) };
}

// JSON 结果：给了 -o 就写进文件，屏幕只留摘要
function emit(result, code = 0, brief = {}) {
  if (opts['-o']) out({ ...writeOut(opts['-o'], JSON.stringify(result, null, 2) + '\n'), ...brief }); else out(result);
  return code;
}

// 图或 CDXML：给了 -o 写文件，否则把文本输出到屏幕，这时提醒只能走 stderr
function outputDrawing(text, extra = {}, file = opts['-o']) {
  if (file) out({ ...writeOut(file, text), ...extra });
  else { out(text); for (const n of extra.notes || []) process.stderr.write(`提醒：${n}\n`); }
  return 0;
}
const outputSVG = (svg, extra) => outputDrawing(opts['-o'] && !has('--nvkchem') ? standaloneSVG(svg) : svg, extra);

// SMILES 里的 @ / @@ 与 / \ 引擎只读不画（toMol 给出 stereoIgnored）：画出来的图分不出对映体和顺反，必须说出来
const stereoNote = molecules => (molecules.some(m => m?.stereoIgnored || toMol(m).stereoIgnored)
  ? { stereoIgnored: true, notes: ['图里没有立体化学：SMILES 里的 @ / @@ 与 / \\ 没有画出来，对映体、顺反异构体的图是一样的。要画对顺反，请把物种写成带 x / y 坐标的 mol 对象'] } : {});

// 默认文件名用规格的 id：去掉路径分隔符和开头的点，别人给的规格写不到输出目录之外（与 MCP 服务器同一规则）
const defaultPath = (spec, ext) => path.join(process.env.OCG_OUTPUT_DIR || process.cwd(), (String(spec.id || '').replace(/[^\w一-鿿.-]+/g, '-').replace(/^\.+/, '') || 'mechanism') + ext);

const failed = report => ({ ok: false, summary: report.summary, errors: report.checks.filter(c => !c.ok && c.level === 'error') });

// ───────── 命令 ─────────
// 不守恒时顺手给出配平的办法；本来就平（只是映射号有错）或读不懂时不给
function balanceSuggestion(reaction) {
  let r;
  try { r = balanceReaction(reaction); } catch { return undefined; }
  if (r.status === 'already_balanced') return undefined;
  const [best, ...others] = r.solutions;
  return {
    status: r.status,
    ...(best ? {
      equation: best.equation, reactionSmiles: best.reactionSmiles,
      added: [...best.left.filter(x => x.added).map(x => ({ side: 'left', smiles: x.smiles, n: x.n })), ...best.right.filter(x => x.added).map(x => ({ side: 'right', smiles: x.smiles, n: x.n }))],
      ...(best.spectators ? { spectators: best.spectators.map(x => x.smiles) } : {}),
      alternatives: others.map(s => s.equation),
    } : {}),
    ...(r.detail ? { detail: r.detail } : {}),
    ...(r.note ? { note: r.note } : {}),
  };
}

async function readFile(file) {
  if (!fs.existsSync(file)) throw new UsageError('文件不存在：' + file);
  const accounts = input => {
    try { const x = analyze(input); return { display: x.display, ok: x.ok, unsaturation: x.unsaturation, issues: x.issues.filter(i => i.level === 'error') }; }
    catch (e) { return { error: e.message }; }
  };
  if (has('--chemdraw') || !(isMol(file) || isRxn(file))) {
    const { inspectFile } = await import('./chemdraw.mjs');
    const r = inspectFile(file);
    const structures = (r.structures || []).map(s => ({ ...s, ocg: s.smiles ? accounts(s.smiles) : null }));
    return emit({ file: path.resolve(file), reader: 'chemdraw', count: structures.length, structures, warnings: r.warnings || [] }, 0, { count: structures.length });
  }
  const { records, reaction } = readRecords(file), warnings = [], flat = [];
  const structures = records.map((r, i) => {
    const head = { index: i + 1, ...(r.role ? { role: r.role } : {}), label: r.name || null };
    if (r.error || !r.mol) { warnings.push(`第 ${i + 1} 个结构没读出来：${r.error}`); return { ...head, smiles: null, error: r.error }; }
    if (r.notes?.length) warnings.push(`第 ${i + 1} 个结构：${r.notes.join('；')}`);
    const a = analyze(r.mol), q = a.charge;
    if (!/[@/\\]/.test(r.smiles) && stereocenters(r.mol).totalStereocenters) flat.push(i + 1);
    return {
      ...head, smiles: r.smiles, formula: a.formula + (q ? (q > 0 ? '+' : '-') + (Math.abs(q) > 1 ? Math.abs(q) : '') : ''), mw: a.molecularWeight, exact_mass: a.monoisotopicMass,
      ...(Object.keys(r.data || {}).length ? { data: r.data } : {}), ocg: accounts(r.mol),
    };
  });
  if (flat.length) warnings.push(`第 ${flat.slice(0, 30).join('、')}${flat.length > 30 ? ' 等' : ''} 个结构有立体中心或可顺反的双键：内置解析器只读连接方式，SMILES 里没有构型${isMol(file) ? '；要构型请加 --chemdraw' : ''}`);
  const balance = reaction ? checkReaction(reaction, { autoMap: false }) : null, bad = structures.filter(s => s.error).length;
  const result = {
    file: path.resolve(file), reader: 'ocg', count: structures.length, structures,
    ...(reaction ? { reaction, balance: { balanced: balance.balanced, issues: balance.issues } } : {}), warnings,
  };
  if (bad === structures.length && !reaction) throw new Error(`${file} 里一个结构也没读出来：${warnings.join('；')}`);
  return emit(result, 0, { count: structures.length, failed: bad });
}

function arrows(spec) {
  const problems = validateSpec({ title: 'arrows', ...spec });
  if (problems.length) throw new Error('规格格式有误：' + problems.slice(0, 5).join('；'));
  const last = spec.frames.length - 1;
  if (last < 1) throw new UsageError('至少要有两帧才能推弯箭头');
  const only = has('--frame') ? [ordinal('--frame', last, '（最后一帧后面没有下一帧）')] : spec.frames.slice(1).map((_, i) => i + 1);
  let note;
  // checkArrows: false 只是让 verify 跳过对照；这里要核的正是箭头，所以一律打开
  const steps = suggestSteps(spec.frames.map(f => ({ ...f, checkArrows: true })), { steps: only }).map(({ note: n, ...r }) => { note = n; return r; });
  const ok = steps.every(s => s.ok && s.verify?.ok !== false);
  return emit({ ok, steps, note }, ok ? 0 : 2, { ok, steps: steps.map(s => ({ frame: s.frame, reason: s.reason, arrows: s.arrows.length })) });
}

function draft(arg) {
  let chain = arg, id, source;
  const o = opts['-o'];
  notSMILES(arg);
  if (isRxn(arg) || isMol(arg)) {
    const input = reactionInput(arg), [left, agents, right] = input.reaction.split('>');
    source = input.source;
    chain = [left, right].map(side => [side, agents].filter(Boolean).join('.')).join('>>'); // 试剂不变，两帧都要有
  }
  if (o) {
    if (fs.existsSync(o) && !has('--force')) throw new UsageError(`${o} 已经存在；换个文件名，或加 --force 覆盖`);
    id = path.basename(o).replace(/\.json$/i, '') || undefined;
  }
  const d = draftMechanism(chain, { ...(opts['--title'] ? { title: opts['--title'] } : {}), ...(id ? { id } : {}) });
  const unresolved = d.steps.filter(s => !['unique', 'ambiguous', 'no_change'].includes(s.status)).map(s => s.frame);
  const ok = d.verify.ok && !unresolved.length, { spec, ...more } = d, rest = { ...more, ...(source ? { source } : {}) };
  out(o ? { ...writeOut(o, JSON.stringify(spec, null, 2) + '\n'), ok, unresolved, ...rest } : { ok, spec, unresolved, ...rest });
  return ok ? 0 : 2;
}

async function cdxml(src) {
  // .json / .txt 一律当文件；其余先当 SMILES 读，读不通而又真有这个文件时才当规格，这样当前目录里碰巧有个叫 C 的文件也不会误会
  let isSpec = /\.(jsonl?|txt)$/i.test(src), molecule = null;
  if (!isSpec) {
    try { molecule = structure(src); toMol(molecule.input); }
    catch (e) {
      if (isMol(src) || isRxn(src) || e instanceof UsageError) throw e;
      if (!fs.existsSync(src)) { if (/[\\/.]\w+$/.test(src)) e.message += `（也没有叫 ${src} 的文件）`; throw e; }
      isSpec = true;
    }
  }
  const frames = has('--frame') ? opts['--frame'].split(',').map(x => {
    if (!/^[1-9]\d*$/.test(x.trim())) throw new UsageError('--frame 写成 1 或 1,3,5 这样的帧号');
    return Number(x);
  }) : undefined;
  const options = { frames, lonePairs: has('--no-lp') ? false : undefined };
  let text, spec = null, res = {};
  if (isSpec) {
    if (has('--record')) throw new UsageError('--record 只用于 .sdf 文件');
    spec = readSpec(src);
    const report = verifyMechanism(spec, { includeScene: true });
    if (!report.ok) { out(failed(report)); return 2; }
    const r = mechanismToCDXML(spec, { ...options, report });
    text = r.cdxml; res = { ok: true, frames: r.frames, summary: report.summary, ...stereoNote(r.frames.flatMap(k => spec.frames[k - 1].species.map(x => (typeof x === 'string' ? x : x.smiles ?? x.mol)))) };
  } else {
    if (frames) throw new UsageError('--frame 只用于机理规格');
    text = moleculeToCDXML(molecule.input, options);
    res = { ...(molecule.source ? { source: molecule.source } : {}), ...stereoNote([molecule.input]) };
  }
  const o = opts['-o'] || (spec ? defaultPath(spec, '.cdxml') : null);
  if (!has('--check')) return outputDrawing(text, res, o);
  const bridge = await import('./chemdraw.mjs');
  const expected = spec ? bridge.expectedSpecies(spec, res.frames) : [{ frame: 1, id: 'm', smiles: molecule.source ? writeSmiles(molecule.input) : molecule.input }];
  if (o) {
    Object.assign(res, writeOut(o, text));
    res.check = bridge.checkCDXML(path.resolve(o), expected);
  } else {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-cdxml-'));
    try {
      const target = path.join(dir, 'check.cdxml');
      fs.writeFileSync(target, text);
      res.check = bridge.checkCDXML(target, expected);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    res.cdxml = text;
  }
  out(res);
  return res.check.ok ? 0 : 2;
}

async function main() {
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    const topic = cmd === 'help' && argv[1] === 'describe' ? 'groups' : cmd === 'help' ? argv[1] : null;
    if (topic && !Object.hasOwn(COMMANDS, topic)) throw new UsageError(`没有 ${topic} 这个命令；全部命令：ochem --help`);
    if (topic !== 'batch') { out(topic ? commandHelp(topic) : HELP); return 0; }
    return (await import('./batch.mjs')).runBatch(['--help']);
  }
  if (cmd === '--version') { out(VERSION); return 0; }
  if (!Object.hasOwn(COMMANDS, cmd)) {
    process.stderr.write(`未知命令：${cmd}\n\n`);
    out(HELP);
    return 1;
  }
  const rest = argv.slice(1);
  if (cmd === 'chemdraw') {
    // 原样转给 cdx.py，输出与退出码也原样返回
    const { cdxScript, INSTALL_HINT } = await import('./chemdraw.mjs');
    const script = cdxScript();
    if (!script) throw new Error('找不到 ChemDraw Skill 的 cdx.py。' + INSTALL_HINT);
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync(process.env.OCG_CHEMDRAW_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), [script, ...rest], { stdio: 'inherit' });
    if (r.error) throw new Error(`无法运行 cdx.py（${r.error.message}）。${INSTALL_HINT}`);
    return r.status ?? 1;
  }
  const wantsHelp = rest.includes('-h') || rest.includes('--help');
  if (cmd === 'batch') return (await import('./batch.mjs')).runBatch(wantsHelp ? ['--help'] : rest);
  if (wantsHelp) { out(commandHelp(cmd)); return 0; }
  if (cmd === 'research') {
    const result = (await import('./workflow.mjs')).runWorkflow(cmd, rest);
    out(result);
    return result.ok === false ? 2 : 0;
  }
  [args, opts] = parseArguments(rest);
  if (has('--nvkchem') && has('--force')) throw new UsageError('--nvkchem 不能与 --force 同时使用');
  const [arg] = args;
  if (cmd === 'analyze' || cmd === 'groups') {
    const { input, source } = structure(arg), r = (cmd === 'analyze' ? analyze : descriptors)(input);
    return emit({ ...r, ...(source ? { source } : {}) }, 0, cmd === 'analyze' ? { ok: r.ok, display: r.display } : {});
  }
  if (cmd === 'compare') {
    const [a, b] = args.map(structure), source = [a, b].map(x => x.source || null);
    return emit({ ...compareMolecules(a.input, b.input), ...(source.some(Boolean) ? { source } : {}) });
  }
  if (cmd === 'render') {
    const { input, source } = structure(arg);
    const mol = toMol(input);
    let highlight;
    try { highlight = has('--hl') ? parseHighlight(opts['--hl'], mol) : undefined; } catch (e) { throw new UsageError('--hl：' + e.message); }
    const render = has('--nvkchem') ? (await import('./nvkchem.mjs')).renderNVKMolecule : renderMolecule;
    return outputSVG(render(input, { highlight, showMaps: has('--maps'), lonePairs: has('--no-lp') ? false : undefined }), { ...(source ? { source } : {}), ...stereoNote([mol]) });
  }
  if (cmd === 'check') {
    const { reaction, source } = reactionInput(arg);
    for (const key of ['--probe', '--probe-index']) if (has(key) && !/^\d+$/.test(opts[key])) {
      throw new UsageError(key + ' 需要整数');
    }
    const r = checkReaction(reaction, {
      autoMap: !has('--no-map'), explainMapping: has('--explain'),
      probeMap: has('--probe') ? Number(opts['--probe']) : undefined,
      probeIndex: has('--probe-index') ? Number(opts['--probe-index']) : undefined,
    });
    const suggestion = r.balanced ? undefined : balanceSuggestion(reaction);
    return emit({ ...r, ...(suggestion ? { suggestion } : {}), ...(source ? { source } : {}) }, r.balanced ? 0 : 2, { balanced: r.balanced });
  }
  if (cmd === 'balance') {
    if (has('--acid') && has('--base')) throw new UsageError('--acid 与 --base 只能写一个');
    if ((has('--acid') || has('--base')) && has('--no-extra')) throw new UsageError('--acid / --base 就是要补 H₂O 与 H⁺ / HO⁻，不能与 --no-extra 同用');
    const { reaction, source } = reactionInput(arg);
    const r = balanceReaction(reaction, { medium: has('--acid') ? 'acid' : has('--base') ? 'base' : null, extra: !has('--no-extra') });
    const code = ['impossible', 'not_unique'].includes(r.status) ? 2 : 0;
    return emit({ ...r, ...(source ? { source } : {}) }, code, { status: r.status, equation: r.solutions[0]?.equation ?? null });
  }
  if (cmd === 'classify') {
    const { reaction, source } = reactionInput(arg), { runWorkflow } = await import('./workflow.mjs');
    const r = runWorkflow(cmd, [reaction, ...(has('--model') ? ['--model', opts['--model']] : [])]);
    return emit({ ...r, ...(source ? { source } : {}) }, r.reason === 'unbalanced' ? 2 : 0, { label: r.label, reason: r.reason });
  }
  if (cmd === 'stereo') {
    if (isRxn(arg) || isMol(arg)) throw new UsageError('stereo 需要写反应 SMILES：内置解析器不读文件里的楔形键，构型会丢');
    notSMILES(arg);
    const { checkStereochemistry, EXPECTATIONS } = await import('./stereo.mjs');
    const expect = opts['--expect'] || 'any';
    if (!EXPECTATIONS.includes(expect)) throw new UsageError('--expect 只能是 ' + EXPECTATIONS.join(' / '));
    // 守恒先于构型：映射号对不上时构型也无从比起，先把 check 的结论一起给出来
    const balance = checkReaction(arg, { autoMap: false });
    const r = checkStereochemistry(arg, expect);
    return emit({ ...r, balance: { balanced: balance.balanced, issues: balance.issues } }, r.ok && balance.balanced ? 0 : 2, { ok: r.ok, undetermined: r.undetermined });
  }
  if (cmd === 'verify') {
    const r = verifyMechanism(readSpec(arg));
    const slim = { ok: r.ok, summary: r.summary, coverage: r.coverage, checks: r.checks, frames: r.frames.map(f => ({ title: f.title, species: f.species.map(s => ({ id: s.id, display: s.display })), error: f.error })) };
    return emit(slim, r.ok ? 0 : 2, { ok: r.ok, summary: r.summary });
  }
  if (cmd === 'arrows') return arrows(readSpec(arg));
  if (cmd === 'draft') return draft(arg);
  if (cmd === 'cdxml') return cdxml(arg);
  if (cmd === 'read') return readFile(arg);
  // page、frame
  const nvk = has('--nvkchem'), backend = nvk ? await import('./nvkchem.mjs') : null;
  if (cmd === 'frame' && !has('--frame')) throw new UsageError('frame 需要 --frame N');
  const spec = readSpec(arg), report = verifyMechanism(spec, { includeScene: nvk || cmd === 'page' });
  if (!report.ok && !has('--force')) { out(failed(report)); return 2; }
  if (cmd === 'frame') {
    const i = ordinal('--frame', report.frames.length) - 1;
    return outputSVG(nvk ? backend.renderNVKFrames(spec, report, [i])[0] : report.frames[i].svg);
  }
  const nvkchem = backend?.renderNVKFrames(spec, report);
  const nvkchemWarnings = nvk ? report.frames.map(f => f.nvkchemWarning || '') : undefined;
  // 核验通过的页面内嵌一份 CDXML，读者可直接下载到 ChemDraw 里改
  const inside = report.ok ? mechanismToCDXML(spec, { report }).cdxml : undefined;
  const html = buildPage(spec, { report, nvkchem, nvkchemWarnings, cdxml: inside, homeUrl: opts['--home'] || undefined });
  const ext = externalResources(html);
  if (ext.length) throw new Error('页面引用了在线资源：' + ext.join(', '));
  out({ ...writeOut(opts['-o'] || defaultPath(spec, '.html'), html), ok: report.ok, summary: report.summary });
  return 0;
}

try {
  process.exitCode = await main();
} catch (e) {
  process.stderr.write((e.name === 'ChemError' ? '化学错误：' : e.name === 'UsageError' ? '用法错误：' : '错误：') + e.message + '\n');
  process.exitCode = 1;
}
