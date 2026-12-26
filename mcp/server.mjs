#!/usr/bin/env node
// Organic Chemistry Graph MCP 服务器。零依赖，Node ≥ 18（也可用 Deno / Bun 运行）。
//
//   stdio（默认）：            node server.mjs [--stdio]
//   Streamable HTTP + SSE：    node server.mjs --http [--port 8848] [--host 127.0.0.1]
//       POST /mcp              Streamable HTTP（无状态，返回 application/json）
//       GET  /sse + POST /messages   旧版 HTTP+SSE（Dify、部分国内平台）
//       GET  /                 健康检查
//
// 环境变量：
//   OCG_NVKCHEM_PYTHON  可选 NVKChem 1.0.6 导出器的 Python 解释器路径，仅 stdio
//   OCG_CHEMDRAW_CDX     ChemDraw Skill 的 cdx.py 路径（默认用仓库 chemdraw/ 或 ~/.claude/skills/chemdraw）；
//                        export_cdxml 的 check 与 read_structure_file 用它，仅 stdio
//   OCG_CHEMDRAW_PYTHON  运行 cdx.py 的 Python（默认 python3 / Windows 上 python）
//   OCG_OUTPUT_DIR       写 HTML / SVG 的目录（默认 ~/OrganicChemistryGraph）。output_path / save_path 必须落在这个目录里
//   OCG_ALLOW_ANY_PATH   =1 时允许 output_path / save_path 指向 OCG_OUTPUT_DIR 以外（只建议本机 stdio 使用）
//   OCG_TOKEN            设了以后 /mcp、/sse、/messages 都必须带 Authorization: Bearer <OCG_TOKEN>（或 ?token=）；公网暴露时务必设置
//   OCG_HTTP_WRITE       =1 时 HTTP 模式也允许写文件（默认 HTTP 模式只把 HTML 放在返回结果里）
//   OCG_ALLOWED_ORIGINS  逗号分隔的浏览器来源（如 https://app.example.com），允许这些网页跨域调用；
//                        默认只放行本机来源（localhost / 127.0.0.1 / [::1]，任意端口）；* 表示任意来源
//   OCG_ALLOWED_HOSTS    逗号分隔的 Host（如 mcp.example.com、*.trycloudflare.com、host:8443），没设 OCG_TOKEN 又经隧道 / 反向代理访问时用；
//                        没设令牌时，监听本机地址默认只接受 Host 为 127.0.0.1 / localhost / [::1] 加本端口（防 DNS 重绑定）；* 表示不检查。
//                        设了 OCG_TOKEN 就不检查 Host：重绑定的网页拿不到令牌，隧道 / 反向代理的外部域名直接可用
//   OCG_TOOL_TIMEOUT_MS  单次重计算工具（analyze_molecule、render_structure、check_reaction、verify_mechanism、build_mechanism_page、
//                        analyze_functional_groups、compare_molecules、export_cdxml、read_structure_file、balance_reaction、suggest_arrows、draft_mechanism 等）的时限，默认 15000。
//                        这些工具在 worker 线程里跑，超时就终止该线程、换一个新的，返回 isError
//   OCG_OFFLINE          =1 时禁用外部开源化学 API 查询（OPSIN / PubChem）
//   OCG_NET_TIMEOUT_MS   外部化学 API 单次请求时限，毫秒，默认 10000
//   OCG_PUBCHEM_BASE     自定义 PubChem REST 基础地址（默认 https://pubchem.ncbi.nlm.nih.gov/rest）
//   OCG_OPSIN_BASE       自定义 EMBL-EBI OPSIN 基础地址（默认 https://www.ebi.ac.uk/opsin/ws）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  analyze, renderMolecule, standaloneSVG, checkReaction, verifyMechanism, buildPage, externalResources, toMol, components,
  descriptors, compareMolecules, mechanismToCDXML, moleculeToCDXML, parseHighlight, VERSION,
  balanceReaction, suggestSteps, draftMechanism, validateSpec, readStructure,
} from './lib/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const NAME = 'organic-chemistry-graph';
const SUPPORTED = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
// 本文件同时是 worker 线程的入口：主线程 new Worker(本文件) 时带上 workerData.ocg，worker 里只跑重计算工具
const IS_WORKER = !isMainThread && workerData != null && typeof workerData === 'object' && workerData.ocg === 'tool-worker';
// 启动选项只认这几个：拼错的（如 --htpp）要报错，不能悄悄当成 stdio 启动
const USAGE = '用法：node server.mjs [--stdio] | --http [--port 8848] [--host 127.0.0.1] | --version | --help';
const OPTIONS = { '--stdio': false, '--http': false, '--sse': false, '--port': true, '--host': true, '--version': false, '--help': false }; // true：后面要跟一个值
function parseOptions(argv) {
  const opts = {}, bad = msg => ({ error: `${msg}。${USAGE}` });
  for (let i = 0; i < argv.length; i++) {
    const [, k, inline] = /^(--[^=]*)=([^]*)$/.exec(argv[i]) || [, argv[i]];
    if (!Object.hasOwn(OPTIONS, k)) return bad(`不认识的启动选项 ${argv[i]}`);
    if (!OPTIONS[k]) { if (inline != null) return bad(`${k} 后面不用跟值`); opts[k] = true; continue; }
    const v = inline ?? (argv[i + 1] != null && !argv[i + 1].startsWith('--') ? argv[++i] : '');
    if (!v) return bad(`${k} 后面缺少值`);
    opts[k] = v;
  }
  if (opts['--stdio'] && (opts['--http'] || opts['--sse'])) return bad('--stdio 与 --http 只能选一个');
  return opts;
}
const args = IS_WORKER ? {} : parseOptions(process.argv.slice(2));
// worker 的 process.argv 里没有 --http，模式由主线程经 workerData 传过来
const HTTP_MODE = IS_WORKER ? workerData.http === true : !!(args['--http'] || args['--sse']);
const log = (...a) => process.stderr.write('[ocg-mcp] ' + a.join(' ') + '\n');

const readText = rel => { try { return fs.readFileSync(path.join(here, rel), 'utf8'); } catch { return ''; } };
// 专题目录与说明只有主线程用得到（worker 只跑计算工具），worker 里不读
const CATALOG = IS_WORKER ? { topics: [] } : (() => { try { return JSON.parse(readText('catalog.json')); } catch { return { topics: [] }; } })();
const GUIDE = IS_WORKER ? { spec: '', conventions: '' } : { spec: readText('docs/spec-format.md') + '\n\n## 完整示例（Fischer 酯化，核验 42/42）\n\n```json\n' + readText('docs/example-spec.json') + '```\n', conventions: readText('docs/conventions.md') };
const outputDir = () => path.resolve(process.env.OCG_OUTPUT_DIR || path.join(os.homedir(), 'OrganicChemistryGraph'));
const WRITABLE = !HTTP_MODE || process.env.OCG_HTTP_WRITE === '1';
const ANY_PATH = process.env.OCG_ALLOW_ANY_PATH === '1';

// ───────── 输入上限 ─────────
// 二维布局对每个连通分量开 n×n 矩阵、按 n² 迭代：不设上限时，一条 1 KB 的 SMILES 曾能卡住事件循环约 20 s，12 KB 能撑爆内存。
// 这里按“单个分子原子数”和“整份规格的布局开销 Σn²”双重限制，与布局算法的实现无关。按最慢的旧版布局（600 轮 n² 迭代，
// 每单位 n² 约 13–28 µs）校准：单个 150 原子的分子不到 0.4 s，一份顶到上限的规格不到 1.4 s。布局算法变慢时要重新校准。
const LIMITS = {
  smiles: 500,          // 单个 SMILES 的字符数
  checkReaction: 65536,  // 允许 2048 个显式原子两侧的带编号 SMILES 回读
  reaction: 2000,       // 反应 SMILES 的字符数
  chain: 20000,         // draft_mechanism 的一串反应 SMILES 的字符数
  draftFrames: 40,      // draft_mechanism 的帧数（core/suggest.js 的上限）
  structureText: 2e6,   // read_structure_file 的 MOL / SDF / RXN 文本字符数
  structures: 200,      // 一次最多读出的结构数
  atoms: 150,           // 单个分子（含显式写出的 H）的原子数
  specChars: 1000000,   // 机理规格 JSON 的字符数
  frames: 60,           // 帧数
  perFrame: 30,         // 每帧 species / hidden / enter / exit 各自的个数
  arrows: 60,           // 每帧弯箭头数
  specAtoms: 4000,      // 整份规格所有分子的原子总数
  layout: 50000,        // 整份规格的布局开销：Σ（每帧每个物种每个连通分量的原子数²）；Fischer 示例约 400
  batch: 50,            // JSON-RPC 批量请求的条数
  body: 4e6,            // HTTP 请求体字节数
  queue: 64,            // 等 worker 线程空出来的重计算调用数；再多就直接回“服务器正忙”
};
// 上面的上限挡住了“输入大”，挡不住“输入小但算法慢”（如很多稠合芳环的凯库勒化、成环很密的图的排版）。
// 所以重计算工具另在 worker 线程里跑、限时，主线程（健康检查、tools/list、SSE 心跳、别的请求）始终不被卡住
const HEAVY = new Set([
  'analyze_molecule', 'render_structure', 'check_reaction', 'verify_mechanism', 'build_mechanism_page',
  'analyze_functional_groups', 'compare_molecules', 'export_cdxml', 'read_structure_file',
  'check_stereochemistry', 'classify_reaction', 'research_reaction',
  'balance_reaction', 'suggest_arrows', 'draft_mechanism',
]);
// 联网查询工具：stdio 不再逐条排队之后，同时最多放行 NET_PARALLEL 个，免得一次发来几十条就把 PubChem 的限速（每秒 5 次）打爆
const NET_TOOLS = new Set(['name_to_smiles', 'lookup_compound', 'get_compound_safety', 'search_similar_compounds']);
const NET_PARALLEL = 3;
const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_NET_TIMEOUT_MS = 10000;
const NET_RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

