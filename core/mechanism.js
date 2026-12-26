// 机理规格（JSON）→ 逐帧核验。核验内容：
//   1. 每个物种能解析，逐原子电子账没有 error（价层超限、负的非键电子、金属形式电荷高过最高氧化态）；只有成对箭头的步骤里不该冒出未声明的自由基；
//   2. 弯箭头引用的原子 / 键存在，写法没有歧义；从原子出发的箭头，该原子确有足够的孤对电子（或负电荷 / 单电子 / 金属的 d 电子）；
//      从键出发的箭头，键确实存在、成键电子够分；
//   3. 相邻两帧：元素、电荷、电子总数守恒（帧上可用 enter / exit 声明进场 / 离场的物种）；
//   4. 弯箭头的“电子账”：按箭头推出下一帧（成对箭头挪 2 个电子，单电子箭头挪 1 个、即半根键，一步里全部箭头相加）
//      (a) 映射原子之间哪些键增减；
//      (b) 每个映射原子的非键电子增减——电子最后落在哪个原子上（孤对出发 −2，异裂时接收电子的一端 +2，键 → 键只在键之间挪；金属同样核对）；
//      (c) 映射原子与未编号原子 / 隐含氢之间的键不变；
//      再与下一帧实际画出的结构逐个原子对照。没被箭头碰到的原子必须原样不动；
//   5. 没有编号的部分也要对得上：把箭头作用在整帧的分子图上，去掉两帧共有的映射原子，剩下的片段逐个比对（骨架、氢数、电荷、连在哪个映射原子上）；
//   6. 最后一帧的箭头没有下一帧可对照：推出产物并核对价层；
//   7. 映射号在整条机理中不改元素与同位素，守恒式任一侧都不重复；
//   8. 偶数对电子一步绕成一圈（热禁阻的同面 [4n]）→ 提醒，多半是把几步并成了一步。
// 没有核对的步骤一律写进报告：checks 里 level: "skipped" 的条目、summary.skipped 与 coverage（见 stepCoverage）。
// 核验只读分子图（SMILES / mol 对象解析出的原子与键），从不读绘图坐标：flipX / flipY / rotate / at、物种顺序、
// SMILES 的书写顺序都不影响结论。绘图另做，画不出来或坐标出现 NaN / Infinity 也算错误。
import { toMol, ChemError } from './smiles.js';
import { analyze, checkAtoms, checkBalance, atomElectrons, neighbors, hill, elementCounts, isotopeCounts, withCharge } from './chem.js';
import { ELEMENTS } from './elements.js';
import { scene } from './svg.js';

export const LAYERS = {
  user: '用户原图',
  exact: '精确（脚本核验）',
  literature: '文献',
  schematic: '教学示意',
};

const KINDS = ['pair', 'single'];
// 报告里 coverage.steps[k] 的各项：parse 解析，atoms 逐原子电子账，conservation 守恒，arrowBonds / arrowElectrons 按箭头推键级 / 非键电子，unmapped 未编号部分
const COVERAGE = ['parse', 'atoms', 'conservation', 'arrowBonds', 'arrowElectrons', 'unmapped'];
const asList = x => (x == null ? [] : Array.isArray(x) ? x : [x]);
const molOf = sp => (typeof sp === 'string' ? sp : sp.smiles ?? sp.mol);
const hasSingle = f => asList(f && f.arrows).some(a => a && a.kind === 'single');
const key = (x, y) => (x < y ? `${x}-${y}` : `${y}-${x}`);
const sgn = d => (d >= 0 ? '+' : '') + d;
const finite = v => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(+v);

// SVG 标签（不含文字内容）里出现 NaN / Infinity → 坐标坏了。文字内容不查：NaNH₂、NaNO₂ 这类标签是正常的。
export function svgHasBadNumbers(svg) {
  return (String(svg ?? '').match(/<[^>]*>/g) || []).some(t => /\b(?:NaN|Infinity)\b/.test(t));
}

export function validateSpec(spec) {
  const errs = [];
  if (!spec || typeof spec !== 'object') return ['规格必须是 JSON 对象'];
  if (!spec.title) errs.push('缺少 title');
  if (!Array.isArray(spec.frames) || !spec.frames.length) errs.push('frames 至少要有一帧');
  (Array.isArray(spec.frames) ? spec.frames : []).forEach((f, i) => {
    if (!f || typeof f !== 'object') { errs.push(`第 ${i + 1} 帧应为对象`); return; }
    if (!Array.isArray(f.species) || !f.species.length) errs.push(`第 ${i + 1} 帧缺少 species`);
    const ids = new Set();
    (Array.isArray(f.species) ? f.species : []).forEach((s, k) => {
      if (typeof s !== 'object' || s == null) { errs.push(`第 ${i + 1} 帧第 ${k + 1} 个物种应为对象 { id, smiles }`); return; }
      if (!s.id) errs.push(`第 ${i + 1} 帧第 ${k + 1} 个物种缺少 id`);
      if (ids.has(String(s.id))) errs.push(`第 ${i + 1} 帧物种 id “${s.id}” 重复`);
      ids.add(String(s.id));
      const m = molOf(s);
      if (m == null) errs.push(`第 ${i + 1} 帧物种 ${s.id} 缺少 smiles（或 mol）`);
      else if (typeof m === 'object') {
        if (typeof m.smiles === 'string') return;
        if (!Array.isArray(m.atoms)) errs.push(`第 ${i + 1} 帧物种 ${s.id} 的 mol 对象需要 atoms 数组`);
        else if (!m.atoms.length) errs.push(`第 ${i + 1} 帧物种 ${s.id} 的 mol 没有原子`);
      } else if (typeof m !== 'string') errs.push(`第 ${i + 1} 帧物种 ${s.id} 的 smiles 应为字符串（或 mol 为 { atoms, bonds } 对象）`);
    });
    if (f.layer && !LAYERS[f.layer]) errs.push(`第 ${i + 1} 帧 layer 只能是 ${Object.keys(LAYERS).join(' / ')}`);
  });
  return errs;
}

