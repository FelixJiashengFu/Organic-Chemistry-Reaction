// 价键与电子记账：逐原子算非键电子、孤对、单电子、价层电子数；分子式（含同位素标记）、分子量、不饱和度、电子总数；
// 反应两侧的元素 / 同位素标记 / 电荷 / 电子守恒与原子映射号守恒。
import { ELEMENTS, valenceElectrons, standardValence, isotopeMass } from './elements.js';
import { toMol, components, ChemError } from './smiles.js';
import { inferAtomMapping, mappingInfo, MAP_ATOM_LIMIT } from './mapping.js';

export function neighbors(mol, i) {
  const out = [];
  for (const b of mol.bonds) {
    if (b.a === i) out.push({ j: b.b, order: b.order, bond: b });
    else if (b.b === i) out.push({ j: b.a, order: b.order, bond: b });
  }
  return out;
}

export function neighborTable(mol) {
  const table = mol.atoms.map(() => []);
  for (const bond of mol.bonds) {
    const { a, b, order } = bond;
    table[a].push({ j: b, order, bond });
    table[b].push({ j: a, order, bond });
  }
  return table;
}

// 价层上限（价层电子数 = 2 × 键级和 + 非键电子）与最大配位数（相连原子数，含氢），按周期：
//   第 1 周期最多 2 个电子；第 2 周期是八隅体 8 个，不能扩展（配位数因此不超过 4）；
//   第 3、4 周期允许扩展价层：常规 Lewis 写法最多 14 个（ClO₄⁻、BrO₄⁻ 的四双键式、ClF₃O₂），最多连 6 个原子（SF₆、PF₆⁻、SiF₆²⁻）；
//   第 5 周期起最多 18 个（s + p + d 共 9 个轨道：XeO₄、IF₈⁻、XeF₈²⁻），最多连 8 个原子（IF₇、IF₈⁻、XeF₈²⁻）。
// 再往上就是画错了，如 O=[S-2](=O)(=O)=O（S 周围 16 个电子）、ClF₇、PF₇²⁻（P 连 7 个原子）。
// 注意非键电子 ≥ 0 已经保证价层电子数 ≤ 2 ×（价电子 − 形式电荷），所以“2 × 价电子”之类的上限是空的，挡不住任何东西。
const SHELL_LIMIT = p => (p === 1 ? 2 : p === 2 ? 8 : p <= 4 ? 14 : 18);
const SHELL_WHY = p => (p === 1 ? '第 1 周期只容纳 2 个' : p === 2 ? '八隅体' : p <= 4 ? '第 3、4 周期扩展价层上限' : '第 5 周期起扩展价层上限');
const COORD_LIMIT = p => (p <= 2 ? null : p <= 4 ? 6 : 8);

// 过渡金属：[族数（中性原子的价层电子数，s + d）, 已知的最高氧化态]。镧系、锕系除 La、Ce、Lu、Ac 外不收（f 电子数不按这个办法数），一律不核电子数。
const METALS = {
  Sc: [3, 3], Ti: [4, 4], V: [5, 5], Cr: [6, 6], Mn: [7, 7], Fe: [8, 7], Co: [9, 5], Ni: [10, 4], Cu: [11, 4], Zn: [12, 2],
  Y: [3, 3], Zr: [4, 4], Nb: [5, 5], Mo: [6, 6], Tc: [7, 7], Ru: [8, 8], Rh: [9, 7], Pd: [10, 5], Ag: [11, 3], Cd: [12, 2],
  La: [3, 3], Ce: [4, 4], Lu: [3, 3], Hf: [4, 4], Ta: [5, 5], W: [6, 6], Re: [7, 7], Os: [8, 8], Ir: [9, 9], Pt: [10, 6], Au: [11, 5], Hg: [12, 4],
  Ac: [3, 3],
};
// 金属与 L 型碳配体之间画成的双键：羰基 / 异腈 M=C=X，以及带 N、O、S 的 Fischer 型或 N-杂环卡宾。
// 写成 [M−]–C≡[O+] 才是配体给电子的原样；画成 M=C 时两个电子算在键里，数 d 电子要把它们还给金属。
function donorCarbons(mol, i, table) {
  const adjacent = k => table ? table[k] : neighbors(mol, k);
  let n = 0;
  for (const { j, order } of adjacent(i)) {
    if (order !== 2 || mol.atoms[j].el !== 'C') continue;
    if (adjacent(j).some(x => x.j !== i && (x.order === 2 || ['N', 'O', 'S'].includes(mol.atoms[x.j].el)))) n++;
  }
  return n;
}

// 单个原子的电子账
// unpaired：默认按非键电子的奇偶（0 或 1）；原子上声明了 radical（单电子数，如三线态卡宾 / 氮宾 radical: 2）
// 且与电子账相容（不超过非键电子数、与之同奇偶）时按声明，此时 lonePairs = (非键电子 − 单电子) / 2。
// 没有声明的卡宾 / 氮宾（[C]、[N] 上还剩成对的非键电子）因此按单线态计：SMILES 分不出单线态与三线态，三线态要用对象格式写 radical: 2。
// 过渡金属没有八隅体可查，另给：group（族数）、dElectrons（还留在金属上的价层电子 = 族数 − 形式电荷 − 键级和，L 型碳配体的 M=C 已还原）、
// maxOxidation（已知最高氧化态）。镧系、锕系没有这三项（null）。
export function atomElectrons(mol, i) {
  let order = 0, degree = 0;
  for (const b of mol.bonds) if (b.a === i || b.b === i) { order += b.order; degree++; }
  return electronState(mol, i, order, degree);
}

// No cache on mutable molecule objects. Sum both ends of each bond once
// when checking an entire molecule, rather than rescanning it per atom.
export function electronTable(mol, table) {
  if (!table && mol.atoms.some(a => METALS[a.el])) table = neighborTable(mol);
  if (table) return table.map((ns, i) =>
    electronState(mol, i, ns.reduce((s, b) => s + b.order, 0), ns.length, table));
  const order = new Float64Array(mol.atoms.length), degree = new Uint32Array(mol.atoms.length);
  for (const b of mol.bonds) {
    order[b.a] += b.order; order[b.b] += b.order;
    degree[b.a]++; degree[b.b]++;
  }
  return mol.atoms.map((_, i) => electronState(mol, i, order[i], degree[i]));
}

