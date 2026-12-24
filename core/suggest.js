// 由相邻两帧（带映射号）反推弯箭头；由一串映射反应 SMILES 起草机理规格。
// 只读分子图，不读坐标。推出的箭头一律再交给 verifyMechanism 复核。
//
// 这里只做电子的簿记：得到的箭头“与画出的两帧一致”，不是反应真按这条路走的证据，也不会替你补出缺少的中间体。
//
// 算法：
//   1. 两帧都有的映射原子，逐对求键级变化、逐个求非键电子变化；每个变化是一个“电子槽”：减少 = 电子从这里出发，增加 = 到这里去。
//   2. 与未编号原子 / 隐含氢之间的键变了 → 停下，列出要补映射号的原子（reason: 'unmapped'）。
//   3. 一根箭头只能连接恰好共用一个原子的两个槽。槽按共用原子分组；一组里有奇数个电子的变化就按单电子（鱼钩）推，否则按电子对。
//   4. 每组回溯枚举出发槽 → 到达槽的完美匹配（去重、有上限、有步数预算），按下面 cost 的规则排序。
import { toMol, components, subMol, ChemError } from './smiles.js';
import { atomElectrons, analyze } from './chem.js';
import { verifyMechanism } from './mechanism.js';
import { writeSmiles } from './cdxml.js';

const NOTE = '箭头只是与画出的两帧相符（键与电子的账对得上），不是反应按这条途径进行的证据；请对照文献或教材核对，alternatives 里是同样对得上账的其他画法。';
const MAX_ALTERNATIVES = 64;
const WORK_LIMIT = 200000; // 回溯步数预算：普通步骤只用几十步
const MAX_FRAMES = 40, MAX_ATOMS = 400, MAX_CHAIN = 40000;

const key = (x, y) => (x < y ? `${x}-${y}` : `${y}-${x}`);
const ends = k => k.split('-').map(Number);
const asList = x => (x == null ? [] : Array.isArray(x) ? x : [x]);
const molOf = s => (typeof s === 'string' ? s : s.smiles ?? s.mol ?? s);

// 一帧可以写成：规格里的帧对象 { species, ... }、species 数组，或点号分隔的 SMILES（自动编 id：s1、s2…）
function readFrame(f, what) {
  let species = f;
  if (typeof f === 'string') {
    const mol = toMol(f);
    species = components(mol).map((c, k) => { const m = subMol(mol, c); return { id: `s${k + 1}`, smiles: writeSmiles({ ...m, coords: undefined }) }; });
  } else if (f && typeof f === 'object' && !Array.isArray(f)) species = f.species;
  if (!Array.isArray(species) || !species.length) throw new ChemError(`${what}应为帧对象 { species: [...] }、物种数组或点号分隔的 SMILES`);
  return species.map((s, k) => {
    if (s == null || (typeof s !== 'string' && typeof s !== 'object')) throw new ChemError(`${what}第 ${k + 1} 个物种应为 SMILES 或对象`);
    const id = typeof s === 'object' && s.id != null ? String(s.id) : `s${k + 1}`;
    let mol;
    try { mol = toMol(molOf(s)); } catch (e) { throw new ChemError(`${what}物种 ${id}：${e.message}`); }
    return { id, mol, source: typeof s === 'object' ? { ...s, id } : { id, smiles: s } };
  });
}

// 映射号 → { id, el, q, nb, bo, metal, bonds: 映射号 → 键级 }
function table(species, what) {
  const t = new Map();
  let atoms = 0;
  for (const { id, mol } of species) {
    atoms += mol.atoms.length;
    if (atoms > MAX_ATOMS) throw new ChemError(`${what}超过 ${MAX_ATOMS} 个原子`);
    mol.atoms.forEach((a, i) => {
      if (a.map == null) return;
      if (t.has(a.map)) throw new ChemError(`${what}里映射号 ${a.map} 重复（物种 ${t.get(a.map).id} 与 ${id}）；一个映射号只能标一个原子`);
      const e = atomElectrons(mol, i), bonds = new Map();
      for (const b of mol.bonds) { const j = b.a === i ? b.b : b.b === i ? b.a : -1; if (j >= 0 && mol.atoms[j].map != null) bonds.set(mol.atoms[j].map, b.order); }
      t.set(a.map, { id, el: a.el, q: a.charge, nb: e.nonbonding, metal: !!e.metal, bo: e.bondOrder, h: a.h || 0, bonds });
    });
  }
  return t;
}