// ───────── 工具定义：JSON Schema 只用 type / properties / required / items / enum / description，兼容各家平台的严格解析 ─────────
const specProps = {
  spec: { type: 'object', description: `机理规格对象（格式见 get_style_guide）。与 spec_json / spec_path 三选一。上限：${LIMITS.frames} 帧、每帧 ${LIMITS.perFrame} 个物种、单个分子 ${LIMITS.atoms} 个原子。` },
  spec_json: { type: 'string', description: '机理规格的 JSON 字符串（不支持嵌套对象参数的平台用这个）。' },
  spec_path: { type: 'string', description: '本机上的规格 JSON 文件路径（仅本地 stdio 模式）。' },
};
const overwriteProp = { type: 'boolean', description: '目标文件已存在时覆盖它。默认 false：文件已存在就报错，原文件不动。' };
const rendererProp = {
  type: 'string', enum: HTTP_MODE ? ['ocg'] : ['ocg', 'nvkchem'],
  description: HTTP_MODE ? 'HTTP / SSE 仅支持默认的 ocg。' :
    '默认 ocg。选 nvkchem 可导出 NVKChem SVG 或双视图机理页（需本机 Python 和 nvkchem==1.0.6，不支持 force）。',
};
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// 会写文件的工具：传 overwrite: true 会替换已有文件，所以 destructiveHint 为 true；HTTP 只读模式下根本不写文件，按只读标注
const WRITES = WRITABLE ? { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } : RO;
const TOOLS = [
  {
    name: 'analyze_molecule',
    title: '分析分子',
    description: `解析 SMILES，返回分子式、电荷、分子量、单同位素质量、不饱和度、电子总数，以及逐原子电子账（孤对、单电子、价层电子数）和价键错误。用它在写结构之前先核对。不饱和度 unsaturation 只由分子式和电荷决定，与共振式、形式电荷画在哪个原子上无关：离子按八隅体记账（碳正离子的空 p 轨道算 1），加 / 去质子不改变它，自由基是半整数；图上直接数的“环 + π 键”另见 ringsPlusPi（随共振式变）。SMILES 最长 ${LIMITS.smiles} 个字符。`,
    inputSchema: { type: 'object', properties: { smiles: { type: 'string', description: 'SMILES，如 CC(=O)O；可带原子映射号 [CH3:1]、电荷 [O-]、多组分用点号分隔。' } }, required: ['smiles'] },
    annotations: { title: '分析分子', ...RO },
  },
  {
    name: 'render_structure',
    title: '画结构式',
    description: `把 SMILES 画成骨架式 SVG（本库画风：圈出的 ⊕/⊖、孤对电子成对小点、单电子一个点、按映射号加彩色追踪圈）。返回 SVG 文本；本地模式下可另存为 OCG_OUTPUT_DIR 里的文件（已存在时默认报错，覆盖需传 overwrite: true）。SMILES 最长 ${LIMITS.smiles} 个字符、最多 ${LIMITS.atoms} 个原子。`,
    inputSchema: {
      type: 'object',
      properties: {
        smiles: { type: 'string', description: 'SMILES' },
        renderer: rendererProp,
        highlight: { type: 'string', description: '追踪圈，格式 "映射号:颜色,..."，颜色 purple / teal / amber / blue，如 "1:purple,4:teal"。写错格式或颜色会报错；SMILES 里没有的映射号画不出来，写在结果的 warnings 里。' },
        show_maps: { type: 'boolean', description: '是否在原子旁标映射号。' },
        lone_pairs: { type: 'boolean', description: '是否画杂原子的孤对电子（默认 true）。' },
        save_path: { type: 'string', description: '可选：保存 .svg 的路径。相对路径以 OCG_OUTPUT_DIR 为基准，结果必须落在 OCG_OUTPUT_DIR 之内；指向目录（如 "." 或以 / 结尾）时存成该目录下的 structure.svg；仅本地模式。' },
        overwrite: overwriteProp,
      },
      required: ['smiles'],
    },
    annotations: { title: '画结构式', ...WRITES },
  },
  {
    name: 'check_reaction',
    title: '反应守恒检查',
    description: `检查反应 SMILES（"反应物>>产物" 或 "反应物>试剂>产物"）两侧的元素、同位素、电荷、电子总数与原子映射号。center 列出净成键、断键、键级与原子状态变化。complete 仅表示映射完整且守恒。center.mapping.source 为 inferred 时是近似推断，请复核原子去向，不能据此推定机理或构型。最长 ${LIMITS.checkReaction} 个字符。`,
    inputSchema: {
      type: 'object',
      properties: {
        reaction: { type: 'string', description: '如 CBr.[OH-]>>CO.[Br-]' },
        auto_map: { type: 'boolean', description: '默认 true。只对守恒且两侧均无编号的反应尝试离线映射，每侧最多 2048 个显式原子。超出规模或搜索预算时请查看 center.mapping.reason。false 时仅使用输入中的编号。始终保留已有的完整或部分编号。' },
        explain_mapping: { type: 'boolean', description: '默认 false。自动映射成功时附上 center.mapping.analysis，比较已返回的候选代价、共同变化、可变位点与原子去向。代价不代表能量或概率。' },
        probe_map: { type: 'integer', description: '模拟指定自动编号（1 到 2048）的同位素去向，自动附上解释。按所选方案给两端加标后清除编号重新计算。模拟不能验证该假设。' },
        probe_index: { type: 'integer', description: '与 probe_map 配合使用。0 为首选，1 到 3 为已显示的备选下标。默认 0。' },
      },
      required: ['reaction'],
    },
    annotations: { title: '反应守恒检查', ...RO },
  },
  {
    name: 'classify_reaction', title: '离线反应分类',
    description: '用本地教学模型对已知反应物及产物做反应分类，返回最相似样例和拒判原因。分数不是概率，不用于推断机理、产率或可行性。',
    inputSchema: { type: 'object', properties: { reaction: { type: 'string', description: '反应 SMILES' } }, required: ['reaction'] },
    annotations: { title: '离线反应分类', ...RO },
  },
  {
    name: 'balance_reaction',
    title: '反应配平',
    description: `给反应 SMILES 配平：求整数系数；缺小分子时从固定的常见小分子 / 离子清单里补（补上去的物种标 added: true，是建议，不是事实）；medium 为 acid / base 时用 H2O、H+（或 HO−）和 e− 配氧化还原半反应。status：already_balanced 本来就平、balanced 只调系数、completed 补了物种、not_unique 可拆成几个独立反应所以系数不唯一、impossible 配不平。只保证元素、同位素、电荷守恒，不说明反应真的会这样发生；有多个候选时逐个给出，由你按化学判断。映射号和立体标记不参与配平。最长 ${LIMITS.reaction} 个字符。`,
    inputSchema: {
      type: 'object',
      properties: {
        reaction: { type: 'string', description: '反应 SMILES，如 CC(=O)O.OCC>>CC(=O)OCC（少了水也行）' },
        medium: { type: 'string', enum: ['acid', 'base'], description: '酸性或碱性介质：允许用 H2O、H+ / HO− 和电子 e− 配平氧化还原半反应。不写就按普通反应配平。' },
        extra: { type: 'boolean', description: '是否允许补充反应式里没写的小分子（默认 true）。false 时只调系数。' },
      },
      required: ['reaction'],
    },
    annotations: { title: '反应配平', ...RO },
  },
  ...(HTTP_MODE ? [] : [{
    name: 'research_reaction', title: '反应研究工作流',
    description: '本机 RDKit 复核反应结构与守恒，计算性质、键变化和立体化学，并离线分类。map 仅对完全未编号的反应调用 Chython ONNX 模型，结果须人工复核。nmr 用 ReShiki 估计含碳产物的氢谱和碳谱。仅 stdio，不读写用户文件。',
    inputSchema: { type: 'object', properties: {
      reaction: { type: 'string', description: '反应 SMILES' },
      map: { type: 'boolean', description: '使用本地原子映射模型，默认关闭' },
      nmr: { type: 'boolean', description: '预测产物的 NMR 位移，默认关闭' },
      expect: { type: 'string', enum: ['inversion', 'retention', 'racemize', 'any'] },
    }, required: ['reaction'] },
    annotations: { title: '反应研究工作流', ...RO },
  }]),
  {
    name: 'check_stereochemistry',
    title: '立体化学检查',
    description: `按原子映射号比对反应两侧的构型，补上 check_reaction 和 verify_mechanism 看不见的那一层——它们只读分子图的连接方式，不读 SMILES 里的 @ / @@ 与 / \\，所以构型翻转和构型保持在它们眼里一模一样。要判构型就用这个工具。给出三类结论：参与成键或断键的立体中心有没有按 expect 翻转 / 保持；没参与反应的中心有没有悄悄变（这类一律报 error，与 expect 无关）；两侧都标了的顺反双键 E/Z 有没有动。立体中心必须带映射号才比得了。判定不是简单比两边的 R/S：取代基换掉以后优先级顺序可能跟着变，几何没动标签却变了（反之亦然），所以只有一个取代基变动时会先把它在两边都换成同一个哑原子再比 CIP（结果里 method 为 dummy-aligned），变动不止一处时退回直接比标签并在 issues 里注明。需要本机 Python ≥ 3.10 装有 rdkit；没装时返回安装提示。反应 SMILES 最长 ${LIMITS.reaction} 个字符。`,
    inputSchema: {
      type: 'object',
      properties: {
        reaction: { type: 'string', description: '带映射号的反应 SMILES，如 [CH3:1][C@H:2](Br)[CH2:3][CH3:4].[OH-:5]>>[CH3:1][C@@H:2]([OH:5])[CH2:3][CH3:4].[Br-]' },
        expect: { type: 'string', enum: ['inversion', 'retention', 'racemize', 'any'], description: '对参与反应的立体中心的预期：inversion 构型翻转（SN2 背面进攻）、retention 构型保持（如邻基参与、两次翻转）、racemize 消旋（SN1，本工具只报事实不判对错）、any 只报事实不判对错。默认 any。' },
      },
      required: ['reaction'],
    },
    annotations: { title: '立体化学检查', ...RO },
  },
  {
    name: 'verify_mechanism',
    title: '核验机理',
    description: '逐帧核验一份机理规格：每个物种的价键与电子账；弯箭头写法有无歧义、出发点拿不拿得出电子（成对箭头每根 2 个）；相邻帧元素/电荷/电子守恒；并按弯箭头推出下一帧每个映射原子的键级与非键电子变化，与实际画出的结构逐个原子对照（异裂箭头把电子给错了一端、没画箭头就挪了 H 都会报出来）。弯箭头：from 是电子对现在的位置（原子 = 孤对 / 负电荷，键 [A, B] = 成键电子），to 是去处（原子 = 成为该原子的孤对，键位置 [P, X] = 成为 P–X 键）；键 [A, B] 的电子去与别的原子 X 成键必须写 to: [B, X]（先写源键中与 X 成新键的那一端），写成 to: X 会报错。单电子（鱼钩）箭头写 kind: "single"，每根只移动 1 个电子，同样逐个电子推算：均裂或成一根键都要画两根。核验只看 from / to 的写法，flipX / rotate / at 等只改画面。返回逐项结果；有 error 时先改规格再生成页面。',
    inputSchema: { type: 'object', properties: specProps },
    annotations: { title: '核验机理', ...RO },
  },
  {
    name: 'suggest_arrows',
    title: '建议弯箭头',
    description: '给机理规格里相邻两帧推出弯箭头：比较每个带映射号的原子的键级与非键电子，列出能解释全部变化的箭头写法，可直接放进该帧的 arrows；第一种写法会再跑一遍核验（verified）。几种写法都对得上时 reason 为 ambiguous，其余写法在 alternatives 里。小写芳香环的单双键位置不定，需要固定时结果带 rewrite：先把列出的物种换成给出的凯库勒式再放箭头。推不出时说明原因：unmapped 有原子缺映射号（转移的 H 也要编号）、no_single_step 电子一步挪不到位（中间多半缺一帧）、not_conserved 电子不守恒。建议只与画出的两帧自洽，不是反应真的这样走的证据。只有映射反应 SMILES、还没有规格时用 draft_mechanism。',
    inputSchema: {
      type: 'object',
      properties: {
        ...specProps,
        frame: { type: 'integer', description: '只看第几帧到下一帧（从 1 开始）；不写就逐帧都给。' },
      },
    },
    annotations: { title: '建议弯箭头', ...RO },
  },
  {
    name: 'draft_mechanism',
    title: '起草机理规格',
    description: `把一串带映射号的反应 SMILES（帧1>>帧2>>帧3，每帧写全体系里的物种）变成机理规格草稿：自动命名物种、推出每一步的弯箭头并核验。草稿的说明是空的、分层是 schematic，标题与讲解要你来写；unresolved 列出没推出箭头的帧。不会替你想出中间体：总反应要先拆成一步一帧。改好后用 verify_mechanism 核验、build_mechanism_page 出页面。最长 ${LIMITS.chain} 个字符、${LIMITS.draftFrames} 帧。`,
    inputSchema: {
      type: 'object',
      properties: {
        reaction: { type: 'string', description: '用 >> 连接的各帧，参与变化的原子（含转移的 H）都要带映射号，如 [OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]' },
        title: { type: 'string', description: '可选：规格标题' },
      },
      required: ['reaction'],
    },
    annotations: { title: '起草机理规格', ...RO },
  },
  {
    name: 'build_mechanism_page',
    title: '生成机理页',
    description: '核验通过后，把机理规格生成单文件、离线可开的交互 HTML（逐帧翻页、弯箭头、追踪圈、核验汇总、术语表、参考文献）。本地模式写入 OCG_OUTPUT_DIR 并返回路径（同名文件已存在时默认报错，确认覆盖请传 overwrite: true）；远程模式在结果里返回 HTML。',
    inputSchema: {
      type: 'object',
      properties: {
        ...specProps,
        renderer: rendererProp,
        output_path: { type: 'string', description: '可选：输出 .html 路径（远程只读模式不写文件，会忽略它并在 warnings 里说明）。相对路径以 OCG_OUTPUT_DIR 为基准，结果必须落在 OCG_OUTPUT_DIR 之内；指向目录（如 "." 或以 / 结尾）时写成该目录下的 <spec.id>.html。默认 <spec.id>.html。' },
        overwrite: overwriteProp,
        return_html: { type: 'boolean', description: '是否在结果里附上完整 HTML（远程模式默认 true；没有写成文件时总会附上）。' },
        force: { type: 'boolean', description: '核验有错误时仍然生成（页面会标“核验未通过”）。' },
      },
    },
    annotations: { title: '生成机理页', ...WRITES },
  },
  {
    name: 'export_cdxml',
    title: '导出 ChemDraw 文件',
    description: '把核验通过的机理（全部或指定帧）或单个 SMILES 导出为 ChemDraw CDXML：结构、弯箭头（含单电子鱼钩箭头）、孤对电子、⊕/⊖ 与追踪圈都保留原位，显式写出的 H 保留为独立原子，可在 ChemDraw / ChemDraw JS / MarvinSketch 里继续编辑，或交给 ChemDraw Skill 套用期刊样式。'
      + (HTTP_MODE ? '远程模式在结果里返回 CDXML 文本。' : '本地模式写入 OCG_OUTPUT_DIR 并返回路径（同名文件已存在时默认报错）；check: true 时再用 ChemDraw Skill 的 cdxml_toolkit 把每个结构读回，按 InChIKey 与规格逐一比对。'),
    inputSchema: {
      type: 'object',
      properties: {
        ...specProps,
        smiles: { type: 'string', description: '导出单个分子时用：SMILES。与 spec / spec_json / spec_path 二选一。' },
        frames: { type: 'array', items: { type: 'integer' }, description: '只导出这些帧（从 1 开始）；默认全部帧，自上而下排成一页。' },
        lone_pairs: { type: 'boolean', description: '是否画孤对电子（默认 true）。' },
        ...(HTTP_MODE ? {} : { check: { type: 'boolean', description: '导出后用 ChemDraw Skill 读回核对每个结构（需要本机已装其运行环境：npm run chemdraw:install）。' } }),
        output_path: { type: 'string', description: '可选：输出 .cdxml 路径。相对路径以 OCG_OUTPUT_DIR 为基准；默认机理写成 <spec.id>.cdxml，SMILES 不给路径时只返回文本；仅本地模式写文件。' },
        overwrite: overwriteProp,
        return_cdxml: { type: 'boolean', description: '是否在结果里附上 CDXML 文本（远程模式与未写文件时默认 true；既没写成文件也没有 check 时总会附上）。' },
      },
    },
    annotations: { title: '导出 ChemDraw 文件', ...WRITES },
  },
  {
    name: 'read_structure_file',
    title: '读取 ChemDraw / 结构文件',
    description: '读出文件里的每个结构：SMILES、分子式、分子量，并用本库的电子账逐个核对（价键错误、电荷、不饱和度）。得到的 SMILES 可直接写进机理规格。MOL / SDF / RXN 由内置解析器读，不需要装别的；内置解析器只读连接方式，楔形键与顺反不进 SMILES，也不算 InChIKey，有立体中心时会在 warnings 里提醒。'
      + (HTTP_MODE ? '远程模式只收 text：把文件内容作为文本传进来。' : '给 path 读本机文件，或给 text 直接传 MOL / SDF / RXN 的内容，二选一。.cdxml / .cdx / .smi 与含 ChemDraw 对象的 Office 文件要用 ChemDraw Skill 的 cdxml_toolkit（需本机已装其运行环境）；装了它时 .mol / .sdf 也由它读，多给 InChIKey。'),
    inputSchema: {
      type: 'object',
      properties: {
        ...(HTTP_MODE ? {} : { path: { type: 'string', description: '文件的绝对路径，或相对 OCG_OUTPUT_DIR 的路径。与 text 二选一。' } }),
        text: { type: 'string', description: `MOL / SDF / RXN 文件的内容，保留原来的换行。最长 ${LIMITS.structureText} 个字符，最多读 ${LIMITS.structures} 个结构。` },
        format: { type: 'string', enum: ['mol', 'sdf', 'rxn'], description: 'text 的格式；不写就按内容判断。' },
      },
      ...(HTTP_MODE ? { required: ['text'] } : {}),
    },
    annotations: { title: '读取结构文件', ...RO },
  },
  {
    name: 'list_topics',
    title: '列出专题',
    description: '列出 Organic Chemistry Graph 库里已有的机理专题（标题、简介、在线地址、核验情况）。',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: '列出专题', ...RO },
  },
  {
    name: 'get_topic',
    title: '读取专题',
    description: '读取某个专题的完整说明（README：内容、分层、来源与核验）。',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: '专题 id，如 birch-anisic-acid-steps' } }, required: ['id'] },
    annotations: { title: '读取专题', ...RO },
  },
  {
    name: 'get_style_guide',
    title: '画风与规格说明',
    description: '返回本库的绘图约定（弯箭头、追踪圈、分层标注、术语中英对照）和机理规格 JSON 的完整格式与示例。第一次写机理规格前先调用。',
    inputSchema: { type: 'object', properties: { part: { type: 'string', enum: ['all', 'spec', 'conventions'], description: '默认 all' } } },
    annotations: { title: '画风与规格说明', ...RO },
  },
  {
    name: 'search',
    title: '搜索',
    description: '按关键词搜索库里的专题（反应名、试剂、概念）。返回 {results:[{id,title,url}]}，兼容 ChatGPT 连接器 / 深度研究。',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: '关键词，中英文均可' } }, required: ['query'] },
    annotations: { title: '搜索', ...RO },
  },
  {
    name: 'fetch',
    title: '获取文档',
    description: '按 search 返回的 id 获取专题全文。返回 {id,title,text,url,metadata}，兼容 ChatGPT 连接器 / 深度研究。',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'search 结果里的 id' } }, required: ['id'] },
    annotations: { title: '获取文档', ...RO },
  },
  {
    name: 'analyze_functional_groups',
    title: '官能团与光谱/理化性质分析',
    description: `识别 SMILES 中的 30+ 种有机官能团、Ertl 拓扑极性表面积（TPSA）、氢键供/受体（HBD/HBA）、可旋转键、Fsp³、Lipinski 规则、逐原子杂化、潜在手性中心与 E/Z 双键，以及教学参考红外吸收峰（IR）与参考 pKa 范围。纯本地零依赖计算。SMILES 最长 ${LIMITS.smiles} 个字符、最多 ${LIMITS.atoms} 个原子。`,
    inputSchema: { type: 'object', properties: { smiles: { type: 'string', description: 'SMILES 字符串' } }, required: ['smiles'] },
    annotations: { title: '官能团与光谱/理化性质分析', ...RO },
  },
  {
    name: 'compare_molecules',
    title: '分子相似度与结构对比',
    description: `计算两个 SMILES 的半径-2 Morgan 圆形指纹 Tanimoto 相似度，判断两者关系（相同连接性 / 构造异构体 / 同系物 / 不同分子），并列出分子式、分子量、不饱和度、Ertl TPSA 与官能团差异。纯本地零依赖计算。`,
    inputSchema: {
      type: 'object',
      properties: {
        smiles_a: { type: 'string', description: '第一个分子的 SMILES' },
        smiles_b: { type: 'string', description: '第二个分子的 SMILES' },
      },
      required: ['smiles_a', 'smiles_b'],
    },
    annotations: { title: '分子相似度与结构对比', ...RO },
  },
  {
    name: 'name_to_smiles',
    title: '化合物名称转 SMILES（OPSIN / PubChem）',
    description: '通过开源 EMBL-EBI OPSIN（算法解析系统 IUPAC 名，未收录新化合物亦可）与 NCBI PubChem（俗名/商品名/CAS 号）将化学名称解析为 SMILES，并用本地机理引擎复算核验分子式、分子量与不饱和度。可通过 OCG_OFFLINE=1 关闭联网。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '化合物英文系统名、俗名或 CAS 号，如 "2-methoxybenzoic acid" 或 "aspirin"' },
        source: { type: 'string', enum: ['auto', 'opsin', 'pubchem'], description: '解析来源：auto（默认，先 OPSIN 再回退 PubChem）、opsin 或 pubchem' },
      },
      required: ['name'],
    },
    annotations: { title: '化合物名称转 SMILES', ...NET_RO },
  },
  {
    name: 'lookup_compound',
    title: '查询 PubChem 化合物信息',
    description: '查询开源 NCBI PubChem PUG REST 数据库，获取 CID、IUPAC 名、SMILES、InChIKey、XLogP、TPSA、HBD/HBA、可旋转键与常见别名，并附带本地引擎的官能团与价键核验。可通过 OCG_OFFLINE=1 关闭联网。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '名称、SMILES、PubChem CID 或 InChIKey' },
        query_type: { type: 'string', enum: ['name', 'smiles', 'cid', 'inchikey'], description: '检索类型，默认 name' },
      },
      required: ['query'],
    },
    annotations: { title: '查询 PubChem 化合物信息', ...NET_RO },
  },
  {
    name: 'get_compound_safety',
    title: '查询 GHS 安全与危险性分类',
    description: '查询开源 NCBI PubChem PUG View 数据库的 GHS 化学品安全分类（Signal 信号词、象形图、H 危险说明、P 防范代码），用于实验预习与试剂风险评估。可通过 OCG_OFFLINE=1 关闭联网。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '化合物名称、SMILES 或 PubChem CID' },
        query_type: { type: 'string', enum: ['name', 'smiles', 'cid'], description: '检索类型，默认 name' },
      },
      required: ['query'],
    },
    annotations: { title: '查询 GHS 安全与危险性分类', ...NET_RO },
  },
  {
    name: 'search_similar_compounds',
    title: 'PubChem 2D 结构相似检索',
    description: '以 SMILES 在开源 NCBI PubChem 数据库中检索 2D 结构相似化合物，返回相似分子的属性并附带本地 Morgan 指纹 Tanimoto 相似度。可通过 OCG_OFFLINE=1 关闭联网。',
    inputSchema: {
      type: 'object',
      properties: {
        smiles: { type: 'string', description: '查询分子的 SMILES' },
        threshold: { type: 'integer', description: '2D 相似阈值（70–99，默认 90）' },
        max_records: { type: 'integer', description: '最多返回条数（1–20，默认 5）' },
      },
      required: ['smiles'],
    },
    annotations: { title: 'PubChem 2D 结构相似检索', ...NET_RO },
  },
];