function electronState(mol, i, order, degree, table) {
  const a = mol.atoms[i], e = ELEMENTS[a.el], ve = valenceElectrons(a.el);
  const bo = order + (a.h || 0), coordination = degree + (a.h || 0);
  if (ve == null) {
    const [group = null, maxOxidation = null] = METALS[a.el] || [];
    return { el: a.el, metal: true, bondOrder: bo, charge: a.charge, coordination, group, maxOxidation, dElectrons: group == null ? null : group - a.charge - bo + 2 * donorCarbons(mol, i, table) };
  }
  const nb = ve - a.charge - bo; // 非键电子
  const total = 2 * bo + nb;
  const r = a.radical;
  const declared = r != null && Number.isInteger(r) && r >= 0 && nb >= 0 && r <= nb && (nb - r) % 2 === 0;
  const unpaired = nb <= 0 ? 0 : declared ? r : nb % 2;
  return {
    el: a.el, bondOrder: bo, charge: a.charge, nonbonding: nb,
    lonePairs: nb > 0 ? (nb - unpaired) / 2 : 0,
    unpaired,
    shellElectrons: total, shell: SHELL_LIMIT(e.period),
    coordination, maxCoordination: COORD_LIMIT(e.period),
  };
}

// Suggestion and verification must see the same mapped bonds. Keep the
// atom and bond iteration order, including duplicate map IDs for callers
// to diagnose, and count double bonds even to an unnumbered neighbor.
export function mappedAtomRows(mol) {
  if (!mol.atoms.some(a => a.map != null)) return [];
  const table = neighborTable(mol), states = electronTable(mol, table), rows = [];
  mol.atoms.forEach((a, i) => {
    if (a.map == null) return;
    const bonds = new Map();
    let doubles = 0;
    for (const { j, order } of table[i]) {
      const other = mol.atoms[j].map;
      if (other != null) bonds.set(other, order);
      if (order === 2) doubles++;
    }
    rows.push({ a, e: states[i], bonds, doubles });
  });
  return rows;
}

// 卡宾 / 氮宾 / 硅宾一类：C、N、O 或 Si、Ge，价层不满 8 个电子，却还有成对的非键电子（二价 Sn、Pb 是稳定氧化态，不算）
export const isCarbenoid = (a, e) => ['C', 'N', 'O', 'Si', 'Ge'].includes(a.el) && e.lonePairs > 0 && e.shellElectrons < 8;

const ATOM_NAME = (mol, i) => {
  const a = mol.atoms[i];
  return `${a.el}${a.map != null ? ':' + a.map : ''}#${i}`;
};

// 逐原子检查：error = 化学上不可能（负的非键电子、超出价层上限或最大配位数、金属的形式电荷高过已知最高氧化态）；
// warning = 需要确认（未声明的自由基、与电子账不符的 radical 声明、没收录精确质量的同位素、成键用掉的电子比金属有的还多）；
// info = 说明（缺电子中心、按单线态计的卡宾 / 氮宾）
export function checkAtoms(mol) {
  const issues = [], atoms = electronTable(mol);
  mol.atoms.forEach((a, i) => {
    const r = atoms[i];
    const name = ATOM_NAME(mol, i);
    if (a.isotope != null && isotopeMass(a.el, a.isotope) == null) issues.push({ level: 'warning', atom: i, msg: `${name}：没有收录同位素 ${a.isotope}${a.el} 的精确质量，分子量按质量数 ${a.isotope} 近似` });
    if (r.metal) {
      if (r.group == null) return;
      if (a.charge > r.maxOxidation) issues.push({ level: 'error', atom: i, msg: `${name}：形式电荷 ${fmtQ(a.charge)} 超过了 ${a.el} 已知的最高氧化态 +${r.maxOxidation}` });
      else if (r.dElectrons < 0) issues.push({ level: 'warning', atom: i, msg: `${name}：键级和 ${r.bondOrder} 加形式电荷 ${fmtQ(a.charge)} 超过了 ${a.el} 的 ${r.group} 个价层电子；配体给出一对电子的键（L 型）请写成 [M−]–[L+]，或检查电荷与键级` });
      return;
    }
    const p = ELEMENTS[a.el].period;
    if (r.nonbonding < 0) issues.push({ level: 'error', atom: i, msg: `${name}：键级和 ${r.bondOrder} 加形式电荷 ${fmtQ(a.charge)} 超过了它的价电子数（${valenceElectrons(a.el)}）` });
    else if (r.shellElectrons > r.shell) issues.push({ level: 'error', atom: i, msg: `${name}：价层 ${r.shellElectrons} 个电子，超过 ${r.shell}（${SHELL_WHY(p)}）` });
    if (r.maxCoordination != null && r.coordination > r.maxCoordination) issues.push({ level: 'error', atom: i, msg: `${name}：连了 ${r.coordination} 个原子，超过第 ${p} 周期主族原子的最大配位数 ${r.maxCoordination}` });
    if (a.radical != null) {
      if (r.nonbonding >= 0 && r.unpaired !== a.radical) issues.push({ level: 'warning', atom: i, msg: `${name}：声明 ${a.radical} 个单电子，但电子账只有 ${r.nonbonding} 个非键电子（单电子数要与它同奇偶且不超过它），按 ${r.unpaired} 个计` });
    } else if (r.unpaired) issues.push({ level: 'warning', atom: i, msg: `${name}：有 ${r.unpaired} 个单电子，但没有声明自由基；确是自由基就在原子上写 radical: ${r.unpaired}（对象格式），否则检查氢数与电荷` });
    const g = ELEMENTS[a.el].group;
    if ((ELEMENTS[a.el].period === 2 && g >= 14 && g <= 16 && r.nonbonding >= 0 && r.shellElectrons < 8 && !r.unpaired) || isCarbenoid(a, r) && !r.unpaired)
      issues.push({ level: 'info', atom: i, msg: `${name}：缺电子中心，价层只有 ${r.shellElectrons} 个电子（如碳正离子 / 氮宾 / 卡宾）${a.radical == null && isCarbenoid(a, r) ? `；按单线态计：${r.lonePairs} 对孤对、没有单电子。三线态请用对象格式在这个原子上写 radical: 2` : ''}` });
  });
  return { atoms, issues };
}

