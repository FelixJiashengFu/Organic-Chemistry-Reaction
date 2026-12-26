// 生成独立 App：
//   dist/app/Organic-Chemistry-Graph.html   单文件离线版（浏览器双击即开）
//   dist/macos/Organic Chemistry Graph.app  macOS 原生窗口版（--mac，仅在 macOS 上；另出 .zip 与 .dmg）
// 界面源码在 app/（template.html、app.css、i18n.js、online.js、app.js、macos/），引擎来自 core/，专题页来自 topics/。
// 运行：node tools/build-app.mjs [--mac] [--out DIR]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATS_EN, TOPICS_EN, DEMO_LABELS_EN, specInEnglish, coverInEnglish } from '../app/catalog-en.mjs';
import { editorPayload } from './embed-reshiki.mjs';
import { listTopics } from './topic-facts.mjs';
import { practiceScript } from './practice-bundle.mjs';
import { createDeck } from '../practice/model.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lf = s => s.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
const read = p => lf(fs.readFileSync(path.join(root, p), 'utf8'));

// ── 引擎打包：每个 core 模块包成一个函数作用域，import 换成从注册表取，export 收集成返回值 ──
export const CORE_ORDER = ['elements', 'smiles', 'map-equivalence', 'ring-mapping', 'mapping', 'chem', 'layout', 'svg', 'descriptors', 'reaction', 'mechanism', 'page', 'cdxml', 'molfile', 'balance'];
export function bundleCore(order = CORE_ORDER) {
  const parts = order.map(name => {
    let src = read(`core/${name}.js`);
    const names = [];
    src = src.replace(/^import\s*\{([^}]*)\}\s*from\s*['"]\.\/([\w-]+)\.js['"];?[ \t]*$/gm, (_, list, mod) => {
      if (!order.includes(mod) || order.indexOf(mod) >= order.indexOf(name)) throw new Error(`core/${name}.js 依赖的 ${mod}.js 不在它之前`);
      return `const {${list.replace(/\s+as\s+/g, ': ')}} = __ocg[${JSON.stringify(mod)}];`;
    });
    src = src.replace(/^export\s+((?:async\s+)?function\*?|const|let|class)\s+([\w$]+)/gm, (_, kw, id) => { names.push(id); return `${kw} ${id}`; });
    if (/^\s*(import|export)\b/m.test(src)) throw new Error(`core/${name}.js 里还有无法处理的 import / export`);
    return `// ── core/${name}.js ──\n__ocg[${JSON.stringify(name)}] = (function () {\n${src}\nreturn { ${names.join(', ')} };\n})();`;
  });
  return `var __ocg = {};\n${parts.join('\n')}\nvar OCGLib = Object.assign({}, ${order.map(n => `__ocg[${JSON.stringify(n)}]`).join(', ')});\nOCGLib.VERSION = ${JSON.stringify(pkgVersion())};`;
}
function pkgVersion() { return JSON.parse(read('package.json')).version; }