// ───────── 结果的 JSON Schema ─────────
// outputSchema 从 2025-06-18 版协议才有，只发给协商到这一版或更新版本的客户端（见 toolsFor）。声明了就必须遵守：
// 这里只写稳定的字段，其余字段照常返回、不在 schema 里约束；会是 null 的写成 ['string', 'null']
const T = (type, description, more) => ({ type, ...(description ? { description } : {}), ...more });
const str = d => T('string', d), num = d => T('number', d), int = d => T('integer', d), bool = d => T('boolean', d);
const arr = (items, d) => T('array', d, { items });
const obj = (properties, required = Object.keys(properties), d) => T('object', d, { properties, required });
const optional = (o, properties) => ({ ...o, properties: { ...o.properties, ...properties } });
const outIssue = obj({ level: str('error / warning / info'), msg: str() });
const outSide = obj({ formula: str(), charge: int(), electrons: int() });
const outAtomState = obj({
  charge: int(), h: int('不含独立氢原子'), nonbonding: T(['integer', 'null']), unpaired: T(['integer', 'null']),
});
const outBondChange = obj({ maps: arr(int()), elements: arr(str()), kind: str('formed / broken / order'), before: int(), after: int() });
const outAtomChange = optional(obj({ map: int(), el: str(), before: outAtomState, after: outAtomState }), { isotope: int() });
const outMappingAnalysis = obj({
  method: T('string', '搜索算法', { enum: ['branch_and_bound', 'ring_projection'] }),
  truncated: bool('候选可能未列完。以下比较仅覆盖已返回的方案。'),
  candidates: arr(obj({
    cost: obj({ hydrogen: int(), charge: int(), unpaired: int(), aromatic: int(),
      broken: int(), formed: int(), order: int(), total: int('图编辑代价，不代表能量或概率') }),
    maps: arr(int()), bonds: arr(outBondChange), atoms: arr(outAtomChange),
  }), '按首选、备选顺序排列'),
  commonMaps: arr(int(), '每个已显示方案都涉及的位点，具体变化可能不同'),
  variableMaps: arr(int(), '仅部分已显示方案涉及的位点'),
  commonBonds: arr(outBondChange), commonAtoms: arr(outAtomChange),
  products: arr(str(), '按连通分量排列的产物分子式与电荷'),
  destinations: arr(optional(obj({
    map: int(), el: str(), right: arr(int(), '各方案中产物侧全局原子下标，从 0 开始'),
    components: arr(int(), '各方案中的产物组分下标，从 0 开始'),
    positions: arr(int(), '各方案中原子在其组分内的下标，从 0 开始'),
  }), { isotope: int(), tracer: int('可用于假设模拟的未占用同位素质量数') })),
});
const outCenter = obj({
  status: str('complete / partial / unmapped / invalid'), reason: str(), matched: int(),
  mapping: obj({
    source: T('string', 'inferred 是近似推断，仍需复核。provided 表示使用输入中的编号。', { enum: ['inferred', 'provided', 'none'] }),
    reason: T('string', '', { enum: ['inferred', 'provided', 'disabled', 'unbalanced', 'atom_inventory', 'size_limit', 'search_limit', 'invalid'] }),
    note: str('推断结果的使用限制或跳过映射的原因'),
    reaction: T(['string', 'null'], '带映射号的反应 SMILES'),
    ambiguous: bool('合并已确认的对称等价方案后仍有多种等代价候选'),
    symmetryCollapsed: bool('已合并至少一组对称等价的编号方案'),
    truncated: bool('未列出全部候选'),
    alternatives: arr(str(), '其他候选映射的反应 SMILES'),
    pairs: arr(obj({ map: int(), left: int('反应物中的原子序号，从 0 开始'), right: int('产物中的原子序号，从 0 开始'), el: str() })),
  }),
  maps: arr(int(), '所有变化涉及的映射号'), missingLeft: arr(int()), missingRight: arr(int()), ignoredKekuleBonds: int(),
  bonds: arr(outBondChange), atoms: arr(outAtomChange),
});
// The isotope replay is an ordinary check, without a second nested analysis.
const outProbe = obj({ map: int(), index: int('从 0 开始的方案下标'), el: str(), isotope: int(),
  reaction: str('假设指定去向后生成的无编号反应，不代表实测'), center: outCenter });
const outExplainedCenter = optional(outCenter, {
  mapping: optional(outCenter.properties.mapping, { analysis: optional(outMappingAnalysis, { probe: outProbe }) }),
});
const outSummary = obj({ total: int(), passed: int(), errors: int(), warnings: int() });
const outCheck = obj({ name: str(), level: str(), detail: str() });
const outBalanceSide = arr(obj({ smiles: str('e- 表示电子'), n: int('系数'), formula: str(), added: bool('true：反应式里没有、建议补上的物种') }));
const outArrow = T('object', '一根弯箭头：from / to 是 "物种id:映射号" 或两个这样的引用组成的键；单电子箭头带 kind: "single"（一根移动一个电子），不成键的单电子转移再加 transfer: true');
const STEP_REASONS = 'unique / ambiguous / no_change / unmapped / not_conserved / no_single_step / too_complex';
const outStep = { frame: int('从这一帧到下一帧'), message: str(), arrows: arr(outArrow), alternatives: arr(arr(outArrow)), alternativesTotal: int() };
const outStepMore = { unmapped: arr(T('object')), detail: str(), warnings: arr(T('object')) };
const outRewrite = arr(obj({ frame: str('before 是这一帧，after 是下一帧'), id: str(), smiles: str('凯库勒式，不含立体标记') }), '先把这些物种的 SMILES 换掉，箭头才对得上');
const outBrief = obj({ display: str(), molecularWeight: num(), unsaturation: num(), tpsa: num(), functionalGroups: arr(str()) });
const outTopic = { id: str(), title: str(), url: str(), text: str() };
const OUTPUT_SCHEMAS = {
  analyze_molecule: obj({
    formula: str(), elementalFormula: str('不分同位素的元素组成'), charge: int(), display: str('带电荷的分子式'), elements: T('object', '元素 → 个数'),
    molecularWeight: num(), monoisotopicMass: num(), electrons: int('电子总数'), rings: int(), piBonds: num(), ringsPlusPi: num('图上直接数的环 + π 键，随画法变'),
    unsaturation: num('不饱和度，只由分子式与电荷决定；可以是半整数或负数'), ok: bool('价键账没有 error'), issues: arr(outIssue), notes: arr(str()),
    atoms: arr(optional(obj({ index: int(), el: str(), charge: int(), h: int() }), { map: int(), isotope: int(), lonePairs: num('主族原子才有'), unpaired: num('主族原子才有') })),
  }),
  check_reaction: optional(obj({
    balanced: bool(), left: outSide, right: outSide, difference: T('object', '元素 → 右侧减左侧'), issues: arr(outIssue), reactants: int(), products: int(), center: outExplainedCenter,
  }), { agents: str() }),
  classify_reaction: obj({
    model: str(), label: T(['string', 'null'], '类别；拒判时为 null'), reason: T(['string', 'null'], '拒判原因；给出类别时为 null'),
    candidates: arr(obj({ label: str(), score: num('不是概率') })), neighbors: arr(obj({ label: str(), reaction: str(), similarity: num() })),
  }),
  compare_molecules: obj({
    tanimoto: num(), sameFormula: bool(), sameConnectivity: bool(), relationship: str(), delta: T('object', 'b 减 a 的差异'), a: outBrief, b: outBrief,
  }),
  check_stereochemistry: obj({
    ok: bool('给了 inversion / retention 却没能判定时也是 false'), expect: str(), summary: T('object', '各类中心与双键的计数'),
    centers: arr(T('object')), doubleBonds: arr(T('object')), issues: arr(T('object')),
    balance: obj({ balanced: bool(), issues: arr(outIssue) }),
  }),
  verify_mechanism: optional(obj({
    ok: bool('没有 error'), summary: outSummary, errors: arr(outCheck), warnings: arr(outCheck),
    frames: arr(optional(obj({ frame: int('从 1 开始'), species: arr(str()) }), { title: str(), error: str() })), passed: arr(str()),
  }), { coverage: T('object', '哪些核验真的做过') }),
  balance_reaction: optional(obj({
    status: str('already_balanced / balanced / completed / not_unique / impossible'),
    solutions: arr(obj({ equation: str('带 * 的是补上的物种'), reactionSmiles: T(['string', 'null'], '按系数展开；含电子时为 null'), left: outBalanceSide, right: outBalanceSide })), note: str(),
  }), { medium: T(['string', 'null']), nullity: int(), detail: str(), warnings: arr(str()) }),
  suggest_arrows: obj({
    steps: arr(optional(obj({ ...outStep, reason: str(STEP_REASONS), ok: bool('推出了箭头，或带映射号的原子本来就没有变化') }), { ...outStepMore, verified: bool('把 arrows 放进这一帧（有 rewrite 时先照着换）后核验通过'), problems: arr(str()), rewrite: outRewrite })),
    note: str(),
  }),
  draft_mechanism: obj({
    spec: T('object', '机理规格草稿'), steps: arr(optional(obj({ ...outStep, status: str(STEP_REASONS) }), outStepMore)), reactingMaps: arr(int()),
    unresolved: arr(int(), '没推出箭头的帧'), verify: obj({ ok: bool(), summary: outSummary }), note: str(),
  }),
  read_structure_file: optional(obj({ count: int(), structures: arr(T('object')), warnings: arr(T(['string', 'object'])) }), { file: str(), reader: str(), reaction: str() }),
  search: obj({ results: arr(obj(outTopic)) }),
  fetch: obj({ ...outTopic, metadata: T('object') }),
};
const TOOLS_WITH_OUTPUT = TOOLS.map(t => (Object.hasOwn(OUTPUT_SCHEMAS, t.name) ? { ...t, outputSchema: OUTPUT_SCHEMAS[t.name] } : t));
// 协议版本是 YYYY-MM-DD，按字符串比较；没协商过（或 HTTP 没带版本头，按规范当成 2025-03-26）就不带 outputSchema
const toolsFor = version => (version != null && version >= '2025-06-18' ? TOOLS_WITH_OUTPUT : TOOLS);

const PROMPTS = [
  {
    name: 'draw_mechanism',
    title: '画一条反应机理',
    description: '按本库规则把一个反应画成逐帧核验过的机理页。',
    arguments: [
      { name: 'reaction', description: '反应描述，如 “乙酸与乙醇在酸催化下成酯”', required: true },
      { name: 'level', description: '读者水平，如 大二有机 / 研究生', required: false },
    ],
  },
  {
    name: 'spectroscopy_and_structure',
    title: '结构、官能团与红外/酸碱分析',
    description: '综合本地官能团/IR/pKa 分析与 PubChem 物化数据解析有机化合物结构特征。',
    arguments: [
      { name: 'target', description: '化合物名称或 SMILES', required: true },
    ],
  },
  {
    name: 'lab_safety_prep',
    title: '实验化学计量与 GHS 安全预习',
    description: '为指定有机反应解析各试剂 SMILES、核对反应守恒并汇总 PubChem GHS 安全警示。',
    arguments: [
      { name: 'reaction', description: '反应与试剂描述，如 “苯偶酰用 NaBH4 在乙醇中还原”', required: true },
    ],
  },
];

// ───────── 实现 ─────────
class UserError extends Error {}
function useNVKChem(renderer = 'ocg') {
  if (renderer === 'ocg') return false;
  if (renderer !== 'nvkchem') throw new UserError('renderer 只能是 ocg 或 nvkchem');
  if (HTTP_MODE) throw new UserError('NVKChem 只支持本机 stdio 模式，HTTP / SSE 请使用 ocg');
  return true;
}

const json = o => JSON.stringify(o, null, 2);
const ok = (obj, extra = []) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : json(obj) }, ...extra], ...(typeof obj === 'object' ? { structuredContent: obj } : {}) });
const fail = msg => ({ content: [{ type: 'text', text: msg }], isError: true });
const isObj = x => x != null && typeof x === 'object' && !Array.isArray(x);
const given = x => x != null && x !== ''; // “几选一”的参数里，空字符串等于没给
const asList = x => (x == null ? [] : Array.isArray(x) ? x : [x]);
const molOf = sp => (typeof sp === 'string' ? sp : isObj(sp) ? sp.smiles ?? sp.mol : undefined);

// ───────── 参数检查 ─────────
// tools/call 的参数先按该工具自己声明的 inputSchema 查一遍（type、enum、required），不合格就回 isError 说清楚哪里不对，模型可以照着改。
// 以前不查：force: "false" 这个字符串会被当成真。null 当没传；空字符串也当没传（有的平台把没填的参数一律发成 ""），
// 只有自由文本参数照原样交给工具。不认识的参数不报错，在结果里提醒。
// 没有歧义的写法照旧接受：spec 传 JSON 字符串、整数写成 "85"、数组只有一项时不加方括号
const TYPE_NAME = { string: '字符串', boolean: '布尔值 true 或 false（不加引号）', integer: '整数', number: '数字', array: '数组', object: '对象' };
const typeOk = (t, v) => (t === 'array' ? Array.isArray(v) : t === 'object' ? isObj(v) : t === 'integer' ? Number.isInteger(v) : t === 'number' ? Number.isFinite(v) : typeof v === t);
const describeValue = v => {
  if (Array.isArray(v)) return '数组';
  if (isObj(v)) return '对象';
  const text = JSON.stringify(v);
  return `${typeof v === 'string' ? '字符串' : typeof v === 'number' ? '数字' : '布尔值'} ${text.length > 80 ? text.slice(0, 80) + '…' : text}`;
};
function normalizeArg(name, schema, v) {
  if (schema.type === 'integer' && typeof v === 'string' && /^\s*-?\d+\s*$/.test(v)) return Number(v);
  if (schema.type === 'array' && !Array.isArray(v)) return [normalizeArg(name, schema.items, v)];
  return v;
}
function checkArg(name, schema, v) {
  if (name === 'spec' && typeof v === 'string') return; // 交给 loadSpec 解析
  if (!typeOk(schema.type, v)) throw new UserError(`${name} 必须是${TYPE_NAME[schema.type]}，收到${describeValue(v)}`);
  if (schema.enum && !schema.enum.includes(v)) {
    if (name === 'renderer' && v === 'nvkchem') return; // 远程模式不列出它；useNVKChem 会说明只支持本机
    throw new UserError(`${name} 只能是 ${schema.enum.join(' / ')}，收到${describeValue(v)}`);
  }
  if (schema.items) v.forEach((x, i) => checkArg(`${name}[${i}]`, schema.items, x));
}
function checkArgs(tool, raw) {
  const props = tool.inputSchema.properties || {}, out = { ...raw }, unknown = [];
  for (const [k, v] of Object.entries(raw)) {
    const schema = Object.hasOwn(props, k) ? props[k] : null;
    if (v == null || (v === '' && schema && (schema.enum || schema.type !== 'string'))) { delete out[k]; continue; }
    if (!schema) { unknown.push(k); continue; }
    out[k] = normalizeArg(k, schema, v);
    checkArg(k, schema, out[k]);
  }
  const known = Object.keys(props).join('、') || '无';
  const missing = (tool.inputSchema.required || []).filter(k => !Object.hasOwn(out, k));
  if (missing.length) throw new UserError(`缺少必填参数 ${missing.join('、')}${unknown.length ? `；收到了不认识的参数 ${unknown.slice(0, 10).join('、')}` : ''}。${tool.name} 的参数：${known}`);
  return { args: out, warning: unknown.length ? `忽略了不认识的参数 ${unknown.slice(0, 10).join('、')}。${tool.name} 的参数：${known}` : null };
}
// 提醒写进结构化结果（正文里的 JSON 跟着更新，两边保持一致）；结果是纯文本的工具就另加一段文字
function addWarning(result, warning) {
  const first = result.content[0];
  if (isObj(result.structuredContent) && first?.type === 'text') {
    const structuredContent = { ...result.structuredContent, argumentWarnings: [warning] };
    return { ...result, content: [{ ...first, text: json(structuredContent) }, ...result.content.slice(1)], structuredContent };
  }
  return { ...result, content: [...result.content, { type: 'text', text: '提醒：' + warning }] };
}

// 取字符串参数并限制长度
function strArg(a, k, max) {
  const v = a[k];
  if (typeof v !== 'string') throw new UserError(`${k} 必须是字符串`);
  if (v.length > max) throw new UserError(`${k} 有 ${v.length} 个字符，超过上限 ${max}`);
  return v;
}

