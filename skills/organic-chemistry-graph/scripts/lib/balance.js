// 自动配平：元素 + 同位素标记 + 电荷守恒矩阵的整数零空间（BigInt 有理数，精确）。
//
// 这里只做守恒的簿记，不判断反应能不能发生：CC>>CCC 会得到 3 C2H6 → 2 C3H8 + H2，账是平的，但不是一个反应。
// 程序补上的物种一律标 added: true（equation 里带 *），是提议，不是结论。
//
// 约定：
//   · 立体标记与原子映射号不参与配平，返回的 SMILES 里去掉；映射的 [H:n] 并回所连原子。
//   · 同一物种的不同写法（OCC 与 CCO、小写芳香与凯库勒式）算一个物种，用图同构判断。
//   · 两侧都有的物种按净变化归边；净变化为 0 的是催化剂 / 旁观者，列在 spectators，不进反应式。
//   · 反应物里系数只能是 0 的物种（如只写在左边的 H+）也列在 spectators；产物的系数必须为正。
import { toMol, ChemError } from './smiles.js';
import { analyze, parseReaction } from './chem.js';
import { aromaticRings } from './descriptors.js';
import { tidySmiles } from './molfile.js';

const MAX_TEXT = 20000, MAX_SPECIES = 24, MAX_ATOMS = 2000, MAX_SOLUTIONS = 5, MAX_EXPAND = 200;
const NOTE = '配平只核对元素、同位素标记与电荷，不判断反应能否发生。';
const NOTE_ADDED = '带 *（added: true）的物种是程序为凑齐原子与电荷补上的，只是提议，请对照反应本身核对。';

// 补缺用的小分子与离子。次序 = 优先级（同样能配平时，靠前的排在前面）
export const SMALL_SPECIES = [
  'O', 'Cl', 'Br', 'I', 'F', '[H+]', '[OH-]', '[Cl-]', '[Br-]', '[I-]', 'N', 'O=C=O', 'N#N', 'CO', 'CCO', 'CC(=O)O', 'O=CO',
  'O=S=O', 'OS(=O)(=O)O', '[H][H]', '[Na+]', '[K+]', 'O=O', '[NH4+]', 'S', 'C=O', '[C-]#[O+]', 'CC(C)=C', 'CC(=O)[O-]', '[F-]',
  'O=NO', 'O[N+](=O)[O-]', 'OP(=O)(O)O', 'OO', '[Li+]', '[Mg+2]',
];
const REDOX = new Set(['[H][H]', 'O=O', 'OO', 'N#N']); // 放出或吃掉这些分子意味着氧化还原，没有别的线索时排在后面
const ELECTRON = { smiles: 'e-', formula: 'e−', q: -1, el: {} };