function delta(A, B) {
  const ta = table(A, '前一帧'), tb = table(B, '后一帧'), both = m => ta.has(m) && tb.has(m), dBond = new Map(), dNb = new Map(), unmapped = [];
  for (const [m, x] of ta) if (both(m) && tb.get(m).el !== x.el) throw new ChemError(`映射号 ${m} 前一帧是 ${x.el}，后一帧变成 ${tb.get(m).el}`);
  for (const t of [ta, tb]) for (const [m, x] of t) if (both(m)) for (const n of x.bonds.keys()) if (both(n)) {
    const d = (tb.get(m).bonds.get(n) || 0) - (ta.get(m).bonds.get(n) || 0);
    if (d) dBond.set(key(m, n), d);
  }
  for (const [m, x] of ta) if (both(m)) {
    const y = tb.get(m), d = x.metal ? -(y.q - x.q) - (y.bo - x.bo) : y.nb - x.nb;
    if (d) dNb.set(m, d);
    let rest = y.bo - x.bo;
    for (const [k, v] of dBond) if (ends(k).includes(m)) rest -= v;
    if (rest) unmapped.push({ map: m, el: x.el, change: rest, ...(x.h !== y.h ? { h: [x.h, y.h] } : {}) });
  }
  const only = (t, u) => [...t.keys()].filter(m => !u.has(m)).sort((a, b) => a - b);
  return { ta, tb, dBond, dNb, unmapped, lost: only(ta, tb), gained: only(tb, ta) };
}

/**
 * 两帧之间映射原子的变化。
 * frameDelta(A, B) → { bonds: [{ maps: [a, b], change }], atoms: [{ map, el, change }], unmapped: [{ map, el, change, h? }], lost: [map], gained: [map] }
 * bonds.change = 键级变化；atoms.change = 非键电子变化；unmapped = 与未编号原子 / 隐含氢之间的键级和变了的原子；lost / gained = 只在前 / 后一帧出现的映射号。
 */
export function frameDelta(A, B) {
  const { ta, dBond, dNb, unmapped, lost, gained } = delta(readFrame(A, '前一帧'), readFrame(B, '后一帧'));
  return {
    bonds: [...dBond].map(([k, change]) => ({ maps: ends(k), change })).sort((x, y) => x.maps[0] - y.maps[0] || x.maps[1] - y.maps[1]),
    atoms: [...dNb].map(([map, change]) => ({ map, el: ta.get(map).el, change })).sort((x, y) => x.map - y.map),
    unmapped, lost, gained,
  };
}

/**
 * 由相邻两帧推弯箭头。
 * suggestArrows(A, B, { max: 64 })
 *   → { ok, reason: 'unique' | 'ambiguous' | 'no_change' | 'unmapped' | 'not_conserved' | 'no_single_step' | 'too_complex',
 *       arrows: [{ from, to, kind? }], alternatives: [[...]], unmapped: [{ map, el, change }], detail?, truncated?,
 *       warnings: [{ type: 'forbidden_loop', pairs, atoms, message }], verify: { ok, errors, warnings, problems } | null,
 *       species?: [{ id, smiles }]（输入是 SMILES 字符串时，说明 arrows 里的 id 指哪个物种）, note }
 * A、B：规格里的帧对象、species 数组或点号分隔的映射 SMILES。箭头里的引用是 “物种 id:映射号”，可直接写进 A 帧的 arrows。
 */