// 量一个分子：超出上限就报错；返回原子数与布局开销（Σ 连通分量原子数²）。解析失败的交给核心库去报
function measureMol(input, where) {
  const src = isObj(input) && typeof input.smiles === 'string' ? input.smiles : input;
  if (typeof src === 'string') {
    if (src.length > LIMITS.smiles) throw new UserError(`${where}：SMILES 有 ${src.length} 个字符，超过上限 ${LIMITS.smiles}`);
  } else if (isObj(src)) {
    const n = Array.isArray(src.atoms) ? src.atoms.length : 0, nb = Array.isArray(src.bonds) ? src.bonds.length : 0;
    if (n > LIMITS.atoms || nb > LIMITS.atoms * 4) throw new UserError(`${where}：分子对象有 ${n} 个原子、${nb} 根键，超过单个分子上限 ${LIMITS.atoms} 个原子`);
  } else return { atoms: 0, layout: 0 };
  let mol;
  try { mol = toMol(src); } catch { return { atoms: 0, layout: 0 }; }
  const n = mol.atoms.length;
  if (n > LIMITS.atoms) throw new UserError(`${where}：有 ${n} 个原子，超过单个分子上限 ${LIMITS.atoms}`);
  return { atoms: n, layout: mol.coords ? 0 : components(mol).reduce((s, c) => s + c.length * c.length, 0) };
}

// 整份规格的规模检查：在交给核心库逐帧绘制之前做，避免大规格卡死服务器
function checkSpecBudget(spec) {
  if (!Array.isArray(spec.frames)) return; // 格式问题交给 verifyMechanism 报
  if (spec.frames.length > LIMITS.frames) throw new UserError(`规格有 ${spec.frames.length} 帧，超过上限 ${LIMITS.frames}`);
  let atoms = 0, layout = 0;
  spec.frames.forEach((f, i) => {
    if (!isObj(f)) return;
    const arrows = asList(f.arrows).length;
    if (arrows > LIMITS.arrows) throw new UserError(`第 ${i + 1} 帧有 ${arrows} 根箭头，超过上限 ${LIMITS.arrows}`);
    for (const key of ['species', 'hidden', 'enter', 'exit']) {
      const list = asList(f[key]);
      if (list.length > LIMITS.perFrame) throw new UserError(`第 ${i + 1} 帧的 ${key} 有 ${list.length} 个，超过上限 ${LIMITS.perFrame}`);
      for (const sp of list) {
        const m = measureMol(molOf(sp), `第 ${i + 1} 帧 ${key}${isObj(sp) && sp.id != null ? ' ' + String(sp.id).slice(0, 40) : ''}`);
        atoms += m.atoms;
        if (key === 'species') layout += m.layout; // 只有 species 要排版绘制
      }
    }
  });
  if (atoms > LIMITS.specAtoms) throw new UserError(`规格里所有分子共 ${atoms} 个原子，超过上限 ${LIMITS.specAtoms}`);
  if (layout > LIMITS.layout) throw new UserError(`规格的绘制规模（Σ 每个分子原子数²）为 ${layout}，超过上限 ${LIMITS.layout}；减少帧数或拆成几页`);
}

function loadSpec(a) {
  const tooBig = n => new UserError(`机理规格有 ${n} 个字符，超过上限 ${LIMITS.specChars}`);
  let spec;
  if (isObj(a.spec)) {
    const n = JSON.stringify(a.spec).length;
    if (n > LIMITS.specChars) throw tooBig(n);
    spec = a.spec;
  } else {
    let text;
    if (typeof a.spec === 'string') text = a.spec;
    else if (a.spec_json != null && a.spec_json !== '') {
      if (typeof a.spec_json !== 'string') throw new UserError('spec_json 必须是字符串');
      text = a.spec_json;
    } else if (a.spec_path) {
      if (HTTP_MODE) throw new UserError('远程模式不能读本机文件，请用 spec 或 spec_json');
      if (typeof a.spec_path !== 'string') throw new UserError('spec_path 必须是字符串');
      let st;
      try { st = fs.statSync(a.spec_path); } catch (e) { throw new UserError('读不到 spec_path：' + e.message); }
      if (!st.isFile()) throw new UserError('spec_path 不是普通文件：' + a.spec_path);
      if (st.size > LIMITS.specChars * 4) throw tooBig(st.size);
      text = fs.readFileSync(a.spec_path, 'utf8');
    } else throw new UserError('需要 spec、spec_json 或 spec_path 之一');
    if (text.length > LIMITS.specChars) throw tooBig(text.length);
    spec = JSON.parse(text.replace(/^\uFEFF/, '')); // 有些 Windows 编辑器会在 JSON 开头写 BOM
  }
  if (!isObj(spec)) throw new UserError('机理规格必须是 JSON 对象');
  checkSpecBudget(spec);
  return spec;
}

// ───────── 写文件 ─────────
// p 在 base 里面（含 base 本身）。用 path.relative 判断，不能只看字符串前缀（/out 与 /out2）
const within = (base, p) => { const r = path.relative(base, p); return r === '' || (r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r)); };

// 解析输出路径：相对路径以 OCG_OUTPUT_DIR 为基准，补扩展名；默认必须落在 OCG_OUTPUT_DIR 里——
// 先按字面检查 “..” 和绝对路径，再把最深的已存在祖先目录做 realpath，挡住经符号链接逃出去的写法
function resolveOut(p, fallbackName, ext, extRe) {
  const base = outputDir();
  if (p != null && typeof p !== 'string') throw new UserError('输出路径必须是字符串');
  let rel = p || fallbackName;
  if (rel.includes('\0')) throw new UserError('输出路径里不能有 NUL 字符');
  // 指向目录就写成目录里的默认文件名：以分隔符结尾、最后一段是 “.” / “..”（如 output_path: "."），或者已经是个目录
  // （按 stat 跟随符号链接判断；链接指到 OCG_OUTPUT_DIR 外面的，下面的 realpath 检查会挡住）
  const last = rel.split(/[\\/]/).pop();
  const isDir = q => { try { return fs.statSync(q).isDirectory(); } catch { return false; } };
  if (rel.endsWith('/') || rel.endsWith(path.sep) || last === '.' || last === '..' || isDir(path.resolve(base, rel))) rel = path.join(rel, fallbackName);
  if (!extRe.test(rel)) rel += ext;
  const target = path.resolve(base, rel);
  if (ANY_PATH) return target;
  if (!within(base, target)) throw new UserError(`输出路径必须在 OCG_OUTPUT_DIR（${base}）之内，收到 ${p}。请改用相对路径；本机确实要写到别处时设 OCG_ALLOW_ANY_PATH=1`);
  fs.mkdirSync(base, { recursive: true });
  let d = path.dirname(target);
  while (!fs.lstatSync(d, { throwIfNoEntry: false })) d = path.dirname(d);
  let real;
  try { real = fs.realpathSync(d); } catch { throw new UserError('无法解析输出目录：' + d); }
  if (!within(fs.realpathSync(base), real)) throw new UserError(`输出路径经符号链接指向 OCG_OUTPUT_DIR 之外：${target}`);
  return target;
}

const existsMsg = p => `文件已存在：${p}。确认要覆盖就传 overwrite: true，否则换一个路径`;
function assertWritable(p, overwrite) {
  const st = fs.lstatSync(p, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isDirectory()) throw new UserError('目标是一个目录：' + p);
  if (!overwrite) throw new UserError(existsMsg(p));
}

// worker 线程里不真写文件，只记下来，结果传回主线程后由主线程写：超时终止 worker 时不会留下写了一半的文件
let deferredWrites = null;

// 不覆盖时用 O_EXCL 新建（原子操作；目标是符号链接也算已存在）；覆盖时先写同目录临时文件再改名：
// 改名只替换目录项，不会顺着符号链接 / 硬链接改到别处的文件，也不会留下写了一半的文件
function writeOut(p, data, overwrite) {
  assertWritable(p, overwrite);
  if (deferredWrites) { deferredWrites.push({ p, data, overwrite }); return; }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (!overwrite) {
    let fd;
    try { fd = fs.openSync(p, 'wx'); } catch (e) { if (e.code === 'EEXIST') throw new UserError(existsMsg(p)); throw e; }
    try { fs.writeFileSync(fd, data); fs.closeSync(fd); }
    catch (e) { try { fs.closeSync(fd); } catch {} try { fs.unlinkSync(p); } catch {} throw e; } // 写失败不留半个文件
    return;
  }
  const tmp = path.join(path.dirname(p), `.${path.basename(p)}.${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`);
  try { fs.writeFileSync(tmp, data, { flag: 'wx' }); fs.renameSync(tmp, p); } catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
}

const slimReport = r => ({
  ok: r.ok, summary: r.summary, coverage: r.coverage,
  errors: r.checks.filter(c => !c.ok && c.level === 'error'),
  warnings: r.checks.filter(c => !c.ok && c.level === 'warning'),
  frames: r.frames.map((f, i) => ({ frame: i + 1, title: f.title, species: f.species.map(s => `${s.id}: ${s.display}`), error: f.error || undefined })),
  passed: r.checks.filter(c => c.ok).map(c => `${c.frame == null ? '' : `[帧${c.frame + 1}] `}${c.name}：${c.detail}`),
});
const terms = q => String(q).toLowerCase().split(/[\s,，、/]+/).filter(Boolean);
function searchTopics(q) {
  const t = terms(q);
  return CATALOG.topics
    .map(tp => { const hay = (tp.id + ' ' + tp.title + ' ' + tp.summary + ' ' + tp.readme).toLowerCase(); return { tp, score: t.reduce((s, w) => s + (hay.includes(w) ? (tp.title.toLowerCase().includes(w) ? 3 : 1) : 0), 0) }; })
    .filter(x => x.score > 0 || !t.length)
    .sort((a, b) => b.score - a.score)
    .map(x => x.tp);
}

// ───────── 开源化学服务（OPSIN / PubChem）─────────
const NET_TIMEOUT_MS = IS_WORKER ? 0 : (() => {
  const raw = process.env.OCG_NET_TIMEOUT_MS;
  if (raw == null || String(raw).trim() === '') return DEFAULT_NET_TIMEOUT_MS;
  const v = Number(raw);
  if (Number.isFinite(v) && v > 0) return Math.min(Math.ceil(v), 2147483647);
  log(`OCG_NET_TIMEOUT_MS=${raw} 不是正数，改用默认 ${DEFAULT_NET_TIMEOUT_MS} ms`);
  return DEFAULT_NET_TIMEOUT_MS;
})();
const netOffline = () => process.env.OCG_OFFLINE === '1';
const pubchemBase = () => (process.env.OCG_PUBCHEM_BASE || 'https://pubchem.ncbi.nlm.nih.gov/rest').replace(/\/+$/, '');
const opsinBase = () => (process.env.OCG_OPSIN_BASE || 'https://www.ebi.ac.uk/opsin/ws').replace(/\/+$/, '');
const netCache = new Map();
const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX = 200;

function cacheGet(key) {
  const entry = netCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) { netCache.delete(key); return undefined; }
  return entry.value;
}
function cacheSet(key, value) {
  if (netCache.size >= CACHE_MAX) {
    const first = netCache.keys().next().value;
    if (first !== undefined) netCache.delete(first);
  }
  netCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
  return value;
}
function assertOnline() {
  if (netOffline()) throw new UserError('当前处于离线模式（OCG_OFFLINE=1），已禁用外部化学服务查询');
}
// opts.signal 是这次工具调用的取消信号：客户端取消后立刻断开，不等超时
async function fetchJson(url, { signal, ...opts } = {}, allow404 = false) {
  if (signal?.aborted) throw new UserError('请求已取消');
  const ctl = new AbortController(), stop = () => ctl.abort();
  const timer = setTimeout(stop, NET_TIMEOUT_MS);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const res = await fetch(url, {
      ...opts,
      signal: ctl.signal,
      headers: { Accept: 'application/json', 'User-Agent': `organic-chemistry-graph-mcp/${VERSION}`, ...(opts.headers || {}) },
    });
    if (allow404 && res.status === 404) return null;
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    if (!res.ok) {
      const fault = data && data.Fault && data.Fault.Message ? data.Fault.Message : text.slice(0, 160);
      throw new UserError(`外部化学服务返回 HTTP ${res.status}${fault ? '：' + fault : ''}`);
    }
    return data;
  } catch (e) {
    if (e instanceof UserError) throw e;
    if (signal?.aborted) throw new UserError('请求已取消');
    if (e && e.name === 'AbortError') throw new UserError(`外部化学服务请求超时（>${NET_TIMEOUT_MS} ms）：${url}`);
    throw new UserError(`无法连接外部化学服务：${e && e.message ? e.message : e}`);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}
const pickSmiles = p => (p ? (p.IsomericSMILES || p.SMILES || p.ConnectivitySMILES || p.CanonicalSMILES || '') : '');
const safeAnalyze = smi => {
  if (!smi) return null;
  try {
    const a = analyze(smi);
    return { display: a.display, formula: a.formula, molecularWeight: a.molecularWeight, unsaturation: a.unsaturation, ok: a.ok, issues: a.issues };
  } catch (e) { return { error: e.message }; }
};
const PROP_FIELDS = 'IUPACName,MolecularFormula,MolecularWeight,SMILES,ConnectivitySMILES,InChIKey,XLogP,TPSA,HBondDonorCount,HBondAcceptorCount,RotatableBondCount';
const GHS_ZH = {
  Flammable: '易燃', Irritant: '刺激性', 'Health Hazard': '健康危害', Corrosive: '腐蚀性',
  'Acute Toxic': '急性毒性', Oxidizer: '氧化性', 'Environmental Hazard': '环境危害',
  Explosive: '爆炸性', 'Compressed Gas': '压缩气体',
};
async function pubchemProps(query, queryType, signal) {
  const key = `pc:${queryType}:${query}`;
  const hit = cacheGet(key);
  if (hit !== undefined) return hit;
  let data;
  if (queryType === 'smiles') {
    data = await fetchJson(`${pubchemBase()}/pug/compound/smiles/property/${PROP_FIELDS}/JSON`, {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'smiles=' + encodeURIComponent(query),
    }, true);
  } else {
    data = await fetchJson(`${pubchemBase()}/pug/compound/${queryType}/${encodeURIComponent(query)}/property/${PROP_FIELDS}/JSON`, { signal }, true);
  }
  const prop = data?.PropertyTable?.Properties?.[0] || null;
  return cacheSet(key, prop);
}
function parseGhsSections(record) {
  const pics = new Set(), haz = new Set(), pre = new Set();
  let signal = null;
  const walk = secs => {
    for (const s of secs || []) {
      for (const info of s.Information || []) {
        const nm = String(info.Name || '').toLowerCase();
        for (const swm of info.Value?.StringWithMarkup || []) {
          const str = String(swm.String || '').trim();
          const extras = (swm.Markup || []).map(m => m.Extra).filter(Boolean);
          if (nm.includes('pictogram')) {
            for (const ex of extras) pics.add(ex);
          } else if (nm === 'signal') {
            if (!signal && str) signal = str;
          } else if (nm.includes('hazard statement')) {
            if (str) haz.add(str);
          } else if (nm.includes('precautionary')) {
            for (const code of str.match(/\bP\d{3}(?:\s*\+\s*P\d{3})*/g) || []) pre.add(code.replace(/\s+/g, ''));
          }
        }
      }
      walk(s.Section);
    }
  };
  walk(record?.Section);
  return {
    signal,
    pictograms: [...pics].map(p => ({ name: p, zh: GHS_ZH[p] || p })),
    hazardStatements: [...haz],
    precautionaryCodes: [...pre],
  };
}

const ARROW_REASONS = {
  unique: '只有一种写法能解释这一步的全部变化',
  ambiguous: '不止一种写法对得上，给出的是按常见推电子习惯排在最前的一种，其余见 alternatives',
  no_change: '带映射号的原子在这两帧之间没有变化，不需要弯箭头；没有映射号的原子不参与比较',
  unmapped: '有原子与未编号的原子或隐含氢之间的键变了：先给参与变化的原子（含转移的 H，写成 [H:n]）加映射号，见 unmapped',
  not_conserved: '出发与到达的电子数不等：两帧之间电子不守恒，或有带映射号的原子离开了画面',
  no_single_step: '电子一步挪不到位：两帧之间多半缺一个中间体',
  too_complex: '这一步的变化太多，没有排完：请拆成几帧',
};
const MAX_ALTERNATIVES = 5;
// core 给的一步建议 → 结果里的写法：说明原因，其余写法只带前几种
const arrowStep = (frame, reason, { arrows, alternatives, unmapped, detail, warnings, rewrite }) => ({
  frame, reason, message: (ARROW_REASONS[reason] || detail || reason) + (rewrite?.length ? `。${rewrite.map(x => `第 ${frame + (x.frame === 'after')} 帧的 ${x.id}`).join('、')} 要先换成 rewrite 里的凯库勒式，箭头才对得上` : ''), arrows,
  alternatives: alternatives.slice(0, MAX_ALTERNATIVES), alternativesTotal: alternatives.length,
  ...(unmapped?.length ? { unmapped } : {}), ...(detail ? { detail } : {}), ...(warnings?.length ? { warnings } : {}), ...(rewrite?.length ? { rewrite } : {}),
});

