// 由相邻两帧（带映射号）反推弯箭头；由一串映射反应 SMILES 起草机理规格。只读分子图，结果一律再交给 verifyMechanism 复核。
import { toMol, components, subMol } from './smiles.js';
import { atomElectrons, analyze } from './chem.js';
import { verifyMechanism } from './mechanism.js';
import { writeSmiles } from './cdxml.js';

const key = (x, y) => (x < y ? `${x}-${y}` : `${y}-${x}`);
function table(species) {
  const t = new Map();
  for (const s of species) {
    const mol = toMol(typeof s === 'string' ? s : s.smiles ?? s.mol), id = s.id;
    mol.atoms.forEach((a, i) => {
      if (a.map == null) return;
      const e = atomElectrons(mol, i), bonds = new Map();
      for (const b of mol.bonds) { const j = b.a === i ? b.b : b.b === i ? b.a : -1; if (j >= 0 && mol.atoms[j].map != null) bonds.set(mol.atoms[j].map, b.order); }
      t.set(a.map, { id, el: a.el, q: a.charge, nb: e.nonbonding, metal: !!e.metal, bo: e.bondOrder, bonds, unpaired: e.unpaired });
    });
  }
  return t;
}
export function frameDelta(A, B) {
  const ta = table(A), tb = table(B), both = m => ta.has(m) && tb.has(m), dBond = new Map(), dNb = new Map(), unmapped = [];
  for (const [t1] of [[ta], [tb]]) for (const [m, x] of t1) if (both(m)) for (const n of x.bonds.keys()) if (both(n)) {
    const d = (tb.get(m).bonds.get(n) || 0) - (ta.get(m).bonds.get(n) || 0); if (d) dBond.set(key(m, n), d);
  }
  for (const [m, x] of ta) if (both(m)) {
    const y = tb.get(m), d = x.metal ? -(y.q - x.q) - (y.bo - x.bo) : y.nb - x.nb; if (d) dNb.set(m, d);
    let rest = y.bo - x.bo; for (const [k, v] of dBond) if (k.split('-').map(Number).includes(m)) rest -= v;
    if (rest) unmapped.push({ map: m, el: x.el, change: rest });
  }
  return { ta, tb, dBond, dNb, unmapped };
}
export function suggestArrows(A, B, { max = 64 } = {}) {
  const { ta, tb, dBond, dNb, unmapped } = frameDelta(A, B);
  if (unmapped.length) return { ok: false, reason: 'unmapped', unmapped, arrows: [], alternatives: [] };
  if (!dBond.size && !dNb.size) return { ok: true, reason: 'no_change', arrows: [], alternatives: [] };
  // 改变的“电子槽”：键槽 "a-b" 与原子槽 "a"；相连 = 共用原子
  const slots = [...[...dBond].map(([k, d]) => ({ at: k.split('-').map(Number), e: 2 * d })), ...[...dNb].map(([m, d]) => ({ at: [m], e: d }))];
  const adj = (s, t) => { const c = s.at.filter(x => t.at.includes(x)).length; return s.at.length + t.at.length > 2 && c === 1; };
  const comp = slots.map((_, i) => i), root = i => (comp[i] === i ? i : root(comp[i]));
  slots.forEach((s, i) => slots.forEach((t, j) => { if (j < i && s.at.some(x => t.at.includes(x))) comp[root(i)] = root(j); }));
  const groups = new Map(); slots.forEach((s, i) => { const r = root(i); groups.set(r, [...(groups.get(r) || []), s]); });
  const perGroup = [];
  for (const g of groups.values()) {
    const single = g.some(s => s.e % 2), unit = single ? 1 : 2, src = [], dst = [];
    for (const s of g) for (let k = 0; k < Math.abs(s.e) / unit; k++) (s.e < 0 ? src : dst).push(s);
    if (src.length !== dst.length) return { ok: false, reason: 'not_conserved', arrows: [], alternatives: [], detail: `${src.length} 份电子出发，${dst.length} 份到达` };
    // 枚举全部完美匹配（同一槽的多份电子不重复计数）
    const seen = new Set(), sols = [], used = new Array(dst.length).fill(false), pick = [];
    const rec = i => {
      if (sols.length >= max) return;
      if (i === src.length) { const sig = pick.map(([s, t]) => s.at.join('-') + '>' + t.at.join('-')).sort().join('|'); if (!seen.has(sig)) { seen.add(sig); sols.push(pick.slice()); } return; }
      const tried = new Set();
      for (let j = 0; j < dst.length; j++) if (!used[j] && adj(src[i], dst[j]) && !tried.has(dst[j])) { tried.add(dst[j]); used[j] = true; pick.push([src[i], dst[j]]); rec(i + 1); pick.pop(); used[j] = false; }
    };
    rec(0);
    if (!sols.length) return { ok: false, reason: 'no_single_step', arrows: [], alternatives: [], detail: '电子没法一步挪到位（出发的位置与到达的位置不相邻）：中间多半缺一帧' };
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
  // 打分：π 键 / 孤对的电子去进攻时，优先由带负电、氢多的一端成键；σ 键优先异裂给电负性大的一端
  const cost = ([s, t]) => {
    let c = 0;
    // 孤对优先回推到已有的键上成 π 键，而不是去和正在迁移的碳成新 σ 键（Beckmann、Baeyer–Villiger 一类迁移）
    if (s.at.length === 1 && t.at.length === 2 && !ta.get(s.at[0]).bonds.has(t.at.find(x => x !== s.at[0]))) c += 1;
    if (s.at.length === 2 && t.at.length === 2) { const sh = s.at.find(x => t.at.includes(x)), far = s.at.find(x => x !== sh); if ((ta.get(far).bonds.get(sh) || 0) === 1 && ta.get(sh).el !== 'H') c += 2; }
    return c;
  };
  let combos = [[]];
  for (const { single, sols } of perGroup) { const r = sols.map(p => ({ p, c: p.reduce((x, y) => x + cost(y), 0) })).sort((a, b) => a.c - b.c); combos = combos.flatMap(c => r.map(({ p }) => [...c, ...p.map(x => toArrow(x, single))])).slice(0, max); }
  return { ok: true, reason: combos.length > 1 ? 'ambiguous' : 'unique', arrows: combos[0], alternatives: combos.slice(1) };
}
// "帧1>>帧2>>帧3"（每帧是点号分隔、带映射号的 SMILES）→ 规格草稿
export function draftMechanism(chain, { title } = {}) {
  const parts = String(chain).split('>>').map(s => s.trim()); let n = 0; const names = new Map();
  const frames = parts.map((p, i) => ({
    title: i + 1 < parts.length ? `第 ${i + 1} 步` : '产物', layer: 'schematic', caption: '',
    species: p.split('.').map(sm => { const m = toMol(sm), k = m.atoms.map(a => a.map).filter(x => x != null).sort((a, b) => a - b).join(',') + '|' + analyze(m).display; if (!names.has(k)) names.set(k, 's' + ++n); return { id: names.get(k), smiles: sm, label: analyze(m).display }; }),
  }));
  const notes = [], moved = new Set();
  for (let i = 0; i + 1 < frames.length; i++) {
    const d = frameDelta(frames[i].species, frames[i + 1].species), s = suggestArrows(frames[i].species, frames[i + 1].species);
    for (const k of d.dBond.keys()) k.split('-').forEach(x => moved.add(+x));
    if (s.arrows.length) frames[i].arrows = s.arrows;
    notes.push({ frame: i + 1, status: s.reason, alternatives: s.alternatives.length, ...(s.unmapped ? { unmapped: s.unmapped } : {}), ...(s.detail ? { detail: s.detail } : {}) });
  }
  const spec = { id: 'draft', title: title || parts.length + ' 帧草稿', frames }, r = verifyMechanism(spec);
  return { spec, steps: notes, reactingMaps: [...moved], verify: { ok: r.ok, summary: r.summary } };
}