// ── 图标（24 网格、描边）──
const P = {
  pen: '<path d="m14.5 5.5 4 4M4 20l4.4-1 12-12a1.6 1.6 0 0 0 0-2.2l-1.2-1.2a1.6 1.6 0 0 0-2.2 0l-12 12L4 20Z"/>',
  folder: '<path d="M3 7V5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 3h18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  home: '<path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>',
  hex: '<path d="M12 3.2 19.6 7.6v8.8L12 20.8 4.4 16.4V7.6z"/><circle cx="12" cy="12" r="3.6"/>',
  atom: '<circle cx="6" cy="7" r="2.2"/><circle cx="18" cy="7" r="2.2"/><circle cx="12" cy="17.6" r="2.2"/><path d="M8.2 7h7.6M7.2 8.9l3.6 6.7M16.8 8.9l-3.6 6.7"/>',
  rxn: '<path d="M4 9h15l-3.5-3.5M20 15H5l3.5 3.5"/>',
  arrow: '<path d="M5 19c0-7.5 5-13 12.5-13"/><path d="m14 3 3.6 3-3 3.7"/>',
  practice: '<circle cx="12" cy="12" r="9"/><path d="M7 14a6 6 0 0 1 10-4m-4 1 4-1-1-4"/><circle cx="7" cy="16" r="1"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.7v.1"/>',
  right: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  left: '<path d="M19 12H5m5-5-5 5 5 5"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  downarr: '<path d="m6 9 6 6 6-6"/>',
  down: '<path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  ext: '<path d="M14 4.5h5.5V10M19.5 4.5 11 13M17 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1H10"/>',
  check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.3 2.4 3.5 5.2 3.5 8.5s-1.2 6.1-3.5 8.5c-2.3-2.4-3.5-5.2-3.5-8.5s1.2-6.1 3.5-8.5z"/>',
  spark: '<path d="M11 3.5 12.9 9l5.6 1.9-5.6 1.9L11 18.3l-1.9-5.5-5.6-1.9L9.1 9z"/><path d="M18.5 15.2l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z"/>',
};
const icon = (k, size = 18, sw = 1.7) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[k]}</svg>`;
const ICONS = Object.fromEntries(Object.keys(P).map(k => [k, icon(k, k === 'check' || k === 'x' ? 14 : 18, k === 'check' || k === 'x' ? 2.2 : 1.7)]));
ICONS.longArrow = '<svg width="56" height="20" viewBox="0 0 56 20" aria-hidden="true"><path d="M2 10h50m-7-6 7 6-7 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function logo(suffix) {
  return read('docs/assets/logo.svg')
    .replace(/<title>[\s\S]*?<\/title>\s*/, '')
    .replace(/<!--[\s\S]*?-->\s*/g, '')
    .replace(/ocg-(tile|glow)/g, `ocg-$1-${suffix}`)
    .replace(/<svg ([^>]*?)role="img" aria-label="[^"]*"/, '<svg class="logo" aria-hidden="true" $1')
    .replace(/\n\s*/g, ' ').trim();
}

// ── 专题清单（界面文字；核验数从各专题的规格或 verification.json 现算）──
const CATS = { synth: '合成路线', subst: '取代与消除', carbonyl: '羰基化学', arom: '芳香与周环', alkene: '烯烃加成', rad: '自由基与重排' };
export const TOPICS = [
  { id: 'fischer-esterification', cat: 'carbonyl', short: 'Fischer 酯化', title: 'PADPED 六步：乙酸 + 乙醇 → 乙酸乙酯', subtitle: '酸催化的加成–消除：质子化、四面体中间体、质子转移与脱水。', kind: '分步机理', coverFrame: 1, keywords: 'fischer 酯化 padped 乙酸 乙醇 乙酸乙酯 四面体中间体 酸催化 18o' },
  { id: 'birch-anisic-acid-steps', cat: 'synth', short: 'Birch 还原–烷基化', title: '羧基领路，甲氧基伪装成酮', subtitle: '邻甲氧基苯甲酸 → 2-丁基环己-2-烯酮：Birch 还原、烷基化、烯醇醚水解与脱羧。', kind: '分步机理 · 11 帧', cover: 'COc1ccccc1C(=O)O>>CCCCC1=CCCCC1=O', keywords: 'birch 还原 烷基化 邻甲氧基苯甲酸 烯醇醚 水解 脱羧 互变异构' },
  { id: 'birch-anisic-acid-animation', cat: 'synth', short: 'Birch 路线动画', title: '同一条路线，让分子自己动', subtitle: 'Birch 还原–烷基化的 2D 逐幕动画：键的断裂与生成连续插值，每一幕守恒核验。', kind: '2D 动画 · 13 幕', cover: 'CCCCC1=CCCCC1=O', coverHl: { 1: 'purple' }, keywords: 'birch 2d 动画 插值 守恒 邻甲氧基苯甲酸' },
  { id: 'ruo4-phenyl-to-cooh', cat: 'synth', short: 'RuO₄ 芳环降解', title: '把苯环拆成羧基', subtitle: '环己基苯 → 环己甲酸：RuCl₃ / NaIO₄ 体系逐步氧化降解芳环，附 3D 动画。', kind: '分步机理 + 3D 动画', cover: 'C1CCCCC1c1ccccc1>>OC(=O)C1CCCCC1', keywords: 'ruo4 rucl3 naio4 sharpless 环己基苯 环己甲酸 3d 氧化' },
  { id: 'aldol-condensation', cat: 'carbonyl', short: '羟醛缩合', title: '烯醇负离子与 E1cb 脱水', subtitle: '乙醛 → 巴豆醛：碱夺 α-H、亲核加成、质子转移与 E1cb 消除。', kind: '分步机理', coverFrame: 1, keywords: 'aldol 羟醛 缩合 乙醛 巴豆醛 烯醇负离子 e1cb 脱水 共轭' },
  { id: 'eas-bromination', cat: 'arom', short: '苯的溴代', title: '亲电芳香取代：苯的 FeBr₃ 催化溴代', subtitle: 'Br₂ 被 FeBr₃ 活化，π 电子进攻生成 Wheland 中间体，再失去质子复芳构化。', kind: '分步机理', coverFrame: 1, keywords: 'eas 亲电芳香取代 苯 溴代 febr3 br2 wheland 芳鎓离子' },
  { id: 'diels-alder', cat: 'arom', short: 'Diels–Alder', title: '[4+2] 协同环加成：丁二烯 + 丙烯醛', subtitle: 's-cis 构象的双烯与亲双烯体一步成环，三根弯箭头同时发生。', kind: '分步机理', coverFrame: 1, keywords: 'diels alder 环加成 4+2 丁二烯 丙烯醛 s-cis 协同 周环' },
  { id: 'alkene-hbr-addition', cat: 'alkene', short: '烯烃 + HBr', title: '烯烃亲电加成与马氏规则', subtitle: '丙烯 + HBr → 2-溴丙烷：π 键质子化生成更稳定的仲碳正离子，再被 Br⁻ 捕获。', kind: '分步机理', coverFrame: 0, keywords: '烯烃 亲电加成 丙烯 hbr 2-溴丙烷 马氏规则 markovnikov 碳正离子' },
  { id: 'sn2-azide-inversion', cat: 'subst', short: 'SN2 与构型翻转', title: '背面进攻，Walden 翻转', subtitle: '(R)-2-溴丁烷 + N₃⁻ → (S)-2-叠氮丁烷：C–N 键生成与 C–Br 键断裂同步，R 变成 S。', kind: '分步机理', coverFrame: 0, keywords: 'sn2 双分子亲核取代 叠氮 背面进攻 构型翻转 walden 2-溴丁烷 立体化学' },
  { id: 'sn1-tert-butyl-bromide', cat: 'subst', short: 'SN1 溶剂解', title: '先电离，再捕获', subtitle: '叔丁基溴 + 水 → 叔丁醇：C–Br 键慢速异裂，水捕获碳正离子，再去质子。', kind: '分步机理', coverFrame: 1, keywords: 'sn1 单分子亲核取代 溶剂解 叔丁基溴 叔丁醇 碳正离子 消旋' },
  { id: 'e2-anti-elimination', cat: 'subst', short: 'E2 消除', title: '反式共平面与立体专一', subtitle: 'meso-1,2-二溴-1,2-二苯乙烷 → (E)-1-溴-1,2-二苯乙烯：三根箭头一步走完，底物构型决定 E / Z。', kind: '分步机理', coverFrame: 0, keywords: 'e2 双分子消除 反式共平面 立体专一 meso 内消旋 zaitsev hofmann 二苯乙烯' },
  { id: 'e1-dehydration', cat: 'subst', short: 'E1 脱水', title: '三级醇在酸中失水', subtitle: '1-甲基环己醇 → 1-甲基环己烯：质子化、失水、再按 Zaitsev 规则失去 β-氢。', kind: '分步机理', coverFrame: 2, keywords: 'e1 单分子消除 脱水 1-甲基环己醇 1-甲基环己烯 zaitsev 碳正离子' },
  { id: 'epoxide-opening-acid', cat: 'subst', short: '环氧酸性开环', title: '进攻取代较多的碳', subtitle: '2,2-二甲基环氧乙烷 + 甲醇：质子化后，甲醇从离去氧的背面进攻三级碳。', kind: '分步机理', coverFrame: 1, keywords: '环氧化物 开环 酸性 区域选择 甲醇 环张力 epoxide oxirane' },
  { id: 'grignard-addition', cat: 'carbonyl', short: 'Grignard 加成', title: '碳亲核试剂遇上羰基', subtitle: 'CH₃MgBr + 苯甲醛 → 1-苯基乙醇：形成 C–C 键，得到烷氧基镁，再单独加酸水后处理。', kind: '分步机理', coverFrame: 0, keywords: 'grignard 格氏试剂 甲基溴化镁 苯甲醛 1-苯基乙醇 亲核加成 有机金属' },
  { id: 'wittig-olefination', cat: 'carbonyl', short: 'Wittig 反应', title: '把 C=O 换成 C=C', subtitle: '叶立德 + 苯甲醛 → 苯乙烯：[2+2] 成氧磷杂四元环，逆 [2+2] 放出烯烃与 Ph₃P=O。', kind: '分步机理', coverFrame: 2, keywords: 'wittig 叶立德 鏻盐 三苯基膦 氧磷杂环丁烷 苯乙烯 烯基化' },
  { id: 'claisen-condensation', cat: 'carbonyl', short: 'Claisen 缩合', title: '两分子酯变成 β-酮酯', subtitle: '2 乙酸乙酯 → 乙酰乙酸乙酯：烯醇负离子、加成–消除，最后的去质子拉动平衡。', kind: '分步机理', coverFrame: 1, keywords: 'claisen 缩合 乙酸乙酯 乙酰乙酸乙酯 β-酮酯 烯醇负离子 乙醇钠 dieckmann' },
  { id: 'michael-addition', cat: 'carbonyl', short: 'Michael 加成', title: '共轭加成到 β 碳', subtitle: '丙二酸二乙酯 + 甲基乙烯基酮：稳定的碳负离子做 1,4-加成，得到 1,5-二羰基化合物。', kind: '分步机理', coverFrame: 1, keywords: 'michael 共轭加成 1,4-加成 丙二酸二乙酯 甲基乙烯基酮 mvk robinson' },
  { id: 'cannizzaro-reaction', cat: 'carbonyl', short: 'Cannizzaro 歧化', title: '负氢从一个醛转到另一个醛', subtitle: '2 苯甲醛 + HO⁻ → 苯甲酸根 + 苯甲醇：负氢直接转移，一半被氧化，一半被还原。', kind: '分步机理', coverFrame: 1, keywords: 'cannizzaro 歧化 苯甲醛 苯甲酸 苯甲醇 负氢转移 浓碱' },
  { id: 'friedel-crafts-acylation', cat: 'arom', short: 'F–C 酰基化', title: '酰基正离子与芳鎓离子', subtitle: '苯 + 乙酰氯 / AlCl₃ → 苯乙酮：酰基正离子不重排，产物会占住 AlCl₃。', kind: '分步机理', coverFrame: 2, keywords: 'friedel crafts 傅克 酰基化 苯 乙酰氯 苯乙酮 alcl3 酰基正离子 芳鎓离子 eas' },
  { id: 'hydroboration-oxidation', cat: 'alkene', short: '硼氢化–氧化', title: '反马氏水合', subtitle: '丙烯 → 1-丙醇：B–H 协同加成，随后碳从硼迁移到氧。', kind: '分步机理', coverFrame: 0, keywords: '硼氢化 氧化 丙烯 1-丙醇 反马氏 同面加成 硼烷 过氧化氢 1,2-迁移' },
  { id: 'radical-bromination', cat: 'rad', short: '自由基溴代', title: '链式反应，一次一个电子', subtitle: '异丁烷 + Br₂（光照）→ 叔丁基溴：引发、链增长与终止，用单电子箭头画出。', kind: '分步机理', coverFrame: 1, keywords: '自由基 溴代 链式反应 引发 链增长 终止 均裂 异丁烷 单电子箭头 fishhook' },
  { id: 'beckmann-rearrangement', cat: 'rad', short: 'Beckmann 重排', title: '与 –OH 反位的基团迁移', subtitle: '(E)-苯乙酮肟 → 乙酰苯胺：芳基迁移到氮上，同时失水，水再加到腈鎓离子上。', kind: '分步机理', coverFrame: 1, keywords: 'beckmann 重排 肟 苯乙酮肟 乙酰苯胺 腈鎓离子 己内酰胺 1,2-迁移' },
];
const FEATURED = ['fischer-esterification', 'birch-anisic-acid-steps', 'diels-alder'];
const STAGE_TOPIC = 'fischer-esterification';
const DEMOS = [
  { id: 'sn2-demo', label: 'SN2 取代', spec: {
    id: 'sn2-demo', title: 'SN2 亲核取代：HO⁻ + CH₃Br → CH₃OH + Br⁻', highlight: { 1: 'purple', 2: 'teal', 3: 'amber' },
    frames: [
      { title: '背面进攻与协同离去', layer: 'literature', caption: 'HO⁻ 进攻 C2，同时 C2–Br3 键异裂，电子交给离去基团 Br3。', species: [{ id: 'oh', smiles: '[OH-:1]', label: 'HO⁻' }, { id: 'mebr', smiles: '[CH3:2][Br:3]', label: '溴甲烷' }], arrows: [{ from: 'oh:1', to: 'mebr:2' }, { from: ['mebr:2', 'mebr:3'], to: 'mebr:3' }] },
      { title: '产物：甲醇 + Br⁻', layer: 'exact', caption: '构型翻转，电荷守恒。', species: [{ id: 'meoh', smiles: '[CH3:2][OH:1]', label: '甲醇' }, { id: 'br', smiles: '[Br-:3]', label: 'Br⁻' }] },
    ] } },
  { id: 'reversed-arrow-demo', label: '错误示范：箭头画反', spec: {
    id: 'reversed-arrow-demo', title: '错误示范：把 SN2 的弯箭头画反了', highlight: { 1: 'purple', 2: 'teal', 3: 'amber' },
    frames: [
      { title: '箭头从碳指向氧（反了）', layer: 'literature', caption: '电子应从富电子的 HO⁻ 流向缺电子的碳。核验会指出这一帧的电子账对不上。', species: [{ id: 'oh', smiles: '[OH-:1]', label: 'HO⁻' }, { id: 'mebr', smiles: '[CH3:2][Br:3]', label: '溴甲烷' }], arrows: [{ from: ['mebr:2', 'mebr:3'], to: 'oh:1' }] },
      { title: '产物：甲醇 + Br⁻', layer: 'exact', caption: '产物没错，错的是箭头。', species: [{ id: 'meoh', smiles: '[CH3:2][OH:1]', label: '甲醇' }, { id: 'br', smiles: '[Br-:3]', label: 'Br⁻' }] },
    ] } },
];

// 专题页里引用的相对图片换成 data URL，单文件里也能显示
function inlineAssets(html, dir) {
  return html.replace(/(src|href)="(\.\/[^"#?]+\.(png|jpe?g|svg|webp|gif))"/g, (m, attr, rel, ext) => {
    const p = path.join(dir, rel);
    if (!fs.existsSync(p)) return m;
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', webp: 'image/webp', gif: 'image/gif' }[ext];
    return `${attr}="data:${mime};base64,${fs.readFileSync(p).toString('base64')}"`;
  });
}

async function topicData(L) {
  const out = [];
  for (const t of TOPICS) {
    const dir = path.join(root, 'topics', t.id);
    const html = inlineAssets(lf(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')), dir);
    const specPath = path.join(dir, 'spec.json');
    const spec = fs.existsSync(specPath) ? JSON.parse(fs.readFileSync(specPath, 'utf8')) : null;
    const cdxPath = path.join(dir, `${t.id}.cdxml`);
    const cdxml = fs.existsSync(cdxPath) ? lf(fs.readFileSync(cdxPath, 'utf8')) : null;
    const en = { ...TOPICS_EN[t.id] };
    let checks, kind = t.kind, cover;
    if (spec) {
      const rep = L.verifyMechanism(spec);
      if (!rep.ok) throw new Error(`专题 ${t.id} 的规格未通过核验`);
      checks = `${rep.summary.passed}/${rep.summary.total}`;
      kind = `${t.kind} · ${spec.frames.length} 帧`;
      en.kind = `${en.kind} · ${spec.frames.length} frames`;
      const at = t.coverFrame ?? 0;
      cover = rep.frames[at].svg;
      const specEn = specInEnglish(spec);
      if (specEn) en.spec = specEn;
      const repEn = L.verifyMechanism(specEn || coverInEnglish(spec, at));
      if (!repEn.ok || repEn.summary.passed !== rep.summary.passed) throw new Error(`专题 ${t.id} 的英文规格核验结果与中文版不同`);
      en.cover = repEn.frames[at].svg;
    } else {
      const v = JSON.parse(fs.readFileSync(path.join(dir, 'verification.json'), 'utf8'));
      checks = `${v.passed}/${v.total}`;
      const v3 = path.join(dir, 'verification-3d.json');
      if (fs.existsSync(v3)) { const w = JSON.parse(fs.readFileSync(v3, 'utf8')); checks += ` · ${w.passed}/${w.total}`; }
      const [l, r] = t.cover.split('>>');
      const draw = s => L.renderMolecule(s, { bondLength: r ? 24 : 30, highlight: t.coverHl || {} });
      cover = r ? `<div class="rx"><div>${draw(l)}</div><span class="arr">→</span><div>${draw(r)}</div></div>` : draw(l);
    }
    out.push({ id: t.id, cat: t.cat, short: t.short, title: t.title, subtitle: t.subtitle, kind, keywords: t.keywords, checks, cover, html, spec, cdxml, en });
  }
  return out;
}

// 把 JSON 放进 <script type="application/json">：只需挡住 </script 与 <!--
const scriptJSON = v => JSON.stringify(v).replace(/<\//g, '<\\/').replace(/<!--/g, '\\u003c!--');

export async function buildAppHTML({ kit = false, schemes = {} } = {}) {
  const L = await import(pathToFileURL(path.join(root, 'core/index.js')).href);
  const { externalResources } = await import(pathToFileURL(path.join(root, 'core/page.js')).href);
  const version = pkgVersion();
  const build = new Date().toISOString().slice(0, 10);
  const topics = await topicData(L);
  const practiceIds = new Set(createDeck(L, topics).map(entry => entry.topic.id));
  for (const topic of topics) topic.practice = practiceIds.has(topic.id);
  const absent = listTopics(root).filter(x => !topics.some(t => t.id === x.id)).map(x => x.id);
  if (absent.length) throw new Error('topics/ 里有专题没写进 TOPICS：' + absent.join(', '));
  // 模型起草规格时读的格式说明与约定（与 Skill 同一份）
  const aiGuide = ['spec-format.md', 'conventions.md'].map(f => lf(read('skills/organic-chemistry-graph/references/' + f)).trim()).join('\n\n');
  const demos = DEMOS.map(d => ({ ...d, en: { label: DEMO_LABELS_EN[d.id], spec: specInEnglish(d.spec) } }));
  const reactionModel = JSON.parse(read('skills/organic-chemistry-graph/assets/reaction-model.json'));
  reactionModel.labels = JSON.parse(read('app/reaction-labels.json'));
  const data = { version, build, kit, schemes, cats: CATS, catsEn: CATS_EN, topics, featured: FEATURED, stageTopic: STAGE_TOPIC, demos, icons: ICONS, aiGuide, reactionModel };
  const favicon = 'data:image/svg+xml,' + encodeURIComponent(read('docs/assets/logo.svg').replace(/\n\s*/g, ' '));
  let n = 0;
  let html = read('app/template.html')
    .replace('/*__CSS__*/', () => [read('app/app.css'), read('app/glass.css'), read('app/mapping-inspector.css'), read('practice/trainer.css')].join('\n')
      .replace(/__ART_(surface|ethanol)__/g, (_, file) => 'data:image/svg+xml;base64,' + Buffer.from(read('app/' + file + '.svg')).toString('base64')))
    .replace('__DATA__', () => scriptJSON(data))
    .replace('/*__LIB__*/', () => bundleCore().replace(/<\/script/gi, '<\\/script'))
    .replace('/*__APP__*/', () => [practiceScript(), ...['i18n', 'online', 'editor', 'mapping-inspector', 'app'].map(f => read(`app/${f}.js`))].join('\n').replace(/<\/script/gi, '<\\/script'))
    .replace('__FAVICON__', () => favicon)
    .replace(/__LOGO__/g, () => logo(++n))
    .replace(/__VERSION__/g, version)
    .replace(/__BUILD__/g, build)
    .replace(/__TOPICS__/g, topics.length)
    .replace(/__I_([A-Z]+)__/g, (_, k) => { const key = k.toLowerCase(); if (!ICONS[key]) throw new Error('没有图标 ' + k); return ICONS[key]; });
  const left = html.match(/__(?:CSS|DATA|LIB|APP|FAVICON|LOGO|VERSION|BUILD|TOPICS|I_[A-Z]+)__/);
  if (left) throw new Error('模板里还有没替换的占位符：' + left[0]);
  const ext = externalResources(html);
  if (ext.length) throw new Error('App 引用了在线资源：' + ext.join(', '));
  // Insert the large, already encoded binary payload last to keep template passes cheap.
  html = html.replace('<!--__EDITOR_PAYLOAD__-->', editorPayload);
  return { html, version, build, topics: topics.length };
}

// ── macOS 外壳 ──
function sh(cmd, args, opts = {}) { return execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts }).toString(); }

function buildIcon(work) {
  const iconset = path.join(work, 'AppIcon.iconset');
  fs.mkdirSync(iconset, { recursive: true });
  const src = path.join(work, 'icon-1024.png');
  sh('swift', [path.join(root, 'app/macos/render-icon.swift'), path.join(root, 'app/macos/AppIcon.svg'), src]);
  for (const s of [16, 32, 128, 256, 512]) {
    sh('sips', ['-z', String(s), String(s), src, '--out', path.join(iconset, `icon_${s}x${s}.png`)]);
    sh('sips', ['-z', String(s * 2), String(s * 2), src, '--out', path.join(iconset, `icon_${s}x${s}@2x.png`)]);
  }
  const icns = path.join(work, 'AppIcon.icns');
  sh('iconutil', ['-c', 'icns', iconset, '-o', icns]);
  return icns;
}

export function buildMacApp(html, version, outDir) {
  if (process.platform !== 'darwin') throw new Error('macOS App 只能在 macOS 上构建');
  const name = 'Organic Chemistry Graph';
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-mac-'));
  const app = path.join(outDir, `${name}.app`);
  fs.rmSync(app, { recursive: true, force: true });
  const contents = path.join(app, 'Contents');
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
  fs.mkdirSync(path.join(contents, 'Resources'), { recursive: true });
  // 通用二进制：arm64 + x86_64，最低 macOS 13
  const bins = [];
  for (const arch of ['arm64', 'x86_64']) {
    const out = path.join(work, `ocg-${arch}`);
    sh('xcrun', ['swiftc', '-O', '-swift-version', '5', '-parse-as-library', '-target', `${arch}-apple-macos13.0`, '-o', out, path.join(root, 'app/macos/main.swift')]);
    bins.push(out);
  }
  const exe = path.join(contents, 'MacOS', 'OrganicChemistryGraph');
  sh('lipo', ['-create', ...bins, '-output', exe]);
  fs.copyFileSync(buildIcon(work), path.join(contents, 'Resources', 'AppIcon.icns'));
  fs.writeFileSync(path.join(contents, 'Resources', 'index.html'), html);
  for (const f of ['LICENSE', 'LICENSE-CC-BY-SA-4.0.txt', 'LICENSING']) fs.copyFileSync(path.join(root, f), path.join(contents, 'Resources', f));
  fs.writeFileSync(path.join(contents, 'Info.plist'), read('app/macos/Info.plist').replace(/__VERSION__/g, version));
  fs.writeFileSync(path.join(contents, 'PkgInfo'), 'APPL????');
  sh('codesign', ['--force', '--deep', '--sign', '-', app]);
  sh('codesign', ['--verify', '--deep', '--strict', app]);

  const base = `Organic-Chemistry-Graph-${version}-macOS`;
  const zip = path.join(outDir, `${base}.zip`);
  fs.rmSync(zip, { force: true });
  sh('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip]);
  // DMG：App + 应用程序快捷方式
  const stage = path.join(work, 'dmg');
  fs.mkdirSync(stage);
  sh('ditto', [app, path.join(stage, `${name}.app`)]);
  fs.symlinkSync('/Applications', path.join(stage, 'Applications'));
  const dmg = path.join(outDir, `${base}.dmg`);
  fs.rmSync(dmg, { force: true });
  sh('hdiutil', ['create', '-volname', name, '-srcfolder', stage, '-fs', 'HFS+', '-format', 'UDZO', '-imagekey', 'zlib-level=9', '-ov', dmg]);
  fs.rmSync(work, { recursive: true, force: true });
  return { app, zip, dmg };
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf('--out');
  const out = path.resolve(i >= 0 ? args[i + 1] : path.join(root, 'dist'));
  const kit = args.includes('--kit');
  const schemes = kit ? JSON.parse(fs.readFileSync(path.join(out, 'schemes.json'), 'utf8')) : {};
  const { html, version, topics } = await buildAppHTML({ kit, schemes });
  const htmlDir = path.join(out, 'app');
  fs.mkdirSync(htmlDir, { recursive: true });
  const file = path.join(htmlDir, `Organic-Chemistry-Graph-${version}.html`);
  fs.writeFileSync(file, html);
  const result = { version, topics, html: path.relative(root, file), bytes: Buffer.byteLength(html) };
  if (args.includes('--mac')) {
    const macDir = path.join(out, 'macos');
    fs.mkdirSync(macDir, { recursive: true });
    const r = buildMacApp(html, version, macDir);
    Object.assign(result, { app: path.relative(root, r.app), zip: path.relative(root, r.zip), dmg: path.relative(root, r.dmg) });
  }
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.stack || e.message); process.exit(1); });
}