// ───────── MOL / SDF / RXN：内置解析器 ─────────
const accounts = smiles => {
  try { const x = analyze(smiles); return { display: x.display, ok: x.ok, unsaturation: x.unsaturation, issues: x.issues.filter(i => i.level === 'error') }; }
  catch (e) { return { error: e.message }; }
};
const clip = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
const chargeText = q => (q ? (q > 0 ? '+' : '-') + (Math.abs(q) > 1 ? Math.abs(q) : '') : ''); // 与 ChemDraw 工具包给的分子式同一写法：H4N+、Ca+2
function readStructureText(text, format) {
  if (format === 'mol' && /^\$\$\$\$/m.test(text)) format = 'sdf'; // 有记录分隔符就是 SDF：按 mol 读只会得到第一个结构
  const r = readStructure(text, { ...(format ? { format } : {}), tolerant: true }); // tolerant：SDF 里一条坏记录不拖垮整份文件
  const records = r.records.slice(0, LIMITS.structures), warnings = [], noStereo = [];
  const blocks = r.format === 'rxn' ? 0 : (text.match(/^M {2}END/gm) || []).length;
  if (blocks > r.records.length) warnings.push(`文本里有 ${blocks} 个结构，只读出 ${r.records.length} 个：几个结构放在一起时，每个后面要有一行 $$$$`);
  if (r.records.length > records.length) warnings.push(`共 ${r.records.length} 个结构，只读了前 ${records.length} 个`);
  const structures = records.map((x, i) => {
    const index = i + 1, head = { index, ...(x.role ? { role: x.role } : {}), ...(x.name ? { label: x.name } : {}) };
    if (x.error || !x.smiles) { warnings.push(`第 ${index} 个结构没读出来：${x.error}`); return { ...head, error: x.error }; }
    const mol = toMol(x.smiles), a = analyze(mol), data = Object.entries(x.data || {});
    if (mol.atoms.length <= LIMITS.atoms && !/[@/\\]/.test(x.smiles) && descriptors(mol).stereocenters.totalStereocenters) noStereo.push(index);
    if (x.notes?.length) warnings.push(`第 ${index} 个结构：${x.notes.join('；')}`);
    return {
      ...head, smiles: x.smiles, formula: a.formula + chargeText(a.charge), mw: a.molecularWeight, exact_mass: a.monoisotopicMass, ocg: accounts(x.smiles),
      ...(data.length ? { data: Object.fromEntries(data.map(([k, v]) => [k, clip(String(v), 500)])) } : {}),
    };
  });
  if (!structures.length) throw new UserError('文本里没有结构');
  if (structures.every(x => x.error)) throw new UserError(`一个结构也没读出来。${warnings.join('；')}`);
  if (noStereo.length) warnings.push(`第 ${noStereo.slice(0, 30).join('、')} 个结构有立体中心或可顺反的双键；内置解析器只读连接方式，SMILES 里没有构型`);
  const out = { count: structures.length, structures, warnings, reader: 'ocg' };
  if (r.reaction) {
    const b = checkReaction(r.reaction, { autoMap: false });
    Object.assign(out, { reaction: r.reaction, balance: { balanced: b.balanced, issues: b.issues } });
  }
  return out;
}

