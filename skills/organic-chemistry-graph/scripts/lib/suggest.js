// 由相邻两帧（带映射号）反推弯箭头；由一串映射反应 SMILES 起草机理规格。
// 只读分子图，不读坐标。推出的箭头一律再交给 verifyMechanism 复核。
//
// 这里只做电子的簿记：得到的箭头“与画出的两帧一致”，不是反应真按这条路走的证据，也不会替你补出缺少的中间体。
//
// 算法：
//   1. 两帧都有的映射原子，逐对求键级变化、逐个求非键电子变化；每个变化是一个“电子槽”：减少 = 电子从这里出发，增加 = 到这里去。
//   2. 与未编号原子 / 隐含氢之间的键变了 → 停下，列出要补映射号的原子（reason: 'unmapped'）。
//   3. 一根箭头只能连接恰好共用一个原子的两个槽。槽按共用原子分组；一组里有奇数个电子的变化就按单电子（鱼钩）推，否则按电子对。
//      两组各差一个电子、一多一少 → 单电子转移（transfer: true，如 Na → 酮）。
//   4. 每组回溯枚举出发槽 → 到达槽的完美匹配（去重、有个数上限、有步数预算），按 cost 的规则排序；箭头按电子流动的次序写出。
//   5. 小写芳香 SMILES 的单双键是程序排的，换个书写次序就可能变。推之前先把两帧的排法对齐（翻转六元环，使变化最小），
//      否则没参加反应的苯环也会被推出三根“共振”箭头；改过的、或箭头推了它的 π 电子的物种以凯库勒式写进 rewrite。
//   6. 离去基团在下一帧没画出来（写进了 hidden / exit）时，若它必定带走成键电子，照常推出异裂箭头，并在 left 里注明。
import { toMol, components, subMol, ChemError } from './smiles.js';
import { atomElectrons, analyze } from './chem.js';
import { sssr } from './layout.js';
import { verifyMechanism } from './mechanism.js';
import { tidySmiles } from './molfile.js';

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
  if (typeof f === 'string') {
    let whole;
    try { whole = toMol(f); } catch (e) { throw new ChemError(`${what}：${e.message}`); }
    return components(whole).map((c, k) => { const mol = subMol(whole, c), id = `s${k + 1}`; return { id, mol, source: { id, smiles: tidySmiles(mol) } }; });
  }
  const species = f && typeof f === 'object' && !Array.isArray(f) ? f.species : f;
  if (!Array.isArray(species) || !species.length) throw new ChemError(`${what}应为帧对象 { species: [...] }、物种数组或点号分隔的 SMILES`);
  const ids = new Set();
  return species.map((s, k) => {
    if (s == null || (typeof s !== 'string' && typeof s !== 'object')) throw new ChemError(`${what}第 ${k + 1} 个物种应为 SMILES 或对象`);
    const id = typeof s === 'object' && s.id != null ? String(s.id) : `s${k + 1}`;
    if (ids.has(id)) throw new ChemError(`${what}物种 id “${id}” 重复，箭头指向哪一个说不清`);
    ids.add(id);
    let mol;
    try { mol = toMol(molOf(s)); } catch (e) { throw new ChemError(`${what}物种 ${id}：${e.message}`); }
    return { id, mol, source: typeof s === 'object' ? { ...s, id } : { id, smiles: s } };
  });
}

// 映射号 → { id, el, q, nb（非键电子）, bo（键级和，含氢）, h, metal, doubles（双键数，含连到未编号原子的）, bonds: 映射号 → 键级 }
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
      let doubles = 0;
      for (const b of mol.bonds) {
        const j = b.a === i ? b.b : b.b === i ? b.a : -1;
        if (j < 0) continue;
        if (b.order === 2) doubles++;
        if (mol.atoms[j].map != null) bonds.set(mol.atoms[j].map, b.order);
      }
      t.set(a.map, { id, el: a.el, isotope: a.isotope, q: a.charge, nb: e.nonbonding, metal: !!e.metal, bo: e.bondOrder, h: a.h || 0, doubles, bonds });
    });
  }
  return t;
}