// ───────── 原子引用：直接在解析出的分子图里找，不经过绘图 ─────────
function frameResolver(f, mols) {
  const byId = new Map(f.species.map((s, k) => [String(s.id), k]));
  return ref => {
    if (typeof ref !== 'string' && typeof ref !== 'number') throw new ChemError(`原子引用应写成 “物种id:映射号”，收到 ${JSON.stringify(ref)}`);
    const sref = String(ref), mm = sref.match(/^(.+?)([:#])(\d+)$/);
    if (!mm) throw new ChemError(`原子引用 “${sref}” 格式应为 物种id:映射号 或 物种id#原子序号`);
    const k = byId.get(mm[1]);
    if (k == null) throw new ChemError(`原子引用 “${sref}” 里的物种 ${mm[1]} 不在这一帧`);
    const mol = mols[k], n = +mm[3];
    let i = -1;
    if (mm[2] === ':') {
      const hits = mol.atoms.map((a, j) => (a.map === n ? j : -1)).filter(j => j >= 0);
      if (hits.length > 1) throw new ChemError(`原子引用 “${sref}”：物种 ${mm[1]} 里映射号 ${n} 出现了 ${hits.length} 次`);
      if (hits.length) i = hits[0];
    } else if (n < mol.atoms.length) i = n;
    if (i < 0) throw new ChemError(`原子引用 “${sref}” 找不到原子`);
    const a = mol.atoms[i];
    return { ref: sref, k, i, el: a.el, map: a.map ?? null, mol };
  };
}

const same = (x, y) => x.k === y.k && x.i === y.i;
const atomKey = x => `${x.k}#${x.i}`;
const bondKey = ([x, y]) => [atomKey(x), atomKey(y)].sort().join('|');
const bondOf = (x, y) => (x.k !== y.k ? null : x.mol.bonds.find(b => (b.a === x.i && b.b === y.i) || (b.a === y.i && b.b === x.i)) || null);
const bondOrder = (x, y) => bondOf(x, y)?.order || 0;
const atomName = (mol, i) => { const a = mol.atoms[i]; return a.map != null ? `${a.el}${a.map}` : `${a.el}#${i}`; };

function readEnd(ref, resolve, role) {
  if (Array.isArray(ref)) {
    if (ref.length !== 2) throw new ChemError(`${role} 写成键时需要恰好两个原子引用`);
    const [x, y] = ref.map(resolve);
    if (same(x, y)) throw new ChemError(`${role} 的键 ${ref.join('–')} 两端是同一个原子`);
    return { bond: [x, y] };
  }
  return { atom: resolve(ref) };
}

// 一根成对箭头的效果：bonds = [[原子, 原子, ±1]]，nb = [[原子, ±2]]（非键电子变化）。写法有歧义或不成立 → 抛错。
function pairEffect(src, dst) {
  if (src.atom) {
    const S = src.atom;
    let X;
    if (dst.atom) {
      X = dst.atom;
      if (same(S, X)) throw new ChemError(`孤对电子箭头从 ${S.ref} 出发又指回 ${S.ref}`);
    } else {
      const [Y, Z] = dst.bond;
      if (same(S, Y)) X = Z;
      else if (same(S, Z)) X = Y;
      else throw new ChemError(`孤对电子从 ${S.ref} 出发，只能形成以 ${S.ref} 为一端的键；指向的键 ${Y.ref}–${Z.ref} 不含它。成新键请写 to: "X" 或 to: ["${S.ref}", "X"]`);
    }
    return { bonds: [[S, X, +1]], nb: [[S, -2]] };
  }
  const [A, B] = src.bond;
  if (dst.atom) {
    const X = dst.atom;
    if (same(X, A) || same(X, B)) return { bonds: [[A, B, -1]], nb: [[X, +2]], hetero: { bond: [A, B], to: X, other: same(X, A) ? B : A } };
    throw new ChemError(`键 ${A.ref}–${B.ref} → 原子 ${X.ref} 有歧义：看不出键的哪一端与 ${X.ref} 成新键（本库不按画面远近猜）。请指向新键的位置：to: ["${A.ref}", "${X.ref}"]（${A.ref} 与 ${X.ref} 成键）或 to: ["${B.ref}", "${X.ref}"]——先写源键中与 X 成新键的那一端，再写 X`);
  }
  const [Y, Z] = dst.bond, inSrc = W => same(W, A) || same(W, B);
  if (inSrc(Y) && inSrc(Z)) throw new ChemError(`箭头从键 ${A.ref}–${B.ref} 出发又指回同一根键`);
  if (!inSrc(Y) && !inSrc(Z)) throw new ChemError(`键 ${A.ref}–${B.ref} 的电子只能挪到与它共用一个原子的位置；指向的键 ${Y.ref}–${Z.ref} 与它没有公共原子。写成 to: ["${A.ref}", "X"] 或 to: ["${B.ref}", "X"]`);
  const P = inSrc(Y) ? Y : Z, X = inSrc(Y) ? Z : Y;
  return { bonds: [[A, B, -1], [P, X, +1]], nb: [] };
}

// 一根单电子箭头（鱼钩）的效果。半根键 = 0.5 键级 = 1 个电子；一步里各箭头相加后，每根键的变化必须是整数。
// transfer: true 表示单电子转移（SET）：电子从原子 S（或一根键）直接到别处的原子 X，不成键。
function singleEffect(src, dst, transfer) {
  if (transfer) {
    const X = dst.atom, own = src.atom ? [src.atom] : src.bond;
    if (!X || own.some(o => same(o, X))) throw new ChemError('transfer: true（单电子转移）的 to 必须是一个原子，而且不能是出发的原子（或出发的键的一端）');
    return src.atom ? { bonds: [], nb: [[src.atom, -1], [X, +1]] } : { bonds: [[...src.bond, -0.5]], nb: [[X, +1]] };
  }
  if (src.atom) {
    const S = src.atom;
    let X = dst.atom;
    if (dst.bond) {
      const [Y, Z] = dst.bond;
      X = same(S, Y) ? Z : same(S, Z) ? Y : null;
      if (!X) throw new ChemError(`单电子从 ${S.ref} 出发，只能参与以 ${S.ref} 为一端的键；指向的键 ${Y.ref}–${Z.ref} 不含它`);
    }
    if (same(S, X)) throw new ChemError(`单电子箭头从 ${S.ref} 出发又指回 ${S.ref}`);
    return { bonds: [[S, X, +0.5]], nb: [[S, -1]] };
  }
  const p = pairEffect(src, dst); // 去向规则与成对箭头相同，只是每项减半
  return { bonds: p.bonds.map(([x, y, d]) => [x, y, d / 2]), nb: p.nb.map(([x, d]) => [x, d / 2]) };
}

// ───────── 偶数对电子一步绕成一圈 ─────────
// 全是“键 → 键”的成对箭头首尾相接成环，每个原子恰好断一根、成一根键：偶数对电子的同面过程热禁阻，画成这样多半是把几步并成了一步
// （一步酯化、H₂ 或 Br₂ 直接加到 C=C 上、酮式直接变烯醇式）。不报的情形：
//   · 环上有 B、Al、Si、P 这类有空轨道的元素或金属（硼氢化、Wittig 的四元环、σ 键复分解）；
//   · 只有一根 σ 键变化的电环化（环丁烯开环，顺旋热允许）；4 对及以上的 [1,j] 迁移（[1,7]-H，异面热允许）；
//   · 4 对及以上、环上有氢从一个杂原子传给另一个杂原子的质子接力（羧酸二聚体、吡啶酮催化的开环、Criegee 中间体的协同重排）：
//     杂原子的孤对让轨道重叠不成一整圈，[4n] 规则管不着；
//   · 环上有累积双键的 sp 碳（烯酮的 [2+2]）；帧上写了 photochemical: true。
// suggest.js 的 forbiddenLoops 用同一条规则（那里只有映射号、没有解析好的箭头效果），改这里要一起改。
const RELAY = new Set(['N', 'O', 'F', 'S', 'Cl', 'Se', 'Br', 'I']);
const LOOP_EXEMPT = new Set(['B', 'Al', 'Ga', 'In', 'Tl', 'Si', 'Ge', 'Sn', 'Pb', 'P', 'As', 'Sb', 'Bi', 'Li', 'Na', 'K', 'Rb', 'Cs', 'Be', 'Mg', 'Ca', 'Sr', 'Ba']);
function forbiddenLoopsOf(effects) {
  const left = new Set(effects.keys()), out = [];
  const keysOf = effects.map(e => [...e.bonds.flatMap(b => [b[0], b[1]]), ...e.nb.map(n => n[0])].map(atomKey));
  while (left.size) {
    const first = left.values().next().value, stack = [first], group = [];
    left.delete(first);
    while (stack.length) { const i = stack.pop(); group.push(i); for (const j of [...left]) if (keysOf[j].some(k => keysOf[i].includes(k))) { left.delete(j); stack.push(j); } }
    if (group.length % 2 || group.some(i => effects[i].nb.length || effects[i].bonds.length !== 2 || effects[i].bonds.some(b => Math.abs(b[2]) !== 1))) continue;
    // 每个原子恰好断一根、成一根 → 首尾相接的一个环；开链（共轭正离子的共振）在两端对不上
    const net = new Map(), atoms = new Map();
    for (const i of group) for (const [x, y, d] of effects[i].bonds) { const k = bondKey([x, y]), n = net.get(k) || { x, y, d: 0 }; n.d += d; net.set(k, n); atoms.set(atomKey(x), x); atoms.set(atomKey(y), y); }
    const slots = [...net.values()].filter(n => n.d), at = (x, d) => slots.filter(n => n.d === d && (same(n.x, x) || same(n.y, x))).length;
    const list = [...atoms.values()];
    if (slots.some(n => Math.abs(n.d) !== 1) || list.some(x => at(x, -1) !== 1 || at(x, 1) !== 1)) continue;
    if (list.some(x => LOOP_EXEMPT.has(x.el) || atomElectrons(x.mol, x.i).metal || neighbors(x.mol, x.i).filter(n => n.order === 2).length === 2)) continue;
    const sigma = slots.filter(n => (n.d < 0 ? bondOrder(n.x, n.y) === 1 : bondOrder(n.x, n.y) === 0));
    if (sigma.length < 2) continue;
    if (group.length >= 4 && sigma.length === 2 && [sigma[0].x, sigma[0].y].some(p => same(p, sigma[1].x) || same(p, sigma[1].y))) continue;
    const relayed = d => sigma.filter(n => n.d === d).flatMap(({ x, y }) => (x.el === 'H' && RELAY.has(y.el) ? [atomKey(x)] : y.el === 'H' && RELAY.has(x.el) ? [atomKey(y)] : []));
    if (group.length >= 4 && relayed(-1).some(h => relayed(1).includes(h))) continue;
    out.push({ pairs: group.length, atoms: list.map(x => atomName(x.mol, x.i)) });
  }
  return out;
}

// ───────── 整帧的分子图：并成一张图、把箭头作用上去、比较没有编号的部分 ─────────
// parts: [{ mol, name }]；offset[k] = 第 k 个分子的第一个原子在大图里的序号
function mergeMols(parts) {
  const g = { atoms: [], bonds: [], offset: [] };
  for (const { mol, name } of parts) {
    const o = g.atoms.length;
    g.offset.push(o);
    for (const a of mol.atoms) g.atoms.push({ ...a, idx: g.atoms.length, from: name });
    for (const b of mol.bonds) g.bonds.push({ a: b.a + o, b: b.b + o, order: b.order });
  }
  return g;
}
// 按箭头的效果改键级、非键电子与形式电荷，返回新图；键级变成负数或半整数（后者由 halfBonds 报错）→ null
function applyEffects(g, effects) {
  const at = x => g.offset[x.k] + x.i, dBond = new Map(), dNb = new Map();
  for (const e of effects) {
    for (const [x, y, d] of e.bonds) { const k = key(at(x), at(y)); dBond.set(k, (dBond.get(k) || 0) + d); }
    for (const [x, d] of e.nb) dNb.set(at(x), (dNb.get(at(x)) || 0) + d);
  }
  const atoms = g.atoms.map(a => ({ ...a })), bonds = [];
  // 形式电荷 = 价电子 − 非键电子 − 键级和，所以键级、非键电子各多 1，电荷就各少 1
  for (const [i, d] of dNb) if (d) { atoms[i].charge -= d; atoms[i].radical = undefined; }
  const seen = new Set();
  const put = (a, b, order) => { if (order < 0 || !Number.isInteger(order)) return false; if (order) bonds.push({ a, b, order }); return true; };
  for (const b of g.bonds) { const k = key(b.a, b.b); seen.add(k); if (!put(b.a, b.b, b.order + (dBond.get(k) || 0))) return null; }
  for (const [k, d] of dBond) {
    const [a, b] = k.split('-').map(Number);
    atoms[a].charge -= d; atoms[b].charge -= d;
    if (!seen.has(k) && !put(a, b, d)) return null;
  }
  return { atoms, bonds, offset: g.offset };
}

// 单电子箭头没有配对：合计让某根键多出或少掉半根。只看本帧的箭头，与下一帧画了什么、原子有没有编号无关
function halfBonds(effects) {
  const net = new Map();
  for (const e of effects) for (const [x, y, d] of e.bonds) { const k = bondKey([x, y]), n = net.get(k) || { x, y, d: 0 }; n.d += d; net.set(k, n); }
  return [...net.values()].filter(n => !Number.isInteger(n.d))
    .map(({ x, y, d }) => `${atomName(x.mol, x.i)}–${atomName(y.mol, y.i)}：单电子箭头只移动了 ${Math.abs(d * 2)} 个电子，一根键的生成或断开要 2 个，还缺一根单电子箭头`);
}

const IONIC_PARTNER = new Set(['N', 'O', 'F', 'P', 'S', 'Cl', 'Se', 'Br', 'I']);
// 去掉两帧都画出的映射原子（common）之后剩下的片段。显式写出、没有共同编号的 H 并回它所连的原子，与隐含氢同样看待。
// whole = true 时映射原子也留在片段里（带着编号参加比对），用于箭头涉及无编号原子、逐原子的账算不全的步骤。
// skeleton = true 只留骨架：不看氢，金属、B、Al 与杂原子之间的键（离子式 / 共价式两种画法，路易斯酸挂上卤离子）也不看。
function restFragments(g, common, whole, skeleton = false) {
  const n = g.atoms.length, adj = g.atoms.map(() => []), h = g.atoms.map(a => a.h || 0), gone = new Array(n).fill(false);
  const isMetal = a => { const e = ELEMENTS[a.el]; return !e.group || (e.group <= 2 && a.el !== 'H') || a.el === 'Al' || a.el === 'B'; };
  for (const b of g.bonds) {
    const A = g.atoms[b.a], B = g.atoms[b.b];
    if (skeleton && ((isMetal(A) && IONIC_PARTNER.has(B.el)) || (isMetal(B) && IONIC_PARTNER.has(A.el)))) continue;
    adj[b.a].push([b.b, b.order]); adj[b.b].push([b.a, b.order]);
  }
  const numbered = i => g.atoms[i].map != null && common.has(g.atoms[i].map), shared = i => !whole && numbered(i);
  g.atoms.forEach((a, i) => {
    if (a.el !== 'H' || a.charge || a.isotope != null || a.h || numbered(i) || adj[i].length !== 1 || adj[i][0][1] !== 1 || gone[adj[i][0][0]]) return;
    gone[i] = true; h[adj[i][0][0]]++;
  });
  const out = [], seen = new Array(n).fill(false);
  for (let s = 0; s < n; s++) {
    if (seen[s] || gone[s] || shared(s) || (skeleton && g.atoms[s].el === 'H')) continue;
    const nodes = [s], loc = new Map([[s, 0]]);
    seen[s] = true;
    for (let k = 0; k < nodes.length; k++) for (const [j] of adj[nodes[k]]) if (!seen[j] && !gone[j] && !shared(j) && !(skeleton && g.atoms[j].el === 'H')) { seen[j] = true; loc.set(j, nodes.length); nodes.push(j); }
    out.push(nodes.map(i => ({
      a: g.atoms[i], h: h[i], m: numbered(i) ? g.atoms[i].map : '',
      nb: adj[i].filter(([j]) => loc.has(j)).map(([j, o]) => [loc.get(j), o]),
      at: adj[i].filter(([j]) => shared(j)).map(([j, o]) => [g.atoms[j].map, o]).sort((x, y) => x[0] - y[0]),
    })));
  }
  return out;
}
// 三种比法：exact 连键级也要一样；kekule 每个原子的键级和一样即可（芳环换一种单双键排法）；skeleton 只看哪些重原子连在一起
const nodeLabel = {
  exact: x => [x.m, x.a.el, x.a.isotope || 0, x.a.charge, x.h, x.at.map(p => p.join(':'))].join('|'),
  kekule: x => [x.m, x.a.el, x.a.isotope || 0, x.a.charge, x.h, x.nb.reduce((t, p) => t + p[1], 0) + x.at.reduce((t, p) => t + p[1], 0), x.at.map(p => p[0])].join('|'),
  skeleton: x => [x.m, x.a.el, x.a.isotope || 0, x.at.map(p => p[0])].join('|'),
};
// WL 着色：字符串 → 编号的字典由两边共用，颜色才能直接比
function colourFragment(f, mode, dict) {
  const id = t => { if (!dict.has(t)) dict.set(t, dict.size); return dict.get(t); };
  let col = f.map(x => id(mode + nodeLabel[mode](x))), kinds = new Set(col).size;
  for (let r = 0; r < f.length; r++) {
    const next = f.map((x, i) => id(col[i] + '/' + x.nb.map(([j, o]) => (mode === 'exact' ? o + ':' : '') + col[j]).sort().join(',')));
    col = next;
    const k = new Set(col).size;
    if (k === kinds) break;
    kinds = k;
  }
  return { f, col, key: [...col].sort((x, y) => x - y).join(',') };
}
// 颜色相同的两个片段是否真的同构（WL 分不开的规则图靠回溯；步数用完就按颜色的结论算相同）
function sameFragment(p, q, mode) {
  const n = p.f.length, map = new Array(n).fill(-1), used = new Array(n).fill(false);
  const order = [0], inOrder = new Set(order);
  for (let k = 0; k < order.length; k++) for (const [j] of p.f[order[k]].nb) if (!inOrder.has(j)) { inOrder.add(j); order.push(j); }
  let budget = 20000;
  const rec = k => {
    if (k === n) return true;
    if (budget-- <= 0) return true;
    const i = order[k];
    for (let j = 0; j < n; j++) {
      if (used[j] || p.col[i] !== q.col[j]) continue;
      const done = p.f[i].nb.filter(([x]) => map[x] >= 0);
      if (!done.every(([x, o]) => q.f[j].nb.some(([y, r]) => y === map[x] && (mode !== 'exact' || r === o)))) continue;
      if (q.f[j].nb.filter(([y]) => used[y]).length !== done.length) continue;
      map[i] = j; used[j] = true;
      if (rec(k + 1)) return true;
      map[i] = -1; used[j] = false;
    }
    return false;
  };
  return rec(0);
}
function unmatched(P, Q, mode) {
  const dict = new Map(), q = Q.map(f => colourFragment(f, mode, dict)), left = [];
  for (const f of P) {
    const p = colourFragment(f, mode, dict), k = q.findIndex(x => x.key === p.key && sameFragment(p, x, mode));
    if (k < 0) left.push(f); else q.splice(k, 1);
  }
  return [left, q.map(x => x.f)];
}
const fragmentName = f => {
  const mol = { atoms: f.map(x => ({ ...x.a, h: x.h })), bonds: [] }, q = mol.atoms.reduce((t, a) => t + a.charge, 0);
  const maps = [...new Set(f.flatMap(x => x.at.map(p => p[0])))].sort((x, y) => x - y);
  return `${f[0].a.from} 的 ${withCharge(hill(elementCounts(mol), isotopeCounts(mol)), q)}${maps.length ? `（连在 ${maps.slice(0, 3).join('、')} 号原子上）` : ''}`;
};
// 没有编号的部分：按箭头推出的图与下一帧的图逐片段比对。返回 null（一致）或 { skeleton: 骨架是否变了, text }
function compareRest(predicted, actual, common, whole) {
  let [p, q] = unmatched(restFragments(predicted, common, whole), restFragments(actual, common, whole), 'exact');
  if (p.length || q.length) [p, q] = unmatched(p, q, 'kekule');
  if (!p.length && !q.length) return null;
  const bone = unmatched(restFragments(predicted, common, whole, true), restFragments(actual, common, whole, true), 'skeleton');
  const list = fs => (fs.length ? fs.slice(0, 4).map(fragmentName).join('，') + (fs.length > 4 ? ` 等 ${fs.length} 处` : '') : '无');
  return { skeleton: !!(bone[0].length || bone[1].length), text: `前一帧（按箭头推出）${list(p)}；后一帧画的是 ${list(q)}` };
}

// 物种里没有声明的自由基（单电子）原子下标
function undeclaredRadicals(mol) {
  const out = new Map();
  mol.atoms.forEach((a, i) => { const e = atomElectrons(mol, i); if (!e.metal && e.unpaired && a.radical == null) out.set(i, e.unpaired); });
  return out;
}

// 绘图参数是否会算出非有限坐标（分子对象的 x / y、at、rotate、bondLength）
function drawProblem(s) {
  const m = molOf(s);
  if (m && typeof m === 'object' && Array.isArray(m.atoms)) {
    for (let k = 0; k < m.atoms.length; k++) {
      const a = m.atoms[k] || {};
      for (const c of ['x', 'y']) if (a[c] != null && !finite(a[c])) return `物种 ${s.id} 第 ${k} 个原子的坐标 ${c} = ${JSON.stringify(a[c])} 不是有限数`;
    }
  }
  if (s.at != null && !(Array.isArray(s.at) && s.at.length === 2 && s.at.every(finite))) return `物种 ${s.id} 的 at 应为 [x, y] 两个数，收到 ${JSON.stringify(s.at)}`;
  if (s.rotate != null && !finite(s.rotate)) return `物种 ${s.id} 的 rotate 应为角度数值，收到 ${JSON.stringify(s.rotate)}`;
  return null;
}

// 不画出来的物种也不能含有超价原子。正常时不另加一项，已有专题的统计保持不变。
function checkAuxiliary(issues, name, fi, add) {
  const errors = issues.filter(x => x.level === 'error');
  if (errors.length) add(name + ' 电子账', false, errors.map(x => x.msg).join('；'), 'error', fi);
}

function verifyFrame(spec, f, fi, opts, add, prev) {
  const out = { index: fi, title: f.title || `第 ${fi + 1} 帧`, species: [], hidden: [], svg: '', arrows: [], error: null };
  // 1. 解析：只要分子图
  const mols = [];
  f.species.forEach((s, k) => {
    try { mols[k] = toMol(molOf(s)); } catch (e) { add(`物种 ${s.id} 解析`, false, e.message, 'error', fi); }
  });
  const parsed = f.species.every((s, k) => mols[k]);
  // 2. 逐物种电子账
  // 自由基的来历：本帧或上一帧有单电子箭头；或者上一帧里已经交代过来历的同一个映射原子原样留到了这一帧
  const radicalsExpected = hasSingle(f) || (fi > 0 && hasSingle(spec.frames[fi - 1]));
  out.radicals = new Set();
  f.species.forEach((s, k) => {
    const smiles = typeof molOf(s) === 'string' ? molOf(s) : null;
    if (!mols[k]) { out.species.push({ id: s.id, label: s.label || '', smiles, formula: '', charge: 0, display: '（无法解析）', mw: null, issues: [] }); return; }
    const a = analyze(mols[k]);
    out.species.push({ id: s.id, label: s.label || '', smiles, formula: a.formula, charge: a.charge, display: a.display, mw: a.molecularWeight, issues: a.issues });
    const errs = a.issues.filter(x => x.level === 'error');
    add(`物种 ${s.id} 电子账`, !errs.length, errs.length ? errs.map(x => x.msg).join('；') : `${a.display}，价层与电荷无误`, errs.length ? 'error' : 'pass', fi);
    const rad = undeclaredRadicals(mols[k]);
    // 未声明自由基由下面按帧判断，不重复报
    a.issues.filter(x => x.level === 'warning' && !rad.has(x.atom)).forEach(x => add(`物种 ${s.id}`, false, x.msg, 'warning', fi));
    for (const [i, n] of rad) {
      const m = mols[k].atoms[i].map;
      if (radicalsExpected || (m != null && prev?.radicals.has(m))) { if (m != null) out.radicals.add(m); continue; }
      add(`物种 ${s.id} 自由基`, false, `${atomName(mols[k], i)} 有 ${n} 个单电子（自由基），但本帧和上一帧都没有单电子箭头（kind: "single"）。成对弯箭头不会产生自由基：多半是电荷或氢数写漏了；确实是自由基就用单电子箭头画出它的来历`, 'warning', fi);
    }
  });
  // 隐藏物种参加守恒与原子映射核验，但不能用作本帧的箭头端点。
  out.hiddenMols = [];
  asList(f.hidden).forEach((h, k) => {
    try {
      const m = toMol(molOf(h)), a = analyze(m);
      checkAuxiliary(a.issues, `隐藏物种 ${k + 1}`, fi, add);
      out.hiddenMols.push(m);
      out.hidden.push({ label: (h && h.label) || '', display: a.display });
    } catch (e) { add(`隐藏物种 ${k + 1}`, false, e.message, 'error', fi); out.hiddenBroken = true; }
  });
  if (parsed) {
    // 3. 同一帧映射号不重复（否则 物种:映射号 与逐原子对照都有歧义）
    const seen = new Map();
    [...mols, ...out.hiddenMols].forEach((mol, k) => {
      const name = k < mols.length ? String(f.species[k].id) : `隐藏物种 ${k - mols.length + 1}`;
      for (const a of mol.atoms) if (a.map != null) {
        if (!seen.has(a.map)) seen.set(a.map, []);
        seen.get(a.map).push(name);
      }
    });
    const dups = [...seen].filter(([, v]) => v.length > 1);
    if (dups.length) add(`第 ${fi + 1} 帧映射号`, false, dups.map(([m, v]) => `映射号 ${m} 出现了 ${v.length} 次（${[...new Set(v)].join('、')}）`).join('；') + '；同一帧里一个映射号只能标一个原子', 'error', fi);
    out.dupMaps = dups.length > 0;
    // 4. 箭头：先读引用，再查出发点，最后解读去向
    const resolve = frameResolver(f, mols);
    const arrows = asList(f.arrows).map((ar, k) => {
      try {
        if (!ar || typeof ar !== 'object' || Array.isArray(ar)) throw new ChemError('箭头应为对象 { from, to }');
        const kind = ar.kind ?? 'pair';
        if (!KINDS.includes(kind)) throw new ChemError(`kind 只能是 "pair"（默认，一对电子）或 "single"（单电子），收到 ${JSON.stringify(ar.kind)}`);
        if (ar.from == null) throw new ChemError('箭头缺少 from');
        if (ar.to == null) throw new ChemError('箭头缺少 to');
        if (ar.transfer != null && typeof ar.transfer !== 'boolean') throw new ChemError(`transfer 只能是 true / false，收到 ${JSON.stringify(ar.transfer)}`);
        return { k, ar, kind, src: readEnd(ar.from, resolve, 'from'), dst: readEnd(ar.to, resolve, 'to') };
      } catch (e) { add(`箭头 ${k + 1}`, false, e.message, 'error', fi); return { k, ar, bad: true, unresolved: true }; }
    });
    const demand = new Map(), pairs = new Map(); // 成对箭头不能把两个未成对电子当作一对孤对
    for (const p of arrows) if (!p.bad) {
      const d = p.src.atom ? atomKey(p.src.atom) : bondKey(p.src.bond);
      demand.set(d, (demand.get(d) || 0) + (p.kind === 'single' ? 1 : 2));
      if (p.src.atom && p.kind === 'pair') pairs.set(d, (pairs.get(d) || 0) + 1);
    }
    for (const p of arrows) {
      if (p.bad) continue;
      const nm = `箭头 ${p.k + 1}`;
      if (p.src.bond) {
        const [x, y] = p.src.bond, order = bondOrder(x, y), need = demand.get(bondKey(p.src.bond));
        if (!order) { add(nm + ' 出发的键', false, `${x.ref} 与 ${y.ref} 之间没有键`, 'error', fi); p.bad = true; }
        else if (2 * order < need) { add(nm + ' 出发的键', false, `${x.ref}–${y.ref} 键级 ${order}（${2 * order} 个成键电子），但从它出发的箭头要拿走 ${need} 个`, 'error', fi); p.bad = true; }
        else add(nm + ' 出发的键', true, `${x.ref}–${y.ref} 键存在`, 'pass', fi);
        // 小写芳香 SMILES 的双键位置由凯库勒化程序决定，换个写法就可能挪位：推 π 电子的环要写成凯库勒式
        if (order && bondOf(x, y).aromatic) add(nm + ' 芳香键', false, `${x.ref}–${y.ref} 来自小写芳香 SMILES，单 / 双键位置是程序排的（这里是 ${order} 级），换个写法可能变；箭头要推这个环的电子时，请把它写成凯库勒式（大写原子 + 显式 =）`, 'warning', fi);
      } else {
        const S = p.src.atom, e = atomElectrons(S.mol, S.i), need = demand.get(atomKey(S)), one = p.kind === 'single' ? 1 : 2;
        // 金属按 d 电子数查（族数 − 形式电荷 − 成键用掉的）；镧系、锕系没有可靠的数法，不查并记进 coverage
        const needPairs = pairs.get(atomKey(S)) || 0;
        const have = e.metal ? e.dElectrons : e.nonbonding;
        const shortPairs = !e.metal && p.kind === 'pair' && have >= need && needPairs > e.lonePairs;
        const ok = !shortPairs && (have == null || have >= need);
        if (have == null) out.uncountedMetal = true;
        const detail = have == null ? `${S.ref}（${S.el}）给出电子；这种金属的价层电子数不核对`
          : e.metal ? (ok ? `${S.ref}（${S.el}，金属）有 ${have} 个 d 电子` : `${S.ref}（${S.el}，金属，形式电荷 ${S.mol.atoms[S.i].charge}）只剩 ${Math.max(0, have)} 个 d 电子，但从它出发的箭头要拿走 ${need} 个`)
          : shortPairs ? `${S.ref}（${S.el}）有 ${e.unpaired} 个单电子、${e.lonePairs} 对孤对电子，从它出发的成对箭头需要 ${needPairs} 对孤对电子`
          : ok ? `${S.ref}（${S.el}）有 ${e.nonbonding} 个非键电子`
            : e.nonbonding >= one ? `${S.ref}（${S.el}）只有 ${e.nonbonding} 个非键电子，但从它出发的箭头要拿走 ${need} 个`
              : `${S.ref}（${S.el}）没有可给出的${p.kind === 'single' ? '单电子' : '孤对电子'}`;
        add(nm + ' 出发的电子', ok, detail, ok ? 'pass' : 'error', fi);
        if (!ok) p.bad = true;
      }
      if (p.ar.transfer && p.kind !== 'single') { add(nm + ' 的去向', false, 'transfer: true（单电子转移）只用于 kind: "single"', 'error', fi); p.bad = true; }
      else {
        try { p.effect = p.kind === 'single' ? singleEffect(p.src, p.dst, p.ar.transfer === true) : pairEffect(p.src, p.dst); } catch (e) { add(nm + ' 的去向', false, e.message, 'error', fi); p.bad = true; }
      }
    }
    // 只看成对箭头；同一组里混有单电子箭头或孤对的不算
    if (!arrows.some(p => p.bad) && f.photochemical !== true) for (const { pairs, atoms } of forbiddenLoopsOf(arrows.map(p => p.effect))) {
      add(`第 ${fi + 1} 帧箭头成环`, false, `${pairs} 对电子在 ${atoms.join('、')} 之间一步绕成一圈（热禁阻的同面 [4n] 过程）：电子账能对上，但多半是把几步并成了一步，请拆成真实的中间步骤；确实是光化学过程（如 [2+2]），在这一帧写 photochemical: true 并在 caption 里说明`, 'warning', fi, 'forbidden_loop');
    }
    out.arrowInfo = arrows.map(p => ({ kind: p.kind, bad: !!p.bad, resolved: !p.unresolved, effect: p.effect || null }));
    out.mols = mols;
  }
  // 5. 绘图（与核验结论无关，但画不出来 / 坐标非有限也算错误）
  if (!parsed) { out.error = '有物种无法解析，本帧未绘制'; return out; }
  const L = f.bondLength || spec.bondLength || opts.bondLength || 38;
  const problem = f.species.map(drawProblem).find(Boolean) || (finite(L) && +L > 0 ? null : `bondLength 应为正数，收到 ${JSON.stringify(L)}`);
  if (problem) { out.error = problem; add('绘制', false, problem, 'error', fi); return out; }
  // 引用都找得到的箭头照画（哪怕写法有错，图上也能看到错在哪）；引用不存在的箭头画不出来，只在核验里报错
  const drawable = asList(f.arrows).filter((ar, k) => out.arrowInfo[k].resolved);
  try {
    const sc = scene(f.species.map(s => ({ ...s, mol: molOf(s) })), drawable, { highlight: f.highlight || spec.highlight, lonePairs: f.lonePairs ?? spec.lonePairs, showMaps: opts.showMaps ?? spec.showMaps, title: f.title, bondLength: +L, includeScene: opts.includeScene });
    if (opts.includeScene) out.scene = sc;
    if (svgHasBadNumbers(sc.svg)) { out.error = '图形坐标出现 NaN / Infinity（检查 mol 对象的 x / y、at、rotate 是否为数字）'; add('绘制', false, out.error, 'error', fi); }
    else out.svg = sc.svg;
  } catch (e) {
    out.error = e.message;
    add('绘制', false, e.message, 'error', fi);
  }
  return out;
}

// 守恒式一侧的全部映射原子：映射号 → { el, label（含同位素）, nb, bo（含氢的键级和）, h, bonds: 映射号 → 键级 }
// 金属的 nb = 族数 − 形式电荷 − 键级和（族数未知时按 0 算），只用来求两帧之差
function atomTable(mols, onDuplicate) {
  const t = new Map();
  for (const mol of mols) mol.atoms.forEach((a, i) => {
    if (a.map == null) return;
    const e = atomElectrons(mol, i), bonds = new Map();
    for (const b of mol.bonds) {
      const j = b.a === i ? b.b : b.b === i ? b.a : -1;
      if (j >= 0 && mol.atoms[j].map != null) bonds.set(mol.atoms[j].map, b.order);
    }
    if (t.has(a.map)) onDuplicate(a.map);
    const label = a.isotope == null ? a.el : a.isotope + a.el;
    t.set(a.map, { el: a.el, label, metal: !!e.metal, nb: e.metal ? (e.group ?? 0) - a.charge - e.bondOrder : e.nonbonding, bo: e.bondOrder, h: a.h || 0, bonds });
  });
  return t;
}

// 按箭头推出的变化与下一帧实际的变化逐项对照。effects 为空 = 预期什么都不变。
// singles：这一步画了单电子箭头（不再提示“均裂请用单电子箭头”）
function ledger(ta, tb, effects, singles = false) {
  const half = halfBonds(effects);
  if (half.length) return { bad: half, good: [], moved: [], unknown: 0, half: true }; // 推不出下一帧，别的不再比
  const both = m => ta.has(m) && tb.has(m) && ta.get(m).label === tb.get(m).label;
  const predB = new Map(), predN = new Map(), hetero = [];
  let unknown = 0;
  for (const eff of effects) {
    const atoms = [...eff.bonds.flatMap(b => [b[0], b[1]]), ...eff.nb.map(n => n[0])];
    // 两端都有编号的键照样推算，哪怕同一根箭头还碰到没有编号的原子：映射原子之间的键级只由这些项相加而来
    for (const [x, y, d] of eff.bonds) if (x.map != null && y.map != null) predB.set(key(x.map, y.map), (predB.get(key(x.map, y.map)) || 0) + d);
    if (atoms.some(x => x.map == null)) { unknown++; continue; }
    for (const [x, d] of eff.nb) predN.set(x.map, (predN.get(x.map) || 0) + d);
    if (eff.hetero) hetero.push(eff.hetero);
  }
  const bad = [], good = [], moved = [];
  const desc = k => { const [x, y] = k.split('-').map(Number); return `${ta.get(x).el}${x}–${ta.get(y).el}${y}`; };
  // (a) 映射原子之间的键级：先按箭头顺序，再补上箭头没提到、实际却变了的键（按映射号排序，与 SMILES 写法无关）
  const changed = new Set();
  for (const [t1, t2] of [[ta, tb], [tb, ta]]) for (const [m, x] of t1) for (const [y, o] of x.bonds) if ((t2.get(m)?.bonds.get(y) || 0) !== o) changed.add(key(m, y));
  const byNum = (p, q) => { const [a1, b1] = p.split('-').map(Number), [a2, b2] = q.split('-').map(Number); return a1 - a2 || b1 - b2; };
  for (const k of [...predB.keys(), ...[...changed].filter(k => !predB.has(k)).sort(byNum)]) {
    const [x, y] = k.split('-').map(Number);
    if (!both(x) || !both(y)) continue;
    const actual = (tb.get(x).bonds.get(y) || 0) - (ta.get(x).bonds.get(y) || 0), want = predB.get(k) || 0;
    if (actual !== want) bad.push(`${desc(k)}：箭头推出键级 ${sgn(want)}，下一帧画的是 ${sgn(actual)}`);
    else if (want) good.push(`${desc(k)} ${sgn(want)}`);
  }
  if (unknown) return { bad, good, moved, unknown };
  // (b) 非键电子：电子对落在哪个原子上；(c) 与未编号原子 / 隐含氢之间的键
  const dnb = new Map();
  for (const m of [...ta.keys()].sort((p, q) => p - q)) {
    if (!both(m)) continue;
    const x = ta.get(m), y = tb.get(m), nm = `${x.el}${m}`;
    const actual = y.nb - x.nb, want = predN.get(m) || 0;
    dnb.set(m, actual);
    if (actual !== want) bad.push(x.metal ? `${nm}（金属）：箭头推出留在金属上的价层电子 ${sgn(want)}，下一帧是 ${sgn(actual)}；检查金属的形式电荷与键级` : `${nm}：箭头推出非键电子 ${sgn(want)}，下一帧是 ${sgn(actual)}（${x.nb} → ${y.nb}）`);
    else if (want) moved.push(`${nm} ${sgn(want)}`);
    let explained = 0;
    for (const p of new Set([...x.bonds.keys(), ...y.bonds.keys()])) if (both(p)) explained += (y.bonds.get(p) || 0) - (x.bonds.get(p) || 0);
    for (const [k, d] of predB) { const [u, v] = k.split('-').map(Number), p = u === m ? v : v === m ? u : null; if (p != null && !both(p)) explained += d; }
    const rest = (y.bo - x.bo) - explained;
    if (rest) bad.push(`${nm}：与未编号原子 / 隐含氢之间的键级和变了 ${sgn(rest)}${x.h !== y.h ? `（氢数 ${x.h} → ${y.h}）` : ''}，箭头没有交代；参与成键 / 断键的原子都要编映射号，转移的 H 写成显式 [H:n] 并画出箭头`);
  }
  // 提示：异裂箭头指反了 / 成对箭头却出现了奇数电子变化
  for (const h of hetero) {
    const X = h.to.map, Y = h.other.map;
    if (!dnb.has(X) || !dnb.has(Y)) continue;
    const pX = predN.get(X) || 0, pY = predN.get(Y) || 0;
    if (pX - dnb.get(X) === 2 && dnb.get(Y) - pY === 2) bad.push(`提示：箭头 ${h.bond[0].ref}–${h.bond[1].ref} → ${h.to.ref} 把成键电子给了 ${h.to.ref}，但下一帧这对电子落在 ${h.other.ref} 上——箭头应指向 ${h.other.ref}`);
  }
  if (!singles && [...dnb].some(([m, d]) => d % 2 && d !== (predN.get(m) || 0))) bad.push('提示：下一帧有原子的非键电子变了奇数个（出现自由基），成对弯箭头只会成对地移动电子；均裂请画两根 kind: "single" 箭头');
  return { bad, good, moved, unknown };
}

// 一步的结论写进 cover：checked = 真的比过（不论对错），否则 skipped 并记下原因
const REASONS = {
  parse_error: '有物种无法解析', hidden_error: 'hidden / enter / exit 里有物种无法解析', conserve_false: '规格写了 conserve: false',
  check_arrows_false: '规格写了 checkArrows: false', duplicate_maps: '同一帧里映射号重复', arrow_error: '箭头本身有错',
  unmapped_arrow_atoms: '箭头涉及没有映射号的原子', not_conserved: '两帧不守恒', uncounted_metal: '镧系 / 锕系金属的价层电子数不核对', last_frame: '最后一帧，没有下一帧可对照',
};
function stepCoverage(from, to) {
  const c = { from, to }, skipped = [];
  for (const k of COVERAGE) c[k] = 'checked';
  return { c, skipped, skip(reason, ...keys) { for (const k of keys) if (c[k] !== 'skipped') { c[k] = 'skipped'; skipped.push({ from, to, check: k, reason, detail: REASONS[reason] }); } } };
}
const captionNote = f => (f.caption ? `；本帧说明：${String(f.caption).replace(/\s+/g, ' ').slice(0, 160)}` : '；caption 里没有说明理由');

function verifyStep(spec, frames, i, add, identities) {
  const A = frames[i], B = frames[i + 1], fA = spec.frames[i], fB = spec.frames[i + 1], cover = stepCoverage(i + 1, i + 2);
  if (!A.mols || !B.mols) { cover.skip('parse_error', ...COVERAGE); return cover; }
  let enter = [], exit = [], conserved = false;
  if (A.hiddenBroken || B.hiddenBroken) cover.skip('hidden_error', 'conservation', 'unmapped');
  else {
    const name = `第 ${i + 1} → ${i + 2} 帧守恒`;
    try {
      [enter, exit] = ['enter', 'exit'].map(role => asList(fB[role]).map((x, k) => {
        const mol = toMol(molOf(x));
        checkAuxiliary(checkAtoms(mol).issues, `${role} 物种 ${k + 1}`, i + 1, add);
        return mol;
      }));
      const bal = checkBalance([...A.mols, ...A.hiddenMols, ...enter], [...B.mols, ...B.hiddenMols, ...exit]);
      const errs = bal.issues.filter(x => x.level === 'error');
      conserved = !errs.length;
      const text = errs.map(x => x.msg).join('；');
      if (conserved || fB.conserve !== false) add(name, conserved, text || `${bal.left.formula}，电荷 ${bal.left.charge}，电子 ${bal.left.electrons}`, conserved ? 'pass' : 'error', i + 1);
      else { cover.skip('conserve_false', 'conservation'); add(name, false, `没有核对：第 ${i + 2} 帧写了 conserve: false。实际相差：${text}${captionNote(fB)}`, 'skipped', i + 1, 'conserve_false'); }
    } catch (e) { cover.skip('hidden_error', 'conservation', 'unmapped'); add(name, false, `enter / exit 里有物种无法解析：${e.message}`, 'error', i + 1); }
  }
  // 与守恒式使用同一批原子，否则把同种元素的两个产物藏起来就能互换电荷。
  // 允许中途省略映射号，但再次使用同一编号时，必须仍指向同一元素及同位素。
  let duplicate = A.dupMaps || B.dupMaps;
  function side(frame, extra, role) {
    return atomTable([...frame.mols, ...frame.hiddenMols, ...extra], m => {
      if (!frame.dupMaps) add(`第 ${i + 2} 帧 ${role} 映射号`, false, `计入 ${role} 后映射号 ${m} 重复`, 'error', i + 1);
      duplicate = true;
    });
  }
  const ta = side(A, enter, 'enter'), tb = side(B, exit, 'exit');
  const name = `第 ${i + 1} → ${i + 2} 帧弯箭头电子账`, info = A.arrowInfo || [], off = fA.checkArrows === false;
  if (duplicate) { cover.skip('duplicate_maps', 'arrowBonds', 'arrowElectrons', 'unmapped'); return cover; }
  for (const [table, fi, extra, role] of [[ta, i, enter, 'enter'], [tb, i + 1, exit, 'exit']]) {
    // enter 记在守恒式左侧，但它与 exit 都声明在后一帧。
    const extraMaps = new Set(extra.flatMap(mol => mol.atoms.map(a => a.map)));
    for (const [m, { label }] of table) {
      const prev = identities.get(m), aux = extraMaps.has(m);
      const where = aux ? `第 ${i + 2} 帧 ${role}` : `第 ${fi + 1} 帧`;
      if (prev && prev.label !== label) add(`映射号 ${m}`, false, `${prev.where}是 ${prev.label}，${where}变成 ${label}；同一映射号不能改变元素或同位素标记`, 'error', aux ? i + 1 : fi, 'map_identity');
      identities.set(m, { where, label });
    }
  }
  if (info.some(x => x.bad)) { cover.skip('arrow_error', 'arrowBonds', 'arrowElectrons', 'unmapped'); return cover; } // 箭头本身有错，上面已逐根报过
  const singles = info.some(x => x.kind === 'single'), effects = info.map(x => x.effect), r = ledger(ta, tb, effects, singles);
  // 没有编号的部分：conserved 才比（不守恒时片段必然对不上，上面已经报过）
  let rest = null;
  if (conserved) {
    const named = (f, mols) => f.species.map((s, k) => ({ mol: mols[k], name: `物种 ${s.id}` })), extra = (mols, n) => mols.map(mol => ({ mol, name: n }));
    const predicted = applyEffects(mergeMols([...named(fA, A.mols), ...extra(A.hiddenMols, '未画出的物种'), ...extra(enter, 'enter')]), effects);
    const actual = mergeMols([...named(fB, B.mols), ...extra(B.hiddenMols, '未画出的物种'), ...extra(exit, 'exit')]);
    if (predicted) rest = compareRest(predicted, actual, new Set([...ta.keys()].filter(m => tb.get(m)?.label === ta.get(m).label)), r.unknown > 0);
  } else cover.skip(cover.c.conservation === 'skipped' ? 'conserve_false' : 'not_conserved', 'unmapped');
  if (off) {
    // 什么都没变、也没画箭头（如只换了构象）：其实已经比过，没有东西可跳过
    if (!info.length && !r.bad.length && conserved && !rest) return cover;
    cover.skip('check_arrows_false', 'arrowBonds', 'arrowElectrons', 'unmapped');
    const diff = [...r.bad, ...(rest ? [`未编号部分：${rest.text}`] : [])];
    add(name, false, `没有核对：第 ${i + 1} 帧写了 checkArrows: false。${diff.length ? `实际对不上的有：${diff.join('；')}` : conserved ? '其实都对得上，可以去掉这个开关' : '两帧不守恒，无从比较'}${captionNote(fA)}`, 'skipped', i, 'check_arrows_false');
    return cover;
  }
  if (r.half) cover.skip('arrow_error', 'arrowBonds', 'arrowElectrons', 'unmapped');
  if (r.unknown) cover.skip('unmapped_arrow_atoms', 'arrowBonds', 'arrowElectrons');
  if (A.uncountedMetal) cover.skip('uncounted_metal', 'arrowElectrons');
  if (!info.length) {
    if (r.bad.length) add(name, false, `第 ${i + 1} 帧没有画弯箭头，但到第 ${i + 2} 帧映射原子变了：${r.bad.join('；')}。补上弯箭头；若这一步确实不需要箭头（如只换了共振式），在第 ${i + 1} 帧写 checkArrows: false 并在 caption 里说明`, 'warning', i);
  } else if (r.bad.length) add(name, false, r.bad.join('；'), 'error', i);
  else {
    const parts = [(singles ? '单电子箭头已逐个电子推算；' : '') + (r.good.length ? '键级变化与箭头一致：' + r.good.join('，') : '映射原子之间没有键级变化')];
    if (!r.unknown) parts.push(r.moved.length ? (singles ? '电子去向一致：' : '电子对去向一致：') + r.moved.join('，') : '映射原子的非键电子都没变');
    if (conserved && !rest && !r.unknown) parts.push('没有编号的部分也对得上');
    add(name, true, parts.join('；'), 'pass', i);
  }
  if (r.unknown) add(`第 ${i + 1} 帧箭头`, false, `${r.unknown} 根箭头涉及没有映射号的原子，只推算了有编号的原子之间的键级，本步不逐个原子核对电子对去向，${!conserved ? '两帧又不守恒，箭头等于没有核对' : `另外比对了整帧的分子图：${rest ? `按箭头推出的结构与下一帧对不上，${rest.text}` : '按箭头推出的结构与下一帧一致'}`}；给这些原子加映射号（如 [OH:3]、[H:9]）即可核验`, 'warning', i);
  else if (rest) {
    // 骨架变了而箭头没有交代 → 错误，与映射原子一视同仁；没画箭头，或只差氢 / 电荷 / 键级（质子转移、共振式）→ 提醒
    add(`第 ${i + 1} → ${i + 2} 帧未编号部分`, false, `${rest.skeleton ? '没有编号的原子换了连接方式' : '没有编号的原子之间有氢、电荷或键级的变化'}，箭头没有交代：${rest.text}。给参与变化的原子编映射号并画出箭头，或检查两帧的结构是否写错`, rest.skeleton && info.length ? 'error' : 'warning', i, 'unmapped_changed');
  }
  return cover;
}

// 最后一帧的箭头没有下一帧可对照：把箭头作用上去，核对推出的结构价层是否成立
function verifyLastArrows(spec, frame, fi, add) {
  const cover = stepCoverage(fi + 1, null), info = frame.arrowInfo || [];
  for (const k of ['conservation', 'unmapped']) delete cover.c[k];
  if (!frame.mols) { cover.skip('parse_error', 'parse', 'atoms', 'arrowBonds', 'arrowElectrons'); return cover; }
  if (info.some(x => x.bad)) { cover.skip('arrow_error', 'arrowBonds', 'arrowElectrons'); return cover; }
  const name = `第 ${fi + 1} 帧箭头推出的结构`;
  const g = mergeMols(spec.frames[fi].species.map((s, k) => ({ mol: frame.mols[k], name: s.id }))), after = applyEffects(g, info.map(x => x.effect));
  cover.skip('last_frame', 'arrowBonds', 'arrowElectrons');
  if (!after) { add(name, false, halfBonds(info.map(x => x.effect)).join('；'), 'error', fi, 'last_frame'); return cover; }
  const errs = checkAtoms(after).issues.filter(x => x.level === 'error');
  if (errs.length) add(name, false, errs.map(x => { const a = after.atoms[x.atom]; return `物种 ${a.from} 的 ${a.el}${a.map ?? ''}：${x.msg.slice(x.msg.indexOf('：') + 1)}`; }).join('；'), 'error', fi, 'last_frame');
  else add(name, false, `没有下一帧可对照：按箭头推出 ${analyze(after).species.map(x => x.display).join(' + ')}，价层与电荷成立，但没有核对它是不是要画的产物；再加一帧产物即可完整核验`, 'skipped', fi, 'last_frame');
  return cover;
}

export function verifyMechanism(spec, opts = {}) {
  const checks = [];
  const add = (name, ok, detail = '', level = ok ? 'pass' : 'error', frame = null, code) => checks.push({ name, ok: !!ok, level, detail: String(detail), frame, ...(code && { code }) });
  const specErrs = validateSpec(spec);
  if (specErrs.length) {
    specErrs.forEach(e => add('规格格式', false, e));
    return { ok: false, checks, frames: [], summary: summarize(checks), coverage: { complete: false, steps: [], skipped: [], stereo: 'not_checked' } };
  }
  const frames = [];
  spec.frames.forEach((f, fi) => frames.push(verifyFrame(spec, f, fi, opts, add, frames[fi - 1])));
  const covers = [], identities = new Map();
  for (let i = 0; i + 1 < frames.length; i++) covers.push(verifyStep(spec, frames, i, add, identities));
  const last = frames.length - 1;
  if (asList(spec.frames[last].arrows).length || (!last && !frames[0].mols)) covers.push(verifyLastArrows(spec, frames[last], last, add));
  frames.forEach(f => { for (const k of ['mols', 'hiddenMols', 'arrowInfo', 'dupMaps', 'hiddenBroken', 'radicals', 'uncountedMetal']) delete f[k]; });
  const summary = summarize(checks), skipped = covers.flatMap(c => c.skipped);
  // 核验从不读 SMILES 里的 @ 与 / \：规格里写了构型就说明没有核对
  const smilesOf = s => { const m = s && molOf(s); return typeof m === 'string' ? m : m?.smiles ?? ''; };
  const stereo = spec.frames.some(f => [f.species, f.hidden, f.enter, f.exit].flatMap(asList).some(s => /[@/\\]/.test(smilesOf(s)))) ? 'not_checked' : 'none';
  return { ok: summary.errors === 0, checks, frames, summary, coverage: { complete: !skipped.length, steps: covers.map(c => c.c), skipped, stereo } };
}

// skipped：规格关掉的、或没有东西可对照的核验；计入 total，不计入 passed，也不算错误或提醒
function summarize(checks) {
  const count = level => checks.filter(c => !c.ok && c.level === level).length;
  return { total: checks.length, passed: checks.filter(c => c.ok).length, errors: count('error'), warnings: count('warning'), skipped: count('skipped') };
}