// ───────── 精确有理数与零空间 ─────────
const abs = a => (a < 0n ? -a : a);
const gcd = (a, b) => { a = abs(a); b = abs(b); while (b) [a, b] = [b, a % b]; return a; };
class Q {
  constructor(n, d = 1n) { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; this.n = n / g; this.d = d / g; }
  sub(o) { return new Q(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o) { return new Q(this.n * o.n, this.d * o.d); }
  div(o) { return new Q(this.n * o.d, this.d * o.n); }
  get zero() { return this.n === 0n; }
}
const primitive = v => { const g = v.reduce((a, x) => gcd(a, x), 0n) || 1n; return v.map(x => x / g); };
function integerRatio(v) {
  const lcm = v.reduce((l, x) => (l / gcd(l, x.d)) * x.d, 1n);
  return primitive(v.map(x => x.n * (lcm / x.d)));
}

// 整数矩阵 M（行 = 守恒量，n 列）的零空间：一组互素整数基向量（BigInt）
function nullspace(M, n) {
  const A = M.map(r => r.map(x => new Q(BigInt(x)))), pivots = [];
  for (let c = 0, r = 0; c < n && r < A.length; c++) {
    const p = A.findIndex((row, i) => i >= r && !row[c].zero);
    if (p < 0) continue;
    [A[r], A[p]] = [A[p], A[r]];
    const v = A[r][c];
    A[r] = A[r].map(x => (x.zero ? x : x.div(v)));
    for (let i = 0; i < A.length; i++) {
      const f = A[i][c];
      if (i !== r && !f.zero) A[i] = A[i].map((x, k) => (A[r][k].zero ? x : x.sub(f.mul(A[r][k]))));
    }
    pivots.push(c); r++;
  }
  const free = [...Array(n).keys()].filter(c => !pivots.includes(c));
  return free.map(f => {
    const v = Array(n).fill(new Q(0n));
    v[f] = new Q(1n);
    pivots.forEach((c, i) => { v[c] = new Q(-A[i][f].n, A[i][f].d); });
    return integerRatio(v);
  });
}

// ───────── 物种 ─────────
// 去掉映射号；[H:n] 之类普通的显式氢并回所连原子（H2、同位素氢不动）
function plainMol(mol) {
  const deg = mol.atoms.map(() => 0), nb = mol.atoms.map(() => -1);
  for (const b of mol.bonds) { deg[b.a]++; deg[b.b]++; nb[b.a] = b.b; nb[b.b] = b.a; }
  const fold = mol.atoms.map((a, i) => a.el === 'H' && a.isotope == null && !a.charge && !a.h && deg[i] === 1 && mol.atoms[nb[i]].el !== 'H');
  const at = new Map(), atoms = [];
  mol.atoms.forEach((a, i) => { if (!fold[i]) { at.set(i, atoms.length); atoms.push({ ...a, idx: atoms.length, map: undefined }); } });
  mol.atoms.forEach((a, i) => { if (fold[i]) atoms[at.get(nb[i])].h += 1; });
  return { atoms, bonds: mol.bonds.filter(b => !fold[b.a] && !fold[b.b]).map(b => ({ ...b, a: at.get(b.a), b: at.get(b.b) })) };
}

// 同构判断用的图：芳香环上的键统一记作 1.5，这样凯库勒式的两种画法相同；原子标签经 Weisfeiler–Lehman 细化
function graphOf(mol) {
  const arom = new Set(), pair = (x, y) => (x < y ? `${x}-${y}` : `${y}-${x}`);
  for (const ring of aromaticRings(mol).rings) ring.forEach((x, k) => arom.add(pair(x, ring[(k + 1) % ring.length])));
  const adj = mol.atoms.map(() => []);
  for (const b of mol.bonds) { const o = arom.has(pair(b.a, b.b)) ? 1.5 : b.order; adj[b.a].push([b.b, o]); adj[b.b].push([b.a, o]); }
  let label = mol.atoms.map((a, i) => digest([a.el, a.isotope || '', a.charge, a.h, a.radical || '', adj[i].map(x => x[1]).sort().join(',')].join('/')));
  for (let k = 0, classes = new Set(label).size; k < mol.atoms.length; k++) {
    label = label.map((l, i) => digest(l + '|' + adj[i].map(([j, o]) => o + '~' + label[j]).sort().join(';')));
    const c = new Set(label).size;
    if (c === classes) break;
    classes = c;
  }
  return { adj, label, sorted: [...label].sort().join(' ') };
}
function digest(s) {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

// 回溯同构；步数用完（高度对称的大分子）就以细化结果为准
function isomorphic(g, h) {
  const n = g.label.length;
  if (n !== h.label.length || g.sorted !== h.sorted) return false;
  const order = [], seen = new Set(); // 按连通次序排，回溯时尽早碰到约束
  for (let s = 0; s < n; s++) {
    if (seen.has(s)) continue;
    seen.add(s);
    for (const queue = [s]; queue.length;) { const u = queue.shift(); order.push(u); for (const [v] of g.adj[u]) if (!seen.has(v)) { seen.add(v); queue.push(v); } }
  }
  const to = Array(n).fill(-1), used = Array(n).fill(false);
  let budget = 20000;
  const rec = k => {
    if (k === n || budget-- <= 0) return true;
    const u = order[k];
    for (let v = 0; v < n; v++) {
      if (used[v] || g.label[u] !== h.label[v]) continue;
      if (!g.adj[u].every(([w, o]) => to[w] < 0 || h.adj[v].some(([x, p]) => x === to[w] && p === o))) continue;
      to[u] = v; used[v] = true;
      if (rec(k + 1)) return true;
      to[u] = -1; used[v] = false;
    }
    return false;
  };
  return rec(0);
}

// 常见无机物按习惯写法（Hill 式会写成 ClH、H3N、ClNa）；多价离子的电荷加括号（Cr2O72− 读不出来 → Cr2O7(2−)）
const COMMON = {
  ClH: 'HCl', BrH: 'HBr', FH: 'HF', H3N: 'NH3', H4N: 'NH4', H2N: 'NH2', O2S: 'SO2', O3S: 'SO3', O4S: 'SO4', HO4S: 'HSO4', H2O4S: 'H2SO4',
  O4P: 'PO4', HO4P: 'HPO4', H2O4P: 'H2PO4', H3O4P: 'H3PO4', ClNa: 'NaCl', BrNa: 'NaBr', INa: 'NaI', HNaO: 'NaOH', ClK: 'KCl', BrK: 'KBr', IK: 'KI', HKO: 'KOH',
};
const showFormula = (f, q) => (COMMON[f] || f) + (!q ? '' : Math.abs(q) > 1 ? `(${Math.abs(q)}${q > 0 ? '+' : '−'})` : q > 0 ? '+' : '−');

function speciesOf(text, where) {
  let mol;
  try { mol = toMol(text); } catch (e) { throw new ChemError(`${where} “${text.length > 60 ? text.slice(0, 57) + '…' : text}”：${e.message}`); }
  if (mol.atoms.length > MAX_ATOMS) throw new ChemError(`${where}有物种超过 ${MAX_ATOMS} 个原子`);
  if (mol.atoms.some(a => !Number.isSafeInteger(a.h) || !Number.isSafeInteger(a.charge))) throw new ChemError(`${where}的氢数或电荷超过安全整数范围`);
  const a = analyze(mol), el = { ...a.elements };
  if (![a.charge, ...Object.values(el)].every(Number.isSafeInteger)) throw new ChemError(`${where}的原子数或电荷超过安全整数范围`);
  for (const k in a.isotopes) el['*' + k] = a.isotopes[k];
  const marked = /[@/\\]/.test(text) || mol.atoms.some(x => x.map != null), plain = plainMol(mol);
  return { smiles: marked ? tidySmiles(plain) : text, formula: showFormula(a.formula, a.charge), q: a.charge, el, graph: graphOf(plain), problem: a.ok ? null : a.issues.find(x => x.level === 'error').msg };
}
const sameSpecies = (x, y) => x.formula === y.formula && isomorphic(x.graph, y.graph);

let small = null;
const candidates = () => (small = small || SMALL_SPECIES.map((s, rank) => ({ ...speciesOf(s, '清单里的'), rank })));

// 一侧的文字 → [{ sp, n }]，同一物种合并
function readSide(text, where) {
  const out = [];
  for (const part of text.split('.')) {
    if (!part) throw new ChemError(`${where}里有空的物种（多写了点号？）`);
    const sp = speciesOf(part, where), hit = out.find(x => sameSpecies(x.sp, sp));
    if (hit) hit.n++; else out.push({ sp, n: 1 });
  }
  return out;
}

// ───────── 求解 ─────────
// 一列 = { sp, sign, added?, written? }。sign：+1 写在左边，−1 写在右边，0 归哪边由结果的正负决定（两侧都有的物种、介质）。
// written：介质里的物种用户自己写在哪一侧；added：程序补的。
function solve(cols) {
  const keys = [...new Set(cols.flatMap(c => Object.keys(c.sp.el)))], s = c => c.sign || 1;
  return nullspace([...keys.map(k => cols.map(c => s(c) * (c.sp.el[k] || 0))), cols.map(c => s(c) * c.sp.q)], cols.length);
}
const sideOf = (c, x) => c.sign || (x > 0n ? 1 : -1);
const canSkip = c => c.sign > 0 && !c.added && !Object.keys(c.sp.el).some(k => k[0] === '*');

// 零空间维数 > 1 并不保证有正系数解。以基向量为列组成 B，在 x = Bz 中找能同时参加反应的全部物种。
// 对每个已指定方向的物种加 0 ≤ uᵢ ≤ 1、uᵢ ≤ xᵢ，最大化 Σuᵢ。
// 齐次解可以相加和放大，因此最优解中每个能取正的 xᵢ 都 ≥ 1，剩下的在所有可行解中都只能为零。
function positivePoint(cols, basis) {
  const fixed = cols.flatMap((c, i) => c.sign ? [i] : []);
  if (!fixed.length) return basis[0];
  // z 为自由变量，用 k 个非负变量减去同一个非负偏移表示。原点可行，松弛变量构成初始基。
  const k = basis.length, m = fixed.length, vars = k + 1 + m, rhs = vars + 2 * m;
  const zero = new Q(0n), one = new Q(1n), rows = [], basic = [];
  const cost = Array(rhs + 1).fill(zero);
  for (const [j, i] of fixed.entries()) {
    const u = k + 1 + j, a = Array(rhs + 1).fill(zero), b = a.slice();
    basis.forEach((v, t) => { a[t] = new Q(-v[i]); });
    a[k] = new Q(basis.reduce((s, v) => s + v[i], 0n));
    a[u] = b[u] = b[rhs] = one;
    cost[u] = new Q(-1n);
    for (const row of [a, b]) {
      basic.push(vars + rows.length);
      row[vars + rows.length] = one;
      rows.push(row);
    }
  }
  // 精确有理数单纯形，按 Bland 规则选进出基变量，避免退化换基时循环。
  for (let step = 0; ; step++) {
    const enter = cost.findIndex((a, j) => j < rhs && a.n < 0n);
    if (enter < 0) break;
    if (step >= 4096) throw new ChemError('配平的正系数搜索超出步数限制，请拆分反应');
    let leave = -1, best;
    rows.forEach((row, i) => {
      if (row[enter].n <= 0n) return;
      const ratio = row[rhs].div(row[enter]), d = best && ratio.sub(best).n;
      if (leave < 0 || d < 0n || (d === 0n && basic[i] < basic[leave])) { best = ratio; leave = i; }
    });
    if (leave < 0) throw new ChemError('无法确定配平系数的取值范围');
    basic[leave] = enter;
    const pivot = rows[leave], scale = pivot[enter];
    for (let j = 0; j <= rhs; j++) if (!pivot[j].zero) pivot[j] = pivot[j].div(scale);
    for (const row of [...rows, cost]) {
      const factor = row[enter];
      if (row === pivot || factor.zero) continue;
      for (let j = 0; j <= rhs; j++) if (!pivot[j].zero) row[j] = row[j].sub(factor.mul(pivot[j]));
    }
  }
  const values = Array(k + 1).fill(zero);
  basic.forEach((id, i) => { if (id <= k) values[id] = rows[i][rhs]; });
  const z = integerRatio(values.slice(0, k).map(v => v.sub(values[k])));
  return primitive(cols.map((_, i) => basis.reduce((s, v, j) => s + v[i] * z[j], 0n)));
}

function feasibleSpace(cols) {
  const basis = solve(cols);
  if (basis.length < 2) return { basis };
  const point = positivePoint(cols, basis);
  const blocked = cols.map((c, i) => c.sign && !point[i]);
  if (blocked.some((b, i) => b && !canSkip(cols[i]))) return { basis: [], blocked: true };
  if (!blocked.some(Boolean)) return { basis, point };
  // 只能取零的反应物作旁观者。去掉这些列后，剩下的可行解可能已只有一个比例。
  const active = solve(cols.filter((_, i) => !blocked[i]));
  const reduced = active.map(v => {
    let j = 0;
    return blocked.map(b => b ? 0n : v[j++]);
  });
  return { basis: reduced, point: point.some(Boolean) ? point : reduced[0] };
}

// 把零空间向量定向成可用的系数；zero = 允许用户写的反应物系数为 0（带同位素标记的除外：示踪原子不会是旁观者，标记丢了要报出来）。不可用 → null
function orient(cols, v, zero) {
  const fixed = cols.map((c, i) => (c.sign ? v[i] : 0n));
  if (fixed.some(x => x < 0n)) { if (fixed.some(x => x > 0n)) return null; v = v.map(x => -x); }
  if (cols.some((c, i) => c.sign && v[i] === 0n && !(zero && canSkip(c)))) return null;
  const has = s => cols.some((c, i) => v[i] !== 0n && sideOf(c, v[i]) === s);
  return has(1) && has(-1) ? v : null;
}

function pack(cols, v) {
  const left = [], right = [], spectators = [];
  cols.forEach((c, i) => {
    if (v[i] === 0n) { if (!c.added) spectators.push({ smiles: c.sp.smiles, formula: c.sp.formula }); return; }
    if (abs(v[i]) > BigInt(Number.MAX_SAFE_INTEGER)) throw new ChemError('配平系数超过安全整数范围，请拆分反应');
    const side = sideOf(c, v[i]);
    (side > 0 ? left : right).push({ smiles: c.sp.smiles, n: Number(abs(v[i])), formula: c.sp.formula, added: !!c.added || (c.written != null && c.written !== side) });
  });
  const given = side => [...side.filter(x => !x.added), ...side.filter(x => x.added)]; // 用户写的在前，补的在后
  return { left: given(left), right: given(right), ...(spectators.length ? { spectators } : {}),
    ...([...left, ...right].some(x => x.smiles === 'e-') ? { halfReaction: true } : {}) };
}
const finish = (sol, agents) => ({ ...sol, equation: formatEquation(sol), reactionSmiles: toReactionSmiles(sol, agents) });
const names = list => list.map(x => x.formula).join('、');
const total = v => v.reduce((t, x) => t + Number(abs(x)), 0);

// 在正系数解附近沿每个独立方向找例子，不截断维数。必要时先放大原解，避免某个反应物或产物消失。
function notUnique(cols, { basis, point }, agents) {
  const found = new Map();
  const add = v => {
    const o = orient(cols, primitive(v), true);
    if (o && o.every(x => abs(x) <= BigInt(Number.MAX_SAFE_INTEGER))) found.set(o.join(','), o);
  };
  add(point);
  for (const b of basis) for (const dir of [1n, -1n]) {
    let scale = 1n;
    cols.forEach((c, i) => {
      if (c.sign && point[i] > 0n && dir * b[i] < 0n) {
        const need = abs(b[i]) / point[i] + 1n;
        if (need > scale) scale = need;
      }
    });
    add(point.map((x, i) => scale * x + dir * b[i]));
  }
  const examples = [...found.values()].sort((a, b) => total(a) - total(b)).slice(0, 3).map(v => finish(pack(cols, v), agents));
  const twin = cols.find((c, i) => c.sign && point[i] && cols.some((d, j) => j !== i && point[j] && d.sign === c.sign && c.sp.formula === d.sp.formula));
  const twins = twin ? cols.filter((c, i) => point[i] && c.sign === twin.sign && c.sp.formula === twin.sp.formula).map(c => c.sp) : [];
  return {
    status: 'not_unique', nullity: basis.length, solutions: [], ...(examples.length ? { examples } : {}),
    detail: `守恒条件下有 ${basis.length} 个独立的反应，系数不唯一${twins.length ? `（${twins.slice(0, 3).map(x => x.smiles).join('、')} 的组成都是 ${twins[0].formula}，比例只能靠实验定）` : ''}。`
      + (examples.length > 1 ? `例如 ${examples.slice(0, 2).map(e => e.equation).join(' 与 ')} 都守恒。` : '') + '请拆成单个反应，或去掉多余的物种',
  };
}

/**
 * 自动配平。
 * balanceReaction("CC(=O)O.OCC>>CC(=O)OCC", { medium: null | 'acid' | 'base', extra: true, maxExtra: 2 })
 *   → { status, medium, nullity?, detail?, note, solutions: [solution], examples?: [solution], warnings?: [string] }
 *   solution = { left: [{ smiles, n, formula, added }], right: [...], spectators?: [{ smiles, formula }], halfReaction?: true, equation, reactionSmiles }
 * status：
 *   already_balanced  按写出的份数就守恒（solutions[0] 就是原式）
 *   balanced          只用给出的物种就能配平，系数唯一
 *   completed         补了物种才配平：medium 的 H2O、H+ / HO−、e−，或 extra 从 SMALL_SPECIES 里补的（至多 maxExtra 种）
 *   not_unique        系数不唯一：solutions 为空，不替你挑；examples 给出几组都守恒的系数
 *   impossible        配不平，detail 说明原因
 * medium：'acid' 用 H2O 与 H+，'base' 用 H2O 与 HO−，仍不够再加 e−（结果带 halfReaction: true，即半反应）。
 * reactionSmiles 按系数展开；含电子，或展开后超过 200 个物种时为 null。写法不合法时抛 ChemError。
 */
export function balanceReaction(rxn, options = {}) {
  const { medium = null, extra = true, maxExtra = 2 } = options || {};
  if (![null, 'acid', 'base'].includes(medium)) throw new ChemError(`medium 只能是 "acid"、"base" 或 null，收到 ${JSON.stringify(medium)}`);
  if (typeof extra !== 'boolean') throw new ChemError(`extra 应为 true / false，收到 ${JSON.stringify(extra)}`);
  if (![0, 1, 2].includes(maxExtra)) throw new ChemError(`maxExtra 只能是 0、1、2，收到 ${JSON.stringify(maxExtra)}`);
  if (typeof rxn !== 'string' || !rxn.trim()) throw new ChemError('配平需要反应 SMILES，如 "CC(=O)O.OCC>>CC(=O)OCC"');
  if (rxn.length > MAX_TEXT) throw new ChemError(`反应 SMILES 超过 ${MAX_TEXT} 个字符`);
  const p = parseReaction(rxn.trim());
  if (!p.left || !p.right) throw new ChemError(`${p.left ? '产物' : '反应物'}一侧是空的：两侧都要至少写一个物种`);
  const L = readSide(p.left, '反应物'), R = readSide(p.right, '产物');
  if (L.length + R.length > MAX_SPECIES) throw new ChemError(`最多 ${MAX_SPECIES} 种不同的物种，收到 ${L.length + R.length} 种`);
  const r = search(L, R, { medium, extra, maxExtra, agents: p.agents });
  const added = [...r.solutions, ...(r.examples || [])].some(s => [...s.left, ...s.right].some(x => x.added));
  const warnings = [...L, ...R].filter(x => x.sp.problem).map(x => `${x.sp.smiles}：${x.sp.problem}（配平仍按它的组成计算）`);
  return { ...r, medium, note: added ? NOTE + NOTE_ADDED : NOTE, ...(warnings.length ? { warnings } : {}) };
}

function search(L, R, { medium, extra, maxExtra, agents }) {
  const done = (status, sols, more = {}) => ({ status, ...more, solutions: sols.map(s => finish(s, agents)) });
  const fail = detail => ({ status: 'impossible', solutions: [], detail });

  // 1. 按写出的份数已经守恒
  const sum = {};
  const addCount = (k, x) => {
    sum[k] = (sum[k] || 0) + x;
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(sum[k])) throw new ChemError('反应物或产物总数超过安全整数范围');
  };
  for (const [side, sign] of [[L, 1], [R, -1]]) for (const { sp, n } of side) {
    addCount('q', sign * n * sp.q);
    for (const k in sp.el) addCount('e' + k, sign * n * sp.el[k]);
  }
  if (Object.values(sum).every(x => x === 0)) {
    const item = ({ sp, n }) => ({ smiles: sp.smiles, n, formula: sp.formula, added: false });
    return done('already_balanced', [{ left: L.map(item), right: R.map(item) }]);
  }

  // 2. 只用给出的物种。两侧都有的合成一列，按净变化归边
  const twin = sp => R.some(x => sameSpecies(x.sp, sp));
  const cols = [...L.map(({ sp }) => ({ sp, sign: twin(sp) ? 0 : 1 })), ...R.filter(x => !L.some(y => sameSpecies(x.sp, y.sp))).map(({ sp }) => ({ sp, sign: -1 }))];
  // 清单和介质都不提供标记原子，任何一侧缺少该标记都不可能配平。
  const markers = side => new Set(side.flatMap(({ sp }) => Object.keys(sp.el).filter(k => k[0] === '*')));
  const leftLabels = markers(L), rightLabels = markers(R);
  if (leftLabels.size !== rightLabels.size || [...leftLabels].some(k => !rightLabels.has(k))) return fail(why(L, R));
  const space = feasibleSpace(cols), base = space.basis;
  if (base.length > 1) return notUnique(cols, space, agents);
  const own = base.length ? orient(cols, base[0], true) : null;
  if (own) {
    // 数学上唯一的系数有时很怪（乙酸酐 + 11 水杨酸 → 9 阿司匹林）：若按写出的份数只差一种小分子，那才是多半想要的式子，两个都给
    const near = extra && maxExtra && !medium ? asWritten(cols, L, R, sum) : null;
    if (near && total(near.v) < total(own)) return done('completed', [pack(near.set, near.v), pack(cols, own)], { detail: '按写出的份数只差一种小分子（第 1 个解）；只用给出的物种也能配平（第 2 个解），但系数不寻常' });
    return done('balanced', [pack(cols, own)]);
  }

  // 3. 酸 / 碱介质：H2O、H+ / HO−、必要时 e−，归哪一侧由符号决定；用户自己写了的也按这个办
  if (medium) {
    const tools = ['O', medium === 'base' ? '[OH-]' : '[H+]'].map(s => candidates().find(c => c.smiles === s));
    const withTools = [
      ...cols.map(c => (tools.some(t => sameSpecies(t, c.sp)) ? { ...c, written: c.sign || undefined, sign: 0 } : c)),
      ...tools.filter(t => !cols.some(c => sameSpecies(c.sp, t))).map(sp => ({ sp, sign: 0, added: true })),
    ];
    for (const set of [withTools, [...withTools, { sp: ELECTRON, sign: 0, added: true }]]) {
      const mediumSpace = feasibleSpace(set), N = mediumSpace.basis;
      if (!N.length) continue;
      const v = mediumSpace.point ?? orient(set, N[0], true);
      if (!v) {
        if (set === withTools) continue;
        return fail(wrongSide(set, N[0]));
      }
      // 不能把全部底物列为旁观者，改配介质自身的反应。若原式左侧只有水等介质，则允许介质换边。
      if (set.some(c => c.sign > 0) && !set.some((c, i) => c.sign > 0 && v[i])) {
        if (set === withTools) continue;
        return fail('配平必须使用给出的反应物，不能只用介质补出一个无关的反应');
      }
      if (N.length > 1) return notUnique(set, mediumSpace, agents);
      const s = pack(set, v);
      if (!s.halfReaction) return done('completed', [s]);
      return done('completed', [s], { detail: '这是半反应：电子要由另一个氧化剂或还原剂接收 / 给出，补上它再配一次就得到完整反应' });
    }
    return fail(why(L, R));
  }

  // 4. 从清单里补 1 种，不行再补 2 种；只用反应里已有的元素
  if (base.length) {
    const near = extra && maxExtra ? asWritten(cols, L, R, sum) : null;
    return near ? done('completed', [pack(near.set, near.v)]) : fail(wrongSide(cols, base[0]));
  }
  if (!extra || !maxExtra || space.blocked) return fail(why(L, R));
  const have = new Set(cols.flatMap(c => Object.keys(c.sp.el)));
  // H+ 与 HO− 不能并存：给了一种就不补另一种
  const clash = { '[H+]': '[OH-]', '[OH-]': '[H+]' }, given = new Set(cols.map(c => c.sp.smiles));
  const cand = candidates().filter(c => Object.keys(c.el).every(k => have.has(k)) && !given.has(clash[c.smiles]) && !cols.some(x => sameSpecies(x.sp, c)));
  const out = [], burning = L.some(x => x.sp.smiles === 'O=O'); // 有 O2 时副产物优先是水，不是甲酸一类没烧完的东西
  const attempt = add => {
    const set = [...cols, ...add], N = solve(set);
    if (N.length !== 1) return;
    const v = orient(set, N[0], add.length === 1 || add.every(a => a.sign < 0));
    if (!v || !cols.some((c, i) => c.sign > 0 && v[i] !== 0n)) return; // 至少要用上一种用户写的反应物
    // 有反应物没用上（催化剂、溶剂）时，不许在反应物一侧补含碳物种：否则 “燃料 + O2 → CO2” 会配成 O2 + 2 CO* → 2 CO2，把燃料晾在一边
    const idle = cols.filter((c, i) => c.sign > 0 && v[i] === 0n).length;
    if (idle && add.some(a => a.sign > 0 && a.sp.el.C)) return;
    // 越像真实反应越靠前：系数小、清单里靠前、补在产物一侧、不带电、不含碳、不放出氧化还原气体、反应物都用上
    const cost = 3 * Math.log2(total(v)) + 2 * idle + add.reduce((t, { sp, sign }) => t + sp.rank * 0.1 + (sign > 0 ? (idle ? 5 : 3) : 0) + (sp.q ? 2 : 0) + (sp.el.C ? (burning ? 7 : 3) : 0) + (REDOX.has(sp.smiles) ? 4 : 0), 0);
    out.push({ s: pack(set, v), cost });
  };
  const col = (sp, sign) => ({ sp, sign, added: true });
  for (const c of cand) for (const sign of [-1, 1]) attempt([col(c, sign)]);
  if (!out.length && maxExtra > 1) for (let i = 0; i < cand.length; i++) for (let j = 0; j < cand.length; j++) {
    if (i < j) { attempt([col(cand[i], -1), col(cand[j], -1)]); attempt([col(cand[i], 1), col(cand[j], 1)]); }
    if (i !== j) attempt([col(cand[i], 1), col(cand[j], -1)]);
  }
  if (!out.length) return fail(`${why(L, R)}；从清单里补 ${maxExtra > 1 ? '1–2' : '1'} 种小分子或离子也配不平`);
  // 按写出的份数正好只差一种小分子：那就是第一个答案（交叉 Claisen 差的是乙醇，不该配成同一种酯自己缩合加水）
  const near = asWritten(cols, L, R, sum), ranked = out.sort((a, b) => a.cost - b.cost).map(x => x.s), key = x => formatEquation(x);
  const first = near && pack(near.set, near.v), best = (first ? [first, ...ranked.filter(x => key(x) !== key(first))] : ranked).slice(0, MAX_SOLUTIONS);
  const two = [...best[0].left, ...best[0].right].filter(x => x.added).length > 1;
  const detail = [
    two ? '补一种物种配不平，这里补了两种，请格外小心核对；氧化还原反应请指定酸性或碱性介质（medium）' : '',
    near || burning ? '' : shortfall(sum),
  ].filter(Boolean).join('。');
  return done('completed', best, detail ? { detail } : {});
}

// 按写出的份数，某一侧整整少了一块组成（不在小分子清单里，如 Wittig 漏写的烯烃）→ 一句话说明少了什么；差额有正有负时不说
function shortfall(sum) {
  const keys = Object.keys(sum).filter(k => sum[k]), positive = keys.every(k => sum[k] > 0);
  if (!sum.eC || sum.q || keys.some(k => k[1] === '*') || !(positive || keys.every(k => sum[k] < 0))) return '';
  const rank = x => ({ C: 0, H: 1 })[x] ?? 2;
  const formula = keys.map(k => k.slice(1)).sort((x, y) => rank(x) - rank(y) || (x < y ? -1 : 1)).map(x => x + (Math.abs(sum['e' + x]) > 1 ? Math.abs(sum['e' + x]) : '')).join('');
  return `按写出的份数，${positive ? '产物' : '反应物'}一侧还差 ${formula}；它不在能自动补的小分子里，如果是漏写的物种，请自己写上再配`;
}

// 写出的份数 + n 个同一种小分子正好守恒 → { set, v }；sum = 反应物 − 产物的差额
function asWritten(cols, L, R, sum) {
  const redox = [...L, ...R].some(x => x.sp.smiles === 'O=O'); // 有 O2 时不补含碳物种：葡萄糖燃烧按写出的份数恰好差 5 个 CH2O，但不会生成甲醛
  const need = Object.keys(sum).filter(k => sum[k]), count = (side, sp) => side.filter(x => sameSpecies(x.sp, sp)).reduce((t, x) => t + x.n, 0);
  for (const sp of candidates()) {
    if (REDOX.has(sp.smiles) || (redox && sp.el.C) || cols.some(c => sameSpecies(c.sp, sp))) continue;
    const have = { q: sp.q, ...Object.fromEntries(Object.entries(sp.el).map(([k, n]) => ['e' + k, n])) }, first = Object.keys(sp.el)[0], n = (sum['e' + first] || 0) / sp.el[first];
    if (!n || !Number.isInteger(n) || need.some(k => !have[k]) || Object.keys(have).some(k => have[k] * n !== (sum[k] || 0))) continue;
    const set = [...cols, { sp, sign: n > 0 ? -1 : 1, added: true }];
    const v = [...cols.map(c => BigInt(c.sign ? count(c.sign > 0 ? L : R, c.sp) : count(L, c.sp) - count(R, c.sp))), BigInt(Math.abs(n))];
    return { set, v: primitive(v) };
  }
  return null;
}

// 系数唯一但不可用：指出哪些物种写错了一侧，或没有参加反应
function wrongSide(cols, v) {
  const pick = f => cols.filter((c, i) => c.sign && f(v[i])).map(c => c.sp);
  const neg = pick(x => x < 0n), pos = pick(x => x > 0n);
  if (neg.length && pos.length) return `守恒只有一组系数，但要求 ${names(neg.length <= pos.length ? neg : pos)} 写在另一侧`;
  return `守恒只有一组系数，而其中 ${names(pick(x => x === 0n))} 的系数只能是 0：缺少与它配对的物种`;
}

// 配不平时先看有没有元素（或同位素标记）只出现在一侧
function why(L, R) {
  const els = side => new Set(side.flatMap(x => Object.keys(x.sp.el))), a = els(L), b = els(R);
  const only = (x, y) => [...x].filter(k => !y.has(k)).map(k => (k[0] === '*' ? `[${k.slice(1)}]` : k)).join('、');
  const parts = [only(a, b) && `${only(a, b)} 只出现在反应物里`, only(b, a) && `${only(b, a)} 只出现在产物里`].filter(Boolean);
  return parts.length ? parts.join('，') : '没有一组正整数系数能让元素与电荷同时守恒';
}

// ───────── 输出 ─────────
const digits = (s, set) => [...s].map(d => set[+d]).join('');
const SUBSCRIPT = '₀₁₂₃₄₅₆₇₈₉', SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
function pretty(formula) {
  const [, body, n, s1, s2] = /^(.*?)(?:\((\d+)([+−])\)|([+−]))?$/.exec(formula), s = s1 || s2;
  return body.replace(/\[(\d+)([A-Z][a-z]?)\]|(\d+)/g, (m, iso, el, count) => (iso ? digits(iso, SUPERSCRIPT) + el : digits(count, SUBSCRIPT)))
    + digits(n || '', SUPERSCRIPT) + (s ? (s === '+' ? '⁺' : '⁻') : '');
}

/**
 * 一个解 → 反应式文字，如 "C2H4O2 + C2H6O → C4H8O2 + H2O*"；程序补上的物种带 *。
 * { unicode: true } 用上下标：3 C₂H₆O + 2 Cr₂O₇²⁻ + 16 H⁺* → 3 C₂H₄O₂ + 4 Cr³⁺ + 11 H₂O*
 */
export function formatEquation(solution, { unicode = false } = {}) {
  const term = x => (x.n > 1 ? x.n + ' ' : '') + (unicode ? pretty(x.formula) : x.formula) + (x.added ? '*' : '');
  return [solution.left, solution.right].map(side => side.map(term).join(' + ')).join(' → ');
}

/** 一个解 → 按系数展开的反应 SMILES；agents 与旁观者写在两个 “>” 中间。含电子或展开后超过 200 个物种时返回 null。 */
export function toReactionSmiles(solution, agents = '') {
  const all = [...solution.left, ...solution.right], side = s => s.flatMap(x => Array(x.n).fill(x.smiles)).join('.');
  if (all.some(x => x.smiles === 'e-') || all.reduce((t, x) => t + x.n, 0) > MAX_EXPAND) return null;
  return `${side(solution.left)}>${[agents, ...(solution.spectators || []).map(x => x.smiles)].filter(Boolean).join('.')}>${side(solution.right)}`;
}