export const fmtQ = q => (q === 0 ? '0' : (q > 0 ? '+' : '−') + (Math.abs(q) > 1 ? Math.abs(q) : ''));

// 元素组成（不区分同位素；同位素标记的原子照样计入所属元素）
export function elementCounts(mol) {
  const el = {};
  for (const a of mol.atoms) {
    el[a.el] = (el[a.el] || 0) + 1;
    if (a.h) el.H = (el.H || 0) + a.h;
  }
  return el;
}

// 同位素标记原子的计数：键 = 质量数 + 元素符号，如 { '13C': 1, '2H': 3 }。
// 方括号原子上的隐式氢（[13CH4] 的 4 个 H）是天然丰度的，不计入。
export function isotopeCounts(mol) {
  const iso = {};
  for (const a of mol.atoms) if (a.isotope != null) { const k = a.isotope + a.el; iso[k] = (iso[k] || 0) + 1; }
  return iso;
}

// Hill 式：有碳时 C、H 在前，其余按字母序；无碳时全部按字母序。
// 给出 iso（isotopeCounts 的结果）时，同位素标记的原子写成 [质量数元素]，排在同种元素的天然丰度部分之后、按质量数升序：
// [13C]H4、C[2H]Cl3、CH2[2H]2、C2H6[18O]。不给 iso 时与旧版一致（纯元素组成）。
export function hill(el, iso) {
  const keys = Object.keys(el).filter(k => el[k]);
  const order = keys.includes('C') ? ['C', ...(keys.includes('H') ? ['H'] : []), ...keys.filter(k => k !== 'C' && k !== 'H').sort()] : keys.sort();
  const labelled = {};
  for (const k in iso || {}) {
    const m = /^(\d+)([A-Z][a-z]?)$/.exec(k);
    if (m && iso[k] > 0) (labelled[m[2]] = labelled[m[2]] || []).push([+m[1], iso[k]]);
  }
  const term = (sym, n) => sym + (n > 1 ? n : '');
  return order.map(k => {
    const L = (labelled[k] || []).sort((x, y) => x[0] - y[0]);
    const plain = el[k] - L.reduce((t, x) => t + x[1], 0);
    return (plain > 0 ? term(k, plain) : '') + L.map(([A, n]) => term(`[${A}${k}]`, n)).join('');
  }).join('');
}

export const withCharge = (f, q) => f + (q ? (Math.abs(q) > 1 ? Math.abs(q) : '') + (q > 0 ? '+' : '−') : '');

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// 一个连通组分的不饱和度 Ω：按结构数环与 π 键，再做三项与共振式写法无关的校正——
//   Ω = 环数 + Σ(键级 − 1) + Σ 原子校正 + 共振补上的 π 键
//   原子校正（主族原子；过渡金属没有标准化合价，不校正，approx = true）：
//     · 中性原子：(vᵢ − 键级和ᵢ) / 2，vᵢ 为标准化合价（C/Si 4，N/P/B/Al 3，O/S 2，H/卤素 1）。
//       价层超过八隅体的原子（DMSO、砜、磷酸、叶立德里的 S、P）为负，扣掉只因扩展价层才画得出的 π 键：CS(C)=O 为 0；
//       比标准化合价少成键的原子为正：自由基 ½、卡宾 / 氮宾 1。全是中性原子时，结果恰好等于课本公式 Ω = 1 + ½Σnᵢ(vᵢ − 2)。
//     · 带电原子：只扣扩展价层 −max(0, (价层电子 − 8) / 2)（第 1 周期按 2），另加单电子数 / 2。
//       八隅体的离子与 Lewis 加合物因此与中性物种同法计数：NH₄⁺、BH₄⁻、BF₄⁻ 为 0，乙酸根 1，
//       BF₃·OEt₂、H₃N·BH₃、Me₂S·BH₃ 为 0，BH₃·THF 为 1（环），AcCl·AlCl₃ 为 1（C=O）；[S+2]([O-])[O-] 与 S(=O)=O 一样。
//   共振补上的 π 键：缺电子的正离子中心经共振能从孤对得到的 π 键数（见 lonePairResonance），
//     所以 C[C+]=O 与 CC#[O+] 都是 2，[CH2+]O 与 C=[OH+] 都是 1，[CH2+][O-] 与 C=O 都是 1；
//     找不到孤对的空轨道不计：CH₃⁺、叔丁基正离子为 0，草鎓离子 C₇H₇⁺ 为 4。
//   有扩展价层的高价物种可以是负数（PF₆⁻、SF₆ 为 −2），奇电子物种是半整数。
function componentUnsaturation(mol, idxs, info) {
  const pi = mol.bonds.reduce((s, b) => s + b.order - 1, 0);
  const out = { rings: mol.bonds.length - idxs.length + 1, pi, expanded: 0, lowValence: 0, odd: 0, approx: false };
  let corr = 0;
  for (const i of idxs) {
    const a = mol.atoms[i], r = info[i], v = standardValence(a.el);
    if (r.metal || v == null) { out.approx = true; continue; }
    // expanded 只记合法的扩展价层（第 3 周期起），供 notes 用；CN(=O)=O 这类画错的结构照样按公式校正，但不说成扩展价层
    const legit = ELEMENTS[a.el].period >= 3 && r.nonbonding >= 0;
    if (r.unpaired) out.odd += r.unpaired;
    if (!a.charge) {
      const d = (v - r.bondOrder) / 2;
      corr += d;
      if (d < 0 && legit) out.expanded -= d;
      else if (d > 0 && !r.unpaired) out.lowValence += d;
    } else {
      const ex = Math.max(0, r.shellElectrons - (ELEMENTS[a.el].period === 1 ? 2 : 8)) / 2;
      corr += r.unpaired / 2 - ex;
      if (legit) out.expanded += ex;
    }
  }
  const res = lonePairResonance(mol, idxs, info);
  out.filled = res.filled; out.vacant = res.vacant;
  out.value = out.rings + pi + corr + res.filled;
  return out;
}

