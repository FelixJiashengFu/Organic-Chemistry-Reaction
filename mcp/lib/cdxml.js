// 把本库排好版的结构式与机理帧导出为 ChemDraw CDXML：可在 ChemDraw、ChemDraw JS、
// MarvinSketch 等编辑器里继续修改，也能交给 chemdraw/ 的 cdx.py 读回、渲染和套用期刊样式。
//
// 坐标直接取自 scene() 的排版结果，不重新摆放；弯箭头的二次 Bézier 换成 ChemDraw 的三次曲线，
// 显式写出的 H（质子转移里被箭头指着的 H）保留为独立原子。按标签字号等比缩放（14px → 10pt），
// 所以孤对电子、⊕/⊖ 与箭头端点相对原子标签的位置和网页上一致。
import { ELEMENTS } from './elements.js';
import { ChemError, toMol } from './smiles.js';
import { analyze, isCarbenoid } from './chem.js';
import { scene } from './svg.js';
import { verifyMechanism } from './mechanism.js';

const SCALE = 10 / 14;            // 本库标签 14px，ChemDraw 标签 10pt
const LP_SEP = 2.6, LP_R = 1.4, RAD_R = 1.9, CHG_R = 5.2; // 与 svg.js 一致（px）
const ARROW = '#e24b4a', INK = '#1c1e22';
const HALO = {
  purple: ['#eeedfe', '#534ab7'], teal: ['#e1f5ee', '#0f6e56'],
  amber: ['#fdf1d8', '#a5640b'], blue: ['#e3eefc', '#2a66ad'],
};
const CJK = /[⺀-鿿豈-﫿＀-￯　-〿]/;
const SUB = '₀₁₂₃₄₅₆₇₈₉', SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const SUP_SIGN = { '⁺': '+', '⁻': '-' };
const MARGIN = 24, FRAME_GAP = 36, TITLE_SIZE = 11;