function delta(A, B) {
  const ta = table(A, '前一帧'), tb = table(B, '后一帧'), both = m => ta.has(m) && tb.has(m), dBond = new Map(), dNb = new Map(), unmapped = [];
  for (const [m, x] of ta) if (both(m)) {
    const y = tb.get(m);
    if (y.el !== x.el) throw new ChemError(`映射号 ${m} 前一帧是 ${x.el}，后一帧变成 ${y.el}`);
    if (x.isotope !== y.isotope) throw new ChemError(`映射号 ${m} 改变了同位素标记：${x.isotope ?? ''}${x.el} → ${y.isotope ?? ''}${y.el}`);
  }
  for (const t of [ta, tb]) for (const [m, x] of t) if (both(m)) for (const n of x.bonds.keys()) if (both(n)) {
    const d = (tb.get(m).bonds.get(n) || 0) - (ta.get(m).bonds.get(n) || 0);
    if (d) dBond.set(key(m, n), d);
  }
  const away = new Map(); // 下一帧没画出来的原子 → 它原先连着的、仍在画面上的原子
  for (const [m, x] of ta) if (both(m)) {
    const y = tb.get(m), d = x.metal ? -(y.q - x.q) - (y.bo - x.bo) : y.nb - x.nb;
    if (d) dNb.set(m, d);
    let rest = y.bo - x.bo;
    for (const [k, v] of dBond) if (ends(k).includes(m)) rest -= v;
    for (const [n, o] of x.bonds) if (!tb.has(n)) { rest += o; away.set(n, [...(away.get(n) || []), { map: m, order: o }]); }
    if (rest || x.h !== y.h) unmapped.push({ map: m, el: x.el, change: rest, ...(x.h !== y.h ? { h: [x.h, y.h] } : {}) });
  }
  const only = (t, u) => [...t.keys()].filter(m => !u.has(m)).sort((p, q) => p - q);
  return { ta, tb, dBond, dNb, unmapped, away, lost: only(ta, tb), gained: only(tb, ta), common: [...ta.keys()].filter(both).length };
}

// 对齐小写芳香环的凯库勒式：翻转整个六元环（单双键互换）能让两帧之间的变化更少就翻。fixed = true 时不动 A（它已和更前一帧对齐）。
// 直接改 mol 里的键级，返回被改过的物种
function align(A, B, fixed) {
  const rings = [], touched = new Set();
  for (const sp of fixed ? B : [...A, ...B]) {
    if (!sp.mol.bonds.some(b => b.aromatic) || !sp.mol.atoms.some(a => a.aromatic && a.map != null)) continue;
    for (const r of sssr(sp.mol)) {
      const bonds = r.map((x, k) => sp.mol.bonds.find(b => (b.a === x && b.b === r[(k + 1) % r.length]) || (b.b === x && b.a === r[(k + 1) % r.length])));
      if (r.length === 6 && bonds.every(b => b && b.aromatic)) rings.push({ sp, bonds });
    }
  }
  if (!rings.length) return touched;
  const size = () => { const d = delta(A, B); return [...d.dBond.values()].reduce((t, x) => t + Math.abs(x), 0) + d.unmapped.reduce((t, x) => t + Math.abs(x.change), 0); };
  const alternates = ({ bonds }) => bonds.every((b, k) => b.order + bonds[(k + 1) % 6].order === 3), flip = ({ bonds }) => bonds.forEach(b => { b.order = 3 - b.order; });
  for (let now = size(), turn = 0; now && turn < 30; turn++) {
    let best = null;
    for (const r of rings) if (alternates(r)) { flip(r); const then = size(); flip(r); if (then < now && (!best || then < best.then)) best = { r, then }; }
    if (!best) break;
    flip(best.r); touched.add(best.r.sp); now = best.then;
  }
  return touched;
}
// 箭头从小写芳香环的 π 键出发 → 这个物种也要写成凯库勒式，否则箭头指的是哪根双键取决于书写次序
function pushed(arrows, species) {
  const out = new Set();
  for (const x of arrows) if (Array.isArray(x.from)) for (const sp of species) {
    const [p, q] = x.from.map(r => (r.startsWith(`${sp.id}:`) ? sp.mol.atoms.findIndex(a => a.map === +r.slice(sp.id.length + 1)) : -1));
    if (p >= 0 && q >= 0 && sp.mol.bonds.some(b => b.aromatic && ((b.a === p && b.b === q) || (b.a === q && b.b === p)))) out.add(sp);
  }
  return out;
}
const kekule = sp => { const smiles = tidySmiles(sp.mol), { mol, ...rest } = sp.source; sp.source = { ...rest, smiles }; return smiles; };