export function suggestArrows(A, B, { max = MAX_ALTERNATIVES } = {}) {
  if (!Number.isInteger(max) || max < 1 || max > 1000) throw new ChemError(`max 应为 1–1000 的整数，收到 ${JSON.stringify(max)}`);
  const a = readFrame(A, '前一帧'), b = readFrame(B, '后一帧'), r = solve(a, b, max);
  const out = { ...r, warnings: loopWarnings(r.arrows, a), verify: r.ok && r.arrows.length ? recheck(A, B, a, b, r.arrows) : null, note: NOTE };
  if (typeof A === 'string') out.species = a.map(s => ({ id: s.id, smiles: s.source.smiles }));
  return out;
}

function recheck(A, B, a, b, arrows) {
  const own = (f, sp, extra) => ({ ...(f && typeof f === 'object' && !Array.isArray(f) ? f : {}), title: '', species: sp.map(s => s.source), arrows: undefined, ...extra });
  const v = verifyMechanism({ title: 'check', frames: [own(A, a, { arrows }), own(B, b, {})] });
  return { ok: v.ok, errors: v.summary.errors, warnings: v.summary.warnings, problems: v.checks.filter(c => !c.ok).map(c => `${c.name}：${c.detail}`) };
}

function solve(A, B, max) {
  const { ta, dBond, dNb, unmapped } = delta(A, B);
  const no = (reason, detail) => ({ ok: false, reason, arrows: [], alternatives: [], unmapped, ...(detail ? { detail } : {}) });
  if (unmapped.length) return no('unmapped');
  if (!dBond.size && !dNb.size) return { ok: true, reason: 'no_change', arrows: [], alternatives: [], unmapped };
  // 改变的“电子槽”：键槽 "a-b" 与原子槽 "a"；相连 = 共用原子
  const slots = [...[...dBond].map(([k, d]) => ({ at: ends(k), e: 2 * d })), ...[...dNb].map(([m, d]) => ({ at: [m], e: d }))];
  const adj = (s, t) => s.at.length + t.at.length > 2 && s.at.filter(x => t.at.includes(x)).length === 1;
  const comp = slots.map((_, i) => i), root = i => (comp[i] === i ? i : root(comp[i]));
  slots.forEach((s, i) => slots.forEach((t, j) => { if (j < i && s.at.some(x => t.at.includes(x))) comp[root(i)] = root(j); }));
  const groups = new Map();
  slots.forEach((s, i) => { const r = root(i); groups.set(r, [...(groups.get(r) || []), s]); });
  const perGroup = [], budget = { left: WORK_LIMIT };
  let truncated = false;
  for (const g of groups.values()) {
    const single = g.some(s => s.e % 2), unit = single ? 1 : 2, src = [], dst = [];
    for (const s of g) for (let k = 0; k < Math.abs(s.e) / unit; k++) (s.e < 0 ? src : dst).push(s);
    if (src.length !== dst.length) return no('not_conserved', `${src.length} 份电子出发，${dst.length} 份到达`);
    // 枚举全部完美匹配（同一槽的多份电子不重复计数）
    const seen = new Set(), sols = [], used = new Array(dst.length).fill(false), pick = [];
    const rec = i => {
      if (budget.left-- <= 0 || sols.length >= max) { truncated = true; return; }
      if (i === src.length) { const sig = pick.map(([s, t]) => s.at.join('-') + '>' + t.at.join('-')).sort().join('|'); if (!seen.has(sig)) { seen.add(sig); sols.push(pick.slice()); } return; }
      const tried = new Set();
      for (let j = 0; j < dst.length; j++) if (!used[j] && adj(src[i], dst[j]) && !tried.has(dst[j])) { tried.add(dst[j]); used[j] = true; pick.push([src[i], dst[j]]); rec(i + 1); pick.pop(); used[j] = false; }
    };
    rec(0);
    if (!sols.length) return budget.left <= 0 ? no('too_complex', '这一步的变化太多，步数预算内没有排完；请拆成几帧') : no('no_single_step', '电子没法一步挪到位（出发的位置与到达的位置不相邻）：中间多半缺一帧');
    perGroup.push({ single, sols });
  }
  const ref = m => `${ta.get(m).id}:${m}`;
  const toArrow = ([s, t], single) => {
    const shared = s.at.find(x => t.at.includes(x)), o = {};
    if (s.at.length === 1) { o.from = ref(s.at[0]); const x = t.at.find(m => m !== s.at[0]); o.to = ta.get(s.at[0]).bonds.has(x) || single ? [ref(s.at[0]), ref(x)] : ref(x); }
    else { o.from = s.at.map(ref); o.to = t.at.length === 1 ? ref(t.at[0]) : [ref(shared), ref(t.at.find(m => m !== shared))]; }
    if (single) o.kind = 'single';
    return o;
  };
  const cost = ([s, t]) => {
    let c = 0;
    // 孤对优先回推到已有的键上成 π 键，而不是去和正在迁移的碳成新 σ 键（Beckmann、Baeyer–Villiger 一类迁移）
    if (s.at.length === 1 && t.at.length === 2 && !ta.get(s.at[0]).bonds.has(t.at.find(x => x !== s.at[0]))) c += 1;
    if (s.at.length === 2 && t.at.length === 2) { const sh = s.at.find(x => t.at.includes(x)), far = s.at.find(x => x !== sh); if ((ta.get(far).bonds.get(sh) || 0) === 1 && ta.get(sh).el !== 'H') c += 2; }
    return c;
  };
  let combos = [[]];
  for (const { single, sols } of perGroup) { const r = sols.map(p => ({ p, c: p.reduce((x, y) => x + cost(y), 0) })).sort((a, b) => a.c - b.c); combos = combos.flatMap(c => r.map(({ p }) => [...c, ...p.map(x => toArrow(x, single))])).slice(0, max); }
  return { ok: true, reason: combos.length > 1 || truncated ? 'ambiguous' : 'unique', arrows: combos[0], alternatives: combos.slice(1), unmapped, ...(truncated ? { truncated: true } : {}) };
}