const f2 = v => {
  if (!Number.isFinite(v)) throw new ChemError('CDXML 坐标出现了非有限数');
  return (Math.round(v * 100) / 100).toFixed(2);
};
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rad = g => g * Math.PI / 180;
const pol = (p, g, d) => ({ x: p.x + d * Math.cos(rad(g)), y: p.y + d * Math.sin(rad(g)) });
const glyphW = (s, size) => [...String(s)].reduce((w, ch) => w + size * (CJK.test(ch) ? 1 : /[A-Z]/.test(ch) ? 0.72 : /[iIl.,:;'|!·]/.test(ch) ? 0.3 : 0.56), 0);

// 文本 → ChemDraw 的 <s> 片段：Unicode 上下标数字与 ⁺⁻ 换成 face 32（下标）/ 64（上标），中文用 SimSun。
function runs(text, { size = 10, face = 0 } = {}) {
  const out = [];
  const push = (font, f, ch) => {
    const last = out[out.length - 1];
    if (last && last.font === font && last.face === f) last.text += ch; else out.push({ font, face: f, text: ch });
  };
  for (const ch of String(text)) {
    if (SUB.includes(ch)) push(3, face | 32, String(SUB.indexOf(ch)));
    else if (SUP.includes(ch)) push(3, face | 64, String(SUP.indexOf(ch)));
    else if (SUP_SIGN[ch]) push(3, face | 64, SUP_SIGN[ch]);
    else push(CJK.test(ch) ? 5 : 3, face, ch);
  }
  return out.map(r => `<s font="${r.font}" size="${size}" color="0" face="${r.face}">${esc(r.text)}</s>`).join('');
}

class Doc {
  constructor() {
    this.id = 1000; this.z = 1; this.items = []; this.back = [];
    this.colors = ['#ffffff', '#000000']; // 序号 2、3：ChemDraw 的 colortable 从 2 开始编号
    this.bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  }
  nid() { return this.id++; }
  zz() { return this.z++; }
  color(hex) {
    let k = this.colors.indexOf(hex);
    if (k < 0) { this.colors.push(hex); k = this.colors.length - 1; }
    return k + 2;
  }
  grow(x0, y0, x1 = x0, y1 = y0) {
    const b = this.bb;
    b.x0 = Math.min(b.x0, x0, x1); b.y0 = Math.min(b.y0, y0, y1);
    b.x1 = Math.max(b.x1, x0, x1); b.y1 = Math.max(b.y1, y0, y1);
  }
  text(x, y, content, { size = 10, face = 0, center = true, color } = {}) {
    const w = glyphW(String(content).replace(/[₀-₉⁰-⁹⁺⁻]/g, '1'), size);
    const x0 = center ? x - w / 2 : x;
    this.grow(x0, y - size * 0.9, x0 + w, y + size * 0.25);
    const just = center ? ' CaptionJustification="Center" Justification="Center"' : ' CaptionJustification="Left" Justification="Left"';
    const col = color ? ` color="${this.color(color)}"` : '';
    this.items.push(`<t id="${this.nid()}" p="${f2(x)} ${f2(y)}" BoundingBox="${f2(x0)} ${f2(y - size * 0.9)} ${f2(x0 + w)} ${f2(y + size * 0.25)}" Z="${this.zz()}"${col}${just} LineHeight="auto">${runs(content, { size, face })}</t>`);
  }
  oval(c, r, hex, { filled = true, back = false } = {}) {
    this.grow(c.x - r, c.y - r, c.x + r, c.y + r);
    const xml = `<graphic id="${this.nid()}" BoundingBox="${f2(c.x - r)} ${f2(c.y - r)} ${f2(c.x + r)} ${f2(c.y + r)}" Z="${back ? 0 : this.zz()}" color="${this.color(hex)}" GraphicType="Oval" OvalType="${filled ? 'Circle Filled' : 'Circle'}" Center3D="${f2(c.x)} ${f2(c.y)} 0" MajorAxisEnd3D="${f2(c.x + r)} ${f2(c.y)} 0" MinorAxisEnd3D="${f2(c.x)} ${f2(c.y + r)} 0"/>`;
    (back ? this.back : this.items).push(xml);
  }
  xml(title) {
    const b = this.bb, pad = MARGIN;
    const W = Math.ceil(b.x1 + pad), H = Math.ceil(b.y1 + pad);
    const colors = this.colors.map(h => {
      const v = [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3).replace(/\.?0+$/, '') || '0');
      return `<color r="${v[0]}" g="${v[1]}" b="${v[2]}"/>`;
    }).join('');
    // 背景（追踪圈）按 Z 放在最底层
    const back = this.back.map((x, k) => x.replace(' Z="0"', ` Z="${k + 1}"`));
    const front = this.items.map(x => x.replace(/ Z="(\d+)"/, (_, n) => ` Z="${+n + back.length}"`));
    return [
      '<?xml version="1.0" encoding="UTF-8" ?>',
      '<!DOCTYPE CDXML SYSTEM "http://www.cambridgesoft.com/xml/cdxml.dtd" >',
      `<CDXML CreationProgram="Organic Chemistry Graph" Name="${esc(title || 'Organic Chemistry Graph')}" BoundingBox="${f2(b.x0)} ${f2(b.y0)} ${f2(b.x1)} ${f2(b.y1)}"` +
        ' WindowPosition="-2147483648 -2147483648" WindowSize="-2147483648 -2147483648" FractionalWidths="yes" InterpretChemically="yes"' +
        ' ShowAtomQuery="yes" ShowAtomStereo="no" ShowAtomEnhancedStereo="yes" ShowAtomNumber="no" ShowBondQuery="yes" ShowBondRxn="yes" ShowBondStereo="no"' +
        ' ShowTerminalCarbonLabels="no" ShowNonTerminalCarbonLabels="no" HideImplicitHydrogens="no"' +
        ` LabelFont="3" LabelSize="10" LabelFace="96" CaptionFont="3" CaptionSize="10" HashSpacing="2.70" MarginWidth="2" LineWidth="1"` +
        ` BoldWidth="4" BondLength="${f2(this.bondLength)}" BondSpacing="18" ChainAngle="120" LabelJustification="Auto" CaptionJustification="Left" color="0" bgcolor="1">`,
      `<colortable>${colors}</colortable>`,
      '<fonttable><font id="3" charset="iso-8859-1" name="Arial"/><font id="5" charset="Unicode" name="SimSun"/></fonttable>',
      `<page id="${this.nid()}" BoundingBox="0 0 ${W} ${H}" Width="${W}" Height="${H}" HeaderPosition="36" FooterPosition="36" PrintTrimMarks="yes" HeightPages="1" WidthPages="1">`,
      ...back, ...front,
      '</page>',
      '</CDXML>',
      '',
    ].join('\n');
  }
}

function sceneBox(sc) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y, r = 0) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
  for (const m of Object.values(sc.species)) for (const A of m.atoms) add(A.x, A.y, 14);
  const g = sc.geometry;
  // 弯箭头按实际轨迹取边界（控制点在曲线外侧，会撑出大片空白）
  for (const c of g.curves) for (let t = 0; t <= 1; t += 0.05) {
    const u = 1 - t;
    add(u * u * c.p0.x + 2 * u * t * c.c.x + t * t * c.p2.x, u * u * c.p0.y + 2 * u * t * c.c.y + t * t * c.p2.y, 4);
  }
  for (const l of g.labels) { add(l.x - l.width / 2, l.y - 12); add(l.x + l.width / 2, l.y + 4); }
  for (const p of g.pluses) add(p.x, p.y, 8);
  for (const h of g.halos) add(h.x, h.y, h.r);
  return { x0, y0, x1, y1 };
}