/**
 * 两帧之间映射原子的变化。
 * frameDelta(A, B) → { bonds: [{ maps: [a, b], change }], atoms: [{ map, el, change }], unmapped: [{ map, el, change, h? }], lost: [map], gained: [map] }
 * bonds.change = 键级变化；atoms.change = 非键电子变化；unmapped = 与未编号原子 / 隐含氢（或下一帧才出现的映射原子）之间的键级和变了的原子；
 * lost / gained = 只在前 / 后一帧出现的映射号（离去基团、新进场的试剂）。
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
 *   → { ok, reason, arrows: [{ from, to, kind?, transfer? }], alternatives: [[...]], unmapped: [{ map, el, change, h? }], left?: [map], detail?, truncated?,
 *       warnings: [{ type: 'forbidden_loop', pairs, atoms, message }], verify: { ok, errors, warnings, problems } | null,
 *       rewrite?: [{ frame: 'before' | 'after', id, smiles }], species?: [{ id, smiles }]（输入是 SMILES 字符串时，说明 arrows 里的 id 指哪个物种）, note }
 * A、B：规格里的帧对象（会用到它的 hidden / enter / exit）、species 数组，或点号分隔的映射 SMILES。箭头里的引用是 “物种 id:映射号”，可直接写进 A 帧的 arrows。
 * reason：
 *   unique | ambiguous   推出一套 / 多套箭头（ambiguous 时其余画法在 alternatives；truncated: true 表示没有列全）
 *   no_change            映射原子没有变化，不需要箭头
 *   unmapped             有参与反应的原子没编映射号，或下一帧里找不到，见 unmapped 与 detail
 *   not_conserved        出发与到达的电子数不等（电荷、氢数或自由基画错了）
 *   no_single_step       电子总数对得上，但没法一步挪到位，中间多半缺一帧
 *   too_complex          变化太多，步数预算内没有排完
 * rewrite：这些物种用小写芳香 SMILES 写成，单双键排法不定；请换成给出的凯库勒式（不含立体标记），箭头才对得上。verify 也是按换过之后算的。
 * verify 是把箭头写回 A、连同 B 交给 verifyMechanism 复核的结果；problems 里可能有与箭头无关的问题（如没写 hidden 的离子）。
 */
export function suggestArrows(A, B, { max = MAX_ALTERNATIVES } = {}) {
  if (!Number.isInteger(max) || max < 1 || max > 1000) throw new ChemError(`max 应为 1–1000 的整数，收到 ${JSON.stringify(max)}`);
  const a = readFrame(A, '前一帧'), b = readFrame(B, '后一帧'), turned = align(a, b, false), r = solve(a, b, max, A, B);
  const redo = r.ok ? new Set([...turned, ...pushed(r.arrows, a)]) : new Set();
  const rewrite = [['before', a], ['after', b]].flatMap(([frame, list]) => list.filter(sp => redo.has(sp)).map(sp => ({ frame, id: sp.id, smiles: kekule(sp) })));
  const out = { ...r, warnings: A.photochemical === true ? [] : loopWarnings(r.arrows, a), verify: r.ok && r.arrows.length ? recheck(A, B, a, b, r.arrows) : null, ...(rewrite.length ? { rewrite } : {}), note: NOTE };
  if (typeof A === 'string') out.species = a.map(s => ({ id: s.id, smiles: s.source.smiles }));
  return out;
}

/**
 * 整份规格逐步推弯箭头：每一步等于 suggestArrows(前一帧, 后一帧)，另外保证各步的 rewrite 与 arrows 合起来也对得上。
 * 中间的帧同时属于前后两步，小写芳香环的凯库勒式若由各步各自挑选，每一步都核验通过，合起来却可能不通过。
 * 所以先推“只有一侧写成小写”的步骤（排法由另一侧定死），推完把这两帧的环固定下来，再向两边推，旁边的步骤迁就它。
 * @param {object[]} frames 规格的 frames（{ species: [...] }）
 * @param {{ steps?: number[], max?: number }} [options] steps：只推这几步（第 k 步 = 第 k 帧 → 第 k + 1 帧，从 1 开始）；默认全部
 * @returns {object[]} 按 steps 的次序：{ frame: k, ...suggestArrows 的结果 }。要全部采用时，每一步的 rewrite 都要照着换
 */