const HANDLERS = {
  analyze_molecule: a => ok(analyze(strArg(a, 'smiles', LIMITS.smiles))),
  analyze_functional_groups: a => {
    const smiles = strArg(a, 'smiles', LIMITS.smiles);
    const mol = toMol(smiles);
    if (mol.atoms.length > LIMITS.atoms) throw new UserError(`smiles：有 ${mol.atoms.length} 个原子，超过单个分子上限 ${LIMITS.atoms}`);
    return ok(descriptors(mol));
  },
  compare_molecules: a => {
    const sa = strArg(a, 'smiles_a', LIMITS.smiles), sb = strArg(a, 'smiles_b', LIMITS.smiles);
    const mA = toMol(sa), mB = toMol(sb);
    if (mA.atoms.length > LIMITS.atoms) throw new UserError(`smiles_a：有 ${mA.atoms.length} 个原子，超过单个分子上限 ${LIMITS.atoms}`);
    if (mB.atoms.length > LIMITS.atoms) throw new UserError(`smiles_b：有 ${mB.atoms.length} 个原子，超过单个分子上限 ${LIMITS.atoms}`);
    return ok(compareMolecules(mA, mB));
  },
  name_to_smiles: async (a, _deadline, signal) => {
    assertOnline();
    const name = strArg(a, 'name', 300).trim();
    if (!name) throw new UserError('name 不能为空');
    const source = a.source || 'auto';
    if (!['auto', 'opsin', 'pubchem'].includes(source)) throw new UserError(`source 只能是 auto / opsin / pubchem，收到 ${source}`);
    const key = `n2s:${source}:${name.toLowerCase()}`;
    const cached = cacheGet(key);
    if (cached) return ok({ ...cached, cached: true });

    let result = null;
    let opsinErr = null;
    if (source !== 'pubchem') {
      try {
        const od = await fetchJson(`${opsinBase()}/${encodeURIComponent(name)}.json`, { signal }, true);
        if (od && od.status === 'SUCCESS' && (od.stdSMILES || od.smiles)) {
          const smiles = od.stdSMILES || od.smiles;
          result = { query: name, source: 'opsin', smiles, inchi: od.inchi || null, stdinchikey: od.stdinchikey || null, localAnalysis: safeAnalyze(smiles) };
        }
      } catch (e) {
        opsinErr = e.message;
        if (source === 'opsin') throw e;
      }
    }
    if (!result && source !== 'opsin') {
      const prop = await pubchemProps(name, 'name', signal);
      if (prop && pickSmiles(prop)) {
        const smiles = pickSmiles(prop);
        result = {
          query: name,
          source: 'pubchem',
          cid: prop.CID,
          smiles,
          iupacName: prop.IUPACName || null,
          inchikey: prop.InChIKey || null,
          pubchemUrl: `https://pubchem.ncbi.nlm.nih.gov/compound/${prop.CID}`,
          localAnalysis: safeAnalyze(smiles),
        };
      }
    }
    if (!result) throw new UserError(`未能解析化合物名称 “${name}”${opsinErr ? `（OPSIN：${opsinErr}）` : ''}`);
    return ok(cacheSet(key, result));
  },
  lookup_compound: async (a, _deadline, signal) => {
    assertOnline();
    const q = strArg(a, 'query', LIMITS.smiles).trim();
    if (!q) throw new UserError('query 不能为空');
    const qt = a.query_type || 'name';
    if (!['name', 'smiles', 'cid', 'inchikey'].includes(qt)) throw new UserError(`query_type 只能是 name / smiles / cid / inchikey，收到 ${qt}`);
    if (qt === 'cid' && !/^\d+$/.test(q)) throw new UserError(`CID 必须是正整数，收到 ${q}`);
    const key = `lookup:${qt}:${q}`;
    const cached = cacheGet(key);
    if (cached) return ok({ ...cached, cached: true });

    const prop = await pubchemProps(q, qt, signal);
    if (!prop) throw new UserError(`PubChem 未找到化合物：${q}（类型 ${qt}）`);
    let synonyms = [];
    try {
      const syn = await fetchJson(`${pubchemBase()}/pug/compound/cid/${prop.CID}/synonyms/JSON`, { signal }, true);
      synonyms = (syn?.InformationList?.Information?.[0]?.Synonym || []).slice(0, 10);
    } catch (e) { if (signal?.aborted) throw e; } // 取消时不能把缺了别名的结果存进缓存
    const smiles = pickSmiles(prop);
    let localGroups = null;
    if (smiles) {
      try {
        const m = toMol(smiles);
        if (m.atoms.length <= LIMITS.atoms) localGroups = descriptors(m).functionalGroups.map(g => ({ id: g.id, zh: g.zh, en: g.en, count: g.count }));
      } catch {}
    }
    const out = {
      found: true,
      cid: prop.CID,
      iupacName: prop.IUPACName || null,
      smiles,
      connectivitySmiles: prop.ConnectivitySMILES || null,
      formula: prop.MolecularFormula || null,
      molecularWeight: prop.MolecularWeight != null ? +prop.MolecularWeight : null,
      inchikey: prop.InChIKey || null,
      xlogp: prop.XLogP ?? null,
      tpsa: prop.TPSA ?? null,
      hbd: prop.HBondDonorCount ?? null,
      hba: prop.HBondAcceptorCount ?? null,
      rotatableBonds: prop.RotatableBondCount ?? null,
      synonyms,
      pubchemUrl: `https://pubchem.ncbi.nlm.nih.gov/compound/${prop.CID}`,
      localAnalysis: safeAnalyze(smiles),
      localFunctionalGroups: localGroups,
    };
    return ok(cacheSet(key, out));
  },
  get_compound_safety: async (a, _deadline, signal) => {
    assertOnline();
    const q = strArg(a, 'query', LIMITS.smiles).trim();
    if (!q) throw new UserError('query 不能为空');
    const qt = a.query_type || 'name';
    if (!['name', 'smiles', 'cid'].includes(qt)) throw new UserError(`query_type 只能是 name / smiles / cid，收到 ${qt}`);
    if (qt === 'cid' && !/^\d+$/.test(q)) throw new UserError(`CID 必须是正整数，收到 ${q}`);
    const key = `safety:${qt}:${q}`;
    const cached = cacheGet(key);
    if (cached) return ok({ ...cached, cached: true });

    let cid = qt === 'cid' ? +q : null;
    let iupacName = null;
    if (!cid) {
      const prop = await pubchemProps(q, qt, signal);
      if (!prop || !prop.CID) throw new UserError(`PubChem 未找到化合物：${q}`);
      cid = prop.CID;
      iupacName = prop.IUPACName || null;
    }
    const ghs = await fetchJson(`${pubchemBase()}/pug_view/data/compound/${cid}/JSON/?heading=GHS+Classification`, { signal }, true);
    const safetyUrl = `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}#section=Safety-and-Hazards`;
    if (!ghs || !ghs.Record) {
      const empty = { cid, iupacName, foundGhs: false, signal: null, pictograms: [], hazardStatements: [], precautionaryCodes: [], safetyUrl, note: 'PubChem 暂无该化合物的 GHS 分类记录' };
      return ok(cacheSet(key, empty));
    }
    const parsed = parseGhsSections(ghs.Record);
    const out = { cid, title: ghs.Record.RecordTitle || iupacName || null, foundGhs: !!(parsed.signal || parsed.pictograms.length || parsed.hazardStatements.length), ...parsed, safetyUrl };
    return ok(cacheSet(key, out));
  },
  search_similar_compounds: async (a, _deadline, signal) => {
    assertOnline();
    const smiles = strArg(a, 'smiles', LIMITS.smiles).trim();
    const queryMol = toMol(smiles);
    if (queryMol.atoms.length > LIMITS.atoms) throw new UserError(`smiles：有 ${queryMol.atoms.length} 个原子，超过单个分子上限 ${LIMITS.atoms}`);
    const thr = a.threshold == null ? 90 : Number(a.threshold);
    if (!Number.isInteger(thr) || thr < 70 || thr > 99) throw new UserError(`threshold 必须是 70–99 的整数，收到 ${a.threshold}`);
    const maxR = a.max_records == null ? 5 : Number(a.max_records);
    if (!Number.isInteger(maxR) || maxR < 1 || maxR > 20) throw new UserError(`max_records 必须是 1–20 的整数，收到 ${a.max_records}`);
    const key = `sim:${thr}:${maxR}:${smiles}`;
    const cached = cacheGet(key);
    if (cached) return ok({ ...cached, cached: true });

    const idData = await fetchJson(`${pubchemBase()}/pug/compound/fastsimilarity_2d/smiles/cids/JSON?Threshold=${thr}&MaxRecords=${maxR}`, {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'smiles=' + encodeURIComponent(smiles),
    }, true);
    const cids = (idData?.IdentifierList?.CID || []).filter(c => Number.isInteger(c) && c > 0).slice(0, maxR);
    if (!cids.length) return ok(cacheSet(key, { query: smiles, threshold: thr, count: 0, results: [] }));
    const propsData = await fetchJson(`${pubchemBase()}/pug/compound/cid/${cids.join(',')}/property/IUPACName,MolecularFormula,MolecularWeight,SMILES,ConnectivitySMILES,XLogP,TPSA/JSON`, { signal }, true);
    const props = propsData?.PropertyTable?.Properties || [];
    const results = props.map(p => {
      const hitSmi = pickSmiles(p);
      let localTanimoto = null;
      try { if (hitSmi) localTanimoto = compareMolecules(queryMol, hitSmi).tanimoto; } catch {}
      return {
        cid: p.CID,
        iupacName: p.IUPACName || null,
        formula: p.MolecularFormula || null,
        molecularWeight: p.MolecularWeight != null ? +p.MolecularWeight : null,
        smiles: hitSmi,
        xlogp: p.XLogP ?? null,
        tpsa: p.TPSA ?? null,
        localTanimoto,
        pubchemUrl: `https://pubchem.ncbi.nlm.nih.gov/compound/${p.CID}`,
      };
    });
    return ok(cacheSet(key, { query: smiles, threshold: thr, count: results.length, results }));
  },
  render_structure: async (a, deadline) => {
    const nvk = useNVKChem(a.renderer);
    const smiles = strArg(a, 'smiles', LIMITS.smiles);
    let out = null;
    if (a.save_path) {
      if (!WRITABLE) throw new UserError('远程模式不写文件；SVG 已在结果中');
      out = resolveOut(a.save_path, 'structure.svg', '.svg', /\.svg$/i);
      assertWritable(out, a.overwrite === true); // 先查，免得画完才发现写不了
    }
    // 只解析一次：analyze 与 renderMolecule 都直接收解析好的分子（原子带 idx）。先分析再画——画图会给原子补坐标
    const mol = toMol(smiles);
    if (mol.atoms.length > LIMITS.atoms) throw new UserError(`smiles：有 ${mol.atoms.length} 个原子，超过单个分子上限 ${LIMITS.atoms}`);
    const { display, molecularWeight, ok: valid, issues } = analyze(mol);
    // 映射号不在分子里只提醒（没编号的分子照样画出来），写错格式或颜色才报错
    const warnings = [];
    const highlight = parseHighlight(a.highlight, mol, { onMissing: m => warnings.push(m) });
    const opts = { highlight, showMaps: !!a.show_maps, lonePairs: a.lone_pairs === false ? false : undefined };
    const rendererWarnings = [];
    if (nvk) opts.onWarning = message => rendererWarnings.push({ message });
    const svg = nvk ? (await import('./nvkchem.mjs')).renderNVKMolecule(mol, opts, deadline) : standaloneSVG(renderMolecule(mol, opts));
    const res = { svg, analysis: { display, molecularWeight, ok: valid, issues } };
    if (warnings.length) res.warnings = warnings;
    if (nvk) Object.assign(res, { renderer: 'nvkchem', rendererWarnings });
    if (out) { writeOut(out, res.svg, a.overwrite === true); res.saved = out; }
    return ok(res);
  },
  check_reaction: a => ok(checkReaction(strArg(a, 'reaction', LIMITS.checkReaction),
    { autoMap: a.auto_map !== false, explainMapping: a.explain_mapping === true,
      probeMap: a.probe_map, probeIndex: a.probe_index })),
  balance_reaction: a => ok(balanceReaction(strArg(a, 'reaction', LIMITS.reaction), { medium: a.medium ?? null, extra: a.extra !== false })),
  classify_reaction: async a => {
    const { classify } = await import('./research.mjs');
    return ok(classify(strArg(a, 'reaction', LIMITS.reaction)));
  },
  research_reaction: async (a, deadline) => {
    if (HTTP_MODE) throw new UserError('research_reaction 仅支持本机 stdio');
    const reaction = strArg(a, 'reaction', LIMITS.reaction);
    const { research } = await import('./research.mjs');
    return ok(research([{ reaction, expect: a.expect }], { map: a.map, nmr: a.nmr, deadline }));
  },
  check_stereochemistry: async (a, deadline) => {
    const reaction = strArg(a, 'reaction', LIMITS.reaction);
    const expect = a.expect == null ? 'any' : a.expect;
    const { checkStereochemistry, EXPECTATIONS } = await import('./stereo.mjs');
    if (!EXPECTATIONS.includes(expect)) throw new UserError('expect 只能是 ' + EXPECTATIONS.join(' / '));
    // 守恒先于构型：映射号对不上时构型无从比起，把 check_reaction 的结论一起带回去
    const balance = checkReaction(reaction, { autoMap: false });
    const res = checkStereochemistry(reaction, expect, deadline);
    return ok({ ...res, balance: { balanced: balance.balanced, issues: balance.issues } });
  },
  verify_mechanism: a => ok(slimReport(verifyMechanism(loadSpec(a)))),
  build_mechanism_page: async (a, deadline) => {
    const nvk = useNVKChem(a.renderer);
    if (nvk && a.force) throw new UserError('NVKChem 机理页必须通过核验，不能使用 force');
    const spec = loadSpec(a);
    let out = null;
    if (WRITABLE) {
      // 去掉开头的点：spec.id 是 “.” 之类时不生成 “..html” 这种隐藏文件
      const name = (String(spec.id || '').replace(/[^\w一-鿿.-]+/g, '-').replace(/^\.+/, '') || 'mechanism') + '.html';
      out = resolveOut(a.output_path, name, '.html', /\.html?$/i);
      assertWritable(out, a.overwrite === true);
    }
    const report = verifyMechanism(spec, { includeScene: true });
    if (!report.ok && !a.force) return { ...ok({ built: false, reason: nvk ? '核验未通过，先修正规格' : '核验未通过，先修正规格（或传 force: true）', ...slimReport(report) }), isError: true };
    const nvkchem = nvk ? (await import('./nvkchem.mjs')).renderNVKFrames(spec, report, undefined, deadline) : undefined;
    const nvkchemWarnings = nvk ? report.frames.map(f => f.nvkchemWarning || '') : undefined;
    const cdxml = report.ok ? mechanismToCDXML(spec, { report }).cdxml : undefined;
    const html = buildPage(spec, { report, nvkchem, nvkchemWarnings, cdxml });
    const ext = externalResources(html);
    if (ext.length) throw new UserError('页面引用了在线资源：' + ext.join(', '));
    const res = { built: true, ok: report.ok, summary: report.summary, bytes: Buffer.byteLength(html) };
    if (nvk) {
      res.renderer = 'nvkchem';
      res.rendererWarnings = nvkchemWarnings.flatMap((message, i) => message ? [{ frame: i + 1, message }] : []);
    }
    if (out) {
      writeOut(out, html, a.overwrite === true);
      res.path = out;
      res.url = 'file://' + out;
    }
    // 没写成文件又不附 HTML，调用方就什么也拿不到：这时总是附上，并说明忽略了什么
    if (!out) {
      const ignored = [a.output_path && 'output_path（远程模式不写文件）', a.return_html === false && 'return_html: false'].filter(Boolean);
      if (ignored.length) res.warnings = [`已忽略 ${ignored.join(' 与 ')}；HTML 附在结果里`];
    }
    const wantHtml = !out || a.return_html === true;
    const result = ok(res);
    if (wantHtml) result.content.push({ type: 'text', text: html });
    return result;
  },
  export_cdxml: async (a, deadline) => {
    const hasSpec = [a.spec, a.spec_json, a.spec_path].some(given);
    if (hasSpec === given(a.smiles)) throw new UserError('smiles 与 spec / spec_json / spec_path 二选一');
    if (a.check && HTTP_MODE) throw new UserError('check 只支持本机 stdio 模式');
    const frames = a.frames == null ? undefined : asList(a.frames);
    if (frames && !frames.every(Number.isInteger)) throw new UserError('frames 必须是整数数组（帧号从 1 开始）');
    const opts = { frames, lonePairs: a.lone_pairs === false ? false : undefined };
    let cdxml, spec = null, res;
    if (hasSpec) {
      spec = loadSpec(a);
      const report = verifyMechanism(spec, { includeScene: true });
      if (!report.ok) return { ...ok({ exported: false, reason: '核验未通过，先修正规格', ...slimReport(report) }), isError: true };
      const r = mechanismToCDXML(spec, { ...opts, report });
      cdxml = r.cdxml;
      res = { exported: true, frames: r.frames, summary: report.summary };
    } else {
      const smiles = strArg(a, 'smiles', LIMITS.smiles);
      const mol = toMol(smiles);
      if (mol.atoms.length > LIMITS.atoms) throw new UserError(`smiles：有 ${mol.atoms.length} 个原子，超过单个分子上限 ${LIMITS.atoms}`);
      cdxml = moleculeToCDXML(mol, opts);
      res = { exported: true };
    }
    res.bytes = Buffer.byteLength(cdxml);
    let out = null;
    if (WRITABLE && (spec || a.output_path)) {
      const name = (String(spec?.id || 'structure').replace(/[^\w一-鿿.-]+/g, '-').replace(/^\.+/, '') || 'structure') + '.cdxml';
      out = resolveOut(a.output_path, name, '.cdxml', /\.cdxml$/i);
      writeOut(out, cdxml, a.overwrite === true);
      res.path = out;
    }
    if (a.check) {
      const bridge = await import('./chemdraw.mjs');
      // worker 里的 writeOut 会推迟到主线程落盘，所以核对用一份临时文件
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-cdxml-'));
      const tmp = path.join(dir, 'check.cdxml');
      try {
        fs.writeFileSync(tmp, cdxml);
        const expected = spec ? bridge.expectedSpecies(spec, res.frames) : [{ frame: 1, id: 'm', smiles: a.smiles }];
        res.check = bridge.checkCDXML(tmp, expected, { deadline });
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
    const wantText = a.return_cdxml ?? !out, onlyCopy = !out && !a.check; // 没写文件也没核对：文本是唯一的产出
    if (!out) {
      const ignored = [a.output_path && 'output_path（远程模式不写文件）', !wantText && onlyCopy && 'return_cdxml: false'].filter(Boolean);
      if (ignored.length) res.warnings = [`已忽略 ${ignored.join(' 与 ')}${wantText || onlyCopy ? '；CDXML 附在结果里' : ''}`];
    }
    const result = ok(res);
    if (wantText || onlyCopy) result.content.push({ type: 'text', text: cdxml });
    return res.check && !res.check.ok ? { ...result, isError: true } : result;
  },
  suggest_arrows: a => {
    const spec = loadSpec(a), bad = validateSpec({ title: 'arrows', ...spec });
    if (bad.length) throw new UserError('规格格式有误：' + bad.slice(0, 5).join('；'));
    const last = spec.frames.length - 1;
    if (last < 1) throw new UserError('至少要有两帧才能推弯箭头');
    if (a.frame != null && (a.frame < 1 || a.frame > last)) throw new UserError(`frame 必须在 1–${last} 之间（最后一帧后面没有下一帧），收到 ${a.frame}`);
    const found = suggestSteps(spec.frames.map(f => ({ ...f, checkArrows: true })), a.frame != null ? { steps: [a.frame] } : {});
    const steps = found.map(r => ({ ...arrowStep(r.frame, r.reason, r), ok: r.ok, ...(r.verify ? { verified: r.verify.ok, problems: r.verify.problems } : {}) }));
    return ok({ steps, note: found[0].note });
  },
  draft_mechanism: a => {
    const chain = strArg(a, 'reaction', LIMITS.chain);
    checkSpecBudget({ frames: chain.split('>>').map(x => ({ species: x.split('.') })) });
    const d = draftMechanism(chain, { title: a.title });
    return ok({
      ...d, steps: d.steps.map(({ frame, status, ...x }) => { const { reason, ...step } = arrowStep(frame, status, x); return { status, ...step }; }),
      unresolved: d.steps.filter(x => x.status !== 'unique' && x.status !== 'ambiguous').map(x => x.frame),
      note: d.note + '标题、讲解与分层是占位内容，写完再用 verify_mechanism 核验。',
    });
  },
  read_structure_file: async (a, deadline) => {
    if (given(a.path) && HTTP_MODE) throw new UserError('path 只支持本机 stdio 模式；远程请把 MOL / SDF / RXN 内容放在 text 里');
    if (given(a.path) === given(a.text)) throw new UserError('path 与 text 二选一：path 是文件路径，text 是 MOL / SDF / RXN 的内容');
    if (given(a.text)) return ok(readStructureText(strArg(a, 'text', LIMITS.structureText), a.format));
    const p = strArg(a, 'path', 4096);
    const file = path.isAbsolute(p) ? p : path.resolve(outputDir(), p);
    const st = fs.statSync(file, { throwIfNoEntry: false });
    if (!st) throw new UserError('文件不存在：' + file);
    if (!st.isFile()) throw new UserError('不是普通文件：' + file);
    const ext = path.extname(file).toLowerCase(), format = { '.mol': 'mol', '.sdf': 'sdf', '.sd': 'sdf', '.rxn': 'rxn' }[ext];
    const readHere = () => {
      if (st.size > LIMITS.structureText * 2) throw new UserError(`文件有 ${st.size} 字节，太大；请拆小`);
      return ok({ file, ...readStructureText(fs.readFileSync(file, 'utf8'), format) });
    };
    const bridge = await import('./chemdraw.mjs');
    // RXN 只有内置解析器认识；.mol / .sdf 在装了 ChemDraw Skill 时仍由它读（多给 InChIKey），没装就用内置解析器
    if (format === 'rxn' || (format && !bridge.cdxScript())) return readHere();
    let r;
    try { r = bridge.inspectFile(file, { deadline }); }
    catch (e) {
      if (!format) throw e;
      try { return readHere(); } catch (own) { throw new UserError(`${errText(own)}；ChemDraw 工具包也没读出来：${clip(e.message, 300)}`); }
    }
    const structures = (r.structures || []).map(x => ({ ...x, ocg: x.smiles ? accounts(x.smiles) : null }));
    return ok({ file, count: structures.length, structures, warnings: r.warnings || [], reader: 'chemdraw-skill' });
  },
  list_topics: () => ok({ site: CATALOG.site, topics: CATALOG.topics.map(({ id, title, summary, url, verification, hasSpec }) => ({ id, title, summary, url, verification, hasSpec })) }),
  get_topic: a => {
    const tp = CATALOG.topics.find(t => t.id === a.id);
    if (!tp) throw new UserError(`没有专题 ${a.id}；可用：${CATALOG.topics.map(t => t.id).join(', ')}`);
    return ok({ id: tp.id, title: tp.title, url: tp.url, source: tp.source, verification: tp.verification, readme: tp.readme });
  },
  get_style_guide: a => {
    const part = a.part || 'all';
    return ok([part !== 'spec' ? GUIDE.conventions : '', part !== 'conventions' ? GUIDE.spec : ''].filter(Boolean).join('\n\n---\n\n') || '（说明文件缺失，请运行 node tools/sync.mjs）');
  },
  search: a => ok({ results: searchTopics(a.query).map(t => ({ id: t.id, title: t.title, url: t.url, text: t.summary })) }),
  fetch: a => {
    const tp = CATALOG.topics.find(t => t.id === a.id);
    if (!tp) throw new UserError(`没有文档 ${a.id}`);
    return ok({ id: tp.id, title: tp.title, text: tp.readme, url: tp.url, metadata: { source: tp.source, verification: tp.verification } });
  },
};

// 跑一个工具：任何异常都变成 isError 结果（UserError / ChemError 的说明原样交给用户）
const errText = e => (e && e.name === 'ChemError' ? '化学错误：' : e instanceof SyntaxError ? 'JSON 解析失败：' : '') + (e && e.message != null ? e.message : String(e));
async function runTool(name, a, { deadline = Date.now() + TOOL_TIMEOUT_MS, signal } = {}) {
  try { return await HANDLERS[name](a, deadline, signal); }
  catch (e) { return fail(errText(e)); }
}

// ───────── worker 线程：重计算工具在这里跑，限时 ─────────
// worker 一次只收一个调用（主线程保证）。写文件推迟到主线程（见 deferredWrites），出错的结果不写
function workerMain() {
  parentPort.on('message', async msg => {
    const id = isObj(msg) ? msg.id : null;
    if (!isObj(msg) || typeof msg.name !== 'string' || !Object.hasOwn(HANDLERS, msg.name)) {
      parentPort.postMessage({ id, result: fail('计算线程收到了未知工具'), writes: [] });
      return;
    }
    deferredWrites = [];
    const result = await runTool(msg.name, isObj(msg.args) ? msg.args : {}, { deadline: msg.deadline });
    const writes = result && result.isError ? [] : deferredWrites;
    deferredWrites = null;
    try { parentPort.postMessage({ id, result, writes }); }
    catch (e) { parentPort.postMessage({ id, result: fail('计算结果无法传回主线程：' + e.message), writes: [] }); }
  });
  parentPort.postMessage({ ready: true }); // 模块加载完了：之后再退出就是算的时候出事，不是起不来
}

// 主线程这边：最多 pool.max 个 worker，多出来的调用排队；超时 terminate 掉那个 worker 并立刻补一个新的。
// 建不了 worker（运行时不支持、连续 3 个起不来）就退回主线程里算——功能不变，只是没有超时保护
const TOOL_TIMEOUT_MS = IS_WORKER ? 0 : (() => {
  const raw = process.env.OCG_TOOL_TIMEOUT_MS;
  if (raw == null || String(raw).trim() === '') return DEFAULT_TIMEOUT_MS;
  const v = Number(raw);
  if (Number.isFinite(v) && v > 0) return Math.min(Math.ceil(v), 2147483647); // setTimeout 超过 2³¹−1 会溢出成 1 ms
  log(`OCG_TOOL_TIMEOUT_MS=${raw} 不是正数，改用默认 ${DEFAULT_TIMEOUT_MS} ms`);
  return DEFAULT_TIMEOUT_MS;
})();
const cpuCount = (() => { try { return typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length; } catch { return 1; } })();
const pool = {
  max: Math.min(4, Math.max(2, cpuCount - 1)), // 至少 2 个：一个被慢输入占着时，别的小计算还有线程用
  all: new Set(),   // 活着的 worker（不含已经下令终止的）
  idle: [],         // 空闲的 worker
  queue: [],        // 等 worker 的调用
  off: false,       // true：退回主线程里算
  closed: false,    // stdio 收尾后不再起新 worker
  bootFails: 0,     // 连续几个 worker 没起来
  seq: 0,
};
const secs = ms => (ms >= 1000 ? `${+(ms / 1000).toFixed(1)} 秒` : `${ms} 毫秒`);
const timeoutText = name => `${name} 运行超过 ${secs(TOOL_TIMEOUT_MS)}仍未完成，已中止。输入可能结构太复杂（如很多稠合芳环、成环很密的骨架），请拆小或简化后再试；本机确实需要更长时间可调大 OCG_TOOL_TIMEOUT_MS。`;
const crashText = (name, e) => (e && e.code === 'ERR_WORKER_OUT_OF_MEMORY'
  ? `${name} 用尽了计算线程的内存上限，已中止。输入可能太大或结构太复杂，请拆小或简化后再试。`
  : `${name} 的计算线程意外退出${e && e.message ? '：' + e.message : ''}。请重试；反复出现请报告这条输入。`);

function workersOff(why) {
  if (pool.off) return;
  pool.off = true;
  log(`${why}；重计算工具改在主线程里跑（没有超时保护，慢输入会卡住其他请求）`);
}

function spawnWorker() {
  if (pool.closed) return null;
  const url = new URL(import.meta.url), opts = { workerData: { ocg: 'tool-worker', http: HTTP_MODE } };
  let w;
  // 限制 worker 的堆：内存失控只会让这个线程退出（ERR_WORKER_OUT_OF_MEMORY），不会拖垮整个服务器
  try { w = new Worker(url, { ...opts, resourceLimits: { maxOldGenerationSizeMb: 512 } }); }
  catch {
    try { w = new Worker(url, opts); } // 有的运行时不认 resourceLimits
    catch (e) { workersOff(`无法创建 worker 线程（${e && e.message}）`); return null; }
  }
  const st = { w, job: null, ready: false, killed: false, err: null };
  pool.all.add(st);
  w.unref?.(); // 空闲的 worker 不拦着进程退出（stdio 模式 stdin 关了以后要能自然退出）
  w.on('message', m => onWorkerMessage(st, m));
  w.on('error', e => { st.err = e; }); // 之后必有 exit，在那里处理
  w.on('exit', () => onWorkerExit(st));
  return st;
}

function onWorkerMessage(st, m) {
  if (!isObj(m)) return;
  if (m.ready) { st.ready = true; pool.bootFails = 0; return; }
  const job = st.job;
  if (!job || m.id !== job.id) return;
  clearTimeout(job.timer);
  st.job = null;
  st.w.unref?.();
  pool.idle.push(st);
  let result = m.result;
  if (job.cancelled) { pump(); return; } // 客户端早就取消了：不写文件、不回应
  // worker 记下的写文件在这里真正执行（writeOut 会再查一遍目标，期间被别人建出来的文件照样不覆盖）
  try { for (const x of Array.isArray(m.writes) ? m.writes : []) writeOut(x.p, x.data, x.overwrite === true); }
  catch (e) { result = fail(errText(e)); }
  job.resolve(result);
  pump();
}

function onWorkerExit(st) {
  pool.all.delete(st);
  const i = pool.idle.indexOf(st);
  if (i >= 0) pool.idle.splice(i, 1);
  const job = st.job;
  st.job = null;
  if (!st.killed) {
    if (!st.ready && ++pool.bootFails >= 3) workersOff(`worker 线程起不来（${st.err ? st.err.message : '启动即退出'}）`);
    if (job) {
      clearTimeout(job.timer);
      // 还没加载完就退出：这个调用根本没开始算，换一个 worker（或退回主线程）重跑；最多 3 次
      if (!st.ready && (job.tries = (job.tries || 0) + 1) <= 3) pool.queue.unshift(job);
      else { log(`${job.name} 的 worker 线程意外退出：${st.err ? st.err.message : '没有错误信息'}`); job.resolve(fail(crashText(job.name, st.err))); }
    }
  }
  pump();
}

function dispatch(st, job) {
  st.job = job;
  st.w.ref?.(); // 算的时候拦着进程退出：stdio 的 stdin 关了，也要把结果写出去
  job.timer = setTimeout(() => {
    if (st.job !== job) return;
    st.job = null;
    st.killed = true;
    pool.all.delete(st);
    const i = pool.idle.indexOf(st);
    if (i >= 0) pool.idle.splice(i, 1);
    // terminate 会打断正在跑的同步代码；写文件都推迟到了主线程，所以不会留下写了一半的文件
    Promise.resolve().then(() => st.w.terminate()).catch(() => {});
    log(`${job.name} 超过 ${TOOL_TIMEOUT_MS} ms，已终止这个 worker 线程并换一个新的`);
    job.resolve(fail(timeoutText(job.name)));
    // 立刻补一个新的，下一个调用不用等它启动；放在空闲队列最前面，先用已经热起来的
    if (!pool.off && pool.all.size < pool.max) { const fresh = spawnWorker(); if (fresh) pool.idle.unshift(fresh); }
    pump();
  }, TOOL_TIMEOUT_MS);
  try { st.w.postMessage({ id: job.id, name: job.name, args: job.args, deadline: Date.now() + TOOL_TIMEOUT_MS }); }
  catch (e) {
    clearTimeout(job.timer);
    st.job = null;
    st.w.unref?.();
    pool.idle.push(st);
    job.resolve(fail('参数无法传给计算线程：' + e.message));
  }
}

function pump() {
  while (pool.queue.length) {
    if (pool.off) { const job = pool.queue.shift(); runTool(job.name, job.args).then(job.resolve); continue; }
    let st = pool.idle.pop();
    if (!st) {
      if (pool.all.size >= pool.max || pool.closed) return;
      st = spawnWorker();
      if (!st) continue; // 建不了：pool.off 已打开，下一轮在主线程里跑
    }
    dispatch(st, pool.queue.shift());
  }
}

// 取消一个重计算调用：还在排队就拿掉；正在算就终止那个线程（写文件都推迟到主线程，不会留下半个文件）。
// 线程真正退出之前仍占着名额，反复“调用再取消”不会越积越多。
// 正等着 Python 子进程的调用终止不了（spawnSync 是同步的），硬停还会漏掉临时文件夹：让它在自己的时限内跑完，结果丢掉、不写文件
const waitsForPython = ({ name, args: a }) => name === 'check_stereochemistry' || name === 'research_reaction' || (name === 'read_structure_file' && given(a.path)) || a.check === true || a.renderer === 'nvkchem';
function cancelJob(job) {
  job.cancelled = true;
  const q = pool.queue.indexOf(job);
  if (q >= 0) pool.queue.splice(q, 1);
  if (!waitsForPython(job)) for (const st of pool.all) if (st.job === job) {
    clearTimeout(job.timer);
    st.job = null;
    st.killed = true;
    st.w.unref?.();
    Promise.resolve().then(() => st.w.terminate()).catch(() => {}).finally(() => { if (pool.all.delete(st)) pump(); });
  }
  job.resolve(null);
}

// 联网查询的并发上限（只在 stdio：HTTP 本来就是各请求各跑）
const net = { active: 0, waiting: [] };
async function callNetTool(name, a, signal) {
  if (net.active >= NET_PARALLEL) {
    const turn = await new Promise(resolve => {
      net.waiting.push(resolve);
      signal?.addEventListener('abort', () => { const i = net.waiting.indexOf(resolve); if (i >= 0) { net.waiting.splice(i, 1); resolve(false); } }, { once: true });
    });
    if (!turn) return null; // 还没轮到就被取消了，没占名额
  } else net.active++;
  try { return await runTool(name, a, { signal }); }
  finally { const next = net.waiting.shift(); if (next) next(true); else net.active--; } // 名额直接转给下一个
}

// 工具调用的总入口：重计算工具交给 worker，其余（读目录、说明、联网查询）在主线程里跑。被取消的调用返回 null
function callTool(name, a, signal) {
  if (IS_WORKER) return runTool(name, a);
  if (NET_TOOLS.has(name) && !HTTP_MODE) return callNetTool(name, a, signal);
  if (!HEAVY.has(name) || pool.off) return runTool(name, a, { signal });
  // stdio 只有一个客户端，发来多少就排多少（以前逐条处理时也是全部收下）；HTTP 要挡住无限排队
  if (HTTP_MODE && pool.queue.length >= LIMITS.queue) return Promise.resolve(fail(`服务器正忙：已有 ${pool.queue.length} 个计算在排队，请稍后再试`));
  return new Promise(resolve => {
    const job = { id: ++pool.seq, name, args: a, resolve };
    signal?.addEventListener('abort', () => cancelJob(job), { once: true });
    pool.queue.push(job);
    pump();
  });
}

// stdio 收尾：所有调用都处理完了，关掉空闲的 worker（unref 不可靠的运行时里也能自然退出）
function closePool() {
  pool.closed = true;
  for (const st of [...pool.all]) if (!st.job) { st.killed = true; pool.all.delete(st); Promise.resolve().then(() => st.w.terminate()).catch(() => {}); }
  pool.idle.length = 0;
}

function promptMessages(name, a = {}) {
  if (name === 'spectroscopy_and_structure') {
    const target = a.target || '（未给出）';
    return {
      description: '综合结构、官能团、红外光谱与酸碱性质分析',
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `请对化合物「${target}」做系统的结构与波谱/酸碱性质分析：
1. 若输入是名称，先调用 name_to_smiles（优先 OPSIN，回退 PubChem）获取规范 SMILES，并用 lookup_compound 读取 PubChem XLogP 与别名。
2. 调用 analyze_molecule 核对分子式、不饱和度与电子账；调用 analyze_functional_groups 提取官能团、Ertl TPSA、杂化、潜在立体中心，以及教学参考红外吸收带（IR）与参考 pKa 区间。
3. 调用 render_structure 画出骨架式 SVG。
4. 区分说明哪些数值来自本库精确图论/电子账计算（分子式、不饱和度、Ertl TPSA），哪些属于教学参考范围（IR 波数区间、Evans/Bordwell pKa），哪些来自 PubChem 实验/文献索引。`,
        },
      }],
    };
  }
  if (name === 'lab_safety_prep') {
    const reaction = a.reaction || '（未给出）';
    return {
      description: '实验化学计量核对与 GHS 安全预习单',
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `请为以下有机实验准备预习计量与安全检查表：「${reaction}」：
1. 用 name_to_smiles 与 lookup_compound 解析各反应物、溶剂与产物的 SMILES 和分子量。
2. 用 check_reaction 核对化学反应式左右两端的元素、电荷与电子守恒；缺副产物或系数时用 balance_reaction，补上的物种要标明是建议。
3. 对每个试剂调用 get_compound_safety 获取 PubChem GHS 信号词、象形图、H 危险说明与 P 防范代码，汇总成实验安全注意事项表（不要编造未查到的 SDS 数据）。`,
        },
      }],
    };
  }
  if (name !== 'draw_mechanism') throw new UserError('未知 prompt：' + name);
  return {
    description: '按 Organic Chemistry Graph 规则画机理',
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `请把下面的反应画成 Organic Chemistry Graph 机理页：${a.reaction || '（未给出）'}${a.level ? `；读者：${a.level}` : ''}。
步骤：
1. 调用 get_style_guide 读规则与规格格式。
2. 先用 analyze_molecule 逐个核对起始物、中间体、产物的 SMILES；用 check_reaction 核对总反应守恒，不守恒时用 balance_reaction 看差什么。不饱和度只由分子式和电荷决定：同一物种换一种共振式不会变，加 / 去质子也不改变它。
3. 写机理规格（可以先把各步写成带映射号的 帧1>>帧2>>帧3，用 draft_mechanism 起草，再补标题与讲解）：每帧列出体系里全部物种，参与成键变化的原子（含转移的 H，写成 [H:n]）都加映射号；要推电子的芳环写成凯库勒式（如 C1=CC=CC=C1）。
   弯箭头 = 一对电子的流向：from 是电子现在的位置（原子 = 孤对 / 负电荷，键 [A, B] = 成键电子），to 是去处（原子 = 成为该原子的孤对，键位置 [P, X] = 成为 P–X 键）。
   - 键 [A, B] 的电子去与别的原子 X 成键，必须写 to: [B, X]：先写源键中与 X 成新键的那一端，再写 X。例：丙烯 C1=C2 的 π 电子进攻 HBr 的 H3、H 加到 C1（马氏）：{"from": ["ene:1", "ene:2"], "to": ["ene:1", "hbr:3"]}。写成 to: "hbr:3" 有歧义，核验直接报错（不按画面远近猜）。
   - 异裂：键 [A, B] → A，表示电子对留给 A（离去基团那一端）。
   - 核验会逐个映射原子对照箭头推出的键级与非键电子变化，所以电子给哪一端要写对；只换共振式、确实不需要箭头的帧写 checkArrows: false 并在 caption 里说明。
4. 调用 verify_mechanism，逐条修正 error 直到全部通过；弯箭头拿不准时用 suggest_arrows 对照，它只保证与画出的两帧自洽，机理对不对仍要按文献或教材判断。
5. 调用 build_mechanism_page 生成页面，告诉我路径与核验结果（同名文件已存在时先问我，再传 overwrite: true）。
分清：用户原图 / 精确（脚本核验）/ 文献 / 教学示意；术语中英对照。`,
      },
    }],
  };
}

