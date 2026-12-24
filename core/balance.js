// 配平：求元素 + 同位素 + 电荷守恒矩阵的整数零空间；缺小分子时从固定清单里补；酸 / 碱介质用 H2O、H+（或 HO−）、e−。
import { toMol, components, subMol } from './smiles.js';
import { analyze, parseReaction } from './chem.js';
const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a || 1n; };
class Q { constructor(n, d = 1n) { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d); this.n = n / g; this.d = d / g; }
  sub(o) { return new Q(this.n * o.d - o.n * this.d, this.d * o.d); } mul(o) { return new Q(this.n * o.n, this.d * o.d); } div(o) { return new Q(this.n * o.d, this.d * o.n); } get zero() { return this.n === 0n; } }
export function nullspace(M, n) {
  const A = M.map(r => r.map(x => new Q(BigInt(x)))), piv = []; let r = 0;
  for (let c = 0; c < n && r < A.length; c++) { const p = A.findIndex((row, i) => i >= r && !row[c].zero); if (p < 0) continue; [A[r], A[p]] = [A[p], A[r]]; const v = A[r][c]; A[r] = A[r].map(x => x.div(v)); A.forEach((row, i) => { if (i !== r && !row[c].zero) { const f = row[c]; A[i] = row.map((x, k) => x.sub(f.mul(A[r][k]))); } }); piv.push(c); r++; }
  const free = [...Array(n).keys()].filter(c => !piv.includes(c));
  return free.map(f => { const v = Array(n).fill(new Q(0n)); v[f] = new Q(1n); piv.forEach((c, i) => { v[c] = new Q(-A[i][f].n, A[i][f].d); }); const L = v.reduce((l, x) => l / gcd(l, x.d) * x.d, 1n), iv = v.map(x => x.n * (L / x.d)), g = iv.reduce((a, x) => gcd(a, x), 0n); return iv.map(x => Number(x / g)); });
}
const comp = s => { if (s === 'e-') return { q: -1, el: {} }; const a = analyze(s), el = { ...a.elements }; for (const k in a.isotopes) el['*' + k] = a.isotopes[k]; return { q: a.charge, el, display: a.display }; };
const strip = s => s.replace(/\[([A-Z][a-z]?)(H\d*)?([+-]\d*)?:\d+\]/g, (m, e, h, q) => `[${e}${h || ''}${q || ''}]`);
function solve(L, R) { // 已知物种都要正系数；nullity 1 才算唯一
  const cols = [...L.map(s => [comp(s), 1]), ...R.map(s => [comp(s), -1])], els = [...new Set(cols.flatMap(([c]) => Object.keys(c.el)))];
  const M = [...els.map(e => cols.map(([c, sg]) => sg * (c.el[e] || 0))), cols.map(([c, sg]) => sg * c.q)], N = nullspace(M, cols.length);
  return { N, unique: N.length === 1 };
}
const positive = v => (v.every(x => x > 0) ? v : v.every(x => x < 0) ? v.map(x => -x) : null);
export const SMALL = ['O', 'Cl', 'Br', 'I', 'F', '[H+]', '[OH-]', '[Cl-]', '[Br-]', '[I-]', 'N', 'O=C=O', 'N#N', 'CO', 'CCO', 'CC(=O)O', 'S(=O)=O', 'OS(O)(=O)=O', '[H][H]', '[Na+]', '[K+]', 'O=O'];
/**
 * 自动配平。
 * balanceReaction("CC(=O)O.OCC>>CC(=O)OCC", { medium: null | 'acid' | 'base', extra: true, maxExtra: 2 })
 *   → { status: 'already_balanced' | 'balanced' | 'completed' | 'not_unique' | 'impossible',
 *       medium: null | 'acid' | 'base', nullity?, detail?, note?,
 *       solutions: [{ left: [{ smiles, n, formula, added }], right: [...], equation, reactionSmiles }] }
 * added: true = 程序补上的物种（只是提议）；equation 里这些物种后面带 *。电子写成 smiles: 'e-'，此时 reactionSmiles 为 null。
 */
