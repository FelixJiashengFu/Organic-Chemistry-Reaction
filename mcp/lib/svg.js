// 结构式 → SVG。沿用本库画风：骨架式、圈出的 ⊕ / ⊖、孤对电子画成成对小点、单电子画成一个点、
// 红色弯箭头 = 一对电子的流向（二次贝塞尔 + 实心箭头）、鱼钩（半边箭头）= 单个电子、虚线鱼钩 = 单电子转移、紫 / 青圈追踪原子。
// 颜色全部写成 var(--token, 兜底色)：嵌进本库页面时跟随浅色 / 深色主题；standaloneSVG 自带两套配色与底色，单独打开也能看。
// 每个图元画出来时都记下自己的范围（文字按字宽估算），物种间距、“+” 号位置、视框都按实际画出的范围算。
import { toMol, ChemError, components, subMol } from './smiles.js';
import { electronTable, neighborTable, isCarbenoid } from './chem.js';
import { layout, transform, sssr } from './layout.js';

export const COLORS = {
  ink: 'var(--ink,#1c1e22)', faint: 'var(--ink-soft,#8a8f98)', arrow: 'var(--arrow,#e24b4a)',
  purple: ['var(--p-fill,#eeedfe)', 'var(--p-line,#534ab7)'],
  teal: ['var(--t-fill,#e1f5ee)', 'var(--t-line,#0f6e56)'],
  amber: ['var(--a-fill,#fdf1d8)', 'var(--a-line,#a5640b)'],
  blue: ['var(--b-fill,#e3eefc)', 'var(--b-line,#2a66ad)'],
};
const HALOS = Object.keys(COLORS).filter(k => Array.isArray(COLORS[k]));
// 输出前的最后一道关：任何非有限数都报错，绝不把 NaN 写进 SVG
const R = v => {
  if (!Number.isFinite(v)) throw new ChemError('绘图坐标出现了非有限数（NaN / Infinity）：请检查原子坐标与 bondLength / scale / rotate 选项');
  return Math.round(v * 10) / 10;
};
const P = (x, y) => ({ x, y });
const rad = g => g * Math.PI / 180;
const deg = r => r * 180 / Math.PI;
const ang = (a, b) => deg(Math.atan2(b.y - a.y, b.x - a.x));
const pol = (p, g, d) => P(p.x + d * Math.cos(rad(g)), p.y + d * Math.sin(rad(g)));
const mid = (a, b) => P((a.x + b.x) / 2, (a.y + b.y) / 2);
const tow = (a, b, d) => { const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1; return P(a.x + dx / n * d, a.y + dy / n * d); };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const norm = g => ((g % 360) + 360) % 360;
const angDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