const RESOURCES = () => [
  { uri: 'ocg://guide/conventions', name: 'conventions', title: '绘图约定', mimeType: 'text/markdown', description: '弯箭头、追踪圈、分层标注等约定' },
  { uri: 'ocg://guide/spec-format', name: 'spec-format', title: '机理规格格式', mimeType: 'text/markdown', description: '机理规格 JSON 的字段与示例' },
  ...CATALOG.topics.map(t => ({ uri: `ocg://topics/${t.id}`, name: t.id, title: t.title, mimeType: 'text/markdown', description: t.summary.slice(0, 160) })),
];
function readResource(uri) {
  if (uri === 'ocg://guide/conventions') return GUIDE.conventions;
  if (uri === 'ocg://guide/spec-format') return GUIDE.spec;
  const m = uri.match(/^ocg:\/\/topics\/(.+)$/);
  const tp = m && CATALOG.topics.find(t => t.id === m[1]);
  if (tp) return tp.readme;
  return null;
}

// ───────── JSON-RPC 2.0 ─────────
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });
const validId = v => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));

// 连接上下文：stdio 整个进程一个，旧版 SSE 每条连接一个，无状态的 /mcp 每个请求一个。
// version 是协商到的协议版本；calls 是还没答复的 tools/call（请求 id → AbortController），供 notifications/cancelled 查找。
// /mcp 不同客户端的 id 会重复，又没有会话可以区分，所以不登记（calls 为 null）：按规范，取消通知可以忽略
const newContext = (version = null, calls = new Map()) => ({ version, calls });
function openCall(ctx, msg) {
  if (!ctx.calls || !isObj(msg) || msg.method !== 'tools/call' || !validId(msg.id)) return null;
  const ctl = new AbortController();
  ctx.calls.set(msg.id, ctl);
  return ctl;
}
const closeCall = (ctx, msg, ctl) => { if (ctl && ctx.calls.get(msg.id) === ctl) ctx.calls.delete(msg.id); };
function cancelCall(ctx, params) {
  const ctl = ctx.calls && isObj(params) && ctx.calls.get(params.requestId);
  if (!ctl) return; // 不认识、已经答复、格式不对的取消通知：忽略
  const reason = typeof params.reason === 'string' ? '：' + params.reason.replace(/[\x00-\x1f\x7f]+/g, ' ').slice(0, 200) : '';
  log(`客户端取消了请求 ${JSON.stringify(params.requestId).slice(0, 80)}${reason}`);
  ctl.abort();
}

// 返回要回的消息；通知、被取消的请求返回 null
async function handle(msg, ctx, signal) {
  if (!isObj(msg)) return rpcError(null, -32600, 'Invalid Request：每条消息必须是 JSON 对象');
  // 是不是通知只看有没有 id 这个成员（JSON-RPC 2.0）；id: null 不是通知
  const hasId = Object.hasOwn(msg, 'id');
  const replyId = hasId && validId(msg.id) ? msg.id : null;
  if (typeof msg.method !== 'string') {
    if (hasId && (Object.hasOwn(msg, 'result') || Object.hasOwn(msg, 'error'))) return null; // 客户端对我们请求的回应：忽略
    return rpcError(replyId, -32600, 'Invalid Request：缺少 method');
  }
  if (msg.jsonrpc !== '2.0') return rpcError(replyId, -32600, 'Invalid Request：jsonrpc 必须是 "2.0"');
  if (hasId && !validId(msg.id)) return rpcError(null, -32600, msg.id === null ? 'Invalid Request：id 不能为 null（不需要回应的通知请省略 id）' : 'Invalid Request：id 必须是字符串或数字');
  const { id, method } = msg;
  if (method.startsWith('notifications/')) {
    if (hasId) return rpcError(id, -32600, `Invalid Request：${method} 是通知，不能带 id`);
    if (method === 'notifications/cancelled') cancelCall(ctx, msg.params);
    return null;
  }
  if (!hasId) return null; // 没有 id 的就是通知：不回应，请求类方法也不执行
  const params = msg.params ?? {};
  if (!isObj(params)) return rpcError(id, -32602, 'Invalid params：params 必须是对象');
  try {
    let result;
    switch (method) {
      case 'initialize': {
        const v = SUPPORTED.includes(params.protocolVersion) ? params.protocolVersion : SUPPORTED[0];
        ctx.version = v;
        result = {
          protocolVersion: v,
          capabilities: { tools: { listChanged: false }, prompts: { listChanged: false }, resources: { listChanged: false, subscribe: false }, logging: {} },
          serverInfo: { name: NAME, title: 'Organic Chemistry Graph｜有机化学图解', version: VERSION },
          instructions: '有机化学机理图解、化学信息学分析与开源化学查询。写结构前用 analyze_molecule 核对 SMILES、analyze_functional_groups 查官能团/TPSA/IR/pKa、compare_molecules 对比两个结构；名称/文献物化/GHS 安全可用 name_to_smiles（OPSIN+PubChem）、lookup_compound、get_compound_safety、search_similar_compounds（OCG_OFFLINE=1 时禁用联网）。画机理先读 get_style_guide（弯箭头 from = 电子现在的位置，to = 去处；键 [A, B] 的电子去与别的原子 X 成键写 to: [B, X]），再写规格（有映射反应 SMILES 时可用 draft_mechanism 起草，缺箭头时用 suggest_arrows）→ verify_mechanism 改到全部通过 → build_mechanism_page。反应式缺小分子或要系数时用 balance_reaction；手上是 MOL / SDF / RXN 内容时用 read_structure_file 的 text。查已有专题用 list_topics / search / fetch。',
        };
        break;
      }
      case 'ping': result = {}; break;
      case 'tools/list': result = { tools: toolsFor(ctx.version) }; break;
      case 'tools/call': {
        // 只认 HANDLERS 自己的属性：'constructor'、'toString' 之类继承来的成员不是工具
        const h = typeof params.name === 'string' && Object.hasOwn(HANDLERS, params.name) ? HANDLERS[params.name] : null;
        if (!h) return rpcError(id, -32602, `Unknown tool: ${params.name}`);
        let a = params.arguments ?? {}, warning = null;
        if (!isObj(a)) return rpcError(id, -32602, 'Invalid params：arguments 必须是对象');
        // 参数不合格是工具执行错误（isError），不是协议错误：模型看得到，能照着改。这个模式下没列出的工具由处理函数自己说明
        const tool = TOOLS.find(t => t.name === params.name);
        if (tool) {
          try { ({ args: a, warning } = checkArgs(tool, a)); }
          catch (e) { if (!(e instanceof UserError)) throw e; result = fail(e.message); break; }
        }
        result = await callTool(params.name, a, signal); // 不会抛错：异常、超时都变成 isError 结果
        if (signal?.aborted) return null; // 已取消：不再回应
        if (warning) result = addWarning(result, warning);
        break;
      }
      case 'prompts/list': result = { prompts: PROMPTS }; break;
      case 'prompts/get': result = promptMessages(params.name, isObj(params.arguments) ? params.arguments : {}); break;
      case 'resources/list': result = { resources: RESOURCES() }; break;
      case 'resources/templates/list': result = { resourceTemplates: [{ uriTemplate: 'ocg://topics/{id}', name: 'topic', title: '专题 README', mimeType: 'text/markdown' }] }; break;
      case 'resources/read': {
        if (typeof params.uri !== 'string') return rpcError(id, -32602, 'Invalid params：uri 必须是字符串');
        const text = readResource(params.uri);
        if (text == null) return rpcError(id, -32002, 'Resource not found: ' + params.uri);
        result = { contents: [{ uri: params.uri, mimeType: 'text/markdown', text }] };
        break;
      }
      case 'logging/setLevel': result = {}; break;
      case 'completion/complete': result = { completion: { values: [], hasMore: false } }; break;
      default: return rpcError(id, -32601, `Method not found: ${method}`);
    }
    return rpcResult(id, result);
  } catch (e) {
    return rpcError(id, e instanceof UserError ? -32602 : -32603, e.message);
  }
}