// 把一个 scene 画进 doc；(ox, oy) 是 scene 原点在页面上的位置（pt）
function drawScene(doc, sc, ox, oy, opts) {
  const T = p => ({ x: ox + p.x * SCALE, y: oy + p.y * SCALE });
  const g = sc.geometry;
  if (opts.halos !== false) for (const h of g.halos) {
    const [fill, line] = HALO[h.color] || HALO.purple;
    doc.oval(T(h), h.r * SCALE, fill, { back: true });
    doc.oval(T(h), h.r * SCALE, line, { filled: false, back: true });
  }
  const nodeOf = new Map();
  const species = Object.entries(sc.species);
  for (const [, m] of species) {
    const frag = doc.nid(), fz = doc.zz(), parts = [];
    let fx0 = Infinity, fy0 = Infinity, fx1 = -Infinity, fy1 = -Infinity;
    const symbols = [];
    for (const A of m.atoms) {
      const id = doc.nid(); nodeOf.set(A, id);
      const p = T(A);
      fx0 = Math.min(fx0, p.x); fy0 = Math.min(fy0, p.y); fx1 = Math.max(fx1, p.x); fy1 = Math.max(fy1, p.y);
      doc.grow(p.x - 6, p.y - 6, p.x + 6, p.y + 6);
      const el = ELEMENTS[A.el];
      if (!el) throw new ChemError(`CDXML 不支持元素 ${A.el}`);
      let attrs = `id="${id}" p="${f2(p.x)} ${f2(p.y)}" Z="${doc.zz()}"`;
      if (A.el !== 'C' || A.showLabel) attrs += ` Element="${el.Z}" NumHydrogens="${A.h || 0}" NeedsClean="yes"`;
      if (A.charge) attrs += ` Charge="${A.charge}"`;
      if (A.isotope) attrs += ` Isotope="${A.isotope}"`;
      const unpaired = A.radAngles?.length || 0;
      if (unpaired === 1) attrs += ' Radical="Doublet"';
      else if (unpaired === 2) attrs += ' Radical="Triplet"';
      else if (isCarbenoid(A, A.e)) attrs += ' Radical="Singlet"'; // 单线态卡宾 / 氮宾；不标出来，读回去会被补成 CH₂ / NH₂
      if (A.map != null && opts.maps) attrs += ` AtomNumber="${A.map}" ShowAtomNumber="yes"`;
      if (A.showLabel) {
        const hs = A.h ? 'H' + (A.h > 1 ? SUB[A.h] ?? '' + A.h : '') : '';
        const iso = A.isotope ? [...String(A.isotope)].map(d => SUP[+d]).join('') : '';
        const left = hs && A.hSide === -1;
        const label = left ? hs + iso + A.el : iso + A.el + hs;
        const wEl = glyphW(A.el, 10);
        const tx = left ? p.x + wEl / 2 : p.x - wEl / 2;
        parts.push(`<n ${attrs}><t id="${doc.nid()}" p="${f2(tx)} ${f2(p.y + 3.5)}" LabelJustification="${left ? 'Right' : 'Left'}">${runs(label, { face: 96 })}</t></n>`);
      } else parts.push(`<n ${attrs}/>`);
      if (opts.lonePairs !== false) (A.lpAngles || []).forEach((gAng, k) => {
        const c = pol(A, gAng, A.lpR[k]), px = -Math.sin(rad(gAng)) * LP_SEP, py = Math.cos(rad(gAng)) * LP_SEP;
        for (const s of [1, -1]) symbols.push(['dot', T({ x: c.x + s * px, y: c.y + s * py }), LP_R * SCALE]);
      });
      (A.radAngles || []).forEach((gAng, k) => symbols.push(['dot', T(pol(A, gAng, A.radR[k])), RAD_R * SCALE]));
      if (A.charge) symbols.push(['charge', T(pol(A, A.chargeAngle, A.chargeR)), A.charge, id]);
    }
    for (const b of m.bonds) {
      const order = b.aromatic && b.order !== 2 && b.order !== 1 ? '1.5' : String(b.order);
      parts.push(`<b id="${doc.nid()}" Z="${doc.zz()}" B="${nodeOf.get(m.atoms[b.a])}" E="${nodeOf.get(m.atoms[b.b])}"${order === '1' ? '' : ` Order="${order}"`}/>`);
    }
    doc.items.push(`<fragment id="${frag}" BoundingBox="${f2(fx0)} ${f2(fy0)} ${f2(fx1)} ${f2(fy1)}" Z="${fz}">\n${parts.join('\n')}\n</fragment>`);
    for (const s of symbols) {
      if (s[0] === 'dot') { doc.oval(s[1], s[2], INK); continue; }
      const [, c, q, node] = s, r = CHG_R * SCALE;
      doc.grow(c.x - r, c.y - r, c.x + r, c.y + r);
      doc.items.push(`<graphic id="${doc.nid()}" BoundingBox="${f2(c.x - r)} ${f2(c.y - r)} ${f2(c.x + r)} ${f2(c.y + r)}" Z="${doc.zz()}" GraphicType="Symbol" SymbolType="${q > 0 ? 'CirclePlus' : 'CircleMinus'}"><represent attribute="Charge" object="${node}"/></graphic>`);
      if (Math.abs(q) > 1) doc.text(c.x + r + 3, c.y + 3, String(Math.abs(q)), { size: 7 });
    }
  }
  for (const p of g.pluses) doc.text(T(p).x, T(p).y + 3.6, '+', { size: 12 });
  if (opts.labels !== false) for (const l of g.labels) doc.text(T(l).x, T(l).y, l.text, { size: 9 });
  const arrowColor = doc.color(ARROW);
  for (const c of g.curves) {
    const p0 = T(c.p0), cc = T(c.c), p2 = T(c.p2);
    // 二次 → 三次 Bézier
    const c1 = { x: p0.x + 2 / 3 * (cc.x - p0.x), y: p0.y + 2 / 3 * (cc.y - p0.y) };
    const c2 = { x: p2.x + 2 / 3 * (cc.x - p2.x), y: p2.y + 2 / 3 * (cc.y - p2.y) };
    const pts = [p0, p0, c1, c2, p2, p2];
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    doc.grow(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    doc.items.push(`<curve id="${doc.nid()}" BoundingBox="${f2(Math.min(...xs))} ${f2(Math.min(...ys))} ${f2(Math.max(...xs))} ${f2(Math.max(...ys))}" Z="${doc.zz()}" color="${arrowColor}"` +
      ` CurvePoints="${pts.map(p => `${f2(p.x)} ${f2(p.y)}`).join(' ')}" FillType="None" LineWidth="1"` +
      (c.transfer ? ' CurveType="2" LineType="Dashed"' : '') + // 单电子转移画成虚线
      ` ArrowheadHead="${c.kind === 'single' ? (c.half === 'right' ? 'HalfRight' : 'HalfLeft') : 'Full'}" ArrowheadType="Solid" HeadSize="1000" ArrowheadCenterSize="875" ArrowheadWidth="250"/>`);
  }
}

function bondLengthOf(sc) {
  const d = [];
  for (const m of Object.values(sc.species)) for (const b of m.bonds) {
    const A = m.atoms[b.a], B = m.atoms[b.b];
    if (A.el !== 'H' && B.el !== 'H') d.push(Math.hypot(A.x - B.x, A.y - B.y));
  }
  d.sort((a, b) => a - b);
  return d.length ? d[d.length >> 1] : 30;
}

// 分子对象（或 SMILES）→ SMILES。每个原子都写成带氢数的方括号原子、键按凯库勒式写，
// 所以读入方不需要做价态推断；保留映射号与同位素。不做规范化，只保证读回是同一个分子。
export function writeSmiles(input) {
  const mol = input?.atoms?.[0]?.idx === 0 ? input : toMol(input);
  const n = mol.atoms.length, adj = mol.atoms.map(() => []);
  mol.bonds.forEach((b, k) => { adj[b.a].push([b.b, k]); adj[b.b].push([b.a, k]); });
  const seen = new Array(n).fill(false), children = mol.atoms.map(() => []), rings = mol.atoms.map(() => []);
  const back = new Set();
  const visit = (i, parentBond) => {
    seen[i] = true;
    for (const [j, k] of adj[i]) {
      if (k === parentBond || back.has(k)) continue;
      if (seen[j]) { back.add(k); rings[j].push(k); rings[i].push(k); } else { children[i].push([j, k]); visit(j, k); }
    }
  };
  const atom = A => '[' + (A.isotope || '') + A.el + (A.h ? 'H' + (A.h > 1 ? A.h : '') : '')
    + (A.charge ? (A.charge > 0 ? '+' : '-') + (Math.abs(A.charge) > 1 ? Math.abs(A.charge) : '') : '')
    + (A.map != null ? ':' + A.map : '') + ']';
  const sym = k => ({ 2: '=', 3: '#' })[mol.bonds[k].order] || '';
  const open = new Map(), free = [];
  let next = 1;
  const digit = d => (d < 10 ? String(d) : '%' + d);
  const emit = i => {
    let s = atom(mol.atoms[i]);
    for (const k of rings[i]) {
      if (open.has(k)) { const d = open.get(k); open.delete(k); free.push(d); s += sym(k) + digit(d); }
      else { free.sort((a, b) => a - b); const d = free.length ? free.shift() : next++; open.set(k, d); s += digit(d); }
    }
    children[i].forEach(([j, k], c) => {
      const part = sym(k) + emit(j);
      s += c < children[i].length - 1 ? '(' + part + ')' : part;
    });
    return s;
  };
  const parts = [];
  for (let i = 0; i < n; i++) if (!seen[i]) { visit(i, -1); parts.push(emit(i)); }
  return parts.join('.');
}

// scenes: [{ scene, title? }]，自上而下依次排列。返回 CDXML 文本。
export function scenesToCDXML(scenes, opts = {}) {
  if (!Array.isArray(scenes) || !scenes.length) throw new ChemError('没有可导出的结构');
  const doc = new Doc();
  doc.bondLength = bondLengthOf(scenes[0].scene) * SCALE;
  let y = MARGIN;
  for (const { scene: sc, title } of scenes) {
    if (title) { doc.text(MARGIN, y + TITLE_SIZE, title, { size: TITLE_SIZE, face: 1, center: false }); y += TITLE_SIZE + 10; }
    const b = sceneBox(sc);
    drawScene(doc, sc, MARGIN - b.x0 * SCALE, y - b.y0 * SCALE, opts);
    y += (b.y1 - b.y0) * SCALE + FRAME_GAP;
  }
  return doc.xml(opts.title);
}

// 单个分子（SMILES 或分子对象）→ CDXML
export function moleculeToCDXML(input, opts = {}) {
  const mol = input?.atoms?.[0]?.idx === 0 ? input : toMol(input);
  const a = analyze(mol);
  if (!a.ok) throw new ChemError(a.issues.filter(x => x.level === 'error').map(x => x.msg).join('；'));
  const sc = scene([{ id: 'm', mol, label: opts.label }], [], { ...opts, includeScene: true });
  return scenesToCDXML([{ scene: sc }], { ...opts, title: opts.title || a.display });
}

// 机理规格 → CDXML。默认导出全部帧（frames 用 1 起的帧号挑选），要求机理先通过核验（force 可跳过）。
export function mechanismToCDXML(spec, opts = {}) {
  const report = opts.report?.frames?.[0]?.scene ? opts.report : verifyMechanism(spec, { includeScene: true });
  if (!report.ok && !opts.force) {
    const bad = report.checks.filter(c => c.level === 'error').slice(0, 3).map(c => c.msg || c.name).join('；');
    throw new ChemError('机理核验未通过，未导出 CDXML' + (bad ? '：' + bad : ''));
  }
  const n = report.frames.length;
  const picked = opts.frames?.length ? opts.frames : report.frames.map((_, i) => i + 1);
  for (const k of picked) if (!Number.isInteger(k) || k < 1 || k > n) throw new ChemError(`帧号 ${k} 超出范围 1–${n}`);
  const scenes = picked.map(k => {
    const f = report.frames[k - 1];
    if (!f.scene) throw new ChemError(`第 ${k} 帧没有可导出的结构` + (f.error ? '：' + f.error : ''));
    return { scene: f.scene, title: opts.titles === false ? null : `${k}. ${f.title || spec.frames[k - 1].title || ''}`.trim() };
  });
  const cdxml = scenesToCDXML(scenes, { ...opts, title: opts.title || spec.title_en || spec.title });
  return { cdxml, frames: picked, ok: report.ok };
}