// 缺电子的正离子中心（p 区、带正电、价层 ≤ 6 个电子且没有单电子：碳正离子、氮正离子…）经共振能从孤对得到的 π 键数。
// 沿“σ 键 → π 键 → σ 键 → …”交替的路径找一个带孤对、形式电荷 ≤ 0 的 p 区原子（增广路径；BFS，每个原子按 σ / π 两种到达方式各走一次），
// 找到就在副本上翻转路径上的键级（中心 +1 根 π，供体失去一对孤对），记 1 根，再看这个中心是否还缺电子。
// 例：C[C+]=O → CC#[O+]、[CH2+]O → C=[OH+]、[CH2+]C=C(C)O → C=CC(C)=[OH+]（隔着 C=C 也行）；
// CH₃⁺、草鎓离子找不到孤对。中性的缺电子中心（BF₃、AlCl₃、卡宾）不补：它们按标准化合价已经计过，
// 再从孤对拉一根 π 键只会造出 F⁺=B⁻ 这类多一对形式电荷的写法。只读分子，不改动它。
function lonePairResonance(mol, idxs, info) {
  if (!idxs.some(i => mol.atoms[i].charge > 0 && info[i].shellElectrons <= 6 && !info[i].unpaired)) {
    return { filled: 0, vacant: 0 };
  }
  const adj = new Map(idxs.map(i => [i, []])), order = new Map();
  for (const b of mol.bonds) { adj.get(b.a).push([b.b, b]); adj.get(b.b).push([b.a, b]); order.set(b, b.order); }
  const q = new Map(), lp = new Map(), shell = new Map();
  for (const i of idxs) { q.set(i, mol.atoms[i].charge); lp.set(i, info[i].metal ? 0 : info[i].lonePairs); shell.set(i, info[i].shellElectrons); }
  const pBlock = i => { const e = ELEMENTS[mol.atoms[i].el]; return e.period >= 2 && e.group >= 13; };
  const vacant = i => !info[i].metal && pBlock(i) && q.get(i) > 0 && !info[i].unpaired && shell.get(i) <= 6;
  const donor = i => !info[i].metal && pBlock(i) && lp.get(i) > 0 && q.get(i) <= 0;
  let filled = 0, left = 0;
  for (const v of idxs) {
    while (vacant(v)) {
      // BFS 的状态是（原子, 到达方式）：2i = 经 π 步到达（或中心本身，下一步走 σ），2i + 1 = 经 σ 步到达（下一步走 π）。
      // 两种到达分开记 visited：先经 π 键到达的原子仍能再经 σ 键到达并当供体（[CH+]1C=NC=C1 → C1=CC=[N+]=C1）。
      // from[s] = [上一个状态, 键]；σ 步键级 < 3（翻转后 +1），π 步键级 ≥ 2（翻转后 −1）；一条路径上每根键只用一次，翻转后键级仍在 1–3。
      const start = 2 * v, from = new Map([[start, null]]), frontier = [start];
      const used = (s, b) => { for (let t = s; from.get(t); t = from.get(t)[0]) if (from.get(t)[1] === b) return true; return false; };
      let end = -1;
      for (let k = 0; k < frontier.length && end < 0; k++) {
        const su = frontier[k];
        for (const [w, b] of adj.get(su >> 1)) {
          const sw = 2 * w + 1;
          if (from.has(sw) || order.get(b) >= 3 || used(su, b)) continue;
          from.set(sw, [su, b]);
          if (donor(w)) { end = sw; break; }
          for (const [x, c] of adj.get(w)) if (!from.has(2 * x) && order.get(c) >= 2 && !used(sw, c)) { from.set(2 * x, [sw, c]); frontier.push(2 * x); }
        }
      }
      if (end < 0) { left++; break; }
      for (let s = end, gain = true; s !== start; gain = !gain) { const [t, b] = from.get(s); order.set(b, order.get(b) + (gain ? 1 : -1)); s = t; }
      end >>= 1;
      q.set(v, q.get(v) - 1); shell.set(v, shell.get(v) + 2);
      q.set(end, q.get(end) + 1); lp.set(end, lp.get(end) - 1);
      filled++;
    }
  }
  return { filled, vacant: left };
}

// Shared by detailed reports and conservation checks. A reaction only
// needs identities, charge, electrons and valence, not a mass/DBE report
// for every component on both the initial and the mapped replay pass.
function moleculeLedger(input) {
  const mol = input && input.atoms && input.bonds && input.atoms[0] && 'idx' in input.atoms[0] ? input : toMol(input);
  const el = elementCounts(mol), iso = isotopeCounts(mol);
  const charge = mol.atoms.reduce((t, a) => t + a.charge, 0);
  let Z = 0;
  for (const k in el) Z += ELEMENTS[k].Z * el[k];
  const { atoms, issues } = checkAtoms(mol);
  return { mol, el, iso, charge, electrons: Z - charge, atoms, issues };
}

function reportAtom(a, i, state) {
  return {
    index: i, el: a.el, map: a.map, charge: a.charge, h: a.h, ...(a.isotope != null ? { isotope: a.isotope } : {}),
    lonePairs: state.lonePairs, unpaired: state.unpaired, shellElectrons: state.shellElectrons,
    ...(state.dElectrons != null ? { dElectrons: state.dElectrons } : {}),
  };
}