export function balanceReaction(rxn, options = {}) {
  const r = search(rxn, options);
  return { ...r, medium: options.medium ?? null, solutions: r.solutions.map(s => ({ ...s, equation: formatEquation(s), reactionSmiles: toReactionSmiles(s) })) };
}
function search(rxn, { medium = null, extra = true, maxExtra = 2 } = {}) {
  const p = parseReaction(rxn), uniq = a => [...new Set(a.split('.').filter(Boolean).map(strip))], L = uniq(p.left), R = uniq(p.right);
  const pack = (l, r, v, added) => ({ left: l.map((s, i) => ({ smiles: s, n: v[i], formula: s === 'e-' ? 'e−' : comp(s).display, added: added.includes('L' + s) })), right: r.map((s, i) => ({ smiles: s, n: v[l.length + i], formula: s === 'e-' ? 'e−' : comp(s).display, added: added.includes('R' + s) })) });
  if (medium) {
    // H2O、H+ / HO−、e− 可以落在任一侧：先放右侧求解，负系数移到左侧
    const ion = medium === 'base' ? '[OH-]' : '[H+]', ex = ['O', ion, 'e-'].filter(x => !L.includes(x) && !R.includes(x));
    for (const set of [ex.slice(0, 2), ex]) { const { N } = solve(L, [...R, ...set]); if (N.length !== 1) continue; let v = N[0], k = L.length + R.length; if (v[0] < 0) v = v.map(x => -x); if (!v.slice(0, k).every(x => x > 0)) continue;
      const l = [...L], r = [...R], vl = v.slice(0, L.length), vr = v.slice(L.length, k), add = []; set.forEach((s, i) => { const c = v[k + i]; if (c > 0) { r.push(s); vr.push(c); add.push('R' + s); } else if (c < 0) { l.push(s); vl.push(-c); add.push('L' + s); } });
      return { status: 'balanced', medium, solutions: [pack(l, r, [...vl, ...vr], add)] }; }
    return { status: 'impossible', medium, solutions: [] };
  }
  const base = solve(L, R);
  if (base.unique) { const v = positive(base.N[0]); if (v) return { status: v.every(x => x === 1) ? 'already_balanced' : 'balanced', solutions: [pack(L, R, v, [])] }; }
  if (base.N.length > 1) return { status: 'not_unique', nullity: base.N.length, solutions: [], detail: '零空间不止一维：总反应可拆成几个独立反应，系数不唯一' };
  if (!extra) return { status: 'impossible', solutions: [] };
  const have = new Set([...L, ...R].flatMap(s => Object.keys(comp(s).el))), cand = SMALL.filter(s => Object.keys(comp(s).el).every(e => have.has(e)) && !L.includes(s) && !R.includes(s)), out = [];
  const tryAdd = (adds) => { const l = [...L, ...adds.filter(a => a[0] === 'L').map(a => a[1])], r = [...R, ...adds.filter(a => a[0] === 'R').map(a => a[1])], s = solve(l, r), v = s.unique && positive(s.N[0]); if (v) out.push({ ...pack(l, r, v, adds.map(a => a[0] + a[1])), cost: adds.reduce((t, [side, sm]) => t + 10 + SMALL.indexOf(sm) * .1 + (side === 'L' ? 3 : 0) + (/[+-]\]/.test(sm) ? 2 : 0), 0) + v.reduce((a, x) => a + x, 0) }); };
  for (const s of cand) for (const side of ['R', 'L']) tryAdd([[side, s]]);
  if (!out.length && maxExtra > 1) for (let i = 0; i < cand.length; i++) for (let j = 0; j < cand.length; j++) if (i !== j) for (const [a, b] of [['R', 'R'], ['L', 'R']]) if (a !== b || i < j) tryAdd([[a, cand[i]], [b, cand[j]]]);
  out.sort((a, b) => a.cost - b.cost);
  return out.length ? { status: 'completed', solutions: out.slice(0, 5).map(({ cost, ...o }) => o) } : { status: 'impossible', solutions: [] };
}
// 一个解 → 反应式文字（added 的物种带 *）
export const formatEquation = s => [s.left, s.right].map(a => a.map(x => (x.n > 1 ? x.n + ' ' : '') + x.formula + (x.added ? '*' : '')).join(' + ')).join(' → ');
// 一个解 → 按系数展开的反应 SMILES；含电子时为 null
export const toReactionSmiles = s => [...s.left, ...s.right].some(x => x.smiles === 'e-') ? null : [s.left, s.right].map(a => a.flatMap(x => Array(x.n).fill(x.smiles)).join('.')).join('>>');