const tick = () => new Promise(r => setTimeout(r, 0));
async function handleBody(body, ctx) {
  if (!Array.isArray(body)) {
    const ctl = openCall(ctx, body);
    try { return await handle(body, ctx, ctl?.signal); } finally { closeCall(ctx, body, ctl); }
  }
  if (!body.length) return rpcError(null, -32600, 'Invalid Request：批量请求不能是空数组');
  if (body.length > LIMITS.batch) return rpcError(null, -32600, `Invalid Request：批量请求最多 ${LIMITS.batch} 条，收到 ${body.length} 条`);
  const out = [], calls = body.map(m => openCall(ctx, m)); // 先全部登记：排在后面的也能取消
  for (const [i, m] of body.entries()) {
    const ctl = calls[i];
    try { const r = ctl?.signal.aborted ? null : await handle(m, ctx, ctl?.signal); if (r) out.push(r); } finally { closeCall(ctx, m, ctl); }
    await tick(); // 条与条之间让出事件循环，别的连接（健康检查、SSE 心跳）不用等整批做完
  }
  return out.length ? out : null;
}

// ───────── stdio ─────────
function startStdio() {
  let buf = '', queue = Promise.resolve();
  const ctx = newContext(), running = new Set();
  // 客户端先关了读端：再写会 EPIPE，安静退出
  process.stdout.on('error', e => { if (e.code !== 'EPIPE') log('stdout 出错：' + e.message); process.exit(e.code === 'EPIPE' ? 0 : 1); });
  const reply = res => process.stdout.write(JSON.stringify(res) + '\n');
  const answer = async msg => {
    try { const res = await handleBody(msg, ctx); if (res) reply(res); }
    catch (e) { log('处理消息出错：' + (e && e.stack || e)); reply(rpcError(null, -32603, 'Internal error')); }
  };
  // 消息按到达顺序开始处理。工具调用只管开始、不等做完（谁先算完谁先回，JSON-RPC 靠 id 对应），
  // 一个慢查询不会挡住 ping、取消通知和别的调用；其余消息很快，仍然依次答复
  const isCall = m => isObj(m) && m.method === 'tools/call';
  const processLine = raw => {
    const line = raw.replace(/\r$/, '');
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { reply(rpcError(null, -32700, 'Parse error')); return; }
    const done = answer(msg);
    if (!(Array.isArray(msg) ? msg.some(isCall) : isCall(msg))) return done;
    running.add(done);
    done.then(() => running.delete(done));
  };
  const enqueue = line => { queue = queue.then(() => processLine(line)); };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    let from = buf.length, i;
    buf += chunk;
    while ((i = buf.indexOf('\n', from)) >= 0) { enqueue(buf.slice(0, i)); buf = buf.slice(i + 1); from = 0; }
  });
  // 客户端关 stdin 是 MCP stdio 规定的关闭方式。不能立刻 process.exit：管道上的 stdout 是异步写的（macOS），
  // 排队的输出会被丢掉、大结果在 64 KiB 处截断。处理完剩下的消息后什么都不做，等 stdout 写完、事件循环空了自然退出
  process.stdin.on('end', () => { if (buf.trim()) enqueue(buf); buf = ''; queue = queue.then(() => Promise.all(running)).then(closePool); });
  if (args['--port'] || args['--host']) log('--port / --host 只在 --http 模式下有用；现在是 stdio 模式');
  log(`stdio 就绪 v${VERSION}；输出目录 ${outputDir()}`);
}

// ───────── HTTP：Streamable HTTP（/mcp）+ 旧版 SSE（/sse、/messages）─────────
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const sha256 = s => crypto.createHash('sha256').update(String(s), 'utf8').digest();
const csv = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean);
// 来源规范化：http/https 等用 URL.origin（小写、去默认端口）；chrome-extension:// 这类 URL.origin 是 'null'，按原文比较
const normOrigin = s => {
  const raw = String(s).trim().replace(/\/+$/, '');
  if (raw === '*' || raw === 'null') return raw;
  try { const o = new URL(raw).origin; return o !== 'null' ? o : raw.toLowerCase(); } catch { return raw.toLowerCase(); }
};
const isLoopbackName = h => h === 'localhost' || h.endsWith('.localhost') || h === '[::1]' || /^127(\.\d{1,3}){3}$/.test(h);
const isLoopbackOrigin = o => { try { const u = new URL(o); return (u.protocol === 'http:' || u.protocol === 'https:') && isLoopbackName(u.hostname); } catch { return false; } };
// "name[:port]" → { name, port }；IPv6 写成 [::1]:8848
const splitHost = h => { const m = /^(\[[0-9a-f:.]*\]|[^:\[\]]*)(?::(\d{1,5}))?$/i.exec(String(h).trim().toLowerCase()); return m && m[1] ? { name: m[1], port: m[2] ? +m[2] : null } : null; };

function startHttp() {
  const rawPort = args['--port'] ?? (process.env.PORT || '8848');
  if (!/^\d{1,5}$/.test(rawPort) || +rawPort > 65535) {
    log(`${args['--port'] != null ? '--port' : '环境变量 PORT'} 必须是 0–65535 的整数，收到 ${rawPort}。${USAGE}`);
    process.exitCode = 1;
    return;
  }
  const port = +rawPort;
  const bindHost = args['--host'] ?? (process.env.HOST || '127.0.0.1');
  const listenHost = bindHost.replace(/^\[(.*)\]$/, '$1');
  const loopback = /^(localhost|::1|127(\.\d{1,3}){3})$/i.test(listenHost);
  const token = process.env.OCG_TOKEN || '';
  const tokenDigest = token ? sha256(token) : null;
  const origins = csv(process.env.OCG_ALLOWED_ORIGINS).map(normOrigin), anyOrigin = origins.includes('*');
  const hostRules = csv(process.env.OCG_ALLOWED_HOSTS).map(r => {
    const x = r === '*' ? r : splitHost(r);
    if (!x) log(`忽略 OCG_ALLOWED_HOSTS 里看不懂的一项：${r}（只写主机名，可带 :端口，如 mcp.example.com、*.trycloudflare.com）`);
    return x;
  }).filter(Boolean), anyHost = hostRules.includes('*');
  const loopNames = new Set(['localhost', '127.0.0.1', '[::1]']);
  if (/^127\./.test(listenHost)) loopNames.add(listenHost);
  let actualPort = port;

  // DNS 重绑定防护：浏览器访问 http://evil.example:8848（解析到 127.0.0.1）时 Host 是 evil.example:8848。
  // 设了 OCG_TOKEN 就不查 Host：重绑定的网页拿不到令牌，过不了认证；而隧道 / 反向代理转发来的正是外部域名，查了反而用不了
  const hostAllowed = h => {
    if (h == null || anyHost || tokenDigest) return true; // HTTP/1.0 不带 Host：不是浏览器发的
    const x = splitHost(h);
    if (!x) return false;
    for (const r of hostRules) {
      const nameOk = r.name.startsWith('*.') ? x.name.endsWith(r.name.slice(1)) && x.name.length > r.name.length - 1 : x.name === r.name;
      if (nameOk && (r.port == null || r.port === x.port)) return true;
    }
    if (loopNames.has(x.name) && (x.port === actualPort || (x.port == null && actualPort === 80))) return true;
    return !loopback && !hostRules.length; // 监听公网地址又没配 OCG_ALLOWED_HOSTS：不知道外部域名，不检查
  };
  // 没有 Origin 的是非浏览器客户端，放行；浏览器来的只放行本机来源与 OCG_ALLOWED_ORIGINS
  const originAllowed = o => {
    if (o == null || anyOrigin) return true;
    const n = normOrigin(o);
    return origins.includes(n) || (n !== 'null' && isLoopbackOrigin(n));
  };
  // 只给放行的来源回显 Access-Control-Allow-Origin，不再发通配符 *
  const corsFor = req => (req.headers.origin ? { Vary: 'Origin', 'Access-Control-Allow-Origin': req.headers.origin, 'Access-Control-Expose-Headers': 'Mcp-Session-Id' } : { Vary: 'Origin' });
  const send = (res, code, obj, headers = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(obj == null ? '' : JSON.stringify(obj));
  };
  const noted = new Set();
  const note = msg => { if (noted.size < 100 && !noted.has(msg)) { noted.add(msg); log(msg); } };

  const authed = (req, url) => {
    if (!tokenDigest) return true;
    // 认证方案名不区分大小写（RFC 9110 §11.1）
    const m = /^bearer[ \t]+(.+)$/i.exec(req.headers.authorization || '');
    const given = m ? m[1].trim() : url.searchParams.get('token') || '';
    // 比较两个定长 SHA-256 摘要：字节长度永远相等，timingSafeEqual 不会抛错，也不泄露令牌长度
    return crypto.timingSafeEqual(sha256(given), tokenDigest);
  };
  const readBody = req => new Promise((resolve, reject) => {
    const tooBig = () => new HttpError(413, `请求体超过 ${LIMITS.body} 字节`);
    if (+req.headers['content-length'] > LIMITS.body) return reject(tooBig());
    let n = 0, done = false;
    const parts = [];
    req.on('data', c => { if (done) return; n += c.length; if (n > LIMITS.body) { done = true; reject(tooBig()); } else parts.push(c); });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(parts).toString('utf8')); } });
    req.on('error', e => { if (!done) { done = true; reject(e); } });
  });

  const sse = new Map();
  async function route(req, res) {
    const host = req.headers.host, origin = req.headers.origin;
    if (!hostAllowed(host)) {
      note(`拒绝 Host: ${host}（没设 OCG_TOKEN 时只接受本机 Host；经隧道 / 反向代理访问请设置 OCG_TOKEN，或把外部域名加进 OCG_ALLOWED_HOSTS）`);
      return send(res, 403, { error: 'forbidden host', detail: `不接受 Host: ${host}。没设 OCG_TOKEN 时只接受本机地址（防 DNS 重绑定）。经隧道 / 反向代理访问时，请设置 OCG_TOKEN（推荐：设了令牌就不再检查 Host，客户端带 Authorization: Bearer <令牌>），或把外部域名加进 OCG_ALLOWED_HOSTS，或让代理把 Host 改写成 127.0.0.1:${actualPort}` });
    }
    if (!originAllowed(origin)) {
      note(`拒绝来源 ${origin}（需要浏览器跨域调用时，把它加进 OCG_ALLOWED_ORIGINS）`);
      return send(res, 403, { error: 'forbidden origin', detail: `不接受来源 ${origin}。需要浏览器跨域调用时，请把它加进 OCG_ALLOWED_ORIGINS` }, { Vary: 'Origin' });
    }
    const cors = corsFor(req);
    const reply = (code, obj, headers = {}) => send(res, code, obj, { ...cors, ...headers });
    let url;
    // 只把请求目标当路径解析：'//' 之类会让 new URL(req.url, base) 抛错，'//evil/mcp' 会被当成主机名
    try { url = new URL(req.url.startsWith('/') ? 'http://localhost' + req.url : req.url); } catch { return reply(400, { error: 'bad request target' }); }
    if (req.method === 'OPTIONS') {
      const h = { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID', 'Access-Control-Max-Age': '600' };
      if (origin && req.headers['access-control-request-private-network'] === 'true') h['Access-Control-Allow-Private-Network'] = 'true';
      res.writeHead(204, h);
      return res.end();
    }
    if (url.pathname === '/' || url.pathname === '/health') {
      // 设了令牌又没带令牌：只回“活着”，不回版本与工具列表（设了令牌就不查 Host，重绑定的网页也能访问到这里）
      if (tokenDigest && !authed(req, url)) return reply(200, { ok: true });
      return reply(200, { ok: true, name: NAME, version: VERSION, endpoints: { streamableHttp: '/mcp', sse: '/sse' }, tools: TOOLS.map(t => t.name) });
    }
    // 以下所有端点（/mcp、/sse、/messages 以及未知路径）都要过令牌
    if (!authed(req, url)) return reply(401, { error: 'unauthorized' }, { 'WWW-Authenticate': 'Bearer' });
    const NONE = Symbol('none');
    const readJson = async () => {
      let text;
      try { text = await readBody(req); } catch (e) { if (e instanceof HttpError) { reply(e.status, rpcError(null, -32600, e.message), { Connection: 'close' }); return NONE; } throw e; }
      try { return JSON.parse(text); } catch { reply(400, rpcError(null, -32700, 'Parse error')); return NONE; }
    };
    if (url.pathname === '/mcp') {
      if (req.method === 'GET') return reply(405, { error: '本服务器无状态，不提供服务器推送流；请用 POST' }, { Allow: 'POST' });
      // MCP-Protocol-Version 带了就必须是支持的版本，否则 400；没带按规范当成 2025-03-26。
      // initialize 不查：版本在它的正文里协商，更新的客户端正是靠它退回到我们支持的版本。
      // 错误码用 -32000：2026-07-28 版的客户端看到 -32022 会以为这是新式服务器，就不再退回 initialize 握手了
      const version = req.headers['mcp-protocol-version']?.trim();
      const versionOk = version == null || SUPPORTED.includes(version);
      const badVersion = id => reply(400, rpcError(id, -32000, `Bad Request: Unsupported protocol version ${clip(String(version), 40)} (supported versions: ${SUPPORTED.join(', ')})`));
      if (req.method === 'DELETE') return versionOk ? reply(200, null) : badVersion(null);
      if (req.method !== 'POST') return reply(405, null, { Allow: 'POST' });
      const body = await readJson();
      if (body === NONE) return;
      if (!versionOk && !asList(body).some(m => isObj(m) && m.method === 'initialize')) return badVersion(isObj(body) && validId(body.id) ? body.id : null);
      const out = await handleBody(body, newContext(versionOk ? version : null, null));
      if (!out) { res.writeHead(202, cors); return res.end(); }
      return reply(200, out);
    }
    if (url.pathname === '/sse' && req.method === 'GET') {
      const sid = crypto.randomUUID();
      res.on('error', () => {});
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', ...cors });
      const q = token && url.searchParams.get('token') ? `&token=${encodeURIComponent(url.searchParams.get('token'))}` : '';
      res.write(`event: endpoint\ndata: /messages?sessionId=${sid}${q}\n\n`);
      const ping = setInterval(() => { if (!res.destroyed) res.write(': ping\n\n'); }, 25000);
      sse.set(sid, { stream: res, ctx: newContext() });
      req.on('close', () => { clearInterval(ping); sse.delete(sid); });
      return;
    }
    if (url.pathname === '/messages' && req.method === 'POST') {
      const session = sse.get(url.searchParams.get('sessionId'));
      if (!session) return reply(404, { error: 'unknown sessionId' });
      const { stream, ctx } = session;
      const body = await readJson();
      if (body === NONE) return;
      res.writeHead(202, cors);
      res.end('Accepted');
      const out = await handleBody(body, ctx);
      if (out && !stream.destroyed && !stream.writableEnded) stream.write(`event: message\ndata: ${JSON.stringify(out)}\n\n`);
      return;
    }
    reply(404, { error: 'not found' });
  }

  const server = http.createServer((req, res) => {
    // 任何请求都不能让进程因为未处理的 rejection 退出
    route(req, res).catch(e => {
      log('请求处理出错：' + (e && e.stack || e));
      if (!res.headersSent) send(res, 500, rpcError(null, -32603, 'Internal error'));
      else res.destroy();
    });
  });
  server.on('error', e => { log(`HTTP 出错：${e.message}`); if (!server.listening) process.exit(1); });
  server.listen(port, listenHost, () => {
    actualPort = server.address().port;
    const shown = listenHost.includes(':') ? `[${listenHost}]` : listenHost;
    log(`HTTP 就绪 http://${shown}:${actualPort}/mcp （SSE：/sse）v${VERSION}`);
    if (!loopback && !token) log('警告：监听非本机地址但没有设置 OCG_TOKEN');
    if (token && hostRules.length) log('已设置 OCG_TOKEN：不再检查 Host，OCG_ALLOWED_HOSTS 不起作用（令牌已能挡住 DNS 重绑定）');
  });
}

if (IS_WORKER) workerMain();
else if (args.error) { log(args.error); process.exitCode = 1; }
else if (args['--version']) { process.stdout.write(VERSION + '\n'); process.exit(0); }
else if (args['--help']) {
  process.stdout.write(`organic-chemistry-graph-mcp ${VERSION}\n  stdio：node server.mjs [--stdio]\n  HTTP ：node server.mjs --http [--port 8848] [--host 127.0.0.1]\n  工具 ：${TOOLS.map(t => t.name).join(', ')}\n`);
  process.exit(0);
} else if (HTTP_MODE) startHttp(); else startStdio();