// 整个分子（或混合物）的分析。主要字段：
//   formula        Hill 式；同位素标记的原子写成 [13C]、[2H]（见 hill），如 [13C]H4、C[2H]Cl3
//   elementalFormula / elements  不区分同位素的元素组成（C[2H]Cl3 → CHCl3）；isotopes：标记原子计数 { '2H': 1 }
//   molecularWeight / monoisotopicMass  标记原子用该同位素的精确质量，其余原子分别用平均原子量 / 最丰同位素质量
//   unsaturation   不饱和度 Ω（环 + π 键，扣掉扩展价层多画的 π 键，与共振式写法无关；见 componentUnsaturation）；
//                  ringsPlusPi = 图上直接数的环 + π 键（随共振式变）；species[k].unsaturation 是各组分自己的 Ω
//   notes          用到上述约定时的文字说明
export function analyze(input) {
  const { mol, el, iso, charge, electrons, atoms, issues } = moleculeLedger(input);
  const comps = components(mol);
  let mass = 0, mono = 0;
  for (const k in el) { mass += ELEMENTS[k].mass * el[k]; mono += ELEMENTS[k].mono * el[k]; }
  // 同位素标记的原子：把天然丰度的平均原子量 / 最丰同位素质量换成该同位素的精确质量（没收录的按质量数近似，checkAtoms 会给 warning）
  for (const a of mol.atoms) if (a.isotope != null) {
    const m = isotopeMass(a.el, a.isotope) ?? a.isotope;
    mass += m - ELEMENTS[a.el].mass; mono += m - ELEMENTS[a.el].mono;
  }
  // 图上的环数与 π 键数（随共振式变化，只作参考）
  const rings = mol.bonds.length - mol.atoms.length + comps.length;
  const pi = mol.bonds.reduce((t, b) => t + (b.order - 1), 0);
  const radicals = atoms.map((r, i) => (r.unpaired ? i : -1)).filter(i => i >= 0);
  // Partition once, keeping original indices and bond order for resonance.
  let bondLists;
  if (comps.length > 1) {
    const owner = new Uint32Array(mol.atoms.length);
    bondLists = comps.map((c, k) => { for (const i of c) owner[i] = k; return []; });
    for (const b of mol.bonds) bondLists[owner[b.a]].push(b);
  }
  const omegas = comps.map((c, k) => componentUnsaturation(
    bondLists ? { atoms: mol.atoms, bonds: bondLists[k] } : mol, c, atoms));
  const species = comps.map((c, k) => {
    const m = { atoms: c.map(i => mol.atoms[i]) };
    const q = m.atoms.reduce((t, a) => t + a.charge, 0), f = hill(elementCounts(m), isotopeCounts(m));
    return { formula: f, charge: q, display: withCharge(f, q), atoms: c.length, unsaturation: omegas[k].value };
  });
  const unsaturation = omegas.reduce((t, o) => t + o.value, 0);
  const notes = [];
  const some = k => omegas.some(o => o[k] > 0);
  if (comps.some((c, k) => species[k].charge && !omegas[k].approx && c.length > 1)) notes.push('离子的不饱和度同样按结构数：环 + π 键，不看形式电荷画在哪个原子上；八隅体结构之间的质子转移不改变它（乙酸与乙酸根都是 1，NH₃ 与 NH₄⁺ 都是 0）。');
  if (some('expanded')) notes.push('扩展价层（S=O、P=O、Cl=O、叶立德的 P=C 等）只因价层超过八隅体才画得出的 π 键不计入不饱和度：每个这样的原子扣 (价层电子 − 8) / 2，所以 CS(C)=O 与 C[S+](C)[O-] 都是 0。');
  if (some('filled')) notes.push('缺电子的正离子中心经共振能从孤对得到 π 键时，按共振后的结构计：C[C+]=O 与 CC#[O+] 都是 2，[CH2+]O 与 C=[OH+] 都是 1。');
  if (some('vacant')) notes.push('找不到孤对来补的空轨道（如碳正离子的空 p 轨道）不计入不饱和度：CH₃⁺ 为 0，草鎓离子 C₇H₇⁺ 为 4。');
  if (some('odd') || some('lowValence')) notes.push('中性原子比标准化合价每少成一根键计 ½（自由基 ½、卡宾 / 氮宾 1，与课本公式 Ω = 1 + ½Σnᵢ(vᵢ − 2) 一致），带电原子上的单电子也计 ½；奇电子物种（自由基）因此是半整数。');
  if (Object.keys(iso).length) notes.push('分子式里的 [13C]、[2H] 等表示同位素标记的原子（排在同种元素的天然丰度部分之后）；分子量与单同位素质量按标记同位素的精确质量计算；elementalFormula 是不区分同位素的元素组成。');
  if (unsaturation < 0 && some('expanded')) notes.push('不饱和度为负：氢 / 卤素比标准化合价能容纳的还多，说明含扩展价层的高价原子（如 PF₆⁻、SF₆、IF₇）。');
  if (omegas.some(o => o.approx)) notes.push('含过渡金属的组分：金属没有标准化合价，不做校正，不饱和度按图上的环 + π 键计（主族原子照常校正），只是近似。');
  // SMILES 里写了 @ / @@ 或 / \：分子图不保存立体化学，画出来与核验都不区分对映体 / 顺反异构（smiles.js 的 stereoIgnored）
  if (mol.stereoIgnored) notes.push('SMILES 里的立体标记（@ / @@ 或 / \\）只读不存：分子图、结构式与核验都不区分对映体与顺反异构（stereoIgnored）。要画出构型，请用带 x / y 坐标的分子对象，或用 ochem stereo / check_stereochemistry 另行核对。');
  const formula = hill(el, iso);
  return {
    formula,
    ...(mol.stereoIgnored ? { stereoIgnored: true, stereoMarks: mol.stereoMarks } : {}),
    elementalFormula: hill(el),
    charge,
    display: withCharge(formula, charge),
    elements: el,
    isotopes: iso,
    molecularWeight: round(mass, 3),
    monoisotopicMass: round(mono - charge * 0.000548579909, 5),
    electrons,
    electronParity: electrons % 2 ? 'odd' : 'even',
    rings,
    piBonds: pi,
    ringsPlusPi: rings + pi,
    unsaturation,
    radicalAtoms: radicals,
    species,
    ok: !issues.some(x => x.level === 'error'),
    issues,
    notes,
    atoms: mol.atoms.map((a, i) => reportAtom(a, i, atoms[i])),
  };
}

// 解析 "A.B>>C.D" 或 "A.B>C>D"（中间是试剂，不计入守恒）
export function parseReaction(rxn) {
  const parts = String(rxn).split('>');
  if (parts.length === 3) return { left: parts[0], agents: parts[1], right: parts[2] };
  throw new ChemError('反应 SMILES 需写成 “反应物>>产物” 或 “反应物>试剂>产物”');
}

