// 布局与绘图的回归测试。
// 几何：非键原子不靠得太近、键不交叉、环是凸的正多边形（稠环 / 螺环 / 孤立环）、sp 中心是直线；
// 绘图：SVG 里只有有限数、视框装得下所有东西、环内双键线画在环内、电荷圈 / 孤对 / 映射号互不压、
// 箭头不落在电荷圈上、“+” 与前一个物种留出间距、standaloneSVG 自带深浅两套配色。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toMol, layout, prepare, scene, renderMolecule, standaloneSVG, verifyMechanism, ChemError } from '../core/index.js';
import { sssr, transform, smallRings } from '../core/layout.js';
import { lonePairPoint, COLORS } from '../core/svg.js';

test('环键排除桥和长侧链，保留稠环、螺环及不同组分的小环', () => {
  const m = toMol('C1CC1' + 'C'.repeat(512) + 'C2CCC2.C1CCC2(CC1)CC2.c1ccc2ccccc2c1');
  const rings = sssr(m);
  assert.deepEqual(rings.map(r => r.length), [3, 3, 4, 6, 6, 6]);
  const sizes = xs => xs.map(r => r.length).sort((a, b) => a - b);
  for (const max of [2, 3, 4, 5, 6, 12]) {
    assert.deepEqual(sizes(smallRings(m, max)), sizes(rings.filter(r => r.length <= max)));
  }
  assert.ok(rings.flat().every(i => i < 3 || i >= 515));
  // A large disconnected forest should not depend on JS recursion depth.
  assert.deepEqual(sssr(toMol('C'.repeat(14000) + '.CCC')), []);
  const [macrocycle] = sssr(toMol('C1' + 'C'.repeat(8191) + '1'));
  assert.equal(new Set(macrocycle).size, 8192);
  assert.equal(macrocycle[0], 0);
});

// 路径里有中文，用 fileURLToPath，不用 URL.pathname（后者是百分号编码）
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fischer = JSON.parse(fs.readFileSync(path.join(ROOT, 'topics/fischer-esterification/spec.json'), 'utf8'));

// 稠环、螺环、孤立环与链：所有环都应画成正多边形
const FUSED = {
  benzene: 'c1ccccc1', toluene: 'Cc1ccccc1', cyclopropane: 'C1CC1', cyclobutane: 'C1CCC1', cyclopentane: 'C1CCCC1', cyclooctane: 'C1CCCCCCC1', macro12: 'C1CCCCCCCCCCC1',
  naphthalene: 'c1ccc2ccccc2c1', anthracene: 'c1ccc2cc3ccccc3cc2c1', phenanthrene: 'c1ccc2c(c1)ccc1ccccc12', pyrene: 'c1cc2ccc3cccc4ccc(c1)c2c34',
  coronene: 'c1cc2ccc3ccc4ccc5ccc6ccc1c1c2c3c4c5c61', triphenylene: 'c1ccc2c(c1)c1ccccc1c1ccccc21', azulene: 'c1ccc2cccc2cc1', indole: 'c1ccc2[nH]ccc2c1',
  purine: 'c1ncc2[nH]cnc2n1', caffeine: 'Cn1cnc2c1c(=O)n(C)c(=O)n2C', cholesterol: 'CC(C)CCCC(C)C1CCC2C1(CCC3C2CC=C4C3(CCC(C4)O)C)C',
  testosterone: 'CC12CCC3C(C1CCC2O)CCC4=CC(=O)CCC34C', estradiol: 'CC12CCC3c4ccc(O)cc4CCC3C1CCC2O', spiro45: 'C1CCC2(C1)CCCCC2', spiro55: 'C1CCCC2(C1)CCCCC2',
  decalin: 'C1CCC2CCCCC2C1', ibuprofen: 'CC(C)Cc1ccc(cc1)C(C)C(=O)O', phenylalanine: 'NC(Cc1ccccc1)C(=O)O', benzophenone: 'O=C(c1ccccc1)c1ccccc1',
  nicotine: 'CN1CCCC1c1cccnc1', fluoxetine: 'CNCCC(Oc1ccc(cc1)C(F)(F)F)c1ccccc1', paraquat: 'C[n+]1ccc(cc1)-c1cc[n+](C)cc1',
  triphenylmethane: 'C(c1ccccc1)(c1ccccc1)c1ccccc1', hexaphenylbenzene: 'c1ccc(cc1)-c1c(-c2ccccc2)c(-c2ccccc2)c(-c2ccccc2)c(-c2ccccc2)c1-c1ccccc1',
  biphenyl: 'c1ccc(cc1)c1ccccc1', aspirin: 'CC(=O)Oc1ccccc1C(=O)O', glucose: 'OCC1OC(O)C(O)C(O)C1O', menthol: 'CC(C)C1CCC(C)CC1O',
  cyclohexylbenzene: 'C1CCCCC1c1ccccc1', crown: 'C1COCCOCCOCCOCCOCCO1', chain20: 'CCCCCCCCCCCCCCCCCCCC', neopentane: 'CC(C)(C)C',
  bigBranch: 'CC(C)(C)C(C(C)(C)C)(C(C)(C)C)C(C)(C)C', tBuCCtBu: 'CC(C)(C)C#CC(C)(C)C',
};
// 桥环与笼：不要求正多边形，但不许重叠、不许交叉，环里只允许包着本环系自己的原子（平面图的外框）
const CAGES = {
  adamantane: 'C1C2CC3CC1CC(C2)C3', cubane: 'C12C3C4C1C5C2C3C45', norbornane: 'C1CC2CCC1C2', bicyclo222: 'C1CC2CCC1CC2', camphor: 'CC1(C)C2CCC1(C)C(=O)C2',
  quinine: 'COc1ccc2nccc(C(O)C3CC4CCN3CC4C=C)c2c1', twistane: 'C1C2CC3CC1CC2C3', strychnine: 'O=C1CC2OCC=C3CN4CCC56C4CC3C2C6N1c1ccccc15',
  taxolcore: 'CC1=C2C(C(=O)C3(C)C(CC4OCC4(C)C3)O)C(C)(C)C(CC1O)C2', paracyclophane: 'c1cc2ccc1CCc1ccc(cc1)CC2', porphine: 'c1cc2cc3ccc(cc4ccc(cc5ccc(cc1n2)[nH]5)n4)[nH]3',
};
const SP = ['CC#CC', 'C#CC#C', 'N#CC#N', 'CC#CC#CC', 'CCC#CCC', 'O=C=O', 'C=C=C', 'CC=C=CC', 'C=C=O', 'C#Cc1ccccc1', 'CC#N', 'N#Cc1ccccc1',
  'c1ccccc1C#Cc1ccccc1', 'CC(C)(C)C#CC(C)(C)C', 'C=[N+]=[N-]', '[N-]=[N+]=[N-]', 'OCC#CCO'];
const IONS = ['[OH-]', '[O-2]', '[Cl-]', '[Na+]', '[NH4+]', '[OH3+]', '[H][O+]([H])[H]', 'C[N+](C)(C)C', '[O-][N+](=O)c1ccccc1', 'OS(=O)(=O)[O-]', '[O-]S(=O)(=O)[O-]',
  '[O-]P(=O)([O-])[O-]', 'F[B-](F)(F)F', '[CH3+]', '[CH3-]', 'C[C+](C)C', '[Fe+3]', '[Ca+2]', '[Na+].[O-]C(=O)C', '[cH-]1cccc1', '[cH+]1cccccc1',
  'CC(=O)[O-]', 'C[C:1]([OH:3])([O:2][H:9])[O+:4]([H:6])CC', '[CH3:1][C:2](=[O:3])[OH:4]', '[CH3]', '[OH]', 'C=[N+]=[N-]', '[13CH4]', '[2H]O[2H]'];

