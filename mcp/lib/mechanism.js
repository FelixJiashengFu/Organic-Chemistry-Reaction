// 机理规格（JSON）→ 逐帧核验。核验内容：
//   1. 每个物种能解析，逐原子电子账没有 error（价层超限、负的非键电子）；只有成对箭头的步骤里不该冒出未声明的自由基；
//   2. 弯箭头引用的原子 / 键存在，写法没有歧义；从原子出发的箭头，该原子确有足够的孤对电子（或负电荷 / 单电子）；
//      从键出发的箭头，键确实存在、成键电子够分；
//   3. 相邻两帧：元素、电荷、电子总数守恒（帧上可用 enter / exit 声明进场 / 离场的物种）；
//   4. 弯箭头的“电子账”：按箭头推出下一帧
//      (a) 映射原子之间哪些键增减；
//      (b) 每个映射原子的非键电子增减——电子对最后落在哪个原子上（孤对出发 −2，异裂时接收电子的一端 +2，键 → 键只在键之间挪）；
//      (c) 映射原子与未编号原子 / 隐含氢之间的键不变；
//      再与下一帧实际画出的结构逐个原子对照。没被箭头碰到的原子必须原样不动；
//   5. 映射号在帧间不改元素，同一帧里不重复。
// 核验只读分子图（SMILES / mol 对象解析出的原子与键），从不读绘图坐标：flipX / flipY / rotate / at、物种顺序、
// SMILES 的书写顺序都不影响结论。绘图另做，画不出来或坐标出现 NaN / Infinity 也算错误。
import { toMol, ChemError } from './smiles.js';
import { analyze, checkBalance, atomElectrons } from './chem.js';
import { scene } from './svg.js';

export const LAYERS = {
  user: '用户原图',
  exact: '精确（脚本核验）',
  literature: '文献',
  schematic: '教学示意',
};

const KINDS = ['pair', 'single'];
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
// transfer: true 表示单电子转移（SET）：电子从原子 S 直接到原子 X，不成键。
function singleEffect(src, dst, transfer) {
  if (transfer) {
    if (!src.atom || !dst.atom || same(src.atom, dst.atom)) throw new ChemError('transfer: true（单电子转移）的 from 与 to 必须是两个不同的原子');
    return { bonds: [], nb: [[src.atom, -1], [dst.atom, +1]] };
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

function verifyFrame(spec, f, fi, opts, add) {
  const out = { index: fi, title: f.title || `第 ${fi + 1} 帧`, species: [], hidden: [], svg: '', arrows: [], error: null };
  // 1. 解析：只要分子图
  const mols = [];
  f.species.forEach((s, k) => {
    try { mols[k] = toMol(molOf(s)); } catch (e) { add(`物种 ${s.id} 解析`, false, e.message, 'error', fi); }
  });
  const parsed = f.species.every((s, k) => mols[k]);
  // 2. 逐物种电子账
  const radicalsExpected = hasSingle(f) || (fi > 0 && hasSingle(spec.frames[fi - 1]));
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
    if (!radicalsExpected) for (const [i, n] of rad) add(`物种 ${s.id} 自由基`, false, `${atomName(mols[k], i)} 有 ${n} 个单电子（自由基），但本帧和上一帧都没有单电子箭头（kind: "single"）。成对弯箭头不会产生自由基：多半是电荷或氢数写漏了；确实是自由基就用单电子箭头画出它的来历`, 'warning', fi);
  });
  if (parsed) {
    // 3. 同一帧映射号不重复（否则 物种:映射号 与逐原子对照都有歧义）
    const seen = new Map();
    f.species.forEach((s, k) => mols[k].atoms.forEach(a => { if (a.map != null) { if (!seen.has(a.map)) seen.set(a.map, []); seen.get(a.map).push(String(s.id)); } }));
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
        return { k, ar, kind, src: readEnd(ar.from, resolve, 'from'), dst: readEnd(ar.to, resolve, 'to') };
      } catch (e) { add(`箭头 ${k + 1}`, false, e.message, 'error', fi); return { k, ar, bad: true, unresolved: true }; }
    });
    const demand = new Map(); // 出发的原子 / 键 → 箭头要拿走的电子数
    for (const p of arrows) if (!p.bad) { const d = p.src.atom ? atomKey(p.src.atom) : bondKey(p.src.bond); demand.set(d, (demand.get(d) || 0) + (p.kind === 'single' ? 1 : 2)); }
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
        const ok = e.metal || e.nonbonding >= need;
        const detail = e.metal ? `${S.ref}（${S.el}，金属）给出电子`
          : ok ? `${S.ref}（${S.el}）有 ${e.nonbonding} 个非键电子`
            : e.nonbonding >= one ? `${S.ref}（${S.el}）只有 ${e.nonbonding} 个非键电子，但从它出发的箭头要拿走 ${need} 个`
              : `${S.ref}（${S.el}）没有可给出的${p.kind === 'single' ? '单电子' : '孤对电子'}`;
        add(nm + ' 出发的电子', ok, detail, ok ? 'pass' : 'error', fi);
        if (!ok) p.bad = true;
      }
      if (p.ar.transfer && p.kind !== 'single') { add(nm + ' 的去向', false, 'transfer 只用于 kind: "single"', 'error', fi); p.bad = true; }
      else {
        try { p.effect = p.kind === 'single' ? singleEffect(p.src, p.dst, p.ar.transfer === true) : pairEffect(p.src, p.dst); } catch (e) { add(nm + ' 的去向', false, e.message, 'error', fi); p.bad = true; }
      }
    }
    out.arrowInfo = arrows.map(p => ({ kind: p.kind, bad: !!p.bad, resolved: !p.unresolved, effect: p.effect || null }));
    out.mols = mols;
  }
  // 5. 不画但参与守恒的物种
  out.hiddenMols = [];
  asList(f.hidden).forEach((h, k) => {
    try {
      const m = toMol(molOf(h));
      out.hiddenMols.push(m);
      out.hidden.push({ label: (h && h.label) || '', display: analyze(m).display });
    } catch (e) { add(`隐藏物种 ${k + 1}`, false, e.message, 'error', fi); out.hiddenBroken = true; }
  });
  // 6. 绘图（与核验结论无关，但画不出来 / 坐标非有限也算错误）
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