const sumEl = list => {
  const el = {}, iso = {}, maps = new Map();
  let q = 0, e = 0, valid = true, states;
  for (const m of list) {
    const a = moleculeLedger(m);
    if (list.length === 1) states = a.atoms;
    for (const k in a.el) el[k] = (el[k] || 0) + a.el[k];
    for (const k in a.iso) iso[k] = (iso[k] || 0) + a.iso[k];
    q += a.charge; e += a.electrons;
    valid &&= !a.issues.some(x => x.level === 'error');
    for (let i = 0; i < a.mol.atoms.length; i++) {
      const atom = a.mol.atoms[i];
      const n = atom.map;
      if (n == null) continue;
      if (maps.has(n)) maps.get(n).dup = true;
      else maps.set(n, { ...reportAtom(atom, i, a.atoms[i]), label: (atom.isotope ?? '') + atom.el });
    }
  }
  return { el, iso, q, e, valid, maps, states };
};
const countDiff = (L, R) => {
  const d = {};
  for (const k of new Set([...Object.keys(L), ...Object.keys(R)])) { const x = (R[k] || 0) - (L[k] || 0); if (x) d[k] = x; }
  return d;
};
const describeDiff = (diff, fmt = k => k) => Object.entries(diff).map(([k, d]) => `${d > 0 ? '多' : '少'} ${Math.abs(d)} 个 ${fmt(k)}`).join('，');

// 守恒检查。left / right 为分子数组（SMILES 或分子对象）。
// 同位素标记按示踪原子记账：[18O] 必须在另一侧仍是 [18O]（经典的 ¹⁸O 酯化示踪就靠这一条），
// 映射号标记的原子在两侧的元素与同位素都要一致。
export function checkBalance(left, right) {
  return compareTotals(sumEl(left), sumEl(right));
}

function compareTotals(L, R) {
  const diff = countDiff(L.el, R.el), isoDiff = countDiff(L.iso, R.iso);
  const issues = [];
  if (Object.keys(diff).length) issues.push({ level: 'error', msg: '元素不守恒：产物比反应物' + describeDiff(diff) });
  if (Object.keys(isoDiff).length) issues.push({ level: 'error', msg: '同位素标记不守恒：产物比反应物' + describeDiff(isoDiff, k => `[${k}]`) });
  if (L.q !== R.q) issues.push({ level: 'error', msg: `电荷不守恒：左 ${fmtQ(L.q)}，右 ${fmtQ(R.q)}` });
  if (L.e !== R.e && !Object.keys(diff).length && L.q === R.q) issues.push({ level: 'error', msg: `电子数不守恒：左 ${L.e}，右 ${R.e}` });
  const ml = L.maps, mr = R.maps;
  for (const [k, v] of ml) {
    if (v.dup) issues.push({ level: 'error', msg: `映射号 ${k} 在左侧重复` });
    if (!mr.has(k)) issues.push({ level: 'warning', msg: `映射号 ${k}（${v.label}）在右侧消失了` });
    else if (mr.get(k).label !== v.label) issues.push({ level: 'error', msg: `映射号 ${k} 左边是 ${v.label}，右边变成了 ${mr.get(k).label}` });
  }
  for (const [k, v] of mr) {
    if (v.dup) issues.push({ level: 'error', msg: `映射号 ${k} 在右侧重复` });
    if (!ml.has(k)) issues.push({ level: 'warning', msg: `映射号 ${k}（${v.label}）在右侧凭空出现` });
  }
  return {
    balanced: !issues.some(x => x.level === 'error'),
    left: { formula: hill(L.el, L.iso), charge: L.q, electrons: L.e },
    right: { formula: hill(R.el, R.iso), charge: R.q, electrons: R.e },
    difference: diff,
    isotopeDifference: isoDiff,
    issues,
  };
}

// Compare only shared atom identities. Missing endpoints are not absent bonds.
// H counts exclude separate H vertices.
function mappedChanges(left, right, L, R, balanced) {
  const a = L.maps, b = R.maps, numeric = (p, q) => p - q;
  const only = (p, q) => [...p.keys()].filter(k => !q.has(k)).sort(numeric);
  const common = [...a.keys()].filter(k => b.has(k)).sort(numeric);
  const center = {
    status: 'invalid', reason: '', matched: common.length, maps: [],
    missingLeft: only(b, a), missingRight: only(a, b),
    bonds: [], atoms: [], ignoredKekuleBonds: 0,
  };
  const result = (status, reason) => ({ ...center, status, reason });
  for (const table of [a, b]) for (const [id, atom] of table) {
    if (!Number.isSafeInteger(id)) return result('invalid', 'invalid_map');
    if (atom.dup) return result('invalid', 'duplicate_map');
  }
  if (common.some(k => a.get(k).label !== b.get(k).label)) return result('invalid', 'identity_mismatch');
  if (!L.valid || !R.valid) return result('invalid', 'invalid_valence');
  if (!common.length) return result('unmapped', a.size || b.size ? 'no_shared_maps' : 'no_maps');

  const edges = new Map();
  for (const [mol, side] of [[left, 'before'], [right, 'after']]) {
    for (const edge of mol.bonds) {
      const x = mol.atoms[edge.a].map, y = mol.atoms[edge.b].map;
      if (!a.has(x) || !b.has(x) || !a.has(y) || !b.has(y)) continue;
      const maps = x < y ? [x, y] : [y, x], key = maps.join('-');
      if (!edges.has(key)) edges.set(key, { maps, before: 0, after: 0 });
      const pair = edges.get(key);
      pair[side] = edge.order;
      if (edge.aromatic) pair[side + 'Aromatic'] = true;
    }
  }
  const changes = [...edges.values()].filter(x => x.before !== x.after);
  finishCenter(center, changes, a, b, common);
  if (!balanced) return result('partial', 'not_conserved');
  if (common.length !== left.atoms.length || common.length !== right.atoms.length) return result('partial', 'incomplete_mapping');
  return result('complete', 'mapped');
}