// ───────── 几何工具 ─────────
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angAt = (a, b, c) => { let t = Math.abs(Math.atan2(a.y - b.y, a.x - b.x) - Math.atan2(c.y - b.y, c.x - b.x)); if (t > Math.PI) t = 2 * Math.PI - t; return t * 180 / Math.PI; };
const cross = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
const segX = (a, b, c, d) => cross(c, d, a) * cross(c, d, b) < -1e-9 && cross(a, b, c) * cross(a, b, d) < -1e-9;
const inPoly = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
const dSeg = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy; const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
const dBox = (p, b) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));
const ringSystemsOf = rings => {
  const sys = [];
  for (const r of rings) {
    const hit = sys.filter(s => r.some(a => s.has(a)));
    const merged = new Set(r);
    for (const s of hit) { s.forEach(a => merged.add(a)); sys.splice(sys.indexOf(s), 1); }
    sys.push(merged);
  }
  return sys;
};
function geometry(smi) {
  const mol = layout(toMol(smi)), A = mol.atoms, n = A.length;
  const bonded = new Set(mol.bonds.map(b => Math.min(b.a, b.b) + ',' + Math.max(b.a, b.b)));
  let minD = Infinity, pair = null;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (!bonded.has(i + ',' + j)) { const d = dist(A[i], A[j]); if (d < minD) { minD = d; pair = [i, j]; } }
  const crossings = [];
  for (let i = 0; i < mol.bonds.length; i++) for (let j = i + 1; j < mol.bonds.length; j++) {
    const p = mol.bonds[i], q = mol.bonds[j];
    if (new Set([p.a, p.b, q.a, q.b]).size === 4 && segX(A[p.a], A[p.b], A[q.a], A[q.b])) crossings.push(`${p.a}-${p.b}×${q.a}-${q.b}`);
  }
  return { mol, A, minD, pair, crossings, rings: sssr(mol) };
}