// 一帧里带映射号的原子：映射号 → { el, nb, bo（含氢的键级和）, h, bonds: 映射号 → 键级 }
function atomTable(mols) {
  const t = new Map();
  for (const mol of mols) mol.atoms.forEach((a, i) => {
    if (a.map == null) return;
    const e = atomElectrons(mol, i), bonds = new Map();
    for (const b of mol.bonds) {
      const j = b.a === i ? b.b : b.b === i ? b.a : -1;
      if (j >= 0 && mol.atoms[j].map != null) bonds.set(mol.atoms[j].map, b.order);
    }
    t.set(a.map, { el: a.el, metal: !!e.metal, nb: e.nonbonding, bo: e.bondOrder, h: a.h || 0, bonds });
  });
  return t;
}

// 按箭头推出的变化与下一帧实际的变化逐项对照。effects 为空 = 预期什么都不变。
function ledger(ta, tb, effects) {
  const both = m => ta.has(m) && tb.has(m) && ta.get(m).el === tb.get(m).el;
  const predB = new Map(), predN = new Map(), hetero = [];
  let unknown = 0;
  for (const eff of effects) {
    const atoms = [...eff.bonds.flatMap(b => [b[0], b[1]]), ...eff.nb.map(n => n[0])];
    if (atoms.some(x => x.map == null)) { unknown++; continue; }
    for (const [x, y, d] of eff.bonds) predB.set(key(x.map, y.map), (predB.get(key(x.map, y.map)) || 0) + d);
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
    if (!Number.isInteger(want)) { bad.push(`${desc(k)}：单电子箭头合计只移动了奇数个电子（${sgn(want * 2)}），一根键的生成或断开要 2 个；下一帧键级变化是 ${sgn(actual)}`); continue; }
    if (actual !== want) bad.push(`${desc(k)}：箭头推出键级 ${sgn(want)}，下一帧画的是 ${sgn(actual)}`);
    else if (want) good.push(`${desc(k)} ${sgn(want)}`);
  }
  if (unknown) return { bad, good, moved, unknown };
  // (b) 非键电子：电子对落在哪个原子上；(c) 与未编号原子 / 隐含氢之间的键
  const dnb = new Map();
  for (const m of [...ta.keys()].sort((p, q) => p - q)) {
    if (!both(m)) continue;
    const x = ta.get(m), y = tb.get(m), nm = `${x.el}${m}`;
    if (!x.metal && !y.metal) {
      const actual = y.nb - x.nb, want = predN.get(m) || 0;
      dnb.set(m, actual);
      if (actual !== want) bad.push(`${nm}：箭头推出非键电子 ${sgn(want)}，下一帧是 ${sgn(actual)}（${x.nb} → ${y.nb}）`);
      else if (want) moved.push(`${nm} ${sgn(want)}`);
    }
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
  if ([...dnb].some(([m, d]) => d % 2 && d !== (predN.get(m) || 0))) bad.push('提示：下一帧有原子的非键电子变了奇数个（出现自由基），成对弯箭头只会成对地移动电子；均裂请画两根 kind: "single" 箭头');
  return { bad, good, moved, unknown };
}

function verifyStep(spec, frames, i, add) {
  const A = frames[i], B = frames[i + 1], fA = spec.frames[i], fB = spec.frames[i + 1];
  if (!A.mols || !B.mols) return;
  if (fB.conserve !== false && !A.hiddenBroken && !B.hiddenBroken) {
    const name = `第 ${i + 1} → ${i + 2} 帧守恒`;
    try {
      const enter = asList(fB.enter).map(molOf), exit = asList(fB.exit).map(molOf);
      const bal = checkBalance([...A.mols, ...A.hiddenMols, ...enter], [...B.mols, ...B.hiddenMols, ...exit]);
      const errs = bal.issues.filter(x => x.level === 'error');
      add(name, !errs.length, errs.length ? errs.map(x => x.msg).join('；') : `${bal.left.formula}，电荷 ${bal.left.charge}，电子 ${bal.left.electrons}`, errs.length ? 'error' : 'pass', i + 1);
    } catch (e) { add(name, false, `enter / exit 里有物种无法解析：${e.message}`, 'error', i + 1); }
  }
  const ta = atomTable(A.mols), tb = atomTable(B.mols);
  for (const [m, x] of ta) if (tb.has(m) && tb.get(m).el !== x.el) add(`映射号 ${m}`, false, `第 ${i + 1} 帧是 ${x.el}，第 ${i + 2} 帧变成 ${tb.get(m).el}`, 'error', i + 1);
  if (fA.checkArrows === false || A.dupMaps || B.dupMaps) return;
  const name = `第 ${i + 1} → ${i + 2} 帧弯箭头电子账`, info = A.arrowInfo || [];
  if (!info.length) {
    const r = ledger(ta, tb, []);
    if (r.bad.length) add(name, false, `第 ${i + 1} 帧没有画弯箭头，但到第 ${i + 2} 帧映射原子变了：${r.bad.join('；')}。补上弯箭头；若这一步确实不需要箭头（如只换了共振式），在第 ${i + 1} 帧写 checkArrows: false 并在 caption 里说明`, 'warning', i);
    return;
  }
  if (info.some(x => x.bad)) return; // 箭头本身有错，上面已逐根报过
  const r = ledger(ta, tb, info.map(x => x.effect));
  if (r.bad.length) add(name, false, r.bad.join('；'), 'error', i);
  else {
    const parts = [(info.some(x => x.kind === 'single') ? '单电子箭头已逐个电子推算；' : '') + (r.good.length ? '键级变化与箭头一致：' + r.good.join('，') : '映射原子之间没有键级变化')];
    if (!r.unknown) parts.push(r.moved.length ? (info.some(x => x.kind === 'single') ? '电子去向一致：' : '电子对去向一致：') + r.moved.join('，') : '映射原子的非键电子都没变');
    add(name, true, parts.join('；'), 'pass', i);
  }
  if (r.unknown) add(`第 ${i + 1} 帧箭头`, false, `${r.unknown} 根箭头涉及没有映射号的原子，未参与键级推算，本步也不核对电子对去向；给这些原子加映射号（如 [OH:3]、[H:9]）即可核验`, 'warning', i);
}

export function verifyMechanism(spec, opts = {}) {
  const checks = [];
  const add = (name, ok, detail = '', level = ok ? 'pass' : 'error', frame = null) => checks.push({ name, ok: !!ok, level, detail: String(detail), frame });
  const specErrs = validateSpec(spec);
  if (specErrs.length) {
    specErrs.forEach(e => add('规格格式', false, e));
    return { ok: false, checks, frames: [], summary: summarize(checks) };
  }
  const frames = spec.frames.map((f, fi) => verifyFrame(spec, f, fi, opts, add));
  for (let i = 0; i + 1 < frames.length; i++) verifyStep(spec, frames, i, add);
  frames.forEach(f => { for (const k of ['mols', 'hiddenMols', 'arrowInfo', 'dupMaps', 'hiddenBroken']) delete f[k]; });
  const summary = summarize(checks);
  return { ok: summary.errors === 0, checks, frames, summary };
}

function summarize(checks) {
  return {
    total: checks.length,
    passed: checks.filter(c => c.ok).length,
    errors: checks.filter(c => !c.ok && c.level === 'error').length,
    warnings: checks.filter(c => !c.ok && c.level === 'warning').length,
  };
}