// The inferred assignment is a dense permutation in input order. Reuse
// the validated states and adjacency tables instead of parsing and checking
// thousands of newly bracketed tokens once for every tied solution.
// Lowercase aromatic blocks take the original replay path: map numbers can
// affect Kekulé placement there, even when no graph edges were edited.
function inferredChanges(left, right, L, R, graph, permutation) {
  const n = permutation.length, inverse = new Int16Array(n).fill(-1), changes = [], common = [];
  for (let i = 0; i < n; i++) {
    const j = permutation[i];
    if (inverse[j] !== -1 || graph.left.labels[i] !== graph.right.labels[j]) return { status: 'invalid' };
    inverse[j] = i;
    const x = left.atoms[i], y = right.atoms[j], a = L.states[i], b = R.states[j];
    if (x.charge !== y.charge || x.h !== y.h || a.unpaired !== b.unpaired || a.lonePairs !== b.lonePairs) {
      common.push(i + 1);
    }
  }
  const pair = (x, y) => x < y ? [x + 1, y + 1] : [y + 1, x + 1];
  for (const { a, b, order } of left.bonds) {
    const after = graph.right.edges[permutation[a]][permutation[b]];
    if (order !== after) changes.push({ maps: pair(a, b), before: order, after });
  }
  for (const { a, b, order } of right.bonds) {
    const x = inverse[a], y = inverse[b];
    if (!graph.left.edges[x][y]) changes.push({ maps: pair(x, y), before: 0, after: order });
  }
  const center = { status: 'complete', reason: 'mapped', matched: n, maps: [], missingLeft: [], missingRight: [],
    bonds: [], atoms: [], ignoredKekuleBonds: 0 };
  const a = { get: map => reportAtom(left.atoms[map - 1], map - 1, L.states[map - 1]) };
  const b = { get: map => {
    const j = permutation[map - 1];
    return reportAtom(right.atoms[j], j, R.states[j]);
  } };
  finishCenter(center, changes, a, b, common);
  return center;
}

function finishCenter(center, changes, a, b, common) {
  const active = new Set();
  const equivalent = kekuleShifts(changes, a, b);
  center.ignoredKekuleBonds = equivalent.size;
  for (const edge of changes) {
    if (equivalent.has(edge)) continue;
    const { maps, before, after } = edge;
    center.bonds.push({ maps, elements: maps.map(n => a.get(n).el), before, after,
      kind: !before ? 'formed' : !after ? 'broken' : 'order' });
    maps.forEach(n => active.add(n));
  }
  center.bonds.sort((p, q) => p.maps[0] - q.maps[0] || p.maps[1] - q.maps[1]);
  const state = x => ({
    charge: x.charge, h: x.h,
    nonbonding: x.lonePairs == null ? null : 2 * x.lonePairs + x.unpaired,
    unpaired: x.unpaired ?? null,
  });
  for (const map of common) {
    const x = a.get(map), before = state(x), after = state(b.get(map));
    if (Object.keys(before).some(k => before[k] !== after[k])) {
      center.atoms.push({ map, el: x.el, ...(x.isotope != null && { isotope: x.isotope }), before, after });
      active.add(map);
    }
  }
  center.maps = [...active].sort((x, y) => x - y);
}

// Ignore only a closed alternating 1↔2 cycle. A path (e.g. de-aromatization)
// retains every edit. For explicit Kekulé on both sides use the conservative
// six-membered neutral C/N case; otherwise require an aromatic SMILES ring.
function kekuleShifts(changes, left, right) {
  const adj = new Map(), visited = new Set(), ignored = new Set();
  for (const e of changes) if (e.before * e.after === 2) for (const n of e.maps) {
    if (!adj.has(n)) adj.set(n, []);
    adj.get(n).push(e);
  }
  for (const start of adj.keys()) {
    if (visited.has(start)) continue;
    const pending = [start], cycle = new Set();
    let closed = true, neutralCN = true;
    while (pending.length) {
      const n = pending.pop();
      if (visited.has(n)) continue;
      visited.add(n);
      const pair = adj.get(n), x = left.get(n), y = right.get(n);
      if (pair.length !== 2 || pair[0].before === pair[1].before || x.charge !== y.charge) closed = false;
      if (x.charge || !['C', 'N'].includes(x.el) || x.unpaired || y.unpaired) neutralCN = false;
      for (const e of pair) { cycle.add(e); pending.push(...e.maps); }
    }
    if (!closed) continue;
    const ring = [...cycle];
    if ((neutralCN && ring.length === 6) || ring.every(e => e.beforeAromatic) || ring.every(e => e.afterAromatic)) {
      for (const e of ring) ignored.add(e);
    }
  }
  return ignored;
}

// Compare only the returned representatives. Sharing a changed atom is
// weaker than agreeing on its new state or the bond incident to it.
function explainAssignments(left, right, centers, details, truncated) {
  const sites = centers.map(c => new Set(c.maps));
  const union = [...new Set(centers.flatMap(c => c.maps))].sort((a, b) => a - b);
  const commonMaps = [], variableMaps = [];
  for (const id of union) (sites.every(s => s.has(id)) ? commonMaps : variableMaps).push(id);
  function shared(key) {
    const rest = centers.slice(1).map(c => new Set(c[key].map(change => JSON.stringify(change))));
    return centers[0][key].filter(change => {
      const signature = JSON.stringify(change);
      return rest.every(s => s.has(signature));
    });
  }
  // Components need not coincide with dot-separated text (a ring digit
  // may span a dot). All product indices below are zero-based.
  const owner = [], position = [];
  const parts = components(right);
  parts.forEach((ids, part) => ids.forEach((id, k) => {
    owner[id] = part; position[id] = k;
  }));
  const products = parts.map(part => {
    const m = { atoms: part.map(i => right.atoms[i]) };
    return withCharge(hill(elementCounts(m), isotopeCounts(m)), m.atoms.reduce((q, atom) => q + atom.charge, 0));
  });
  const labels = new Set(left.atoms.filter(a => a.isotope != null).map(a => a.isotope + a.el));
  const destinations = left.atoms.map((a, i) => {
    const indices = details.solutions.map(p => p[i]);
    const tracer = a.isotope == null && tracerMasses[a.el]?.find(mass => !labels.has(mass + a.el));
    return { map: i + 1, el: a.el, ...(a.isotope != null && { isotope: a.isotope }),
      ...(tracer && { tracer }),
      right: indices, components: indices.map(j => owner[j]), positions: indices.map(j => position[j]) };
  });
  const candidates = centers.map((c, i) => ({
    cost: details.costs[i], maps: c.maps, bonds: c.bonds, atoms: c.atoms,
  }));
  return { method: details.method, truncated, candidates, commonMaps, variableMaps,
    commonBonds: shared('bonds'), commonAtoms: shared('atoms'), products, destinations };
}