// 硼、铝、硅、磷和各种金属有空的 p / d 轨道，四中心的同面过程（硼氢化、转金属化、Wittig 的氧磷杂环丁烷…）不受下面这条规则限制
const LOOP_EXEMPT = new Set(['B', 'Al', 'Ga', 'In', 'Tl', 'Si', 'Ge', 'Sn', 'Pb', 'P', 'As', 'Sb', 'Bi', 'Li', 'Na', 'K', 'Rb', 'Cs', 'Be', 'Mg', 'Ca', 'Sr', 'Ba']);

/**
 * 可疑的“一步到位”：偶数根成对箭头、全部由键到键、首尾相接成环，环上没有 B / Al / Si / P / 金属。
 * 这相当于热禁阻的同面 [4n] 过程，多半是把好几步并成了一步。只看箭头和分子图，不看坐标。
 * forbiddenLoops(arrows, frame) → [{ pairs, atoms: ['C1', 'O3', ...], maps: [1, 3, ...] }]（没有可疑之处 → []）
 */
export function forbiddenLoops(arrows, frame) { return loops(asList(arrows), readFrame(frame, '这一帧')); }

function loops(arrows, species) {
  const ta = table(species, '这一帧'), out = [];
  const m = r => { const x = /[:](\d+)$/.exec(String(r)); return x ? +x[1] : null; };
  const pairs = arrows.filter(a => a && (a.kind ?? 'pair') === 'pair').map(a => ({ bb: Array.isArray(a.from) && Array.isArray(a.to), at: [a.from, a.to].flat().map(m) }));
  const left = new Set(pairs.keys());
  while (left.size) {
    const first = left.values().next().value, stack = [first], g = [];
    left.delete(first);
    while (stack.length) { const p = pairs[stack.pop()]; g.push(p); for (const j of [...left]) if (pairs[j].at.some(x => p.at.includes(x))) { left.delete(j); stack.push(j); } }
    const maps = [...new Set(g.flatMap(p => p.at))];
    if (g.length % 2 === 0 && g.every(p => p.bb) && maps.every(x => ta.has(x) && !ta.get(x).metal && !LOOP_EXEMPT.has(ta.get(x).el))) out.push({ pairs: g.length, atoms: maps.map(x => ta.get(x).el + x), maps });
  }
  return out;
}
const loopWarnings = (arrows, species) => loops(arrows, species).map(({ pairs, atoms }) => ({ type: 'forbidden_loop', pairs, atoms, message: `${pairs} 对电子在 ${atoms.join('、')} 之间一步绕成一圈（热禁阻的同面 [4n] 过程）：多半是把几步并成了一步，请拆成真实的中间步骤；光化学 [2+2] 之类确实如此时，在 caption 里说明` }));