// ───────── 字宽估算（偏宽一点，宁可视框大些也不裁字） ─────────
const CJK = /[⺀-鿿豈-﫿＀-￯　-〿]/;
function glyphW(s, size) {
  let w = 0;
  for (const ch of String(s)) {
    w += size * (CJK.test(ch) ? 1.0 : /[iIl.,:;'|!·]/.test(ch) ? 0.34 : ch === ' ' ? 0.3 : /[A-Z]/.test(ch) ? 0.74 : /[₀-₉⁰-⁹⁺⁻]/.test(ch) ? 0.45 : 0.6);
  }
  return w;
}
const plain = s => String(s).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

// ───────── 画笔：拼 SVG 字符串，同时记下画到的范围 ─────────
function pen() {
  const bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (x0, y0, x1, y1) => { bb.x0 = Math.min(bb.x0, x0); bb.y0 = Math.min(bb.y0, y0); bb.x1 = Math.max(bb.x1, x1); bb.y1 = Math.max(bb.y1, y1); };
  const pn = {
    bb, s: '', grow,
    line(a, b, col = COLORS.ink, w = 1.5, dash) {
      pn.s += `<line x1="${R(a.x)}" y1="${R(a.y)}" x2="${R(b.x)}" y2="${R(b.y)}" style="stroke:${col};stroke-width:${w}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
      grow(Math.min(a.x, b.x) - w / 2, Math.min(a.y, b.y) - w / 2, Math.max(a.x, b.x) + w / 2, Math.max(a.y, b.y) + w / 2);
    },
    // s 是已转义的 SVG 文本（可含 tspan）
    text(x, y, s, { size = 14, anchor = 'middle', col = COLORS.ink, weight, cls, sub = 0 } = {}) {
      pn.s += `<text${cls ? ` class="${cls}"` : ''} x="${R(x)}" y="${R(y)}" text-anchor="${anchor}" dominant-baseline="central" style="fill:${col};font-size:${size}px${weight ? ';font-weight:' + weight : ''}">${s}</text>`;
      const w = glyphW(plain(s), size), x0 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
      grow(x0, y - 0.62 * size, x0 + w, y + 0.62 * size + sub);
    },
    circle(c, r, style) {
      pn.s += `<circle cx="${R(c.x)}" cy="${R(c.y)}" r="${R(r)}" style="${style}"/>`;
      grow(c.x - r, c.y - r, c.x + r, c.y + r);
    },
    poly(pts, style) {
      pn.s += `<polygon points="${pts.map(p => `${R(p.x)},${R(p.y)}`).join(' ')}" style="${style}"/>`;
      for (const p of pts) grow(p.x, p.y, p.x, p.y);
    },
    // 二次贝塞尔：范围取曲线上的采样点
    quad(p0, c, e, pre, post) {
      pn.s += `<path ${pre} d="M${R(p0.x)} ${R(p0.y)} Q${R(c.x)} ${R(c.y)} ${R(e.x)} ${R(e.y)}" ${post}/>`;
      for (let t = 0; t <= 1.0001; t += 0.05) { const q = bez(p0, c, e, t); grow(q.x - 1, q.y - 1, q.x + 1, q.y + 1); }
    },
  };
  return pn;
}
const bez = (p0, c, e, t) => P((1 - t) ** 2 * p0.x + 2 * (1 - t) * t * c.x + t * t * e.x, (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * c.y + t * t * e.y);

function head(pn, t, g, col, hl = 7.5, hw = 3.4) {
  pn.poly(headPts(t, g, hl, hw), `fill:${col}`);
}
// 单电子箭头（鱼钩）只画半边倒钩，画在弧鼓出的一侧（half：'left' / 'right'，沿箭头方向看）；箭杆直画到尖端
function halfHead(pn, t, g, half, col, hl = 9, hw = 4.6) {
  const ux = Math.cos(rad(g)), uy = Math.sin(rad(g)), s = half === 'left' ? 1 : -1;
  pn.poly([t, P(t.x - ux * hl + uy * hw * s, t.y - uy * hl - ux * hw * s), P(t.x - ux * hl * 0.62, t.y - uy * hl * 0.62)], `fill:${col}`);
}
function headPts(t, g, hl = 7.5, hw = 3.4) {
  const ux = Math.cos(rad(g)), uy = Math.sin(rad(g));
  return [t, P(t.x - ux * hl - uy * hw, t.y - uy * hl + ux * hw), P(t.x - ux * hl * 0.7, t.y - uy * hl * 0.7), P(t.x - ux * hl + uy * hw, t.y - uy * hl - ux * hw)];
}

// ───────── 几何：点到线段 / 盒子的距离 ─────────
function dSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
const dBox = (p, b) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));
const inBox = (p, b, m = 0) => p.x > b.x0 - m && p.x < b.x1 + m && p.y > b.y0 - m && p.y < b.y1 + m;
function segX(a, b, c, d) {
  const cr = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
  return d1 * d2 < -1e-9 && d3 * d4 < -1e-9;
}

// ───────── 原子周围的“空位”：被占的方向（点）与区间把一圈分成若干缺口，按缺口大小均摊 count 个位置 ─────────
// 贪心地把下一个位置给“放进去之后间距仍最大”的缺口，这样最小间距最大；缺口一样时偏向 prefer。
function spreadSlots(points, intervals, count, prefer = -45) {
  if (count <= 0) return [];
  const arcs = [...points.map(g => [norm(g), norm(g)]), ...intervals.map(([c, w]) => [norm(c - w), norm(c - w) + 2 * w])];
  if (!arcs.length) return Array.from({ length: count }, (_, k) => norm(prefer + k * 360 / count));
  // 合并成互不重叠的被占弧（在 [a, a+360) 上展开）
  arcs.sort((p, q) => p[0] - q[0]);
  const merged = [];
  for (const [a, b] of arcs) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else merged.push([a, b]);
  }
  // 绕回去的部分
  const first = merged[0], last = merged[merged.length - 1];
  if (merged.length > 1 && last[1] - 360 >= first[0]) { first[0] = last[0] - 360; first[1] = Math.max(first[1], last[1] - 360); merged.pop(); }
  const gaps = merged.map((m, k) => { const nx = merged[(k + 1) % merged.length]; const end = k + 1 < merged.length ? nx[0] : nx[0] + 360; return { start: m[1], len: Math.max(0, end - m[1]), n: 0 }; });
  if (merged.length === 1 && gaps[0].len <= 0) gaps[0].len = 0;
  for (let k = 0; k < count; k++) {
    let best = null;
    for (const g of gaps) {
      const sp = g.len / (g.n + 2), off = angDiff(g.start + g.len / 2, prefer);
      if (!best || sp > best.sp + 1e-6 || (Math.abs(sp - best.sp) <= 1e-6 && off < best.off)) best = { g, sp, off };
    }
    best.g.n++;
  }
  const out = [];
  for (const g of gaps) for (let j = 1; j <= g.n; j++) out.push(norm(g.start + g.len * j / (g.n + 1)));
  return out;
}

const LABEL_HW = s => 4.6 * s.length + 1; // H 文字与键截断用的半宽（沿用原画风）
const LP_SEP = 2.6, LP_R = 1.4, RAD_R = 1.9, CHG_R = 5.2, H_DY = 15;
// 氢标签的四个位置：1 右、-1 左、2 下、-2 上（对应的方向角）
const H_SIDES = [[1, 0, 30], [-1, 180, 25], [2, 90, 0], [-2, 270, 0]];

// 元素符号实际字形的半宽 / 半高（碰撞检测用）
const elemBox = A => { const hw = glyphW(A.el, 14) / 2 + 0.6; return { x0: A.x - hw, x1: A.x + hw, y0: A.y - 5.6, y1: A.y + 5.6 }; };
// 从原子中心沿 g 方向走出元素符号框的距离
function exitDist(A, g) {
  if (!A.showLabel) return 0;
  const hw = glyphW(A.el, 14) / 2 + 0.6, hh = 5.6, c = Math.abs(Math.cos(rad(g))), s = Math.abs(Math.sin(rad(g)));
  return Math.min(c > 1e-6 ? hw / c : Infinity, s > 1e-6 ? hh / s : Infinity);
}
// 同位素质量数：元素符号左上角的小号上标（¹³C）。右端紧贴元素符号，中线比元素符号高 7px；
// 左上方有键、或 H 写在上方时，上下挪一点（A.isoDy，正数向下）让开
const ISO_SIZE = 9, ISO_DY = 7;
// 左上方被键挡住时改写到右上方（A.isoSide = 1；只在 H 不写在右边、上边时）
function isoBox(A) {
  const w = glyphW(String(A.isotope), ISO_SIZE), dy = A.isoDy || 0, dx = A.isoDx || 0;
  const x1 = (A.isoSide === 1 ? A.x + glyphW(A.el, 14) / 2 + 0.5 + w : A.x - glyphW(A.el, 14) / 2 - 0.5) + dx;
  return { x0: x1 - w, x1, y0: A.y - 12 + dy, y1: A.y - 2 + dy };
}
// 线段到盒子的距离（相交为 0）
function dSegBox(a, b, box) {
  if (inBox(a, box) || inBox(b, box)) return 0;
  const cs = [P(box.x0, box.y0), P(box.x1, box.y0), P(box.x1, box.y1), P(box.x0, box.y1)];
  for (let k = 0; k < 4; k++) if (segX(a, b, cs[k], cs[(k + 1) % 4])) return 0;
  return Math.min(...cs.map(c => dSeg(c, a, b)), dBox(a, box), dBox(b, box));
}
// 同位素上标的上下位置：依次试 0、上 3、下 3、上 6、下 5、上 9px，取第一个离键线（双键、三键按两侧的线算）≥ 1.5px 的；
// 都不行就取间隙最大的（键再在 clipLen 里绕开它）。H 标签自己让开上标（见 hLeftX、hTopDx），这里不用管
function placeIsotope(A, atoms, ringOf = () => null) {
  const clipOf = B => (B.showLabel ? Math.max(8.5, LABEL_HW(B.el) + 3) : 0);
  // 按画出来的线算（见 bondLines）：环内双键的第二条线向环心偏 5px，环外双键两条线各偏 2.6px，三键两侧各 3.4px
  const segs = A.nb.flatMap(n => {
    const B = atoms[n.j], a = tow(A, B, clipOf(A) * 0.5), b = tow(B, A, clipOf(B)), d = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d;
    let offs = [0];
    if (n.order === 3) offs = [0, 3.4, -3.4];
    else if (n.order === 2) {
      const r = ringOf(A.i, n.j);
      if (!r) offs = [2.6, -2.6];
      else { const cx = r.reduce((t, k) => t + atoms[k].x, 0) / r.length, cy = r.reduce((t, k) => t + atoms[k].y, 0) / r.length; offs = [0, (cx - a.x) * nx + (cy - a.y) * ny >= 0 ? 5 : -5]; }
    }
    return offs.map(o => ({ a: P(a.x + nx * o, a.y + ny * o), b: P(b.x + nx * o, b.y + ny * o), hw: 0.75 }));
  });
  // 先试左上（常规写法），左边被挡住再试右上；H 写在右边或上边时右上方没有位置
  const sides = A.h && (A.hSide === 1 || A.hSide === -2) ? [-1] : [-1, 1];
  let best = null;
  // 左边两根键夹着（环上的 ¹³CH）时，往外挪 2.5 / 5px、再往下挪到与元素符号平齐，键之间的空隙更宽
  const steps = [[0, 0], [0, -3], [0, 3], [0, -6], [0, 5], [0, -9], [2.5, 0], [2.5, -3], [2.5, 3], [2.5, -6], [2.5, 5], [0, 7], [2.5, 7], [5, 5], [5, -6], [5, 7]];
  for (const side of sides) for (const [ox, dy] of steps) {
    A.isoSide = side; A.isoDy = dy; A.isoDx = side * ox;
    const box = isoBox(A);
    let c = Infinity;
    for (const sg of segs) c = Math.min(c, dSegBox(sg.a, sg.b, box) - sg.hw - 1.5);
    if (c >= 0) return { side, dy, dx: A.isoDx };
    if (!best || c > best.c + 1e-9) best = { side, dy, dx: A.isoDx, c };
  }
  return best;
}

// H 写在左边时的右端（文字 anchor=end 的位置）：有同位素上标就再往左让出上标的宽度（H₃¹³C–）
const hLeftX = A => (A.isotope && A.isoSide !== 1 ? isoBox(A).x0 - 1 : A.x - LABEL_HW(A.el));
// H 写在上方时往右挪多少，才不压左上角的同位素上标
function hTopDx(A, w) {
  if (!A.isotope || A.hSide !== -2 || A.isoSide === 1) return 0;
  const b = isoBox(A), top = A.y - H_DY + 7;
  return b.y0 < top ? Math.max(0, b.x1 + 1 - (A.x - w / 2)) : 0;
}
// 氢标签（含下标）的框；hBoxes 再加上同位素质量数的框
function hBox(A) {
  if (!A.showLabel || !A.h) return null;
  const hw = LABEL_HW(A.el), wH = glyphW('H', 14), wS = A.h > 1 ? glyphW(String(A.h), 10) : 0;
  if (Math.abs(A.hSide) === 2) { const cy = A.y + A.hSide / 2 * H_DY, x0 = A.x - (wH + wS) / 2 + hTopDx(A, wH + wS); return { x0, x1: x0 + wH + wS, y0: cy - 5.6, y1: cy + (A.h > 1 ? 7 : 5.6) }; }
  const x0 = A.hSide >= 0 ? A.x + hw : hLeftX(A) - wH - wS;
  return { x0, x1: x0 + wH + wS, y0: A.y - 5.6, y1: A.y + (A.h > 1 ? 7 : 5.6) };
}
function hBoxes(A) {
  const out = [], hb = hBox(A);
  if (hb) out.push(hb);
  if (A.showLabel && A.isotope) out.push(isoBox(A));
  return out;
}
// 从 o 出发朝 t 的射线离开盒子 b 的距离（射线碰不到盒子时为 0）
function rayExit(o, t, b) {
  const dx = t.x - o.x, dy = t.y - o.y, n = Math.hypot(dx, dy) || 1, ux = dx / n, uy = dy / n;
  let lo = -Infinity, hi = Infinity;
  for (const [p, u, a, c] of [[o.x, ux, b.x0, b.x1], [o.y, uy, b.y0, b.y1]]) {
    if (Math.abs(u) < 1e-9) { if (p < a || p > c) return 0; continue; }
    const t1 = (a - p) / u, t2 = (c - p) / u;
    lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2));
  }
  return hi >= Math.max(lo, 0) ? hi : 0;
}
// 键从原子 A 出发时截掉的长度：元素符号按半径截；穿过同位素上标的键再截到上标外（但至少留下 8px 的键）
function clipLen(A, B) {
  if (!A.clip) return 0;
  if (!A.showLabel || !A.isotope) return A.clip;
  const room = Math.hypot(B.x - A.x, B.y - A.y) - (B.clip || 0) - 8;
  return Math.max(A.clip, Math.min(rayExit(A, B, isoBox(A)) + 1.5, room));
}

// ───────── 准备一个分子：坐标（像素）、显示标签、氢的方向、孤对 / 电荷 / 单电子 / 映射号的位置 ─────────
function posNum(v, def, name) {
  if (v == null || v === '') return def;
  const x = Number(v);
  if (!Number.isFinite(x) || x <= 0) throw new ChemError(`${name} 必须是正数，收到 ${JSON.stringify(v)}`);
  return x;
}

export function prepare(input, opts = {}) {
  const mol = input && typeof input === 'object' && Array.isArray(input.atoms) && input.atoms[0] && 'idx' in input.atoms[0] ? input : toMol(input);
  if (!mol.atoms || !mol.atoms.length) throw new ChemError('分子里没有原子，无法绘制');
  layout(mol);
  // rotate 给了就交给 transform 校验（NaN / 字符串报错），不能因为 NaN 是假值就悄悄跳过
  if (opts.rotate != null || opts.flipX || opts.flipY) transform(mol, opts);
  mol.atoms.forEach((a, i) => { if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) throw new ChemError(`第 ${i} 个原子（${a.el}）的坐标不是有限数`); });
  const L = posNum(opts.bondLength, 30, 'bondLength');
  // 环：每条环键记下它所在的最小环（一样大时取双键多的，即芳环），画内侧双键线时按此刻的像素坐标求环心
  const rings = sssr(mol), bondRing = new Map();
  const bkey = (a, b) => (a < b ? a + '-' + b : b + '-' + a);
  const doubles = new Set(), dbl = new Map(), atomRings = mol.atoms.map(() => []);
  const adjacent = neighborTable(mol), states = electronTable(mol, adjacent);
  for (const { a, b, order } of mol.bonds) if (order === 2) doubles.add(bkey(a, b));
  for (const r of rings) {
    dbl.set(r, r.reduce((c, a, k) => c + Number(doubles.has(bkey(a, r[(k + 1) % r.length]))), 0));
    for (let k = 0; k < r.length; k++) {
      atomRings[r[k]].push(r);
      const key = bkey(r[k], r[(k + 1) % r.length]), cur = bondRing.get(key);
      if (!cur || r.length < cur.length || (r.length === cur.length && dbl.get(r) > dbl.get(cur))) bondRing.set(key, r);
    }
  }
  const atoms = mol.atoms.map((a, i) => {
    const e = states[i], nb = adjacent[i];
    if (a[CONTINUATION]) {
      return { i, el: '…', x: a.x * L, y: a.y * L, h: 0, charge: 0, nb,
        e: { unpaired: 0, lonePairs: 0 }, showLabel: true };
    }
    const isC = a.el === 'C';
    // 累积双键中间的碳（O=C=O、C=C=C）两条双键共线，不写 C 就看不见这个原子
    const cumulated = isC && nb.length === 2 && nb.every(x => x.order === 2);
    // 卡宾碳要写出 C 并画出孤对：只画一个折点就和 CH₂ 分不开了
    const carbene = isC && isCarbenoid(a, e);
    const showLabel = !!(!isC || nb.length === 0 || a.isotope || opts.showCarbons || cumulated || carbene);
    return { i, el: a.el, map: a.map, charge: a.charge, h: a.h, isotope: a.isotope, x: a.x * L, y: a.y * L, nb, e, showLabel, ...(carbene && { carbene }) };
  });
  // 第一遍：方向、氢写在哪侧、键截断
  for (const A of atoms) {
    A.dirs = A.nb.map(n => ang(A, atoms[n.j]));
    A.ringDirs = atomRings[A.i].map(r => ang(A, P(r.reduce((s, k) => s + atoms[k].x, 0) / r.length, r.reduce((s, k) => s + atoms[k].y, 0) / r.length)));
    // 氢写在哪一侧：离键最远的一侧；左右优先（右边最优先），左右都被键挡住时写到上方或下方
    A.hSide = 0;
    if (A.showLabel && A.h) {
      const clear = c => Math.min(180, ...A.dirs.map(g => angDiff(g, c)), ...A.ringDirs.map(g => angDiff(g, c)));
      const pick = sides => sides.reduce((b, h) => (!b || clear(h[1]) + h[2] > clear(b[1]) + b[2] + 1e-6 ? h : b), null);
      const horiz = pick(H_SIDES.slice(0, 2)), vert = pick(H_SIDES.slice(2));
      A.hSide = clear(horiz[1]) >= 60 || clear(horiz[1]) >= clear(vert[1]) ? horiz[0] : vert[0];
    }
    A.clip = A.showLabel ? Math.max(8.5, LABEL_HW(A.el) + 3) : 0;
    if (A.showLabel && A.isotope) { const pl = placeIsotope(A, atoms, (i, j) => bondRing.get(bkey(i, j)) || null); A.isoSide = pl.side; A.isoDy = pl.dy; A.isoDx = pl.dx; }
    A.boxes = A.showLabel ? [elemBox(A), ...hBoxes(A)] : [];
  }
  // 第二遍：电荷、孤对、单电子、映射号各占一个空位，再沿径向推到不碰任何东西为止
  const placed = []; // 已放好的小图元（圆），供后面的原子避让
  const bonds = mol.bonds.map(b => ({ ...b, ring: bondRing.get(bkey(b.a, b.b)) || null }));
  // 障碍用键实际画出的线（双键的第二条线、三键的外侧线都算），而不只是两原子的连线
  const segs = bonds.flatMap(b => bondLines({ atoms, bonds }, b));
  for (const A of atoms) {
    const lp = A.e.metal ? 0 : (opts.lonePairs === 'all' || (opts.lonePairs !== false && opts.lonePairs !== 'none' && (A.carbene || (A.el !== 'C' && A.el !== 'H'))) || (opts.lonePairsFor || []).includes(A.map)) ? A.e.lonePairs : 0;
    const roles = [];
    if (A.charge) roles.push('charge');
    for (let k = 0; k < lp; k++) roles.push('lp');
    for (let k = 0; k < A.e.unpaired; k++) roles.push('rad');
    if (opts.showMaps && A.map != null) roles.push('map');
    const ivs = [];
    if (A.hSide) ivs.push([H_SIDES.find(h => h[0] === A.hSide)[1], A.h > 1 ? 34 : 30]);
    if (A.showLabel && A.isotope) ivs.push([215, 14]);
    const slots = spreadSlots([...A.dirs, ...A.ringDirs], ivs, roles.length, -45);
    const take = want => { let k = 0; slots.forEach((g, j) => { if (angDiff(g, want) < angDiff(slots[k], want)) k = j; }); return slots.splice(k, 1)[0]; };
    A.chargeAngle = A.charge ? take(-45) : null;
    A.mapAngle = opts.showMaps && A.map != null ? take(45) : null;
    // 单电子：一个画在上方；三线态卡宾 / 氮宾这类有两个（或更多）的，各占一个空位、分开画（不画成一对，免得像孤对）
    A.radAngles = [];
    for (let k = 0; k < A.e.unpaired; k++) A.radAngles.push(take([-90, 90, 180, 0][k % 4]));
    A.lpAngles = slots.splice(0, lp).sort((p, q) => p - q);
    // 没画孤对的原子（C⁻、H⁻ 等）箭头从哪儿出发：避开键、氢、同位素，也避开已放的电荷圈 / 映射号 / 单电子
    const taken = [A.chargeAngle, A.mapAngle, ...A.radAngles].filter(g => g != null);
    A.freeAngles = spreadSlots([...A.dirs, ...A.ringDirs, ...taken], ivs, 4, -45);
    A.anyLpAngle = A.lpAngles[0] ?? spreadSlots([...A.dirs, ...A.ringDirs, ...taken], ivs, 1, -45)[0];
    if (!roles.length) { A.lpR = []; A.radR = []; continue; }
    // 障碍：自己与邻近原子的标签框、所有键、已放的小图元
    const near = atoms.filter(B => B.showLabel && Math.hypot(B.x - A.x, B.y - A.y) < 2.2 * L + 30);
    const boxes = near.flatMap(B => B.boxes);
    const reach = L + 30;
    const segsNear = segs.filter(([p, q]) =>
      A.x + reach >= Math.min(p.x, q.x) && A.x - reach <= Math.max(p.x, q.x) &&
      A.y + reach >= Math.min(p.y, q.y) && A.y - reach <= Math.max(p.y, q.y) && dSeg(A, p, q) < reach);
    const clearance = circles => {
      let c = Infinity;
      for (const { p, r } of circles) {
        for (const b of boxes) c = Math.min(c, dBox(p, b) - r);
        for (const [s, t] of segsNear) c = Math.min(c, dSeg(p, s, t) - r - 0.75);
        for (const o of placed) {
          // Every placement accepts clearance >= 1.8. More distant
          // circles cannot change the accepted radius or fallback.
          if (Math.abs(p.x - o.p.x) > r + o.r + 2 || Math.abs(p.y - o.p.y) > r + o.r + 2) continue;
          c = Math.min(c, Math.hypot(p.x - o.p.x, p.y - o.p.y) - r - o.r);
        }
      }
      return c;
    };
    // 在 g 方向上从 r0 往外推，直到间隙 ≥ need（最多推 maxPush）
    const push = (g, r0, shape, need, maxPush) => {
      let best = null;
      for (let r = r0; r <= r0 + maxPush + 1e-9; r += 0.5) {
        const c = clearance(shape(r));
        if (c >= need) return r;
        if (!best || c > best.c + 1e-9) best = { r, c };
      }
      return best.r;
    };
    const base = A.showLabel ? 11 : 8;
    const lpShape = g => r => { const c = pol(A, g, r), px = -Math.sin(rad(g)) * LP_SEP, py = Math.cos(rad(g)) * LP_SEP; return [{ p: P(c.x + px, c.y + py), r: LP_R }, { p: P(c.x - px, c.y - py), r: LP_R }]; };
    A.lpR = A.lpAngles.map(g => {
      const r = push(g, Math.max(base, exitDist(A, g) + 4.4), lpShape(g), 1.2, 8);
      placed.push(...lpShape(g)(r));
      return r;
    });
    A.radR = A.radAngles.map(g => {
      const shape = r => [{ p: pol(A, g, r), r: RAD_R }];
      const r = push(g, Math.max(base, exitDist(A, g) + 4.4), shape, 1.2, 8);
      placed.push(...shape(r));
      return r;
    });
    if (A.charge) {
      const n = Math.abs(A.charge);
      const shape = r => { const c = pol(A, A.chargeAngle, r); return n > 1 ? [{ p: c, r: CHG_R }, { p: P(c.x + 8.5, c.y - 1), r: 3.6 }] : [{ p: c, r: CHG_R }]; };
      const r = A.showLabel ? exitDist(A, A.chargeAngle) + CHG_R + 2 : 10;
      A.chargeR = push(A.chargeAngle, opts.cropped ? Math.max(r, L * 0.39 + CHG_R + 2) : r, shape, 1.8, 16);
      placed.push(...shape(A.chargeR));
    }
    if (A.mapAngle != null) {
      const rr = 2.2 + 2.4 * String(A.map).length;
      const shape = r => [{ p: pol(A, A.mapAngle, r), r: rr }];
      const r = A.showLabel ? exitDist(A, A.mapAngle) + rr + 1.5 : rr + 2.5;
      A.mapR = push(A.mapAngle, opts.cropped ? Math.max(r, L * 0.39 + rr) : r, shape, 1.8, 14);
      placed.push(...shape(A.mapR));
    }
  }
  return { mol, atoms, bonds, L };
}

function bondEnds(m, b) {
  const A = m.atoms[b.a], B = m.atoms[b.b];
  return [A.clip ? tow(A, B, clipLen(A, B)) : P(A.x, A.y), B.clip ? tow(B, A, clipLen(B, A)) : P(B.x, B.y)];
}

// 环心按此刻（已缩放、已平移）的原子坐标现算
function ringCentre(m, b) {
  if (!b.ring) return null;
  let x = 0, y = 0;
  for (const i of b.ring) { x += m.atoms[i].x; y += m.atoms[i].y; }
  return P(x / b.ring.length, y / b.ring.length);
}

// 一根键实际画出的所有线段（双键第二条线的位置、三键的三条线），画图和给小图元避让共用
function bondLines(m, b) {
  const [p, q] = bondEnds(m, b);
  const dx = q.x - p.x, dy = q.y - p.y, n = Math.hypot(dx, dy) || 1, ux = dx / n, uy = dy / n;
  let nx = -uy, ny = ux;
  const off = o => [P(p.x + nx * o, p.y + ny * o), P(q.x + nx * o, q.y + ny * o)];
  if (b.order === 3) return [[p, q], off(3.4), off(-3.4)];
  if (b.order !== 2) return [[p, q]];
  // 双键
  const A = m.atoms[b.a], B = m.atoms[b.b];
  let side = ringCentre(m, b);
  if (!side && !A.showLabel && !B.showLabel && A.nb.length > 1 && B.nb.length > 1) {
    // 链中双键：第二条线画在取代基多的一侧
    let s = 0;
    for (const X of [A, B]) for (const nb of X.nb) { const o = m.atoms[nb.j]; if (o === A || o === B) continue; s += (o.x - X.x) * nx + (o.y - X.y) * ny; }
    side = Math.abs(s) < 1e-9 ? null : P(mid(p, q).x + nx * Math.sign(s), mid(p, q).y + ny * Math.sign(s));
  }
  if (side) {
    const M = mid(p, q);
    if ((side.x - M.x) * nx + (side.y - M.y) * ny < 0) { nx = -nx; ny = -ny; }
    const sh = 5, cut = 5;
    const p2 = P(p.x + nx * sh + (A.showLabel ? 0 : ux * cut), p.y + ny * sh + (A.showLabel ? 0 : uy * cut));
    const q2 = P(q.x + nx * sh - (B.showLabel ? 0 : ux * cut), q.y + ny * sh - (B.showLabel ? 0 : uy * cut));
    return [[p, q], [p2, q2]];
  }
  return [off(2.6), off(-2.6)];
}
function bondSVG(pn, m, b) {
  for (const [p, q] of bondLines(m, b)) pn.line(p, q);
}

function chargeSVG(pn, p, q) {
  const n = Math.abs(q);
  pn.circle(p, CHG_R, `fill:none;stroke:${COLORS.ink};stroke-width:1`);
  pn.line(P(p.x - 2.7, p.y), P(p.x + 2.7, p.y), COLORS.ink, 1.1);
  if (q > 0) pn.line(P(p.x, p.y - 2.7), P(p.x, p.y + 2.7), COLORS.ink, 1.1);
  if (n > 1) pn.text(p.x + 8.5, p.y - 1, String(n), { size: 9 });
}
const dot = (pn, p, r = LP_R, col = COLORS.ink) => pn.circle(p, r, `fill:${col}`);

export function lonePairPoint(A, k = 0) {
  if (A.lpAngles.length) { const j = Math.max(0, Math.min(k, A.lpAngles.length - 1)); return pol(A, A.lpAngles[j], A.lpR[j] + 3); }
  return pol(A, A.anyLpAngle, (A.showLabel ? 11 : 8) + 2);
}

function atomSVG(pn, m, A, opts) {
  if (A.showLabel) {
    // tspan 要自己写上 dominant-baseline：WebKit（Safari、macOS App）不从 <text> 继承，下标会被画成上标
    const hs = A.h ? 'H' + (A.h > 1 ? `<tspan style="font-size:10px" dy="3" dominant-baseline="central">${A.h}</tspan>` : '') : '';
    const hw = LABEL_HW(A.el);
    pn.text(A.x, A.y, esc(A.el));
    if (A.isotope) pn.text(isoBox(A).x1, A.y - ISO_DY + (A.isoDy || 0), String(A.isotope), { size: ISO_SIZE, anchor: 'end' });
    if (hs) {
      const sub = A.h > 1 ? 3 : 0;
      if (Math.abs(A.hSide) === 2) pn.text(A.x + hTopDx(A, glyphW('H', 14) + (A.h > 1 ? glyphW(String(A.h), 10) : 0)), A.y + A.hSide / 2 * H_DY, hs, { sub });
      else if (A.hSide >= 0) pn.text(A.x + hw, A.y, hs, { anchor: 'start', sub });
      else pn.text(hLeftX(A), A.y, hs, { anchor: 'end', sub });
    }
  }
  A.lpAngles.forEach((g, k) => {
    const c = pol(A, g, A.lpR[k]), px = -Math.sin(rad(g)) * LP_SEP, py = Math.cos(rad(g)) * LP_SEP;
    dot(pn, P(c.x + px, c.y + py)); dot(pn, P(c.x - px, c.y - py));
  });
  A.radAngles.forEach((g, k) => dot(pn, pol(A, g, A.radR[k]), RAD_R));
  if (A.charge) chargeSVG(pn, pol(A, A.chargeAngle, A.chargeR), A.charge);
  if (opts.showMaps && A.map != null) { const c = pol(A, A.mapAngle, A.mapR); pn.text(c.x, c.y, String(A.map), { size: 8.5, col: COLORS.faint }); }
}

function drawMol(pn, m, opts) {
  m.bonds.forEach(b => bondSVG(pn, m, b));
  m.atoms.forEach(A => atomSVG(pn, m, A, opts));
}

// ───────── 场景：多个分子并排 + 弯箭头 ─────────
// items: [{ id, mol(SMILES|对象), label?, at?: [x, y]（键长为单位）, rotate?, flipX?, flipY?, highlight?: {映射号: 颜色} }]
// arrows: [{ from: 'id:映射号' | ['id:m','id:m'], to: 同上, bend?, kind?: 'pair'|'single', transfer?: true（只用于 single：单电子转移，画成虚线） }]
const PLUS_GAP = 11, PLUS_W = 11, LABEL_SIZE = 11.5;
export function scene(items, arrows = [], opts = {}) {
  if (!Array.isArray(items) || !items.length) throw new ChemError('场景里至少要有一个物种');
  const L = posNum(opts.bondLength, 30, 'bondLength'), scale = posNum(opts.scale, 1, 'scale');
  const prepared = items.map(it => {
    const m = prepare(it.mol ?? it.smiles, { ...opts, bondLength: L, rotate: it.rotate, flipX: it.flipX, flipY: it.flipY, showCarbons: it.showCarbons ?? opts.showCarbons, lonePairs: it.lonePairs ?? opts.lonePairs, lonePairsFor: it.lonePairsFor });
    return { it, m };
  });
  // 摆放：给了 at 的按 at；否则从左到右排，中间可加 “+”。间距按实际画出的范围（含 H、孤对、电荷、物种名）算
  let cursor = 0;
  const pluses = [];
  prepared.forEach((sp, k) => {
    const { it, m } = sp;
    const dry = pen(); drawMol(dry, m, opts);
    const xs = m.atoms.map(a => a.x), ys = m.atoms.map(a => a.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    let ex0 = dry.bb.x0, ex1 = dry.bb.x1;
    if (it.label) { const wl = glyphW(it.label, LABEL_SIZE); ex0 = Math.min(ex0, cx - wl / 2); ex1 = Math.max(ex1, cx + wl / 2); }
    let dx, dy;
    if (it.at) {
      const ax = Number(it.at[0]), ay = Number(it.at[1]);
      if (!Number.isFinite(ax) || !Number.isFinite(ay)) throw new ChemError(`物种 ${it.id ?? k} 的 at 需要两个数字，收到 ${JSON.stringify(it.at)}`);
      dx = ax * L - cx; dy = ay * L - cy;
    } else { dx = cursor - ex0; dy = -cy; }
    for (const a of m.atoms) { a.x += dx; a.y += dy; }
    sp.box = { x0: dry.bb.x0 + dx, y0: dry.bb.y0 + dy, x1: dry.bb.x1 + dx, y1: dry.bb.y1 + dy };
    sp.cx = cx + dx;
    if (!it.at) {
      cursor = ex1 + dx;
      const next = prepared[k + 1];
      if (next && !next.it.at) {
        if (it.plus !== false && opts.plus !== false) { pluses.push(P(cursor + PLUS_GAP + PLUS_W / 2, 0)); cursor += 2 * PLUS_GAP + PLUS_W; } else cursor += 24;
      }
    }
  });
  const lookup = Object.create(null);
  prepared.forEach(({ it, m }, k) => { lookup[it.id ?? String(k)] = m; });
  const resolve = ref => {
    const sref = String(ref);
    const mm = sref.match(/^(.+?)([:#])(\d+)$/);
    if (!mm) throw new ChemError(`原子引用 “${sref}” 格式应为 物种id:映射号 或 物种id#原子序号`);
    const m = lookup[mm[1]];
    if (!m) throw new ChemError(`原子引用 “${sref}” 里的物种 ${mm[1]} 不在这一帧`);
    const A = mm[2] === ':' ? m.atoms.find(a => a.map === +mm[3]) : m.atoms[+mm[3]];
    if (!A) throw new ChemError(`原子引用 “${sref}” 找不到原子`);
    return { m, A, species: mm[1] };
  };
  // 可选的第二种绘图后端复用同一次排版与避让，不从 SVG 反推原子和键。
  const geometry = opts.includeScene ? { pluses, labels: [], halos: [], curves: [] } : null;
  const pn = pen();
  // 追踪圈
  prepared.forEach(({ it, m }) => {
    const hl = { ...(opts.highlight || {}), ...(it.highlight || {}) };
    for (const A of m.atoms) {
      const c = A.map != null ? hl[A.map] : null;
      if (!c) continue;
      const color = HALOS.includes(c) ? c : 'purple', col = COLORS[color];
      if (geometry) geometry.halos.push({ x: A.x, y: A.y, r: Math.max(9, L * 0.33), color });
      pn.circle(A, Math.max(9, L * 0.33), `fill:${col[0]};stroke:${col[1]};stroke-width:0.6`);
    }
  });
  prepared.forEach(({ m }) => drawMol(pn, m, opts));
  // An optional transparent hit target follows the final layout, including
  // carbon vertices without labels. Static exports keep their original SVG.
  if (opts.atomTargets && opts.showMaps) for (const { m } of prepared) for (const A of m.atoms) {
    if (!Number.isSafeInteger(A.map)) continue;
    const radius = L * 0.39;
    pn.s += `<circle data-map-hit="${A.map}" cx="${R(A.x)}" cy="${R(A.y)}" r="${R(radius)}" fill="transparent"><title>${esc(A.el)}${A.map}</title></circle>`;
    pn.grow(A.x - radius - 1, A.y - radius - 1, A.x + radius + 1, A.y + radius + 1);
  }
  pluses.forEach(p => pn.text(p.x, p.y, '+', { size: 18 }));
  // 物种名：排成一行的物种共用一条基线，放在它们画出范围的下方
  const rowBottom = Math.max(-Infinity, ...prepared.filter(p => !p.it.at).map(p => p.box.y1));
  const labelBoxes = [];
  prepared.forEach(sp => {
    if (!sp.it.label) return;
    const y = (sp.it.at ? sp.box.y1 : rowBottom) + 6 + 0.62 * LABEL_SIZE, w = glyphW(sp.it.label, LABEL_SIZE);
    pn.text(sp.cx, y, esc(sp.it.label), { size: LABEL_SIZE, col: COLORS.faint, cls: 'lab' });
    if (geometry) geometry.labels.push({ x: sp.cx, y, text: String(sp.it.label), width: w });
    labelBoxes.push({ x0: sp.cx - w / 2, x1: sp.cx + w / 2, y0: y - 0.6 * LABEL_SIZE, y1: y + 0.6 * LABEL_SIZE });
  });
  // 弯箭头
  const allAtoms = prepared.flatMap(p => p.m.atoms);
  const centroid = P(allAtoms.reduce((s, a) => s + a.x, 0) / allAtoms.length, allAtoms.reduce((s, a) => s + a.y, 0) / allAtoms.length);
  const obst = {
    pluses: [...pluses.map(p => ({ x0: p.x - 6, x1: p.x + 6, y0: p.y - 6, y1: p.y + 6 })), ...labelBoxes],
    bonds: prepared.flatMap(({ m }) => m.bonds.map(b => { const [p, q] = bondEnds(m, b); return { p, q, a: m.atoms[b.a], b: m.atoms[b.b] }; })),
    // 元素符号框，外加 H 标签、同位素上标的框
    labels: allAtoms.filter(A => A.showLabel).flatMap(A => [{ A, box: { x0: A.x - LABEL_HW(A.el), x1: A.x + LABEL_HW(A.el), y0: A.y - 7, y1: A.y + 7 } }, ...hBoxes(A).map(box => ({ A, box, h: true }))]),
    // 电荷圈（2+ 之类再加上数字的小圈）
    charges: allAtoms.filter(A => A.charge).flatMap(A => { const p = pol(A, A.chargeAngle, A.chargeR); return Math.abs(A.charge) > 1 ? [{ A, p, r: CHG_R }, { A, p: P(p.x + 8.5, p.y - 1), r: 3.6 }] : [{ A, p, r: CHG_R }]; }),
    dots: allAtoms.flatMap(A => [
      ...A.lpAngles.flatMap((g, k) => { const c = pol(A, g, A.lpR[k]), px = -Math.sin(rad(g)) * LP_SEP, py = Math.cos(rad(g)) * LP_SEP; return [{ A, p: P(c.x + px, c.y + py) }, { A, p: P(c.x - px, c.y - py) }]; }),
      ...A.radAngles.map((g, k) => ({ A, p: pol(A, g, A.radR[k]) })),
    ]),
  };
  arrows.forEach((ar, k) => {
    const to = arrowTipRef(ar, resolve);
    const g = arrowGeometry({ ...ar, to }, resolve, centroid, obst);
    const single = ar.kind === 'single', transfer = single && ar.transfer === true;
    const half = single ? ((g.p2.x - g.p0.x) * (g.c.y - g.p0.y) - (g.p2.y - g.p0.y) * (g.c.x - g.p0.x) > 0 ? 'right' : 'left') : null;
    if (geometry) geometry.curves.push({ from: ar.from, to, kind: ar.kind, p0: g.p0, c: g.c, p2: g.p2, ...(single && { half }), ...(transfer && { transfer }) });
    pn.quad(g.p0, g.c, single ? g.p2 : g.e, `class="arrow" data-k="${k}"${single ? ' data-kind="single"' : ''}`, `style="fill:none;stroke:${COLORS.arrow};stroke-width:1.4" stroke-linecap="${single ? 'butt' : 'round'}"${transfer ? ' stroke-dasharray="4 3"' : ''}`);
    if (single) halfHead(pn, g.p2, g.g, half, COLORS.arrow); else head(pn, g.p2, g.g, COLORS.arrow);
  });
  // 视框 = 实际画出的范围 + 边距
  const pad = 8, bb = pn.bb;
  const minX = bb.x0 - pad, minY = bb.y0 - pad, w = bb.x1 - bb.x0 + 2 * pad, h = bb.y1 - bb.y0 + 2 * pad;
  const title = opts.title ? `<title>${esc(opts.title)}</title>` : '';
  // 画里没有立体化学：输入 SMILES 写了 @ / @@ 或 / \ 时标在根元素上（smiles.js 的 stereoIgnored、OCF-B1）
  const stereoIgnored = prepared.some(p => p.it.mol?.stereoIgnored || p.m.stereoIgnored || p.m.mol?.stereoIgnored);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${R(minX)} ${R(minY)} ${R(w)} ${R(h)}" width="${R(w * scale)}" height="${R(h * scale)}" role="img"${stereoIgnored ? ' data-stereo-ignored="true"' : ''} style="font-family:var(--body,'Helvetica Neue',Arial,'PingFang SC','Microsoft YaHei',sans-serif);max-width:100%;height:auto">${title}${pn.s}</svg>`;
  if (geometry) for (const a of allAtoms) {
    if (a.showLabel && a.h) a.hBox = hBox(a);
    if (a.isotope) a.isoBox = isoBox(a);
    if (a.mapAngle != null) a.mapPoint = pol(a, a.mapAngle, a.mapR);
  }
  return { svg, width: w, height: h, species: lookup, resolve, ...(stereoIgnored && { stereoIgnored: true }), ...(geometry && { geometry }) };
}

// ───────── 弯箭头的几何：起点、终点、鼓出量；箭头不压在电荷圈 / 孤对 / “+” 上，默认鼓出方向尽量不穿过键与标签 ─────────
function curve(p0, p2, bend) {
  const dx = p2.x - p0.x, dy = p2.y - p0.y, d = Math.hypot(dx, dy) || 1;
  const c = P((p0.x + p2.x) / 2 + dy / d * bend, (p0.y + p2.y) / 2 - dx / d * bend);
  const g = ang(c, p2);
  const e = P(p2.x - Math.cos(rad(g)) * 5, p2.y - Math.sin(rad(g)) * 5);
  return { p0, p2, c, g, e, bend };
}

// 箭头落点的代价：箭头三角压到电荷圈、孤对点、“+”、别的原子标签
function headCost(cv, obst, ends, skipBond = null) {
  let s = 0;
  const pts = headPts(cv.p2, cv.g);
  const hp = [...pts, mid(pts[0], pts[2])];
  for (const bd of obst.bonds) {
    if (skipBond && skipBond.includes(bd.a) && skipBond.includes(bd.b)) continue;
    if (hp.some(p => dSeg(p, bd.p, bd.q) < 2.2)) s += 90;
  }
  for (const ch of obst.charges) for (const p of hp) { const d = Math.hypot(p.x - ch.p.x, p.y - ch.p.y); if (d < ch.r + 2) s += 400 + 40 * (ch.r + 2 - d); }
  for (const dt of obst.dots) for (const p of hp) { const d = Math.hypot(p.x - dt.p.x, p.y - dt.p.y); if (d < LP_R + 1.2) s += 60; }
  for (const b of obst.pluses) for (const p of hp) if (inBox(p, b, 1)) s += 400;
  for (const l of obst.labels) if (!ends.includes(l.A)) for (const p of hp) if (inBox(p, l.box, 0.5)) s += 150;
  // 起止原子自己的 H 标签、同位素数字也不能压
  for (const A of ends) for (const b of (A.showLabel ? hBoxes(A) : [])) for (const p of hp) if (inBox(p, b, 0.8)) s += 150;
  return s;
}
// 弧身的代价：穿过 “+”、别的原子标签、键线
function bodyCost(cv, obst, ends, own = []) {
  let s = 0;
  // 采样间距不超过约 3px，否则长箭头会从小标签框的采样点之间“漏过去”
  const L = Math.hypot(cv.p0.x - cv.c.x, cv.p0.y - cv.c.y) + Math.hypot(cv.c.x - cv.e.x, cv.c.y - cv.e.y);
  // 整条曲线都要查（起点附近穿过自己的元素符号也算），只放过紧挨起点的 5px 和箭头头部
  const nS = Math.min(300, Math.max(24, Math.ceil(L / 3)));
  const pts = [], near0 = [];
  for (let k = 0; k <= nS; k++) {
    const p = bez(cv.p0, cv.c, cv.e, k / nS);
    if (Math.hypot(p.x - cv.p2.x, p.y - cv.p2.y) <= 8) continue;
    (Math.hypot(p.x - cv.p0.x, p.y - cv.p0.y) > 5 ? pts : near0).push(p);
  }
  const all = [...near0, ...pts];
  for (const b of obst.pluses) if (pts.some(p => inBox(p, b, 3))) s += 600;
  // 电荷圈（包括起止原子自己的）：箭身穿过或擦着圈走都不行；起点落在圈里也不行
  for (const ch of obst.charges) {
    let gap = Math.hypot(cv.p0.x - ch.p.x, cv.p0.y - ch.p.y) - ch.r;
    for (const p of pts) gap = Math.min(gap, Math.hypot(p.x - ch.p.x, p.y - ch.p.y) - ch.r);
    if (gap < 2.5) s += 500 + 40 * (2.5 - gap);
  }
  // 别的原子的元素符号 / H 标签：比横穿一根键（40）、绕远（弧更鼓）都糟
  for (const l of obst.labels) if (!ends.includes(l.A) && pts.some(p => inBox(p, l.box, 1))) s += 300;
  // 箭身也不能横穿起止原子自己的元素符号（例如从右侧孤对出发再穿过 O 往左走）
  for (const l of obst.labels) if (ends.includes(l.A) && !l.h && pts.some(p => inBox(p, l.box, 0.5))) s += 150;
  // 起止原子自己的 H 标签（BH₄⁻ 的 H₄、CH₃⁻ 的 H₃）和同位素上标：起点旁边那 5px 也算，箭身一点都不能压
  for (const l of obst.labels) if (ends.includes(l.A) && l.h && all.some(p => inBox(p, l.box, 0.8))) s += 300;
  // 起止原子自己的元素符号按字形框算，起点旁边那 5px 也算
  for (const A of ends) if (A.showLabel && all.some(p => inBox(p, elemBox(A), -0.3))) s += 450;
  for (const dt of obst.dots) if (!ends.includes(dt.A) && pts.some(p => Math.hypot(p.x - dt.p.x, p.y - dt.p.y) < LP_R + 2.5)) s += 30;
  // 键线：只放过箭头出发 / 指向的那根键本身
  for (const bd of obst.bonds) {
    if (own.some(o => o.includes(bd.a) && o.includes(bd.b))) continue;
    for (let k = 0; k + 1 < pts.length; k++) if (segX(pts[k], pts[k + 1], bd.p, bd.q)) { s += 40; break; }
  }
  return s;
}

// 已有键的中点可直接指向。新键的中点可能远离反应中心，甚至落在别的键或 “+” 上。
// 仅调整绘图落点，电子账仍用完整的 [成键端, 新伙伴]，两端顺序不限。
function arrowTipRef(ar, resolve) {
  if (ar.kind === 'single' || !Array.isArray(ar.to) || ar.to.length !== 2) return ar.to;
  const [a, b] = ar.to.map(resolve);
  if (a.m === b.m && a.A.nb.some(n => n.j === b.A.i)) return ar.to;
  const src = (Array.isArray(ar.from) ? ar.from : [ar.from]).map(r => resolve(r).A);
  if (src.includes(a.A) === src.includes(b.A)) return ar.to;
  return src.includes(a.A) ? ar.to[1] : ar.to[0];
}

function arrowGeometry(ar, resolve, centroid, obst) {
  const src = endpoint(ar.from, resolve, 'from'), dst = endpoint(ar.to, resolve, 'to');
  // 两根单电子箭头汇合在同一个成键位置；若中点正好是分隔符，统一移到它上方。
  if (ar.kind === 'single' && dst.bond && dst.bond[0].m !== dst.bond[1].m) {
    const box = obst.pluses.find(b => inBox(dst.p, b, 4));
    if (box) dst.p = P(dst.p.x, box.y0 - 12);
  }
  // 单电子箭头成对出现：同一根键上的两根各从自己要去的那一端起笔，汇到同一根新键的两根各停在自己来的那一侧，不叠在一起
  if (ar.kind === 'single') {
    const slide = (e, own, d) => { const other = e.bond.find(x => x.A !== own).A, n = Math.hypot(own.x - other.x, own.y - other.y) || 1; e.p = P(e.p.x + (own.x - other.x) / n * d, e.p.y + (own.y - other.y) / n * d); };
    const own = src.atom || (dst.atom ? src.bond.find(x => x.A === dst.atom) : src.bond.find(x => dst.bond.some(y => y.A === x.A)))?.A;
    if (own && src.bond) slide(src, own, Math.min(5, 0.16 * Math.hypot(src.bond[0].A.x - src.bond[1].A.x, src.bond[0].A.y - src.bond[1].A.y)));
    if (own && dst.bond && dst.bond.some(x => x.A === own)) slide(dst, own, 3);
  }
  const ends = [...(src.bond ? src.bond.map(x => x.A) : [src.atom]), ...(dst.bond ? dst.bond.map(x => x.A) : [dst.atom])];
  if (src.bond && dst.atom && src.bond.some(x => x.A === dst.atom)) {
    // 键上的电子回到键的一端：箭头贴着键画，落在那个原子外侧；两侧、几种落点都试，避开电荷圈与孤对
    const [a, b] = src.bond.map(x => x.A), other = a === dst.atom ? b : a, T = dst.atom;
    const ux = T.x - other.x, uy = T.y - other.y, un = Math.hypot(ux, uy) || 1;
    let nx = -uy / un, ny = ux / un;
    const M = src.p; // 键的中点；单电子箭头往要去的那一端挪过一点
    if ((M.x - centroid.x) * nx + (M.y - centroid.y) * ny < 0) { nx = -nx; ny = -ny; }
    let best = null, order = 0;
    for (const sg of [1, -1]) for (const along of [4, 9, 0]) for (const r of [11, 14]) {
      const vx = nx * sg, vy = ny * sg;
      const p0 = P(M.x + vx * 3, M.y + vy * 3), p2 = P(T.x + vx * r + ux / un * along, T.y + vy * r + uy / un * along);
      let bend = ar.bend;
      if (bend == null) { const ddx = p2.x - p0.x, ddy = p2.y - p0.y, dd = Math.hypot(ddx, ddy) || 1; bend = ((ddy / dd) * vx + (-ddx / dd) * vy) > 0 ? 9 : -9; }
      const cv = curve(p0, p2, bend), cost = headCost(cv, obst, ends) + bodyCost(cv, obst, ends, [[a, b]]) + order++ * 0.5;
      if (!best || cost < best.cost) best = { cost, cv };
    }
    return best.cv;
  }
  // 起点：从原子出发时优先取朝向目标的那对孤对电子，其余孤对作备选
  const starts = [];
  if (src.atom) {
    const A = src.atom, want = ang(A, dst.p);
    const ks = A.lpAngles.map((g, j) => j).sort((p, q) => angDiff(A.lpAngles[p], want) - angDiff(A.lpAngles[q], want));
    // 单电子箭头从单电子那个点出发（有的话）：先试点朝向目标的一侧，再试点的外侧
    const rs = ar.kind === 'single' ? A.radAngles.map((g, j) => ({ g, p: pol(A, g, A.radR[j]), out: pol(A, g, A.radR[j] + 3.5) })).sort((p, q) => angDiff(p.g, want) - angDiff(q.g, want)) : [];
    if (rs.length) rs.forEach(({ p, out }, r) => starts.push({ p: pol(p, ang(p, dst.p), RAD_R + 1.6), pen: r * 6 }, { p: out, pen: r * 6 + 4 }));
    else if (ks.length) ks.forEach((j, r) => starts.push({ p: lonePairPoint(A, j), pen: r * 6 }));
    else {
      // 没画孤对（C⁻、H⁻ 等）：默认位置之外，再试几个空位（朝向目标的优先）
      starts.push({ p: lonePairPoint(A), pen: 0 });
      // 落在自己的 H 标签 / 上标里（或贴着它）的空位不当起点
      [...A.freeAngles].sort((p, q) => angDiff(p, want) - angDiff(q, want)).forEach((g, r) => {
        const p = pol(A, g, (A.showLabel ? 11 : 8) + 2);
        if (!(A.showLabel ? hBoxes(A) : []).some(b => inBox(p, b, 2))) starts.push({ p, pen: 4 + r * 6 });
      });
    }
  } else starts.push({ p: src.p, pen: 0 });
  if (ar.bend != null && !Number.isFinite(Number(ar.bend))) throw new ChemError(`箭头的 bend 必须是数字，收到 ${JSON.stringify(ar.bend)}`);
  const own = [src.bond, dst.bond].filter(Boolean).map(b => b.map(x => x.A));
  const skipBond = dst.bond ? dst.bond.map(x => x.A) : null;
  let best = null, order = 0;
  for (const st of starts) {
    const p0 = st.p;
    // 终点：指向原子时停在原子外侧；压到电荷圈 / 孤对 / 键就绕原子转一点
    const tips = [];
    if (dst.atom) {
      const T = dst.atom, r = T.showLabel ? 11 : 6, g0 = ang(T, p0);
      for (const dg of [0, 15, -15, 30, -30, 45, -45, 60, -60]) tips.push(pol(T, g0 + dg, r));
    } else tips.push(dst.p);
    const dx0 = tips[0].x - p0.x, dy0 = tips[0].y - p0.y, d0 = Math.hypot(dx0, dy0) || 1;
    let bends;
    if (ar.bend != null) bends = [Number(ar.bend)];
    else {
      // 默认向远离画面中心的一侧鼓出；穿过 “+”、物种名、标签或键时再试另一侧 / 更大或更小的弧（弧高不超过弦长的 0.6）
      const M = mid(p0, tips[0]), sg = (M.x - centroid.x) * (dy0 / d0) + (M.y - centroid.y) * (-dx0 / d0) >= 0 ? 1 : -1;
      const b0 = sg * Math.min(26, Math.max(10, d0 * 0.35));
      bends = [1, 1.6, 0.5, 2.3, 3.2, 4.2, 5.5].flatMap(f => [f * b0, -f * b0]).filter(b => Math.abs(b) <= Math.max(1.2 * d0, 12));
    }
    for (const [ti, tip] of tips.entries()) for (const [bi, bend] of bends.entries()) {
      // All collision penalties are nonnegative. Keep the exact enumeration
      // order (including rejected curves) for deterministic tie-breaking.
      const tie = (order++) * 1e-4;
      if (best && st.pen + ti * 3 + bi * 2 + tie >= best.cost) continue;
      const cv = curve(p0, tip, bend);
      const head = st.pen + headCost(cv, obst, ends, skipBond);
      if (best && head + ti * 3 + bi * 2 + tie >= best.cost) continue;
      const cost = head + bodyCost(cv, obst, ends, own) + ti * 3 + bi * 2 + tie;
      if (!best || cost < best.cost) best = { cost, cv };
    }
  }
  return best.cv;
}

function endpoint(ref, resolve, role) {
  if (Array.isArray(ref)) {
    if (ref.length !== 2) throw new ChemError('键引用需要两个原子');
    const a = resolve(ref[0]), b = resolve(ref[1]);
    // 从键出发 / 指向键：都用键的中点
    return { p: mid(P(a.A.x, a.A.y), P(b.A.x, b.A.y)), bond: [a, b] };
  }
  const r = resolve(ref);
  if (role === 'from') return { p: lonePairPoint(r.A), atom: r.A, ref: r };
  return { p: P(r.A.x, r.A.y), atom: r.A, ref: r };
}

// Internal markers never enter the chemical graph, exported mapping or
// electron ledger. Each cropped bond keeps its original order and a terminal
// ellipsis, so clipping a chain does not turn CH2 into a methyl or radical.
const CONTINUATION = Symbol('omitted neighbor');
function focusRegion(mol, center, focus) {
  const sites = focus && !center.maps.includes(focus) ? [focus] :
    center.maps.length <= 8 ? center.maps : [focus || center.maps[0]];
  const keep = new Set(), adjacent = neighborTable(mol);
  mol.atoms.forEach((a, i) => { if (a.map != null && sites.includes(a.map)) keep.add(i); });
  if (!keep.size) keep.add(0);
  let layer = [...keep];
  const radius = keep.size > 1 ? 3 : 4;
  for (let r = 0; r < radius && layer.length; r++) {
    const next = [];
    for (const x of layer) for (const { j } of adjacent[x]) if (!keep.has(j) && keep.size < 64) {
      keep.add(j); next.push(j);
    }
    layer = next;
  }
  const ids = [...keep].sort((a, b) => a - b);
  const local = subMol(mol, ids);
  ids.forEach((x, i) => {
    for (const { j, bond } of adjacent[x]) if (!keep.has(j)) {
      const end = local.atoms.length;
      if (end >= 192) throw new ChemError('局部结构连接过多。');
      local.atoms.push({ idx: end, el: mol.atoms[j].el, h: 0, charge: 0, [CONTINUATION]: true });
      local.bonds.push({ ...bond, a: i, b: end });
    }
  });
  local.coords = false;
  for (const a of local.atoms) { delete a.x; delete a.y; }
  return local;
}

// Split connected components, not the SMILES string: ring closures may cross dots.
// Small mapped species need the carbon label so a terminal carbon is not just a halo.
export function renderReactionSide(input, center, opts = {}) {
  const full = toMol(input), mapped = center.status === 'complete' || center.status === 'partial';
  const local = opts.localView && full.atoms.length > 256;
  if (local && !mapped) return '';
  const mol = local ? focusRegion(full, center, opts.focusMap) : full;
  const items = components(mol).map((indices, i) => ({
    id: String(i), mol: subMol(mol, indices),
    showCarbons: opts.showCarbons ?? (mapped && indices.length <= 3),
  }));
  const highlight = Object.fromEntries(center.maps.map(id => [id, 'teal']));
  const svg = scene(items, [], { bondLength: local ? 49 : 38, showMaps: mapped,
    scale: local ? 1.22 : mapped ? 1.7 : 1.2, highlight, ...opts, cropped: local }).svg;
  return local ? svg.replace('<svg ', '<svg data-local-view="' + full.atoms.length + '" ') : svg;
}

// 单个分子 → SVG
export function renderMolecule(input, opts = {}) {
  // rotate / flipX / flipY 是逐物种的参数：单个分子时把它们交给这唯一的物种（以前被物种的 undefined 覆盖、静默失效）
  return scene([{ id: 'm', mol: input, highlight: opts.highlight, rotate: opts.rotate, flipX: opts.flipX, flipY: opts.flipY }], [], opts).svg;
}

// 独立 SVG 文件：补上浅色 / 深色两套完整配色（含追踪圈的填充与描边）和一块铺满视框的底色，
// 在浅色、深色看图器里都看得清；不认 CSS 变量的看图器用兜底的浅色。
const THEME_LIGHT = '--paper:#ffffff;--ink:#1c1e22;--ink-soft:#5c6068;--arrow:#e24b4a;--p-fill:#eeedfe;--p-line:#534ab7;--t-fill:#e1f5ee;--t-line:#0f6e56;--a-fill:#fdf1d8;--a-line:#a5640b;--b-fill:#e3eefc;--b-line:#2a66ad';
const THEME_DARK = '--paper:#181b20;--ink:#e9e7e2;--ink-soft:#9ca1a9;--arrow:#ff6b66;--p-fill:#3c3489;--p-line:#afa9ec;--t-fill:#085041;--t-line:#5dcaa5;--a-fill:#4a3510;--a-line:#f0b45a;--b-fill:#173459;--b-line:#6ea8ff';
export function standaloneSVG(svg) {
  const style = `<style>svg{${THEME_LIGHT};color-scheme:light}@media (prefers-color-scheme:dark){svg{${THEME_DARK};color-scheme:dark}}</style>`;
  const vb = (String(svg).match(/viewBox="([^"]+)"/) || [])[1];
  const [x, y, w, h] = vb ? vb.trim().split(/[\s,]+/).map(Number) : [];
  const bg = [x, y, w, h].every(Number.isFinite) ? `<rect class="bg" x="${x}" y="${y}" width="${w}" height="${h}" style="fill:var(--paper,#ffffff)"/>` : '';
  // <title> 留在第一个子元素的位置（无障碍）；样式与底色紧随其后，画在所有图元下面
  const out = /(<svg[^>]*>)(<title>[\s\S]*?<\/title>)?/.test(svg) ? svg.replace(/(<svg[^>]*>)(<title>[\s\S]*?<\/title>)?/, (m0, open, t = '') => `${open}${t}${style}${bg}`) : svg;
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + out;
}
