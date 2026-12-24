// MDL V2000 molfile / SDF / RXN → 分子对象（normalizeMol 的输入）。零依赖；V3000 明确报错。
import { ELEMENTS, valenceElectrons } from './elements.js';
import { ChemError, normalizeMol } from './smiles.js';
import { writeSmiles } from './cdxml.js';
const OLDQ = { 1: 3, 2: 2, 3: 1, 5: -1, 6: -2, 7: -3 };
const int = s => { const t = s.trim(); if (t === '') return 0; const n = Number(t); if (!Number.isInteger(n)) throw new ChemError(`molfile 里 “${s}” 应为整数`); return n; };
// 默认氢数：与 MDL 约定一致，按“电荷修正后的等电子元素”的常见化合价补足；金属不补氢
function implicitH(el, q, rad, sum, val) {
  if (val) return val === 15 ? 0 : Math.max(0, val - sum);
  const g = ELEMENTS[el].group, ve = valenceElectrons(el); if (ve == null || g <= 2 || el === 'Al') return 0;
  const v = ve - q, period = ELEMENTS[el].period; if (v < 0 || v > 8) return 0;
  const base = v <= 4 ? v : 8 - v, opts = [base]; if (v > 4 && period > 2) for (let x = base + 2; x <= v; x += 2) opts.push(x);
  const t = opts.find(x => x >= sum + rad); return t == null ? 0 : t - sum - rad;
}
export function parseMolfile(text) {
  const L = String(text).replace(/\r\n?/g, '\n').split('\n'), c = L[3] || '';
  if (/V3000/.test(c)) throw new ChemError('暂不支持 V3000 molfile，请另存为 V2000');
  if (!/V2000/.test(c)) throw new ChemError('不是 V2000 molfile：第 4 行缺少 V2000 计数行');
  const na = int(c.slice(0, 3)), nb = int(c.slice(3, 6)), atoms = [], bonds = [];
  for (let i = 0; i < na; i++) { const s = L[4 + i] || '', el = s.slice(31, 34).trim(), D = el === 'D' || el === 'T'; if (!D && !ELEMENTS[el]) throw new ChemError(`第 ${i + 1} 个原子的符号 “${el}” 不是元素（R 基、查询原子不支持）`);
    const map = int(s.slice(60, 63)), dd = int(s.slice(34, 36)); atoms.push({ el: D ? 'H' : el, x: +s.slice(0, 10), y: -s.slice(10, 20), charge: OLDQ[int(s.slice(36, 39))] || 0, radical: int(s.slice(36, 39)) === 4 ? 1 : 0, val: int(s.slice(48, 51)), ...(map ? { map } : {}), ...(el === 'D' ? { isotope: 2 } : el === 'T' ? { isotope: 3 } : dd ? { isotope: Math.round(ELEMENTS[el].mono) + dd } : {}) }); }
  for (let i = 0; i < nb; i++) { const s = L[4 + na + i] || '', order = int(s.slice(6, 9)); if (order === 4) throw new ChemError('键型 4（芳香）不支持：请以凯库勒式导出'); bonds.push({ a: int(s.slice(0, 3)) - 1, b: int(s.slice(3, 6)) - 1, order }); }
  let reset = false; for (const s of L.slice(4 + na + nb)) { if (s.startsWith('M  END')) break; const m = /^M  (CHG|RAD|ISO)/.exec(s); if (!m) continue; if (m[1] !== 'ISO' && !reset) { reset = true; atoms.forEach(a => { a.charge = 0; a.radical = 0; }); } const n = int(s.slice(6, 9)); for (let k = 0; k < n; k++) { const i = int(s.slice(9 + 8 * k, 13 + 8 * k)) - 1, v = int(s.slice(13 + 8 * k, 17 + 8 * k)); if (m[1] === 'CHG') atoms[i].charge = v; else if (m[1] === 'ISO') atoms[i].isotope = v; else atoms[i].radical = v === 2 ? 1 : 2; } }
  const sum = atoms.map(() => 0); bonds.forEach(b => { sum[b.a] += b.order; sum[b.b] += b.order; });
  atoms.forEach((a, i) => { a.h = implicitH(a.el, a.charge, a.radical, sum[i], a.val); delete a.val; if (!a.radical) delete a.radical; });
  const mean = bonds.length ? bonds.reduce((t, b) => t + Math.hypot(atoms[b.a].x - atoms[b.b].x, atoms[b.a].y - atoms[b.b].y), 0) / bonds.length : 1; if (mean > 0) atoms.forEach(a => { a.x /= mean; a.y /= mean; });
  return { name: (L[0] || '').trim(), mol: { atoms, bonds } };
}
export const parseSDF = t => String(t).replace(/\r\n?/g, '\n').split(/^\$\$\$\$.*\n?/m).filter(x => x.trim()).map(r => ({ ...parseMolfile(r), data: Object.fromEntries([...r.matchAll(/^>.*<([^>]+)>.*\n([\s\S]*?)\n\n/gm)].map(m => [m[1], m[2]])) }));
export function parseRXN(t) { const L = String(t).replace(/\r\n?/g, '\n'); if (!L.startsWith('$RXN')) throw new ChemError('不是 RXN 文件'); const [r, p] = [L.split('\n')[4].slice(0, 3), L.split('\n')[4].slice(3, 6)].map(int), M = L.split(/^\$MOL\n/m).slice(1).map(x => writeSmiles(normalizeMol(parseMolfile(x).mol))); return { reactants: M.slice(0, r), products: M.slice(r, r + p), reaction: M.slice(0, r).join('.') + '>>' + M.slice(r, r + p).join('.') }; }

/**
 * 统一入口：.mol / .sdf / .rxn 文本 → 结构。format 省略时按内容判断。
 * readStructure(text, { format: 'mol' | 'sdf' | 'rxn', keepHydrogens: false, tolerant: false })
 *   → { format, records: [{ name, smiles, mol, data, notes, role?, error? }], reaction? }
 * mol 可直接交给 analyze / renderMolecule，或写进机理规格的 species[].mol；rxn 的 records 带 role: 'reactant' | 'product' | 'agent'，reaction 是反应 SMILES。
 */
export function readStructure(text, { format } = {}) {
  const t = String(text), f = format || (/^\s*\$RXN/.test(t) ? 'rxn' : /^\$\$\$\$/m.test(t) ? 'sdf' : 'mol'), rec = r => ({ data: {}, notes: [], ...r, smiles: writeSmiles(normalizeMol(r.mol)) });
  if (f === 'rxn') { const r = parseRXN(t); return { format: f, records: [], reaction: r.reaction }; }
  return { format: f, records: f === 'sdf' ? parseSDF(t).map(rec) : [rec(parseMolfile(t))] };
}