// Teaching labels for a counterfactual replay. Never replace existing labels
// or recycle a mass number already used on that element in the reaction.
const tracerMasses = { H: [2], C: [13], N: [15], O: [18, 17], S: [34, 33], Cl: [37], Br: [81] };

/** Assume the chosen atom's destination in one returned candidate, label
 * both endpoints, strip the maps, and run a fresh search. No experimental
 * conclusion follows from a label that we have supplied ourselves. */
export function isotopeProbe(mapping, map, index = 0) {
  if (mapping?.source !== 'inferred' || !mapping.analysis) throw new ChemError('同位素模拟需要已解释的自动映射。');
  const target = mapping.analysis.destinations[map - 1];
  if (!Number.isSafeInteger(map) || target?.map !== map) throw new ChemError('probeMap 必须是已有的正整数映射号。');
  if (!Number.isSafeInteger(index) || index < 0 || index > mapping.alternatives.length) {
    throw new ChemError('probeIndex 应为已列出的方案下标，从 0 开始。');
  }
  const isotope = target.tracer;
  if (!isotope || target.isotope != null) throw new ChemError('不能覆盖现有同位素，或该元素没有可用的独立示踪标记。');
  const r = parseReaction(index ? mapping.alternatives[index - 1] : mapping.reaction);
  const tag = side => {
    let seen = 0;
    const text = side.replace(/\[([^\]]+):(\d+)\]/g, (_, body, id) => {
      if (+id !== map) return '[' + body + ']';
      if (/^\d/.test(body)) throw new ChemError('不能覆盖现有同位素标记。');
      seen++;
      return '[' + isotope + body + ']';
    });
    if (seen !== 1) throw new ChemError('示踪原子在两侧都必须恰好出现一次。');
    return text;
  };
  const reaction = tag(r.left) + '>' + r.agents + '>' + tag(r.right);
  return { map, index, el: target.el, isotope, reaction, center: checkReaction(reaction).center };
}

export function checkReaction(rxn, { autoMap = true, explainMapping = false, probeMap, probeIndex } = {}) {
  if (typeof autoMap !== 'boolean') throw new ChemError('autoMap 应为布尔值');
  if (typeof explainMapping !== 'boolean') throw new ChemError('explainMapping 应为布尔值');
  if (probeIndex !== undefined && probeMap === undefined) throw new ChemError('probeIndex 需与 probeMap 一同使用。');
  if (probeMap !== undefined && (!autoMap || !Number.isSafeInteger(probeMap) || probeMap < 1 || probeMap > MAP_ATOM_LIMIT)) {
    throw new ChemError('probeMap 需要启用自动映射并给出 1 到 2048 的整数编号。');
  }
  if (probeIndex !== undefined && (!Number.isInteger(probeIndex) || probeIndex < 0 || probeIndex > 3)) {
    throw new ChemError('probeIndex 需要给出 0 到 3 的整数下标。');
  }
  const r = parseReaction(rxn);
  if (!/[^\s.]/.test(r.left + r.right)) throw new ChemError('反应两侧都是空的：>> 两边要写反应物与产物，如 "CC(=O)O.OCC>>CC(=O)OCC.O"');
  // 组分里可能有环闭合跨点号的情况极少，这里按整串解析后再拆
  const left = r.left ? toMol(r.left) : null, right = r.right ? toMol(r.right) : null;
  const reactants = left ? components(left).length : 0, products = right ? components(right).length : 0;
  const L = sumEl(left ? [left] : []), R = sumEl(right ? [right] : []);
  const out = compareTotals(L, R);
  out.center = mappedChanges(left, right, L, R, out.balanced);
  let mapping;
  if (out.center.status === 'invalid') mapping = mappingInfo('invalid');
  else if (L.maps.size || R.maps.size) {
    // Even one supplied label is deliberate. Do not silently fill, renumber
    // or reinterpret partially mapped reactions.
    const pairs = [];
    for (const [map, atom] of L.maps) if (R.maps.has(map)) {
      pairs.push({ map, left: atom.index, right: R.maps.get(map).index, el: atom.el });
    }
    mapping = mappingInfo('provided', String(rxn), pairs);
  } else if (!autoMap) mapping = mappingInfo('disabled');
  else if (!out.balanced || !left || !right) mapping = mappingInfo('unbalanced');
  else {
    const explain = explainMapping || probeMap !== undefined;
    const details = { explain };
    // Two disjoint rings require cycle rank >= 2 on at least one side.
    const rank = Math.max(left.bonds.length + reactants, right.bonds.length + products) - left.atoms.length;
    mapping = inferAtomMapping(left, right, r.agents, L.states, R.states, details, rank >= 2);
    if (mapping.reaction) {
      const replay = left.bonds.some(b => b.aromatic) || right.bonds.some(b => b.aromatic);
      const centers = [];
      for (let k = 0; k < (explain ? details.solutions.length : 1); k++) {
        centers.push(replay
          ? checkReaction(k ? mapping.alternatives[k - 1] : mapping.reaction, { autoMap: false }).center
          : inferredChanges(left, right, L, R, details, details.solutions[k]));
      }
      if (centers.every(c => c.status === 'complete')) {
        if (explain) mapping.analysis = explainAssignments(left, right, centers, details, mapping.truncated);
        out.center = centers[0];
      } else mapping = mappingInfo('invalid');
    }
  }
  if (probeMap !== undefined) {
    const probe = isotopeProbe(mapping, probeMap, probeIndex);
    mapping.analysis.probe = probe;
  }
  out.center.mapping = mapping;
  out.reactants = reactants;
  out.products = products;
  if (r.agents) out.agents = r.agents;
  return out;
}

/** Net edits and their provenance. Use autoMap:false for supplied maps only. */
export function reactionCenter(rxn, options) {
  return checkReaction(rxn, options).center;
}

/** Return a bounded structural assignment or the reason one was not made. */
export function mapReaction(rxn, options) {
  return reactionCenter(rxn, options).mapping;
}