// ───────── SVG 解析 ─────────
const CJK = /[⺀-鿿豈-﫿＀-￯　-〿]/;
const glyphW = (s, size) => [...s].reduce((w, ch) => w + size * (CJK.test(ch) ? 1.0 : /[iIl.,:;'|!·]/.test(ch) ? 0.34 : ch === ' ' ? 0.3 : /[A-Z]/.test(ch) ? 0.74 : /[₀-₉⁰-⁹⁺⁻]/.test(ch) ? 0.45 : 0.6), 0);
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
function parseSVG(svg) {
  const vbm = svg.match(/viewBox="([^"]+)"/);
  const [vx, vy, vw, vh] = vbm[1].trim().split(/\s+/).map(Number);
  const attr = (s, k) => { const m = s.match(new RegExp(`\\s${k}="([^"]*)"`)); return m ? m[1] : null; };
  const lines = [...svg.matchAll(/<line\b([^>]*)\/>/g)].map(m => ({ a: { x: +attr(m[1], 'x1'), y: +attr(m[1], 'y1') }, b: { x: +attr(m[1], 'x2'), y: +attr(m[1], 'y2') } }));
  const circles = [...svg.matchAll(/<circle\b([^>]*)\/>/g)].map(m => ({ c: { x: +attr(m[1], 'cx'), y: +attr(m[1], 'cy') }, r: +attr(m[1], 'r'), style: attr(m[1], 'style') || '' }));
  const polys = [...svg.matchAll(/<polygon\b([^>]*)\/>/g)].map(m => attr(m[1], 'points').split(' ').map(p => { const [x, y] = p.split(',').map(Number); return { x, y }; }));
  const paths = [...svg.matchAll(/<path\b([^>]*)\/>/g)].map(m => attr(m[1], 'd').match(/-?[\d.]+(?:e-?\d+)?/g).map(Number));
  const texts = [...svg.matchAll(/<text\b([^>]*)>(.*?)<\/text>/g)].map(m => {
    const x = +attr(m[1], 'x'), y = +attr(m[1], 'y'), anchor = attr(m[1], 'text-anchor') || 'start', size = +(attr(m[1], 'style').match(/font-size:([\d.]+)px/) || [0, 14])[1];
    const cls = attr(m[1], 'class') || '';
    // 宽度：主体按主字号，tspan 里的下标按它自己的字号
    let w = 0, body = m[2];
    for (const t of body.matchAll(/<tspan[^>]*font-size:([\d.]+)px[^>]*>(.*?)<\/tspan>/g)) w += glyphW(unesc(t[2]), +t[1]);
    body = body.replace(/<tspan[^>]*>.*?<\/tspan>/g, '');
    w += glyphW(unesc(body.replace(/<[^>]+>/g, '')), size);
    const x0 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
    return { x, y, size, cls, text: unesc(m[2].replace(/<[^>]+>/g, '')), w, box: { x0, x1: x0 + w, y0: y - 0.4 * size, y1: y + 0.4 * size }, full: { x0, x1: x0 + w, y0: y - 0.62 * size, y1: y + 0.62 * size } };
  });
  return { vb: { x0: vx, y0: vy, x1: vx + vw, y1: vy + vh }, lines, circles, polys, paths, texts };
}
const isCharge = c => c.r > 5 && c.r < 5.4 && /fill:none/.test(c.style);
const isDot = c => c.r <= 2 && !/fill:none/.test(c.style);

const allMols = { ...FUSED, ...CAGES };

test('布局：非键原子相距不小于 0.6 个键长，键不交叉（稠环、链、桥环、笼）', () => {
  for (const [name, smi] of Object.entries(allMols)) {
    const g = geometry(smi);
    assert.ok(g.minD >= 0.6, `${name}: 原子 ${g.pair} 相距 ${g.minD.toFixed(3)}`);
    assert.deepEqual(g.crossings, [], `${name}: 键交叉 ${g.crossings.join(',')}`);
  }
});

test('布局：稠环 / 螺环 / 孤立环都是凸的，内角与正多边形相差不超过 20°，环里不包别的原子', () => {
  for (const [name, smi] of Object.entries(FUSED)) {
    const g = geometry(smi);
    for (const r of g.rings) {
      const k = r.length, ideal = 180 * (k - 2) / k, poly = r.map(i => g.A[i]);
      const turns = poly.map((b, q) => cross(poly[(q + k - 1) % k], b, poly[(q + 1) % k]));
      assert.ok(turns.every(t => t > 1e-9) || turns.every(t => t < -1e-9), `${name}: 环 ${r} 不是凸多边形`);
      for (let q = 0; q < k; q++) {
        const a = angAt(poly[(q + k - 1) % k], poly[q], poly[(q + 1) % k]);
        assert.ok(Math.abs(a - ideal) <= 20, `${name}: 环 ${r} 在原子 ${r[q]} 处内角 ${a.toFixed(1)}°，应为 ${ideal.toFixed(1)}°`);
      }
      const inside = g.A.map((p, i) => i).filter(i => !r.includes(i) && inPoly(g.A[i], poly));
      assert.deepEqual(inside, [], `${name}: 环 ${r} 里包着原子 ${inside}`);
    }
  }
});

test('布局：桥环与笼里，环只能“全包”本环系的其余原子（作外框），不许包一部分或包进取代基', () => {
  for (const [name, smi] of Object.entries(CAGES)) {
    const g = geometry(smi), systems = ringSystemsOf(g.rings);
    for (const r of g.rings) {
      if (r.length > 8) continue;
      const sys = systems.find(s => s.has(r[0])), poly = r.map(i => g.A[i]);
      const inside = g.A.map((p, i) => i).filter(i => !r.includes(i) && inPoly(g.A[i], poly));
      if (!inside.length) continue;
      const rest = [...sys].filter(i => !r.includes(i));
      assert.deepEqual(inside.sort((a, b) => a - b), rest.sort((a, b) => a - b), `${name}: 环 ${r} 包着 ${inside}，既不是空的面也不是整个环系的外框`);
    }
  }
});

test('布局：桥上的 sp3 原子不画成一条直线（双环[2.2.2]辛烷、金刚烷的桥要弯一下）', () => {
  for (const name of ['bicyclo222', 'adamantane', 'quinine', 'norbornane', 'camphor']) {
    const g = geometry(CAGES[name]);
    for (let i = 0; i < g.A.length; i++) {
      const nb = g.mol.bonds.filter(b => b.a === i || b.b === i);
      if (nb.length !== 2 || !g.rings.some(r => r.includes(i))) continue;
      const [p, q] = nb.map(b => g.A[b.a === i ? b.b : b.a]);
      assert.ok(angAt(p, g.A[i], q) < 170, `${name}: 原子 ${i} 与两个邻居共线`);
    }
  }
});

test('布局：炔、腈、累积二烯的 sp 中心是直线（偏差不超过 10°）', () => {
  for (const smi of SP) {
    const g = geometry(smi);
    let seen = 0;
    for (let i = 0; i < g.A.length; i++) {
      const nb = g.mol.bonds.filter(b => b.a === i || b.b === i);
      if (nb.length !== 2 || g.rings.some(r => r.includes(i))) continue;
      const o = nb.map(b => b.order);
      if (!(o.includes(3) || (o[0] === 2 && o[1] === 2))) continue;
      const [p, q] = nb.map(b => g.A[b.a === i ? b.b : b.a]);
      const a = angAt(p, g.A[i], q);
      assert.ok(Math.abs(a - 180) <= 10, `${smi}: 原子 ${i} 处 ${a.toFixed(1)}°`);
      seen++;
    }
    assert.ok(seen > 0, `${smi}: 没找到 sp 中心`);
  }
});

test('布局：环系模板对 sssr 的环数与环大小正确', () => {
  assert.deepEqual(sssr(toMol('c1ccc2ccccc2c1')).map(r => r.length), [6, 6]);
  assert.deepEqual(sssr(toMol('C12C3C4C1C5C2C3C45')).map(r => r.length), [4, 4, 4, 4, 4]);
  assert.equal(sssr(toMol('c1cc2ccc3ccc4ccc5ccc6ccc1c1c2c3c4c5c61')).length, 7);
  assert.ok(smallRings(toMol('C1CC2CCC1CC2')).length >= 3);
});

test('绘图：所有 SVG 数字都是有限数（分子、选项组合、Fischer 各帧）', () => {
  const svgs = [];
  for (const smi of [...Object.values(allMols), ...SP, ...IONS, 'CN1CCC23C4C1CC5=C2C(=C(C=C5)O)OC3C(C=C4)O']) {
    svgs.push(renderMolecule(smi));
    svgs.push(renderMolecule(smi, { rotate: 30, flipX: true, bondLength: 22, showMaps: true, lonePairs: 'all' }));
  }
  for (const f of verifyMechanism(fischer).frames) svgs.push(f.svg);
  for (const svg of svgs) {
    assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
    for (const m of svg.matchAll(/\s(?:x|y|x1|y1|x2|y2|cx|cy|r|width|height|dy)="([^"]*)"/g)) assert.ok(Number.isFinite(+m[1]), m[0]);
    for (const m of svg.matchAll(/\s(?:viewBox|points|d)="([^"]*)"/g)) for (const v of m[1].match(/-?[\d.]+(?:e-?\d+)?/g) || []) assert.ok(Number.isFinite(+v), m[0]);
  }
});

function assertInsideViewBox(svg, what) {
  const p = parseSVG(svg), vb = p.vb, eps = 0.6;
  const inV = (x, y) => x >= vb.x0 - eps && x <= vb.x1 + eps && y >= vb.y0 - eps && y <= vb.y1 + eps;
  for (const t of p.texts) {
    assert.ok(inV(t.x, t.y), `${what}: 文字 “${t.text}” 的锚点 (${t.x}, ${t.y}) 在视框外`);
    assert.ok(inV(t.full.x0, t.full.y0) && inV(t.full.x1, t.full.y1), `${what}: 文字 “${t.text}” 超出视框`);
  }
  for (const c of p.circles) assert.ok(inV(c.c.x - c.r, c.c.y - c.r) && inV(c.c.x + c.r, c.c.y + c.r), `${what}: 圆 (${c.c.x}, ${c.c.y}) 超出视框`);
  for (const l of p.lines) assert.ok(inV(l.a.x, l.a.y) && inV(l.b.x, l.b.y), `${what}: 线段超出视框`);
  for (const pl of p.polys) for (const q of pl) assert.ok(inV(q.x, q.y), `${what}: 箭头头部超出视框`);
  for (const d of p.paths) {
    const [x0, y0, cx, cy, x1, y1] = d;
    for (let t = 0; t <= 1; t += 0.05) assert.ok(inV((1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1), `${what}: 箭身超出视框`);
  }
}

test('绘图：视框装得下所有文字锚点、文字、圆、线和箭头', () => {
  for (const smi of [...Object.values(FUSED).slice(0, 12), ...IONS]) assertInsideViewBox(renderMolecule(smi, { showMaps: true }), smi);
  verifyMechanism(fischer).frames.forEach((f, i) => assertInsideViewBox(f.svg, `Fischer 第 ${i + 1} 帧`));
  // 物种名比结构宽很多
  const long = scene([{ id: 'm', mol: 'C', label: '一个很长很长的物种名称 a very long species label' }]);
  assertInsideViewBox(long.svg, '长物种名');
  const lab = parseSVG(long.svg).texts.find(t => t.cls === 'lab');
  assert.ok(long.width >= lab.w, `视框宽 ${long.width} 小于物种名宽 ${lab.w}`);
  // 指定 at 的物种和一行里的物种混排
  const mixed = scene([{ id: 'a', mol: 'CCO', label: '乙醇 ethanol' }, { id: 'b', mol: 'O', label: '水', at: [6, 3] }], [{ from: 'a#2', to: 'b#0' }]);
  assertInsideViewBox(mixed.svg, 'at 混排');
});

test('绘图：环内双键的第二条线画在环心一侧（环心按像素坐标算，旋转、缩放后也对）', () => {
  const cases = ['c1ccccc1', 'Cc1ccccc1', 'c1ccc2ccccc2c1', 'c1ccc2cc3ccccc3cc2c1', 'c1cc2ccc3ccc4ccc5ccc6ccc1c1c2c3c4c5c61', 'Cn1cnc2c1c(=O)n(C)c(=O)n2C', 'CC12CCC3C(C1CCC2O)CCC4=CC(=O)CCC34C', 'c1ccc2[nH]ccc2c1'];
  for (const smi of cases) for (const opts of [{}, { rotate: 37, bondLength: 41 }, { flipY: true, bondLength: 18 }]) {
    const sc = scene([{ id: 'm', mol: smi, ...opts }], [], opts), m = sc.species.m, lines = parseSVG(sc.svg).lines;
    const rings = sssr(m.mol);
    let checked = 0;
    for (const b of m.bonds) {
      if (b.order !== 2) continue;
      const rs = rings.filter(r => { const i = r.indexOf(b.a), j = r.indexOf(b.b); return i >= 0 && j >= 0 && (Math.abs(i - j) === 1 || Math.abs(i - j) === r.length - 1); });
      if (!rs.length) continue;
      const A = m.atoms[b.a], B = m.atoms[b.b], len = dist(A, B), nx = -(B.y - A.y) / len, ny = (B.x - A.x) / len, M = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
      const second = lines.find(l => { const c = { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 }; const off = (c.x - M.x) * nx + (c.y - M.y) * ny, along = ((c.x - M.x) * (B.x - A.x) + (c.y - M.y) * (B.y - A.y)) / len; return Math.abs(Math.abs(off) - 5) < 0.6 && Math.abs(along) < 2; });
      assert.ok(second, `${smi}: 键 ${b.a}-${b.b} 找不到第二条线`);
      const off = ((second.a.x + second.b.x) / 2 - M.x) * nx + ((second.a.y + second.b.y) / 2 - M.y) * ny;
      const ok = rs.some(r => { const cx = r.reduce((s, i) => s + m.atoms[i].x, 0) / r.length, cy = r.reduce((s, i) => s + m.atoms[i].y, 0) / r.length; return Math.sign((cx - M.x) * nx + (cy - M.y) * ny) === Math.sign(off); });
      assert.ok(ok, `${smi} ${JSON.stringify(opts)}: 键 ${b.a}-${b.b} 的第二条线画到了环外`);
      checked++;
    }
    assert.ok(checked > 0, smi);
  }
});

test('绘图：累积双键中间的原子写出元素符号（O=C=O、C=C=C 不再是一条连续的双线）', () => {
  for (const smi of ['O=C=O', 'C=C=C', 'CC=C=CC', 'C=C=O']) {
    const texts = parseSVG(renderMolecule(smi)).texts.map(t => t.text);
    assert.ok(texts.includes('C'), `${smi}: 没写中间的 C（${texts}）`);
  }
  // 普通的炔碳仍按骨架式不写 C
  assert.ok(!parseSVG(renderMolecule('CC#CC')).texts.some(t => t.text === 'C'));
});

test('绘图：电荷圈、孤对点、单电子、映射号、元素标签与键线互不相压', () => {
  for (const smi of IONS) for (const opts of [{ showMaps: true }, { showMaps: true, rotate: 90 }, { showMaps: true, lonePairs: 'all', flipX: true }]) {
    const p = parseSVG(renderMolecule(smi, opts)), what = `${smi} ${JSON.stringify(opts)}`;
    const charges = p.circles.filter(isCharge), dots = p.circles.filter(isDot);
    // 电荷圈里的 +/− 线、2+ 之类的数字属于电荷符号本身
    const ownLine = l => charges.some(c => dist(l.a, c.c) <= c.r && dist(l.b, c.c) <= c.r);
    const bondLines = p.lines.filter(l => !ownLine(l));
    const labels = p.texts.filter(t => t.cls !== 'lab' && !(t.size === 9 && charges.some(c => dist(t, c.c) < 14)) && t.size !== 8.5);
    const maps = p.texts.filter(t => t.size === 8.5);
    for (const c of charges) {
      for (const d of dots) assert.ok(dist(c.c, d.c) >= c.r + d.r + 0.3, `${what}: 电荷圈碰到孤对 / 单电子点`);
      for (const l of bondLines) assert.ok(dSeg(c.c, l.a, l.b) >= c.r + 0.75, `${what}: 电荷圈压在键上`);
      for (const t of labels) assert.ok(dBox(c.c, t.box) >= c.r - 0.5, `${what}: 电荷圈压在标签 “${t.text}” 上`);
      for (const o of charges) if (o !== c) assert.ok(dist(c.c, o.c) >= 2 * c.r, `${what}: 两个电荷圈重叠`);
    }
    for (const d of dots) {
      for (const t of labels) assert.ok(dBox(d.c, t.box) >= d.r - 0.3, `${what}: 孤对点压在标签 “${t.text}” 上`);
      for (const l of bondLines) assert.ok(dSeg(d.c, l.a, l.b) >= d.r + 0.5, `${what}: 孤对点压在键上`);
    }
    for (const t of maps) {
      const rr = 2.2 + 2.4 * t.text.length;
      for (const l of bondLines) assert.ok(dSeg(t, l.a, l.b) >= rr + 0.5, `${what}: 映射号 ${t.text} 压在键上（${dSeg(t, l.a, l.b).toFixed(2)}）`);
      for (const d of dots) assert.ok(dist(t, d.c) >= rr + d.r, `${what}: 映射号 ${t.text} 碰到孤对点`);
      for (const c of charges) assert.ok(dist(t, c.c) >= rr + c.r, `${what}: 映射号 ${t.text} 碰到电荷圈`);
      for (const o of labels) assert.ok(dBox(t, o.box) >= rr - 1.5, `${what}: 映射号 ${t.text} 压在标签 “${o.text}” 上`);
    }
  }
});

test('绘图：氢氧根的孤对不压在 H 上；O 旁有竖直键时 OH 仍写成一行', () => {
  const m = prepare('[OH-]');
  const O = m.atoms[0];
  for (let k = 0; k < O.lpAngles.length; k++) {
    const p = lonePairPoint(O, k);
    for (const b of O.boxes) assert.ok(dBox(p, b) > 1, '孤对在 H 标签上');
  }
  // 竖直方向有键时，H 仍优先写在左右
  const t = prepare('CC(C)(C)O', { rotate: 0 });
  const oh = t.atoms.find(a => a.el === 'O');
  assert.ok(Math.abs(oh.hSide) === 1 || oh.dirs.some(g => Math.abs(Math.cos(g * Math.PI / 180)) > 0.9), 'OH 被写成上下两行');
});

test('Fischer：箭头头部不落在电荷圈 / “+” / 物种名上，“+” 与两侧物种留出间距，校验 0 错 0 警告', () => {
  const r = verifyMechanism(fischer);
  assert.deepEqual(r.summary.errors, 0, JSON.stringify(r.checks.filter(c => !c.ok)));
  assert.deepEqual(r.summary.warnings, 0, JSON.stringify(r.checks.filter(c => !c.ok)));
  r.frames.forEach((f, i) => {
    const p = parseSVG(f.svg), what = `第 ${i + 1} 帧`;
    const charges = p.circles.filter(isCharge), pluses = p.texts.filter(t => t.text === '+' && t.size === 18), labs = p.texts.filter(t => t.cls === 'lab');
    for (const h of p.polys) {
      const pts = [...h, { x: (h[1].x + h[3].x) / 2, y: (h[1].y + h[3].y) / 2 }];
      for (const c of charges) for (const q of pts) assert.ok(dist(q, c.c) >= c.r + 1, `${what}: 箭头头部压在电荷圈上`);
      for (const t of [...pluses, ...labs]) for (const q of pts) assert.ok(dBox(q, t.box) > 0, `${what}: 箭头头部压在 “${t.text}” 上`);
    }
    // “+” 左右两边：同一行里离它最近的文字 / 线 / 圆至少隔 4px
    for (const pl of pluses) {
      const half = glyphW('+', 18) / 2;
      const row = y => Math.abs(y - pl.y) < 40;
      let left = -Infinity, right = Infinity;
      for (const t of p.texts) if (t !== pl && t.cls !== 'lab' && row(t.y)) { if (t.x < pl.x) left = Math.max(left, t.box.x1); else right = Math.min(right, t.box.x0); }
      for (const l of p.lines) for (const q of [l.a, l.b]) if (row(q.y)) { if (q.x < pl.x) left = Math.max(left, q.x); else right = Math.min(right, q.x); }
      for (const c of p.circles) if (row(c.c.y)) { if (c.c.x < pl.x) left = Math.max(left, c.c.x + c.r); else right = Math.min(right, c.c.x - c.r); }
      assert.ok(pl.x - half - left >= 4, `${what}: “+” 与左边物种只隔 ${(pl.x - half - left).toFixed(1)}px`);
      assert.ok(right - (pl.x + half) >= 4, `${what}: “+” 与右边物种只隔 ${(right - pl.x - half).toFixed(1)}px`);
    }
    // 物种名共用一条基线、彼此不重叠
    for (let a = 0; a < labs.length; a++) for (let b = a + 1; b < labs.length; b++) assert.ok(labs[a].full.x1 <= labs[b].full.x0 || labs[b].full.x1 <= labs[a].full.x0 || labs[a].y !== labs[b].y, `${what}: 物种名重叠`);
  });
});

test('绘图：键回到自己一端的箭头不落在该原子的电荷圈上（H3O+ 的 H–O 键）', () => {
  const sc = scene([{ id: 'w', mol: '[H:1][O+:2]([H:3])[H:4]' }], [{ from: ['w:1', 'w:2'], to: 'w:2' }]);
  const p = parseSVG(sc.svg), c = p.circles.find(isCharge);
  for (const q of p.polys[0]) assert.ok(dist(q, c.c) >= c.r + 1, '箭头头部压在 ⊕ 上');
});

test('输入检查：空分子、非有限坐标、非法尺寸 / 角度都报 ChemError，不画出 NaN', () => {
  assert.throws(() => renderMolecule({ atoms: [], bonds: [] }), ChemError);
  assert.throws(() => prepare({ atoms: [], bonds: [] }), ChemError);
  assert.throws(() => scene([]), ChemError);
  assert.throws(() => renderMolecule({ atoms: [{ el: 'C', x: 'a', y: 0 }, { el: 'O', x: 1, y: 0 }], bonds: [{ a: 0, b: 1 }] }), ChemError);
  assert.throws(() => renderMolecule({ atoms: [{ el: 'C', x: 0, y: Infinity }, { el: 'O', x: 1, y: 0 }], bonds: [{ a: 0, b: 1 }] }), ChemError);
  assert.throws(() => renderMolecule('CCO', { bondLength: 0 }), ChemError);
  assert.throws(() => renderMolecule('CCO', { bondLength: -3 }), ChemError);
  assert.throws(() => renderMolecule('CCO', { scale: 'big' }), ChemError);
  assert.throws(() => renderMolecule('CCO', { rotate: NaN }), ChemError);
  assert.throws(() => transform(layout(toMol('CCO')), { rotate: 'x' }), ChemError);
  assert.throws(() => scene([{ id: 'a', mol: 'CCO', at: ['x', 1] }]), ChemError);
  assert.throws(() => scene([{ id: 'a', mol: 'CCO' }], [{ from: 'a#2', to: 'a#0', bend: 'big' }]), ChemError);
  // 坐标重合 / 部分缺失的输入仍能画（重新布局），且没有非有限数
  for (const mol of [{ atoms: [{ el: 'C', x: 0, y: 0 }, { el: 'O', x: 0, y: 0 }], bonds: [{ a: 0, b: 1, order: 2 }] }, { atoms: [{ el: 'C', x: 0, y: 0 }, { el: 'O' }], bonds: [{ a: 0, b: 1 }] }]) {
    assert.doesNotMatch(renderMolecule(mol), /NaN|Infinity|undefined/);
  }
});

test('standaloneSVG：自带浅色 / 深色两套配色和底色，深色查看器里也看得清', () => {
  const svg = standaloneSVG(renderMolecule('[CH3:1][O:2]c1ccc(cc1)[C:3](=[O:4])[O-:5]', { highlight: { 1: 'blue', 2: 'purple', 3: 'teal', 5: 'amber' } }));
  assert.match(svg, /^<\?xml/);
  assert.match(svg, /@media \(prefers-color-scheme:\s*dark\)/);
  const dark = svg.slice(svg.indexOf('prefers-color-scheme'));
  for (const tok of ['--paper', '--ink', '--ink-soft', '--arrow', '--p-fill', '--p-line', '--t-fill', '--t-line', '--a-fill', '--a-line', '--b-fill', '--b-line']) {
    assert.match(svg, new RegExp(`${tok}:#[0-9a-f]{6}`), `浅色缺 ${tok}`);
    assert.match(dark, new RegExp(`${tok}:#[0-9a-f]{6}`), `深色缺 ${tok}`);
  }
  // 底色矩形与视框一样大，并排在所有图元前面
  const vb = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  const rect = svg.match(/<rect class="bg" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/);
  assert.ok(rect, '没有底色矩形');
  assert.deepEqual(rect.slice(1, 5).map(Number), vb);
  assert.ok(svg.indexOf('<rect class="bg"') < svg.indexOf('<line'), '底色要画在最下面');
  // 深色 ink 必须是浅色、深色 paper 必须是深色（对比度够）
  const lum = hex => { const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const tok = (s, k) => s.match(new RegExp(`${k}:(#[0-9a-f]{6})`))[1];
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  assert.ok(ratio(tok(dark, '--ink'), tok(dark, '--paper')) >= 7, '深色主题对比度不够');
  assert.ok(ratio(tok(svg, '--ink'), tok(svg, '--paper')) >= 7, '浅色主题对比度不够');
  // 所有颜色都走变量（页面主题能接管），只有兜底色写死
  assert.ok(Object.values(COLORS).flat().every(c => /^var\(--[a-z-]+,#[0-9a-f]{6}\)$/.test(c)));
});

test('scene 返回值的形状与 resolve 不变', () => {
  const sc = scene([{ id: 'a', mol: '[CH3:1][OH:2]' }, { id: 'b', mol: 'O' }], []);
  assert.deepEqual(Object.keys(sc).sort(), ['height', 'resolve', 'species', 'svg', 'width']);
  assert.equal(sc.resolve('a:2').A.el, 'O');
  assert.equal(sc.resolve('b#0').A.el, 'O');
  assert.throws(() => sc.resolve('c:1'), ChemError);
  assert.ok(Number.isFinite(sc.width) && Number.isFinite(sc.height));
});

// ───────── 第二轮：箭身避开电荷圈、桥上的 sp3 碳不拉直、笼的键长、大分子耗时、同位素与多个单电子 ─────────
// 箭身（二次贝塞尔）到各电荷圈边缘的最小距离
const arrowCharges = svg => {
  const p = parseSVG(svg), charges = p.circles.filter(isCharge);
  return p.paths.map(([x0, y0, cx, cy, x1, y1]) => {
    let g = Infinity;
    for (let k = 0; k <= 200; k++) {
      const t = k / 200, q = { x: (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, y: (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1 };
      for (const c of charges) g = Math.min(g, dist(q, c.c) - c.r);
    }
    return g;
  });
};
// 线段与盒子是否相交（盒子先各边缩 m）
const segHitsBox = (a, b, box, m = 0) => {
  const x0 = box.x0 + m, x1 = box.x1 - m, y0 = box.y0 + m, y1 = box.y1 - m;
  if (x0 >= x1 || y0 >= y1) return false;
  const inside = p => p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1;
  if (inside(a) || inside(b)) return true;
  const cs = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  return cs.some((c, k) => segX(a, b, c, cs[(k + 1) % 4]));
};

test('弯箭头：箭身离电荷圈至少 1px（含起止原子自己的电荷圈；OH⁻、H⁻、CN⁻、RO⁻ 等，旋转、全孤对都试）', () => {
  // 题目里的复现：OH⁻ 进攻 CH3Br
  const sn2 = scene([{ id: 'n', mol: '[OH-:1]' }, { id: 's', mol: '[CH3:2][Br:3]' }], [{ from: 'n:1', to: 's:2' }, { from: ['s:2', 's:3'], to: 's:3' }]);
  for (const g of arrowCharges(sn2.svg)) assert.ok(g >= 1, `SN2: 箭身离 ⊖ 只有 ${g.toFixed(2)}px`);
  const NU = ['[OH-:1]', '[H-:1]', '[C-:1]#N', 'CC[O-:1]', '[NH2-:1]', 'C[S-:1]', 'CC(=O)[O-:1]', 'C#[C-:1]', '[CH3-:1]', '[NH3:1]'];
  const EL = [['[CH3:2][Br:3]', true], ['C[C:2](C)=[O:3]', true], ['[H:2][O+:3]([H])[H]', true], ['C[C+:2](C)C', false], ['O=[C:2]([O-:3])C', true]];
  let n = 0;
  for (const nu of NU) for (const [el, two] of EL) for (const rotate of [0, 90, 180, 270]) for (const lonePairs of [undefined, 'all']) {
    const ar = [{ from: 'n:1', to: 's:2' }];
    if (two) ar.push({ from: ['s:2', 's:3'], to: 's:3' });
    const svg = scene([{ id: 'n', mol: nu, rotate }, { id: 's', mol: el }], ar, { lonePairs }).svg;
    for (const g of arrowCharges(svg)) assert.ok(g >= 1, `${nu} → ${el} rotate=${rotate} lonePairs=${lonePairs}: 箭身离电荷圈只有 ${g.toFixed(2)}px`);
    n++;
  }
  assert.equal(n, 400);
  // Fischer 各帧的箭身也不碰电荷圈
  verifyMechanism(fischer).frames.forEach((f, i) => { for (const g of arrowCharges(f.svg)) assert.ok(g >= 1, `Fischer 第 ${i + 1} 帧：箭身离电荷圈只有 ${g.toFixed(2)}px`); });
});

// 不写元素符号的二配位原子（普通碳）两根键都是单键时，键角不超过 165°（否则这个碳在图上“消失”）
const STRAIGHT = {
  tricyclo: 'C1C2CC3CC1CC2C3', diamantane: 'C1C2CC3C4CC5CC(C14)CC(C5)C3C2', bicyclo433: 'C1CCC2CCCC(C1)CCC2', bicyclo331: 'C1CC2CCCC(C1)C2',
  longifolene: 'CC1(C)CCCC2(C)C3CCC(C3)C12C=C', scopolamine: 'CN1C2CC(OC(=O)C(CO)c3ccccc3)CC1C1OC21', morphine: 'CN1CCC23C4C1CC5=C2C(=C(C=C5)O)OC3C(C=C4)O',
  bicyclo321: 'C1CC2CCC(C1)C2', bicyclo432: 'C1CCC2CCCC(C1)CC2', tropane: 'CN1C2CCC1CC2', cocaine: 'CN1C2CCC1C(C(C2)OC(=O)c1ccccc1)C(=O)OC',
  artemisinin: 'CC1CCC2C(C)C(=O)OC3OC4(C)CCC1C32OO4', ...CAGES,
};
test('布局：不写 C 的二配位 sp3 碳键角不超过 165°（桥环、笼、稠合的中环）', () => {
  for (const [name, smi] of Object.entries(STRAIGHT)) {
    const g = geometry(smi);
    for (let i = 0; i < g.A.length; i++) {
      const a = g.mol.atoms[i], nb = g.mol.bonds.filter(b => b.a === i || b.b === i);
      if (a.el !== 'C' || a.isotope || nb.length !== 2 || nb.some(b => (b.order || 1) !== 1)) continue;
      const [p, q] = nb.map(b => g.A[b.a === i ? b.b : b.a]), t = angAt(p, g.A[i], q);
      assert.ok(t <= 165, `${name}: 原子 ${i} 处键角 ${t.toFixed(1)}°`);
    }
  }
  // 双环[3.3.1]壬烷不能画成十氢萘（一碳桥压在两个桥头之间的“公共边”上）：桥头相距明显大于一根键
  const b331 = geometry(STRAIGHT.bicyclo331), dec = geometry(FUSED.decalin);
  const heads = g => g.A.map((_, i) => i).filter(i => g.mol.bonds.filter(b => b.a === i || b.b === i).length === 3);
  const [h1, h2] = heads(b331), [d1, d2] = heads(dec);
  assert.ok(dist(b331.A[h1], b331.A[h2]) >= 1.5, `双环[3.3.1]壬烷的桥头只相距 ${dist(b331.A[h1], b331.A[h2]).toFixed(2)}`);
  assert.ok(Math.abs(dist(dec.A[d1], dec.A[d2]) - 1) < 0.05, '十氢萘的桥头应相邻');
});

test('布局：笼与多桥环的每根键长在 0.7–1.4 之间、非键原子不近于 0.6，交叉尽量少；东莨菪碱的环氧画在双环外、标签不压键', () => {
  const limits = { longifolene: 0, scopolamine: 0, pentaprismane: 0, diamantane: 0, morphine: 1, cubane: 0, adamantane: 0, twistane: 0, strychnine: 0, bicyclo433: 0, artemisinin: 0 };
  const smis = { ...STRAIGHT, pentaprismane: 'C12C3C4C5C1C6C2C3C4C56' };
  // 先比交叉再比键长：二金刚烷不交叉的画法里最长的键约 1.5；立方烷是课本上的“方中方”（外框边长约 1.8，见下一个测试）
  const blMax = { diamantane: 1.6, cubane: 1.85 };
  for (const [name, maxCross] of Object.entries(limits)) {
    const g = geometry(smis[name]);
    for (const b of g.mol.bonds) {
      const d = dist(g.A[b.a], g.A[b.b]);
      assert.ok(d >= 0.7 && d <= (blMax[name] || 1.4), `${name}: 键 ${b.a}-${b.b} 长 ${d.toFixed(3)}`);
    }
    // 二金刚烷不交叉的画法里最近的一对非键原子约 0.6，留一点余量
    assert.ok(g.minD >= (name === 'diamantane' ? 0.55 : 0.6), `${name}: 原子 ${g.pair} 相距 ${g.minD.toFixed(3)}`);
    assert.ok(g.crossings.length <= maxCross, `${name}: ${g.crossings.length} 处交叉 ${g.crossings}`);
    // 画出来的元素符号 / H 标签不被别的键线穿过
    const p = parseSVG(renderMolecule(smis[name]));
    for (const t of p.texts.filter(t => t.size === 14)) for (const l of p.lines) assert.ok(!segHitsBox(l.a, l.b, t.box, 1), `${name}: 标签 “${t.text}” 压在键上`);
  }
  // 东莨菪碱：环氧三元环里不包原子，环氧的 O 也不在别的环里
  const g = geometry(smis.scopolamine);
  const ep = g.rings.find(r => r.length === 3), O = ep.find(i => g.mol.atoms[i].el === 'O');
  assert.deepEqual(g.A.map((_, i) => i).filter(i => !ep.includes(i) && inPoly(g.A[i], ep.map(k => g.A[k]))), [], '环氧三元环里包着原子');
  for (const r of g.rings) if (r !== ep) assert.ok(!inPoly(g.A[O], r.map(k => g.A[k])), `环氧的 O 落在环 ${r} 里`);
});

// 原子到不相连的键的最近距离（键长单位）
const atomBondClearance = g => {
  let c = Infinity;
  g.A.forEach((p, i) => { for (const b of g.mol.bonds) if (b.a !== i && b.b !== i) c = Math.min(c, dSeg(p, g.A[b.a], g.A[b.b])); });
  return c;
};
test('布局：笼先比交叉数——立方烷是课本上的方中方，棱柱烷、高立方烷、篮烷、二金刚烷都不交叉；五棱柱烷、C60 的间距不退步', () => {
  // 立方烷：内外两个同向的正方形，四根对角线键相连；原子离不相连的键至少 0.45 个键长
  const cub = geometry('C12C3C4C1C5C2C3C45');
  assert.equal(cub.crossings.length, 0, `立方烷有交叉 ${cub.crossings}`);
  assert.ok(atomBondClearance(cub) >= 0.45, `立方烷：原子离不相连的键只有 ${atomBondClearance(cub).toFixed(2)}`);
  // 离中心最远的 4 个原子是外框、其余 4 个是内框：各自到中心等距、相邻相差 90°，内外同向（方向角模 90° 相同）
  const cx = cub.A.reduce((t, p) => t + p.x, 0) / 8, cy = cub.A.reduce((t, p) => t + p.y, 0) / 8;
  const polar = cub.A.map(p => ({ r: Math.hypot(p.x - cx, p.y - cy), t: Math.atan2(p.y - cy, p.x - cx) })).sort((a, b) => b.r - a.r);
  const outer = polar.slice(0, 4), inner = polar.slice(4);
  for (const set of [outer, inner]) assert.ok(Math.max(...set.map(q => q.r)) - Math.min(...set.map(q => q.r)) < 0.02, '立方烷：同一个正方形的顶点到中心不等距');
  assert.ok(inner[0].r < 0.6 * outer[0].r, '立方烷：内框应明显小于外框');
  const off = (a, b) => { const q = Math.PI / 2; let u = Math.abs(a - b) % q; return Math.min(u, q - u); };
  for (const p of [...outer, ...inner]) assert.ok(off(p.t, outer[0].t) < 0.02, '立方烷：内外两个正方形不同向（不是方中方）');
  for (const [name, smi] of Object.entries({ prismane: 'C12C3C1C4C2C34', homocubane: 'C1C2C3C4C1C5C2C3C45', basketane: 'C1CC2C3C4C1C5C2C3C45', diamantane: 'C1C2CC3C4CC5CC(C14)CC(C5)C3C2' })) {
    const g = geometry(smi);
    assert.equal(g.crossings.length, 0, `${name}: ${g.crossings.length} 处交叉 ${g.crossings}`);
    assert.ok(g.minD >= 0.5, `${name}: 原子 ${g.pair} 相距 ${g.minD.toFixed(3)}`);
    assert.ok(atomBondClearance(g) >= 0.25, `${name}: 原子离不相连的键只有 ${atomBondClearance(g).toFixed(2)}`);
    for (const b of g.mol.bonds) { const d = dist(g.A[b.a], g.A[b.b]); assert.ok(d >= 0.65 && d <= 1.6, `${name}: 键 ${b.a}-${b.b} 长 ${d.toFixed(3)}`); }
  }
  // 五棱柱烷：不交叉、键长 0.7–1.4、原子离不相连的键不近于 0.28（第二轮的水平）
  const pp = geometry('C12C3C4C5C1C6C2C3C4C56');
  assert.equal(pp.crossings.length, 0);
  assert.ok(atomBondClearance(pp) >= 0.28, `五棱柱烷：原子离不相连的键只有 ${atomBondClearance(pp).toFixed(2)}`);
  // C60（60 个原子，不按“交叉优先”，否则会换成键长差 20 倍的 Schlegel 图）：保持第二轮的水平——非键原子间距 ≥ 0.24、键长 ≥ 0.5
  const c60 = geometry('c12c3c4c5c1c1c6c7c2c2c8c3c3c9c4c4c%10c5c5c1c1c6c6c%11c7c2c2c7c8c3c3c8c9c4c4c9c%10c5c5c1c1c6c6c%11c2c2c7c3c3c8c4c4c9c5c1c1c6c2c3c41');
  assert.ok(c60.minD >= 0.24, `C60：原子 ${c60.pair} 相距 ${c60.minD.toFixed(3)}`);
  for (const b of c60.mol.bonds) assert.ok(dist(c60.A[b.a], c60.A[b.b]) >= 0.5, `C60：键 ${b.a}-${b.b} 太短`);
});

// 稠密的人造环图（≤ 150 个原子、≤ 210 根键）：链 + 短程弦、随机树 + 随机边、蜂窝、长链
function denseGraphs() {
  const out = [];
  let seed = 777;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (const [n, nb] of [[100, 180], [120, 200], [130, 210], [150, 210]]) {
    const set = new Set(), edges = [];
    for (let i = 1; i < n; i++) { set.add((i - 1) + '-' + i); edges.push([i - 1, i]); }
    let tries = 0;
    while (edges.length < nb && tries++ < 1e6) { const a = Math.floor(rnd() * n), b = a + 2 + Math.floor(rnd() * 6); if (b >= n || set.has(a + '-' + b)) continue; set.add(a + '-' + b); edges.push([a, b]); }
    out.push([`chord${n}/${nb}`, { atoms: Array.from({ length: n }, () => ({ el: 'C' })), bonds: edges.map(([a, b]) => ({ a, b })) }]);
  }
  seed = 12345;
  for (const [n, nb] of [[150, 210], [120, 210], [80, 210]]) {
    const set = new Set(), bonds = [];
    for (let i = 1; i < n; i++) { const j = Math.floor(rnd() * i); set.add(j + '-' + i); bonds.push({ a: j, b: i }); }
    while (bonds.length < nb) { const a = Math.floor(rnd() * n), b = Math.floor(rnd() * n), k = Math.min(a, b) + '-' + Math.max(a, b); if (a === b || set.has(k)) continue; set.add(k); bonds.push({ a, b }); }
    out.push([`rand${n}/${nb}`, { atoms: Array.from({ length: n }, () => ({ el: 'C' })), bonds }]);
  }
  const R = 10, C = 15, id = (i, j) => i * C + j, e = [];
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) { if (j + 1 < C) e.push([id(i, j), id(i, j + 1)]); if (i + 1 < R && (i + j) % 2 === 0) e.push([id(i, j), id(i + 1, j)]); }
  out.push(['honeycomb', { atoms: Array.from({ length: R * C }, () => ({ el: 'C' })), bonds: e.map(([a, b]) => ({ a, b })) }]);
  out.push(['chain150', 'C'.repeat(150)]);
  return out;
}
test('布局耗时：≤ 150 个原子、≤ 210 根键的分子（含环很密的人造图）都在 400 ms 内排完', () => {
  const run = mol => { const t0 = performance.now(); layout(typeof mol === 'string' ? toMol(mol) : JSON.parse(JSON.stringify(mol))); return performance.now() - t0; };
  run('CN1CCC23C4C1CC5=C2C(=C(C=C5)O)OC3C(C=C4)O'); // 预热
  for (const [name, mol] of denseGraphs()) {
    const m = typeof mol === 'string' ? toMol(mol) : mol;
    assert.ok(m.atoms.length <= 150 && m.bonds.length <= 210, name);
    // 取几次里最快的一次，避开垃圾回收和并行跑测试时别的进程抢 CPU；上限不变
    let ms = Infinity;
    for (let i = 0; i < 6 && ms >= 400; i++) ms = Math.min(ms, run(mol));
    assert.ok(ms < 400, `${name}: 布局用了 ${ms.toFixed(0)} ms`);
  }
});

test('绘图：同位素质量数是元素符号左上角的小号上标（¹³C 写出 C），不压 H 标签和键；多个单电子画成多个点', () => {
  for (const smi of ['[13CH3]C(=O)O', 'OC(=O)[13CH3]', 'C[13CH2]C', 'N[13CH2]C(=O)O', '[13CH4]', '[2H]O[2H]', 'O=[13C]=O', '[13CH3][13CH2][13CH3]', 'CC([13CH3])(C)C', '[13CH2]=[13CH2]', 'N#[13C]C', 'C[18OH]', '[13cH]1ccccc1']) {
    for (const opts of [{}, { rotate: 90 }, { flipX: true }]) {
      const sc = scene([{ id: 'm', mol: smi, ...opts }], [], opts), m = sc.species.m, p = parseSVG(sc.svg), what = `${smi} ${JSON.stringify(opts)}`;
      const isoAtoms = m.atoms.filter(a => a.isotope);
      const sups = p.texts.filter(t => t.size === 9);
      assert.equal(sups.length, isoAtoms.length, `${what}: 同位素上标个数不对`);
      for (const A of isoAtoms) {
        assert.ok(A.showLabel, `${what}: 同位素原子没写元素符号`);
        const el = p.texts.find(t => t.size === 14 && Math.abs(t.x - A.x) < 0.2 && Math.abs(t.y - A.y) < 0.2);
        assert.ok(el && el.text === A.el, `${what}: 找不到 ${A.el} 的元素符号`);
        // 左上角是常规位置；左边被键挡住时挪到右上角。上标的中线不低于元素符号的中线
        const s = sups.find(t => t.text === String(A.isotope) && Math.min(Math.abs(t.box.x1 - el.box.x0), Math.abs(t.box.x0 - el.box.x1)) < 8 && Math.abs(t.y - A.y) < 18);
        assert.ok(s, `${what}: ${A.el} 旁边没有 ${A.isotope}`);
        assert.ok((s.box.x1 <= el.box.x0 + 1 || s.box.x0 >= el.box.x1 - 1) && s.y <= A.y + 0.5, `${what}: ${A.isotope} 不在 ${A.el} 的左上 / 右上`);
        for (const t of p.texts) if (t !== s && t.size === 14) assert.ok(t.box.x1 <= s.box.x0 + 0.5 || s.box.x1 <= t.box.x0 + 0.5 || t.box.y1 <= s.box.y0 + 0.5 || s.box.y1 <= t.box.y0 + 0.5, `${what}: ${A.isotope} 压在 “${t.text}” 上`);
        for (const l of p.lines) assert.ok(!segHitsBox(l.a, l.b, s.box, 0.5), `${what}: 键线穿过上标 ${A.isotope}`);
      }
      // 键不会被同位素上标“吃掉”：每根键至少画出 8px
      for (const l of p.lines) assert.ok(dist(l.a, l.b) >= 7.9, `${what}: 键只剩 ${dist(l.a, l.b).toFixed(1)}px`);
    }
  }
  // H 写在左边：H₃¹³C–，H 在上标的左边
  const p = parseSVG(renderMolecule('[13CH3]C(=O)O')), h = p.texts.find(t => t.text.startsWith('H')), s = p.texts.find(t => t.size === 9);
  assert.ok(h.box.x1 <= s.box.x0 + 0.5, 'H₃ 压在 13 上');
  // 单电子：radical: 2 的三线态卡宾画两个点，甲基自由基一个点；点不压在 CH₂ 上
  const rad = c => c.r > 1.8 && c.r < 2 && !/fill:none/.test(c.style);
  const carbene = parseSVG(renderMolecule(toMol({ atoms: [{ el: 'C', h: 2, radical: 2 }], bonds: [] })));
  const dots = carbene.circles.filter(rad);
  assert.equal(dots.length, 2, '三线态卡宾应有两个单电子点');
  assert.ok(dist(dots[0].c, dots[1].c) > 6, '两个单电子点挤在一起（像一对孤对）');
  for (const d of dots) for (const t of carbene.texts) assert.ok(dBox(d.c, t.box) >= d.r - 0.3, `单电子点压在 “${t.text}” 上`);
  assert.equal(parseSVG(renderMolecule('[CH3]')).circles.filter(rad).length, 1);
  const nitrene = prepare(toMol({ atoms: [{ el: 'C', h: 3 }, { el: 'N', h: 0, radical: 2 }], bonds: [{ a: 0, b: 1 }] })).atoms[1];
  assert.equal(nitrene.radAngles.length, 2);
});

// 同位素上标在旋转后也不压键：常见分子的每个碳依次标 13C，转 0–330°（每 30°）都试
test('绘图：同位素上标挑没有键的位置（左上、往外挪、或右上），各种旋转下都不压键线和别的文字', () => {
  const MOLS = { benzene: 'c1ccccc1', toluene: 'Cc1ccccc1', ibuprofen: 'CC(C)Cc1ccc(cc1)C(C)C(=O)O', glucose: 'OCC1OC(O)C(O)C(O)C1O', aceticacid: 'CC(=O)O', ethanol: 'CCO', alanine: 'CC(N)C(=O)O', naphthalene: 'c1ccc2ccccc2c1', cyclohexane: 'C1CCCCC1', pyruvate: 'CC(=O)C(=O)O', acetone: 'CC(=O)C', hexane: 'CCCCCC', tBuOH: 'CC(C)(C)O', aspirin: 'CC(=O)Oc1ccccc1C(=O)O', isobutane: 'CC(C)C' };
  let total = 0;
  const bad = [];
  for (const rotate of [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330]) for (const [name, smi] of Object.entries(MOLS)) {
    const mol0 = toMol(smi);
    mol0.atoms.forEach((a, i) => {
      if (a.el !== 'C') return;
      const obj = { atoms: mol0.atoms.map((b, j) => ({ el: b.el, h: b.h, charge: b.charge, isotope: j === i ? 13 : undefined })), bonds: mol0.bonds.map(b => ({ a: b.a, b: b.b, order: b.order })) };
      const p = parseSVG(renderMolecule(toMol(obj), { rotate })), s = p.texts.filter(t => t.size === 9);
      total++;
      if (s.length !== 1) { bad.push(`${name} C${i} rot ${rotate}: ${s.length} 个上标`); return; }
      const box = { x0: s[0].box.x0, x1: s[0].box.x1, y0: s[0].y - 3.3, y1: s[0].y + 3.3 };
      if (p.lines.some(l => segHitsBox(l.a, l.b, box, 0.9))) bad.push(`${name} C${i} rot ${rotate}: 键线压着上标`);
      for (const t of p.texts) if (t !== s[0] && Math.max(t.box.x0, box.x0) < Math.min(t.box.x1, box.x1) - 0.5 && Math.max(t.box.y0, box.y0) < Math.min(t.box.y1, box.y1) - 0.5) bad.push(`${name} C${i} rot ${rotate}: 上标压着 “${t.text}”`);
    });
  }
  assert.ok(total > 900, `只试了 ${total} 个位置`);
  assert.equal(bad.length, 0, bad.slice(0, 8).join('\n'));
});

// 弯箭头不穿过文字：元素符号、H 标签（含起点原子自己的 BH₄⁻ 的 H₄、CH₃⁻ 的 H₃）、“+”
test('弯箭头：箭身不穿过任何文字（含起点原子自己的 H 标签），BH₄⁻ / CH₃⁻ / NH₂⁻ 进攻羰基、H₃O⁺ 时也一样', () => {
  const NUC = ['[OH-:1]', '[H-:1]', '[C-:1]#N', 'C[O-:1]', '[NH2-:1]', '[Cl-:1]', 'CC(=O)[O-:1]', '[CH3-:1]', '[SH-:1]', 'CC#[C-:1]', '[O-:1]c1ccccc1', 'C[NH2:1]', '[OH2:1]', '[BH4-:1]', '[NH3:1]'];
  const EL = [['[CH3:2][Br:3]', true], ['C[C:2](=[O:3])Cl', true], ['[CH2:2]=[O:3]', true], ['[H+:2]', false], ['[H:2][O+:3]([H])[H]', true], ['C[C:2](C)=[O:3]', true], ['[CH2:2]1[O:3]C1', true]];
  const bez = (a, c, e, t) => ({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * e.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * e.y });
  let arrows = 0;
  const bad = [];
  for (const nu of NUC) for (const [el, two] of EL) for (const rot of [0, 90, 180, 270, 315]) for (const order of [0, 1]) {
    const its = [{ id: 'n', mol: nu, rotate: rot }, { id: 's', mol: el, rotate: (rot * 5) % 360 }];
    const ars = [{ from: 'n:1', to: 's:2' }];
    if (two) ars.push({ from: ['s:2', 's:3'], to: 's:3' });
    const svg = scene(order ? its.reverse() : its, ars).svg;
    // 字形框（比排版框略小）：主字号 14 / 18 的文字，含下标
    const T = parseSVG(svg).texts.filter(t => t.size >= 14).map(t => ({ t: t.text, b: { x0: t.box.x0 + 0.8, x1: t.box.x1 - 0.8, y0: t.y - t.size * 0.33, y1: t.y + t.size * 0.33 + (/[₀-₉0-9]$/.test(t.text) && t.text.length > 1 ? 3 : 0) } }));
    for (const m of svg.matchAll(/<path class="arrow"[^>]*d="M([-\d.]+) ([-\d.]+) Q([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/g)) {
      arrows++;
      const [p0, c, e] = [[+m[1], +m[2]], [+m[3], +m[4]], [+m[5], +m[6]]].map(([x, y]) => ({ x, y }));
      for (let i = 0; i <= 150; i++) {
        const p = bez(p0, c, e, i / 150), hit = T.find(t => p.x > t.b.x0 && p.x < t.b.x1 && p.y > t.b.y0 && p.y < t.b.y1);
        if (hit) { bad.push(`${nu} + ${el} rot ${rot} order ${order}: 箭身穿过 “${hit.t}”`); break; }
      }
    }
  }
  assert.ok(arrows > 1500, `只查了 ${arrows} 根箭头`);
  assert.equal(bad.length, 0, `${bad.length} 根箭头穿过文字：\n` + bad.slice(0, 10).join('\n'));
});

test('氢数下标：每个 <tspan> 都自带 dominant-baseline（WebKit 不从 <text> 继承，否则下标画成上标）', () => {
  for (const smi of ['O', 'CN', '[NH4+]', 'CC(=O)[OH2+]']) {
    const spans = renderMolecule(smi).match(/<tspan\b[^>]*>/g) || [];
    assert.ok(spans.length > 0, smi);
    for (const t of spans) assert.match(t, /dominant-baseline="central"/, `${smi}: ${t}`);
  }
});