/**
 * 由一串映射 SMILES 起草机理规格。
 * draftMechanism("帧1>>帧2>>帧3", { title, id: 'draft' })
 *   → { spec, steps: [{ frame, status, arrows, alternatives: [[...]], unmapped?, detail?, warnings? }], reactingMaps: [map], verify: { ok, summary }, note }
 * status 与 suggestArrows 的 reason 相同。草稿一律 layer: 'schematic'、caption 为空、label 用分子式，避免被当成写好的页面。
 */
export function draftMechanism(chain, { title, id = 'draft' } = {}) {
  if (typeof chain !== 'string' || !chain.trim()) throw new ChemError('草稿需要 “帧1>>帧2>>帧3” 形式的映射 SMILES');
  if (chain.length > MAX_CHAIN) throw new ChemError(`输入超过 ${MAX_CHAIN} 个字符`);
  const parts = chain.split('>>').map(s => s.trim());
  if (parts.length < 2) throw new ChemError('至少要两帧：用 >> 隔开，如 "[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]"');
  if (parts.length > MAX_FRAMES) throw new ChemError(`最多 ${MAX_FRAMES} 帧`);
  parts.forEach((p, i) => { if (!p) throw new ChemError(`第 ${i + 1} 帧是空的`); if (p.includes('>')) throw new ChemError(`第 ${i + 1} 帧里有多余的 “>”：帧与帧之间只用 >>，试剂请写进帧里`); });
  let n = 0;
  const names = new Map();
  const frames = parts.map((p, i) => ({
    title: i + 1 < parts.length ? `第 ${i + 1} 步` : '产物', layer: 'schematic', caption: '',
    species: p.split('.').map(sm => { const m = toMol(sm), k = m.atoms.map(a => a.map).filter(x => x != null).sort((a, b) => a - b).join(',') + '|' + analyze(m).display; if (!names.has(k)) names.set(k, 's' + ++n); return { id: names.get(k), smiles: sm, label: analyze(m).display }; }),
  }));
  const steps = [], moved = new Set();
  for (let i = 0; i + 1 < frames.length; i++) {
    const a = readFrame(frames[i], `第 ${i + 1} 帧`), b = readFrame(frames[i + 1], `第 ${i + 2} 帧`), d = delta(a, b), s = solve(a, b, MAX_ALTERNATIVES), w = loopWarnings(s.arrows, a);
    for (const k of d.dBond.keys()) ends(k).forEach(x => moved.add(x));
    for (const m of d.dNb.keys()) moved.add(m);
    if (s.arrows.length) frames[i].arrows = s.arrows;
    steps.push({ frame: i + 1, status: s.reason, arrows: s.arrows, alternatives: s.alternatives, ...(s.unmapped.length ? { unmapped: s.unmapped } : {}), ...(s.detail ? { detail: s.detail } : {}), ...(w.length ? { warnings: w } : {}) });
  }
  const spec = { id, title: title || `${parts.length} 帧草稿`, frames }, r = verifyMechanism(spec);
  return { spec, steps, reactingMaps: [...moved].sort((a, b) => a - b), verify: { ok: r.ok, summary: r.summary }, note: NOTE };
}