export function suggestSteps(frames, { steps, max } = {}) {
  if (!Array.isArray(frames) || frames.length < 2) throw new ChemError('至少要有两帧才能推弯箭头');
  const ks = steps ?? frames.slice(1).map((_, i) => i + 1);
  if (!Array.isArray(ks) || !ks.every(k => Number.isInteger(k) && k >= 1 && k < frames.length)) throw new ChemError(`steps 应为 1–${frames.length - 1} 的整数数组`);
  const work = frames.map((f, i) => {
    if (!Array.isArray(f?.species)) throw new ChemError(`第 ${i + 1} 帧应为 { species: [...] }`);
    return { ...f, species: f.species.map((x, k) => (x && typeof x === 'object' ? { ...x, id: String(x.id ?? `s${k + 1}`) } : { id: `s${k + 1}`, smiles: x })) };
  });
  // 映射号 → 是否写成小写芳香；写错的 SMILES 留给 suggestArrows 报错
  const lower = work.map(f => new Map(f.species.flatMap(sp => { try { return toMol(molOf(sp)).atoms.filter(a => a.map != null).map(a => [a.map, !!a.aromatic]); } catch { return []; } })));
  const pinned = k => [...lower[k - 1]].some(([m, x]) => lower[k].has(m) && lower[k].get(m) !== x);
  const put = (sp, smiles) => { sp.smiles = smiles; delete sp.mol; };
  const fixed = new Set(), left = new Set(ks), out = new Map();
  while (left.size) {
    const todo = [...left], k = todo.find(pinned) ?? todo.find(x => fixed.has(x - 1) || fixed.has(x)) ?? todo[0];
    const r = suggestArrows(work[k - 1], work[k], { max });
    for (const x of r.rewrite || []) put(work[x.frame === 'after' ? k : k - 1].species.find(sp => sp.id === x.id), x.smiles);
    for (const i of [k - 1, k]) {
      for (const sp of work[i].species) { const mol = toMol(molOf(sp)); if (mol.bonds.some(b => b.aromatic)) put(sp, tidySmiles(mol)); }
      fixed.add(i);
    }
    left.delete(k);
    out.set(k, { frame: k, ...r });
  }
  return ks.map(k => out.get(k));
}

function stepCheck(A, B, a, b, arrows) {
  const own = (f, sp, extra) => ({ ...(f && typeof f === 'object' && !Array.isArray(f) ? f : {}), species: sp.map(s => s.source), checkArrows: undefined, ...extra });
  return verifyMechanism({ title: '复核', frames: [own(A, a, { arrows }), own(B, b, { arrows: undefined })] });
}
function recheck(A, B, a, b, arrows) {
  const v = stepCheck(A, B, a, b, arrows);
  return { ok: v.ok, errors: v.summary.errors, warnings: v.summary.warnings, problems: v.checks.filter(c => !c.ok).map(c => `${c.name}：${c.detail}`) };
}

const EN = { F: 4, O: 3.4, Cl: 3.2, N: 3, Br: 3, I: 2.7, S: 2.6, C: 2.6, Se: 2.6, H: 2.2, P: 2.2, B: 2 }; // Pauling 电负性，只用来给单电子转移的落点排序

function solve(A, B, max, before, after) {
  const { ta, dBond, dNb, unmapped, away, lost, gained, common } = delta(A, B);
  const nm = m => ta.get(m).el + m, sg = d => (d > 0 ? '+' : '−') + Math.abs(d);
  const no = (reason, detail) => ({ ok: false, reason, arrows: [], alternatives: [], unmapped, detail });
  if (!common) return no('unmapped', '两帧没有共同的映射号：请给参与反应的原子编号，如 "[OH-:1].[CH3:2][Br:3]"；转移的氢写成 [H:n]');
  if (unmapped.length) {
    return no('unmapped', `${unmapped.map(u => `${nm(u.map)}（${u.h ? `氢数 ${u.h[0]} → ${u.h[1]}` : `键级和 ${sg(u.change)}`}）`).join('、')} 的键变了，但对方没有映射号${gained.length ? `或在前一帧里没有画出（映射号 ${gained.join('、')}）` : ''}：参与成键、断键的原子都要编号，转移的氢写成 [H:n]，并在两帧里都画出来`);
  }
  if (!dBond.size && !dNb.size && !away.size) {
    // A single mapped spectator cannot establish that the rest of the step is unchanged.
    const v = stepCheck(before, after, A, B, []);
    const changed = v.checks.find(c => c.code === 'unmapped_changed');
    if (changed) return no('unmapped', changed.detail);
    const error = v.checks.find(c => c.level === 'error' || c.code === 'conserve_false');
    if (error) return no('not_conserved', error.detail);
    return { ok: true, reason: 'no_change', arrows: [], alternatives: [], unmapped };
  }

  // 改变的“电子槽”：键槽 at: [a, b] 与原子槽 at: [a]；e = 电子数变化。离去原子得到几个电子先不知道（free），由所在组的差额定
  const slots = [
    ...[...dBond].map(([k, d]) => ({ at: ends(k), e: 2 * d })), ...[...dNb].map(([m, d]) => ({ at: [m], e: d })),
    ...[...away].flatMap(([m, list]) => [...list.map(x => ({ at: [m, x.map].sort((p, q) => p - q), e: -2 * x.order })), { at: [m], e: 0, free: true }]),
  ];
  const comp = slots.map((_, i) => i), root = i => { while (comp[i] !== i) i = comp[i]; return i; };
  slots.forEach((s, i) => { for (let j = 0; j < i; j++) if (s.at.some(x => slots[j].at.includes(x))) comp[root(i)] = root(j); });
  const groups = new Map();
  slots.forEach((s, i) => { const r = root(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(s); });
  const sum = g => g.reduce((t, s) => t + s.e, 0), list = [...groups.values()];
  for (const g of list) {
    const free = g.filter(s => s.free);
    if (!free.length) continue;
    const e = -sum(g), who = free.map(s => nm(s.at[0])).join('、');
    // 只认一种情形：唯一的离去原子带走成键电子（卤离子、醇氧负离子…）。质子转移给了画面外的碱之类，电子去向看不出来，不猜
    if (free.length > 1 || e <= 0) return no('unmapped', `${who} 在下一帧里没有画出，看不出成键电子的去向：把离去的部分也画进下一帧（带着映射号），或把接收它的原子一起画出`);
    free[0].e = e;
  }

  // 单电子转移：一组多出 1 个出发的电子，另一组少 1 个
  const off = list.filter(g => sum(g)), pairs = [];
  if (off.length === 2 && Math.abs(sum(off[0])) === 1 && sum(off[0]) + sum(off[1]) === 0) {
    const [give, take] = sum(off[0]) < 0 ? off : [off[1], off[0]];
    for (const s of give) if (s.at.length === 1 && s.e < 0) for (const t of take) if (t.at.length === 1 && t.e > 0) pairs.push([s, t]);
  }
  if (off.length && !pairs.length && list.reduce((t, g) => t + sum(g), 0) === 0) {
    return no('no_single_step', `${off.map(g => [...new Set(g.flatMap(s => s.at))].map(nm).join('、') + ` ${sum(g) < 0 ? '给出' : '得到'} ${Math.abs(sum(g))} 个电子`).join('，')}，但它们之间没有键生成或断开，箭头连不起来：中间多半缺一帧`);
  }
  if (off.length && !pairs.length) return no('not_conserved', `${off.map(g => [...new Set(g.flatMap(s => s.at))].map(nm).join('、') + ` 合计 ${sg(sum(g))} 个电子`).join('；')}：出发与到达的电子数不等，检查这些原子的电荷、氢数与自由基`);

  const budget = { left: WORK_LIMIT };
  let truncated = false, stuck = false, combos = [];
  for (const jump of pairs.length ? pairs : [null]) {
    let part = [{ cost: jump ? 1 - (EN[ta.get(jump[1].at[0]).el] || 2) / 10 : 0, moves: jump ? [{ s: jump[0], t: jump[1], single: true, transfer: true }] : [] }];
    for (const g of list) {
      const adjusted = g.map(s => (jump && s === jump[0] ? { ...s, e: s.e + 1 } : jump && s === jump[1] ? { ...s, e: s.e - 1 } : s)).filter(s => s.e);
      const m = matchings(adjusted, max, budget);
      if (m.truncated) truncated = true;
      if (!m.sols.length) { part = []; break; }
      const scored = m.sols.map(moves => ({ moves, cost: moves.reduce((t, x) => t + cost(x, ta), 0) })).sort((x, y) => x.cost - y.cost);
      const next = part.flatMap(p => scored.map(q => ({ moves: [...p.moves, ...q.moves], cost: p.cost + q.cost }))).sort((x, y) => x.cost - y.cost);
      if (next.length > max) truncated = true;
      part = next.slice(0, max);
    }
    if (!part.length) stuck = true;
    combos.push(...part);
  }
  if (!combos.length) return budget.left <= 0 ? no('too_complex', '这一步的变化太多，步数预算内没有排完；请拆成几帧') : no('no_single_step', `电子没法一步挪到位（出发的位置与到达的位置不相邻）：${stuck ? '中间多半缺一帧' : '请检查两帧'}`);
  combos = combos.sort((x, y) => x.cost - y.cost).slice(0, max).map(c => flow(c.moves).map(x => toArrow(x, ta)));
  return { ok: true, reason: combos.length > 1 || truncated ? 'ambiguous' : 'unique', arrows: combos[0], alternatives: combos.slice(1), unmapped, ...(away.size ? { left: lost.filter(m => away.has(m)) } : {}), ...(truncated ? { truncated: true } : {}) };
}

// 一组槽里枚举 出发 → 到达 的完美匹配。同一槽的多份电子不重复计数；先排选择少的出发槽
const touching = (s, t) => s.at.length + t.at.length > 2 && s.at.filter(x => t.at.includes(x)).length === 1;
function matchings(g, max, budget) {
  const unit = g.some(s => s.e % 2) ? 1 : 2, src = [], dst = [];
  for (const s of g) for (let k = 0; k < Math.abs(s.e) / unit; k++) (s.e < 0 ? src : dst).push(s);
  const choice = new Map(src.map(s => [s, dst.filter(t => touching(s, t)).length]));
  src.sort((x, y) => choice.get(x) - choice.get(y));
  const seen = new Set(), sols = [], used = new Array(dst.length).fill(false), pick = [];
  let truncated = false;
  const rec = i => {
    if (budget.left-- <= 0 || sols.length > max) { truncated = true; return; }
    if (i === src.length) {
      const sig = pick.map(([s, t]) => s.at.join('-') + '>' + t.at.join('-')).sort().join('|');
      if (!seen.has(sig)) { seen.add(sig); sols.push(merge(pick, unit === 1)); }
      return;
    }
    const tried = new Set();
    for (let j = 0; j < dst.length; j++) {
      if (used[j] || tried.has(dst[j]) || !touching(src[i], dst[j])) continue;
      tried.add(dst[j]); used[j] = true; pick.push([src[i], dst[j]]);
      rec(i + 1);
      pick.pop(); used[j] = false;
    }
  };
  rec(0);
  return { sols: sols.slice(0, max), truncated };
}
// 两根一模一样的鱼钩就是一对电子
function merge(pick, single) {
  const out = [];
  for (const [s, t] of pick) {
    const twin = single && out.find(x => x.s === s && x.t === t && x.single);
    if (twin) twin.single = false; else out.push({ s, t, single });
  }
  return out;
}

// 哪种画法更像教科书：
//   · 孤对优先回推到已有的键上成 π 键，而不是去和正在迁移的碳成新 σ 键（Beckmann、Baeyer–Villiger 一类迁移）；
//   · σ 键的电子整对离开一个非氢原子去成新键，不如 π 键或孤对去进攻
function cost({ s, t }, ta) {
  let c = 0;
  if (s.at.length === 1 && t.at.length === 2 && !ta.get(s.at[0]).bonds.has(t.at.find(x => x !== s.at[0]))) c += 1;
  if (s.at.length === 2 && t.at.length === 2) {
    const shared = s.at.find(x => t.at.includes(x)), far = s.at.find(x => x !== shared);
    if ((ta.get(far).bonds.get(shared) || 0) === 1 && ta.get(shared).el !== 'H') c += 2;
  }
  return c;
}

// 按电子流动排：从孤对 / 单电子出发，下一根接在上一根的落点上
function flow(moves) {
  const left = [...moves], out = [];
  const starts = x => (x.transfer ? 0 : x.s.at.length === 1 ? 1 : left.some(y => y !== x && y.t.at.some(a => x.s.at.includes(a))) ? 3 : 2);
  while (left.length) {
    const last = out[out.length - 1];
    let i = last ? left.findIndex(x => x.s.at.some(a => last.t.at.includes(a))) : -1;
    if (i < 0) i = left.map((x, k) => [starts(x), k]).sort((p, q) => p[0] - q[0] || p[1] - q[1])[0][1];
    out.push(left.splice(i, 1)[0]);
  }
  return out;
}

function toArrow({ s, t, single, transfer }, ta) {
  const ref = m => `${ta.get(m).id}:${m}`, o = {};
  if (transfer) return { from: ref(s.at[0]), to: ref(t.at[0]), kind: 'single', transfer: true };
  if (s.at.length === 1) {
    const x = t.at.find(m => m !== s.at[0]);
    o.from = ref(s.at[0]);
    o.to = ta.get(s.at[0]).bonds.has(x) || single ? [ref(s.at[0]), ref(x)] : ref(x);
  } else {
    const shared = s.at.find(x => t.at.includes(x));
    o.from = s.at.map(ref);
    o.to = t.at.length === 1 ? ref(t.at[0]) : [ref(shared), ref(t.at.find(m => m !== shared))];
  }
  if (single) o.kind = 'single';
  return o;
}

// 硼、铝、硅、磷和各种金属有空的 p / d 轨道，四中心的同面过程（硼氢化、转金属化、氧磷杂环丁烷…）不受下面这条规则限制
const LOOP_EXEMPT = new Set(['B', 'Al', 'Ga', 'In', 'Tl', 'Si', 'Ge', 'Sn', 'Pb', 'P', 'As', 'Sb', 'Bi', 'Li', 'Na', 'K', 'Rb', 'Cs', 'Be', 'Mg', 'Ca', 'Sr', 'Ba']);
const HETERO = new Set(['O', 'N', 'S', 'F', 'Cl', 'Br', 'I', 'Se']);

/**
 * 可疑的“一步到位”：偶数根成对箭头、全部由键到键、首尾相接成一个环（环上每个原子恰好断一根、成一根键）。
 * 这相当于热禁阻的同面 [4n] 过程，多半是把几步并成了一步（一步酯化、H2 直接加到 C=C 上、酮式直接变烯醇式）。只看箭头和分子图，不看坐标。
 * 不报：环上有 B / Al / Si / P / 金属；σ 键变化少于两根的电环化（环丁烯开环，顺旋热允许）；4 对以上的 [1,j] 迁移（异面热允许）；
 *       环上有累积双键的 sp 碳（烯酮 [2+2]）；4 对以上、氢只在杂原子之间传递的质子接力。
 * forbiddenLoops(arrows, frame) → [{ pairs, atoms: ['C1', 'O3', ...], maps: [1, 3, ...] }]（没有可疑之处 → []）
 */
export function forbiddenLoops(arrows, frame) { return loops(asList(arrows), readFrame(frame, '这一帧')); }

function loops(arrows, species) {
  const ta = table(species, '这一帧'), out = [];
  const num = r => { const x = /:(\d+)$/.exec(String(r)); return x && ta.has(+x[1]) ? +x[1] : null; };
  const moves = arrows.filter(a => a && (a.kind ?? 'pair') === 'pair').map(a => ({ from: asList(a.from).map(num), to: asList(a.to).map(num) }));
  const at = m => [...m.from, ...m.to], left = new Set(moves.keys());
  while (left.size) {
    const first = left.values().next().value, stack = [first], g = [];
    left.delete(first);
    while (stack.length) { const i = stack.pop(); g.push(moves[i]); for (const j of [...left]) if (at(moves[j]).some(x => at(moves[i]).includes(x))) { left.delete(j); stack.push(j); } }
    const maps = [...new Set(g.flatMap(at))];
    if (g.length % 2 || g.some(m => m.from.length !== 2 || m.to.length !== 2) || maps.includes(null)) continue;
    const broken = g.map(m => m.from), made = g.map(m => m.to), times = (list, x) => list.filter(b => b.includes(x)).length;
    if (maps.some(x => times(broken, x) !== 1 || times(made, x) !== 1)) continue; // 不是一个闭合的环（如 Nazarov 环化）
    if (maps.some(x => ta.get(x).metal || LOOP_EXEMPT.has(ta.get(x).el) || ta.get(x).doubles === 2)) continue;
    const order = ([x, y]) => ta.get(x).bonds.get(y) || 0, sigma = [...broken.filter(b => order(b) === 1), ...made.filter(b => order(b) === 0)];
    if (sigma.length < 2) continue;
    if (g.length >= 4 && sigma.length === 2 && sigma[0].some(x => sigma[1].includes(x))) continue;
    // 质子接力（如羧酸二聚体、水簇）：同一个 H 离开一个杂原子、接上另一个。与 mechanism.js 的规则一致
    const relayed = list => list.flatMap(b => (b.some(x => HETERO.has(ta.get(x).el)) ? b.filter(x => ta.get(x).el === 'H') : []));
    if (g.length >= 4 && relayed(broken).some(x => relayed(made).includes(x))) continue;
    out.push({ pairs: g.length, atoms: maps.map(x => ta.get(x).el + x), maps });
  }
  return out;
}
const loopWarnings = (arrows, species) => loops(arrows, species).map(({ pairs, atoms }) => ({ type: 'forbidden_loop', pairs, atoms, message: `${pairs} 对电子在 ${atoms.join('、')} 之间一步绕成一圈（热禁阻的同面 [4n] 过程）：多半是把几步并成了一步，请拆成真实的中间步骤；光化学 [2+2] 之类确实如此时，在 caption 里说明` }));

/**
 * 由一串映射 SMILES 起草机理规格。
 * draftMechanism("帧1>>帧2>>帧3", { title, id: 'draft' })
 *   → { spec, steps: [{ frame, status, arrows, alternatives: [[...]], unmapped?, left?, truncated?, detail?, warnings? }], reactingMaps: [map], verify: { ok, summary }, note }
 * status 与 suggestArrows 的 reason 相同。单双键排法会影响箭头的小写芳香物种改写成凯库勒式。草稿一律 layer: 'schematic'、caption 为空、label 用分子式，避免被当成写好的页面。
 */
export function draftMechanism(chain, { title, id = 'draft' } = {}) {
  if (title != null && typeof title !== 'string') throw new ChemError('title 应为字符串');
  if (typeof id !== 'string' || !id.trim()) throw new ChemError('id 应为非空字符串');
  if (typeof chain !== 'string' || !chain.trim()) throw new ChemError('草稿需要 “帧1>>帧2>>帧3” 形式的映射 SMILES');
  if (chain.length > MAX_CHAIN) throw new ChemError(`输入超过 ${MAX_CHAIN} 个字符`);
  const parts = chain.split('>>').map(s => s.trim());
  if (parts.length < 2) throw new ChemError('至少要两帧：用 >> 隔开，如 "[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]"');
  if (parts.length > MAX_FRAMES) throw new ChemError(`最多 ${MAX_FRAMES} 帧`);
  parts.forEach((p, i) => { if (!p) throw new ChemError(`第 ${i + 1} 帧是空的`); if (p.includes('>')) throw new ChemError(`第 ${i + 1} 帧里有多余的 “>”：帧与帧之间只用 >>，试剂请写进帧里`); });
  // 同一个物种（映射号与组成都相同）在各帧沿用同一个 id；一帧里有两个一样的，第二个另起
  const names = new Map();
  let n = 0;
  const frames = parts.map((p, i) => {
    const taken = new Set();
    const species = p.split('.').map(sm => {
      let m;
      try { m = toMol(sm); } catch (e) { throw new ChemError(`第 ${i + 1} 帧 “${sm.length > 60 ? sm.slice(0, 57) + '…' : sm}”：${e.message}`); }
      const label = analyze(m).display, k = m.atoms.map(a => a.map).filter(x => x != null).sort((a, b) => a - b).join(',') + '|' + label;
      const known = names.get(k) || names.set(k, []).get(k);
      let sid = known.find(x => !taken.has(x));
      if (!sid) { sid = 's' + ++n; known.push(sid); }
      taken.add(sid);
      return { id: sid, smiles: sm, label };
    });
    return { title: i + 1 < parts.length ? `第 ${i + 1} 步` : '产物', layer: 'schematic', caption: '', species };
  });
  const steps = [], moved = new Set(), read = frames.map((f, i) => readFrame(f, `第 ${i + 1} 帧`)), redo = new Set();
  for (let i = 0; i + 1 < frames.length; i++) {
    const a = read[i], b = read[i + 1];
    for (const sp of align(a, b, i > 0)) redo.add(sp);
    const d = delta(a, b), s = solve(a, b, MAX_ALTERNATIVES, frames[i], frames[i + 1]), w = loopWarnings(s.arrows, a);
    for (const sp of pushed(s.arrows, a)) redo.add(sp);
    for (const k of d.dBond.keys()) ends(k).forEach(x => moved.add(x));
    for (const m of [...d.dNb.keys(), ...d.away.keys()]) moved.add(m);
    if (s.arrows.length) frames[i].arrows = s.arrows;
    steps.push({ frame: i + 1, status: s.reason, arrows: s.arrows, alternatives: s.alternatives, ...(s.unmapped.length ? { unmapped: s.unmapped } : {}), ...(s.left ? { left: s.left } : {}), ...(s.truncated ? { truncated: true } : {}), ...(s.detail ? { detail: s.detail } : {}), ...(w.length ? { warnings: w } : {}) });
  }
  read.forEach((list, i) => list.forEach((sp, k) => { if (redo.has(sp)) frames[i].species[k].smiles = kekule(sp); }));
  const spec = { id, title: title || `${parts.length} 帧草稿`, frames }, r = verifyMechanism(spec);
  return { spec, steps, reactingMaps: [...moved].sort((a, b) => a - b), verify: { ok: r.ok, summary: r.summary }, note: NOTE };
}
