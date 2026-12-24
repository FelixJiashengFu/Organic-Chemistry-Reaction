// MDL molfile（V2000 / V3000）、SDF、RXN → 分子对象（normalizeMol 的输入）。零依赖，只处理文本，不碰文件系统。
//
// 读入的内容：元素、键级、电荷、自由基、同位素、原子映射号、二维坐标（缩放到键长 1，y 向下）。
// 不读入的内容会写进 notes：楔形键（引擎不保存立体构型）、没展开的缩写标签、聚合物括号、查询约束。
// 读不准的一律抛 ChemError 并指出行号，不猜：R 基、原子列表、查询原子、芳香键型 4、配位键、越界的原子序号、截断的文件。
//
// 隐含氢：文件里标了价态（vvv / VAL）就按价态；否则按 MDL 的惯例，用“电荷修正后的等电子元素”的常见化合价补足。
// 主族金属也照此补（DIBAL 的 Al、Bu3SnH 的 Sn 就靠这一条），并在 notes 里说明；过渡金属不补。
import { ELEMENTS, valenceElectrons } from './elements.js';
import { ChemError, normalizeMol, parseSmiles } from './smiles.js';
import { writeSmiles } from './cdxml.js';

const MAX_MOL_ATOMS = 2000;
const CHARGE_CODE = { 0: 0, 1: 3, 2: 2, 3: 1, 4: 0, 5: -1, 6: -2, 7: -3 }; // 原子块的电荷代码；4 = 二重态自由基
const QUERY_ATOM = /^(R\d*|R#|A|AH|Q|QH|X|XH|M|MH|L|LP|\*|Pol|Mod|ACT)$/;
const METALS = new Set(['Li', 'Na', 'K', 'Rb', 'Cs', 'Be', 'Mg', 'Ca', 'Sr', 'Ba', 'Al', 'Ga', 'In', 'Tl', 'Sn', 'Pb', 'Bi']);
const BOND_NAME = { 4: '芳香键（4）', 5: '单 / 双查询键（5）', 6: '单 / 芳香查询键（6）', 7: '双 / 芳香查询键（7）', 8: '任意键（8）', 9: '配位键（9）', 10: '氢键（10）' };

const linesOf = text => String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
const fail = (no, msg) => { throw new ChemError(`第 ${no} 行：${msg}`); };
function toInt(s, no, what) {
  const t = String(s ?? '').trim();
  if (t === '') return 0;
  if (!/^[+-]?\d+$/.test(t)) fail(no, `${what} “${t}” 不是整数（V2000 是定宽格式，检查列是否对齐）`);
  return +t;
}
function toNum(s, no, what) {
  const t = String(s ?? '').trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) fail(no, `${what} “${t}” 不是数字（V2000 是定宽格式，检查列是否对齐）`);
  return +t;
}

// ───────── 隐含氢 ─────────
// val：文件里标的价态（null = 没标）；electrons：占用的单电子数（二重态 1，单线态 / 三线态 2）；sum：显式键的键级和
function implicitH(el, charge, electrons, sum, val) {
  if (val != null) return Math.max(0, val - sum);
  const { group, period } = ELEMENTS[el], ve = valenceElectrons(el);
  if (ve == null || group === 18) return 0;
  if (charge >= (/^(Ga|In|Tl|Pb)$/.test(el) ? 1 : 2) && /^(Ga|In|Tl|Ge|Sn|Pb|Bi)$/.test(el)) return 0; // Sn²⁺、Pb²⁺、Tl⁺ 是裸离子
  if (el === 'H') return charge || electrons || sum ? 0 : 1;
  const v = ve - charge;
  if (v < 1 || v > 7) return 0;
  const options = [v > 4 ? 8 - v : v === 4 && period > 4 ? 2 : v]; // Sn、Pb、Sb⁺ 这类 2 价、4 价都常见
  if (options[0] < v && period > 2) for (let x = options[0] + 2; x <= v; x += 2) options.push(x);
  const need = sum + electrons, pick = options.find(x => x >= need);
  return pick == null ? 0 : pick - need;
}

// ───────── V2000 ─────────
// 返回未加工的 { atoms: [{ sym, x, y, z, map, charge, rad, mass, massDiff, val, no }], bonds: [{ a, b, type, stereo, no }], notes, end }
function readV2000(L, head, base) {
  const c = L[head], no0 = base + head + 1;
  const na = toInt(c.slice(0, 3), no0, '原子数'), nb = toInt(c.slice(3, 6), no0, '键数');
  if (na < 0 || nb < 0) fail(no0, '原子数与键数不能为负');
  const atoms = [], bonds = [], notes = [];
  let i = head + 1;
  const block = (n, what) => { if (i >= L.length || /^M {2}END/.test(L[i]) || L[i].startsWith('$$$$')) fail(base + i + 1, `计数行说有 ${n} 个${what}，文件在这里就结束了（文件被截断，或计数不对）`); };
  for (let k = 0; k < na; k++, i++) {
    block(na, '原子');
    const s = L[i], no = base + i + 1, f = (a, b) => s.slice(a, b);
    const code = toInt(f(36, 39), no, '电荷代码');
    if (!(code in CHARGE_CODE)) fail(no, `电荷代码 ${code} 不在 0–7`);
    const v = toInt(f(48, 51), no, '价态');
    if (toInt(f(42, 45), no, '氢数限制')) notes.push(`原子 ${k + 1} 带查询用的氢数限制，未读入`);
    atoms.push({
      no, sym: f(31, 34).trim(), x: toNum(f(0, 10), no, 'x 坐标'), y: toNum(f(10, 20), no, 'y 坐标'), z: toNum(f(20, 30), no, 'z 坐标'),
      massDiff: toInt(f(34, 36), no, '质量差'), mass: 0, charge: CHARGE_CODE[code], rad: code === 4 ? 2 : 0,
      val: v === 0 ? null : v === 15 ? 0 : v, map: toInt(f(60, 63), no, '映射号'),
    });
  }
  for (let k = 0; k < nb; k++, i++) {
    block(nb, '键');
    const s = L[i], no = base + i + 1;
    bonds.push({ no, a: toInt(s.slice(0, 3), no, '原子序号') - 1, b: toInt(s.slice(3, 6), no, '原子序号') - 1, type: toInt(s.slice(6, 9), no, '键型'), stereo: toInt(s.slice(9, 12), no, '立体标记') });
  }
  // 属性块。M  CHG / RAD 一出现，原子块里的电荷与自由基全部作废；M  ISO 同理作废质量差
  let cleared = false, isoCleared = false, ended = false;
  for (; i < L.length; i++) {
    const s = L[i], no = base + i + 1;
    if (/^M {2}END/.test(s)) { ended = true; i++; break; }
    if (s.startsWith('$$$$') || /^> /.test(s)) break;
    if (/^A {2}/.test(s)) { const k = toInt(s.slice(3, 6), no, '原子序号'); aliasNote(atoms[k - 1], k, L[++i] || '', notes); continue; }
    if (/^G {2}/.test(s)) { i++; continue; }
    if (/^S {2}SKP/.test(s)) { i += Math.max(0, toInt(s.slice(6, 9), no, '跳过的行数')); continue; }
    const m = /^M {2}([A-Z0-9]{3})/.exec(s);
    if (!m) { if (/^\s*M\s+(CHG|RAD|ISO)\b/.test(s)) fail(no, `“${s.trim().slice(0, 20)}…” 的列没有对齐（应以 “M  CHG” 开头），电荷 / 自由基 / 同位素会丢失`); continue; }
    const tag = m[1];
    if (tag === 'RGP' || tag === 'ALS' || tag === 'LOG' || tag === 'LIN' || tag === 'APO') fail(no, `${{ RGP: 'R 基', ALS: '原子列表', LOG: 'R 基逻辑', LIN: '重复连接原子', APO: '连接点' }[tag]}（M  ${tag}）不支持；请展开成具体的结构再导出`);
    if (tag === 'SUB' || tag === 'UNS' || tag === 'RBC') { notes.push(`查询约束 M  ${tag} 未读入`); continue; }
    if (tag === 'STY' && /\b(SRU|MON|MER|COP|CRO|MOD|GRA|MIX|FOR|ANY)\b/.test(s)) { notes.push('有聚合物 / 混合物括号：只读取画出的原子，重复单元没有展开'); continue; }
    if (tag !== 'CHG' && tag !== 'RAD' && tag !== 'ISO') continue;
    if (tag === 'ISO') { if (!isoCleared) { isoCleared = true; atoms.forEach(a => { a.massDiff = 0; }); } }
    else if (!cleared) { cleared = true; atoms.forEach(a => { a.charge = 0; a.rad = 0; }); }
    const n = toInt(s.slice(6, 9), no, '条目数');
    if (n < 1 || n > 8 || s.trimEnd().length < 9 + 8 * n - 3) fail(no, `M  ${tag} 声明了 ${n} 项，与这一行的内容对不上`);
    for (let k = 0; k < n; k++) {
      const idx = toInt(s.slice(9 + 8 * k, 13 + 8 * k), no, '原子序号'), v = toInt(s.slice(13 + 8 * k, 17 + 8 * k), no, '数值'), a = atoms[idx - 1];
      if (!a) fail(no, `M  ${tag} 引用了不存在的原子 ${idx}（共 ${na} 个）`);
      if (tag === 'CHG') a.charge = v; else if (tag === 'ISO') a.mass = v; else a.rad = v;
    }
  }
  if (!ended && /V2000/.test(c)) fail(base + Math.min(i, L.length), '缺少 M  END（文件被截断？电荷与自由基可能写在丢失的部分里）');
  return { atoms, bonds, notes };
}

// 显示文字就是“元素 + 氢数 + 电荷”时没有额外信息；否则多半是没展开的缩写（OMe、Ph…），必须告诉用户
function aliasNote(atom, k, text, notes) {
  const t = text.trim();
  if (!atom || !t || new RegExp(`^${atom.sym.replace(/[^A-Za-z]/g, '')}(H\\d*)?\\d*[+-]?\\d*$`).test(t)) return;
  notes.push(`原子 ${k} 的显示文字 “${t}” 没有展开，按元素 ${atom.sym} 读取，请核对分子式`);
}

// ───────── V3000 ─────────
function readV3000(L, head, base) {
  // 续行：以 “-” 结尾的行与下一行相接
  const rows = [];
  let ended = false;
  for (let i = head + 1; i < L.length; i++) {
    if (/^M {2}END/.test(L[i])) { ended = true; break; }
    if (!L[i].startsWith('M  V30 ')) continue;
    const no = base + i + 1;
    let s = L[i].slice(7).trimEnd();
    while (s.endsWith('-') && (L[i + 1] || '').startsWith('M  V30 ')) s = s.slice(0, -1) + L[++i].slice(7).trimEnd();
    rows.push({ no, t: s.match(/(?:"(?:[^"]|"")*"|\([^)]*\)|\[[^\]]*\]|[^\s"([])+/g) || [] });
  }
  if (!ended) fail(base + L.length, '缺少 M  END（文件被截断？）');
  return ctabV3000(rows);
}
function ctabV3000(rows) {
  const atoms = [], bonds = [], notes = [], at = new Map();
  let section = null, counts = null;
  const props = (t, from) => Object.fromEntries(t.slice(from).map(x => { const k = x.indexOf('='); return k < 0 ? [x.toUpperCase(), ''] : [x.slice(0, k).toUpperCase(), x.slice(k + 1)]; }));
  for (const { no, t } of rows) {
    if (t[0] === 'BEGIN') { section = t[1]; if (/^RGROUP/.test(section)) fail(no, 'R 基不支持；请展开成具体的结构再导出'); continue; }
    if (t[0] === 'END') { section = null; continue; }
    if (t[0] === 'COUNTS') { counts = { no, na: toInt(t[1], no, '原子数'), nb: toInt(t[2], no, '键数') }; continue; }
    if (section === 'ATOM') {
      if (t.length < 6) fail(no, 'V3000 原子行至少要有：序号 元素 x y z 映射号');
      const p = props(t, 6), val = p.VAL == null ? null : toInt(p.VAL, no, '价态');
      if (p.RGROUPS || p.ATTCHPT) fail(no, `${p.RGROUPS ? 'R 基' : '连接点'}不支持；请展开成具体的结构再导出`);
      if (p.HCOUNT || p.SUBST || p.UNSAT || p.RBCNT) notes.push(`原子 ${t[0]} 的查询约束未读入`);
      if (at.has(t[0])) fail(no, `原子序号 ${t[0]} 重复`);
      at.set(t[0], atoms.length);
      atoms.push({ no, sym: t[1].replace(/^"|"$/g, ''), x: toNum(t[2], no, 'x 坐标'), y: toNum(t[3], no, 'y 坐标'), z: toNum(t[4], no, 'z 坐标'), map: toInt(t[5], no, '映射号'), charge: toInt(p.CHG, no, '电荷'), rad: toInt(p.RAD, no, '自由基'), mass: toInt(p.MASS, no, '质量数'), massDiff: 0, val: !val ? null : val === -1 ? 0 : val });
    } else if (section === 'BOND') {
      if (t.length < 4) fail(no, 'V3000 键行至少要有：序号 键型 原子1 原子2');
      const p = props(t, 4), ref = r => (at.has(r) ? at.get(r) : fail(no, `键引用了不存在的原子 ${r}`));
      if (p.ENDPTS) fail(no, '多中心键（ENDPTS）不支持');
      bonds.push({ no, type: toInt(t[1], no, '键型'), a: ref(t[2]), b: ref(t[3]), stereo: toInt(p.CFG, no, '立体标记') });
    } else if (section === 'SGROUP' && /^(SRU|MON|MER|COP|CRO|MOD|GRA|MIX|FOR|ANY)$/.test(t[1])) notes.push('有聚合物 / 混合物括号：只读取画出的原子，重复单元没有展开');
  }
  if (!counts) throw new ChemError('V3000 文件缺少 COUNTS 行');
  if (counts.na !== atoms.length || counts.nb !== bonds.length) fail(counts.no, `COUNTS 行说有 ${counts.na} 个原子、${counts.nb} 根键，实际读到 ${atoms.length} 个、${bonds.length} 根`);
  return { atoms, bonds, notes };
}

// ───────── 未加工的原子 / 键 → 分子对象 ─────────
function build(raw, keepHydrogens) {
  const notes = [...raw.notes], n = raw.atoms.length;
  if (!n) throw new ChemError('文件里没有原子');
  if (n > MAX_MOL_ATOMS) throw new ChemError(`有 ${n} 个原子，超过上限 ${MAX_MOL_ATOMS}`);
  const atoms = raw.atoms.map((a, i) => {
    let el = a.sym, isotope = a.mass || 0;
    if (el === 'D' || el === 'T') { isotope = isotope || (el === 'D' ? 2 : 3); el = 'H'; }
    if (!ELEMENTS[el] && /^[A-Z][A-Z]$/.test(el) && ELEMENTS[el[0] + el[1].toLowerCase()]) el = el[0] + el[1].toLowerCase(); // 老文件写 CL、BR
    if (!ELEMENTS[el]) fail(a.no, QUERY_ATOM.test(el) || /^(NOT)?\[/.test(el) ? `原子 ${i + 1} 是 “${el}”（R 基 / 查询原子 / 原子列表），不支持；请换成具体的原子或基团` : `原子 ${i + 1} 的符号 “${el}” 不在元素表里${el ? '' : '（这一行的列没有对齐）'}`);
    if (a.massDiff) {
      isotope = Math.round(ELEMENTS[el].mono) + a.massDiff;
      if (Math.round(ELEMENTS[el].mass) !== Math.round(ELEMENTS[el].mono)) notes.push(`原子 ${i + 1}（${el}）的同位素用质量差表示，按最丰同位素 ${Math.round(ELEMENTS[el].mono)} 计为 ${isotope}；不同软件的基准不同，请核对`);
    }
    if (![0, 1, 2, 3].includes(a.rad)) fail(a.no, `自由基代码 ${a.rad} 应为 0–3（1 单线态，2 二重态，3 三线态）`);
    if (a.map < 0) fail(a.no, `映射号 ${a.map} 不能为负`);
    return { el, x: a.x, y: a.y, z: a.z, charge: a.charge, ...(isotope ? { isotope } : {}), ...(a.map ? { map: a.map } : {}), ...(a.rad ? { radical: a.rad - 1 } : {}) };
  });
  const seen = new Set(), sum = atoms.map(() => 0), deg = atoms.map(() => 0), other = atoms.map(() => -1);
  let wedges = 0;
  for (const b of raw.bonds) {
    if (!atoms[b.a] || !atoms[b.b]) fail(b.no, `键引用了不存在的原子 ${!atoms[b.a] ? b.a + 1 : b.b + 1}（共 ${n} 个）`);
    if (b.a === b.b) fail(b.no, `原子 ${b.a + 1} 不能和自己成键`);
    const k = b.a < b.b ? `${b.a}-${b.b}` : `${b.b}-${b.a}`;
    if (seen.has(k)) fail(b.no, `原子 ${b.a + 1} 与 ${b.b + 1} 之间重复成键`);
    seen.add(k);
    if (![1, 2, 3].includes(b.type)) fail(b.no, `${BOND_NAME[b.type] || `键型 ${b.type} `}不支持${b.type === 4 ? '：请以凯库勒式（单双键交替）导出' : ''}`);
    if (b.stereo && b.type === 1) wedges++;
    sum[b.a] += b.type; sum[b.b] += b.type; deg[b.a]++; deg[b.b]++; other[b.a] = b.b; other[b.b] = b.a;
  }
  atoms.forEach((a, i) => { a.h = implicitH(a.el, a.charge, [0, 2, 1, 2][raw.atoms[i].rad], sum[i], raw.atoms[i].val); });
  const hydrides = atoms.map((a, i) => (a.h && METALS.has(a.el) && raw.atoms[i].val == null ? `原子 ${i + 1}（${a.el}）${a.h} 个` : '')).filter(Boolean);
  if (hydrides.length) notes.push(`按 MDL 的价态惯例给金属补了氢：${hydrides.join('、')}；若本意是金属单质，请在文件里标明价态（V2000 写 15，V3000 写 VAL=-1）`);
  if (wedges) notes.push(`有 ${wedges} 根楔形 / 虚线 / 波浪键：引擎不保存立体构型，已按普通单键读入`);

  // 普通的显式氢（不带映射号、电荷、同位素，单键连在非金属原子上）并进所连原子的氢数；PubChem 的文件把氢全写了出来
  const fold = atoms.map((a, i) => {
    if (keepHydrogens || a.el !== 'H' || a.map || a.charge || a.isotope || a.radical || a.h || deg[i] !== 1 || sum[i] !== 1) return false;
    const x = atoms[other[i]].el;
    return x !== 'H' && valenceElectrons(x) != null && ELEMENTS[x].group >= 13;
  });
  const index = [], kept = [];
  atoms.forEach((a, i) => { if (fold[i]) atoms[other[i]].h++; else { index[i] = kept.length; kept.push(a); } });
  const bonds = raw.bonds.filter(b => !fold[b.a] && !fold[b.b]).map(b => ({ a: index[b.a], b: index[b.b], order: b.type }));

  // 坐标：二维的缩放到键长 1、y 翻成向下；没有坐标（全在一点）或是三维构象时丢掉，由引擎自己排版
  const spread = f => Math.max(...kept.map(f)) - Math.min(...kept.map(f));
  if (kept.length > 1 && (spread(a => a.z) > 0.1 || (spread(a => a.x) < 1e-3 && spread(a => a.y) < 1e-3))) {
    if (spread(a => a.z) > 0.1) notes.push('文件里是三维坐标：没有采用，画图时由引擎排成平面');
    kept.forEach(a => { delete a.x; delete a.y; });
  } else {
    const d = bonds.map(b => Math.hypot(kept[b.a].x - kept[b.b].x, kept[b.a].y - kept[b.b].y)).filter(x => x > 1e-3).sort((p, q) => p - q), unit = d.length ? d[d.length >> 1] : 1;
    const r = v => Math.round((v / unit) * 1e5) / 1e5 + 0;
    kept.forEach(a => { a.x = r(a.x); a.y = r(-a.y); });
  }
  kept.forEach(a => { delete a.z; });
  const mol = { atoms: kept, bonds };
  normalizeMol(mol); // 最后一道校验（同位素是否存在等）
  return { mol, notes: [...new Set(notes)] };
}

// L：一条记录的各行；base：它在整个文件里的行偏移（报错用）
function readRecord(L, base, { keepHydrogens = false } = {}) {
  let head = L.slice(0, 6).findIndex(s => /V[23]000\s*$/.test(s)); // 正常在第 4 行；粘贴时丢了开头的空行也认
  if (head < 0 && /^[ \d]{2}\d[ \d]{2}\d/.test(L[3] || '')) head = 3; // 没写版本号的老文件，格式与 V2000 相同
  if (head < 0) throw new ChemError(`不是 molfile：第 ${base + 4} 行应为以 V2000 或 V3000 结尾的计数行，实际是 “${(L[3] || '').trim().slice(0, 40)}”`);
  const raw = /V3000\s*$/.test(L[head]) ? readV3000(L, head, base) : readV2000(L, head, base);
  return { name: head >= 3 ? (L[head - 3] || '').trim() : '', ...build(raw, keepHydrogens) };
}

/**
 * parseMolfile(text, { keepHydrogens: false }) → { name, mol, notes }
 * mol = { atoms: [{ el, charge, h, x?, y?, map?, radical?, isotope? }], bonds: [{ a, b, order }] }，可直接交给 analyze、renderMolecule 或规格的 species[].mol。
 * notes：文件里有、但没有读入的内容（楔形键、未展开的缩写、聚合物括号…），应当转告用户。
 */
export function parseMolfile(text, options = {}) { return readRecord(linesOf(text), 0, options); }

/**
 * parseSDF(text, { keepHydrogens: false, tolerant: false }) → [{ name, mol, data, notes, error? }]
 * data：数据字段 { 名称: 值 }。默认遇到坏记录就抛错并说明是第几条；tolerant: true 时坏记录变成 { name, mol: null, data, notes: [], error }，其余照读。
 */
export function parseSDF(text, options = {}) {
  const L = linesOf(text), out = [];
  for (let start = 0; start < L.length;) {
    let end = start;
    while (end < L.length && !L[end].startsWith('$$$$')) end++;
    const rec = L.slice(start, end), base = start;
    start = end + 1;
    if (!rec.some(s => s.trim())) continue;
    const data = sdfData(rec);
    try { const r = readRecord(rec, base, options); out.push({ name: r.name, mol: r.mol, data, notes: r.notes }); }
    catch (e) {
      if (!(e instanceof ChemError)) throw e;
      if (!options.tolerant) throw new ChemError(`SDF 第 ${out.length + 1} 条记录${rec[0].trim() ? `（${rec[0].trim()}）` : ''}：${e.message}`);
      out.push({ name: rec[0].trim(), mol: null, data, notes: [], error: e.message });
    }
  }
  if (!out.length) throw new ChemError('SDF 里没有记录');
  return out;
}
function sdfData(rec) {
  const data = [], from = rec.findIndex(s => /^M {2}END/.test(s));
  const header = s => { const m = /^>.*?<([^>]*)>/.exec(s) || /^>.*?\b(DT\d+)\b/.exec(s); return m && m[1]; };
  for (let i = Math.max(0, from); i < rec.length; i++) {
    const name = header(rec[i]);
    if (!name) continue;
    const value = [];
    while (i + 1 < rec.length && rec[i + 1] !== '' && !header(rec[i + 1])) value.push(rec[++i]);
    data.push([name, value.join('\n').trimEnd()]);
  }
  return Object.fromEntries(data);
}

/**
 * parseRXN(text, { keepHydrogens: false }) → { name, reactants: [smiles], products: [smiles], agents: [smiles], reaction, molecules: [{ role, name, smiles, mol, notes }], notes }
 * reaction 是带映射号的反应 SMILES，可直接交给 checkReaction、balanceReaction、draftMechanism。V2000 与 V3000 都读。
 */
export function parseRXN(text, options = {}) {
  const L = linesOf(text), at0 = L.findIndex(s => s.trim());
  if (at0 < 0 || !L[at0].startsWith('$RXN')) throw new ChemError('不是 RXN 文件：第一行应为 $RXN');
  const roles = ['reactant', 'product', 'agent'], label = { reactant: '反应物', product: '产物', agent: '试剂' }, molecules = [], v3 = /V3000/.test(L[at0]);
  const add = (role, read) => {
    const k = molecules.filter(m => m.role === role).length + 1;
    try { const r = read(); molecules.push({ role, name: r.name, smiles: tidySmiles(normalizeMol(r.mol)), mol: r.mol, notes: r.notes }); }
    catch (e) { throw e instanceof ChemError ? new ChemError(`${label[role]} ${k}：${e.message}`) : e; }
  };
  let counts;
  if (v3) {
    const rows = [];
    for (let i = at0 + 1; i < L.length; i++) {
      if (!L[i].startsWith('M  V30 ')) continue;
      const no = i + 1;
      let s = L[i].slice(7).trimEnd();
      while (s.endsWith('-') && (L[i + 1] || '').startsWith('M  V30 ')) s = s.slice(0, -1) + L[++i].slice(7).trimEnd();
      rows.push({ no, t: s.match(/(?:"(?:[^"]|"")*"|\([^)]*\)|\[[^\]]*\]|[^\s"([])+/g) || [] });
    }
    const c = rows.find(r => r.t[0] === 'COUNTS');
    if (!c) throw new ChemError('V3000 RXN 缺少 COUNTS 行');
    counts = [1, 2, 3].map(k => toInt(c.t[k], c.no, '分子数'));
    let role = null, from = -1;
    rows.forEach((r, i) => {
      const [x, y] = r.t;
      if (x === 'BEGIN' && roles.includes(String(y).toLowerCase())) role = y.toLowerCase();
      else if (x === 'END' && roles.includes(String(y).toLowerCase())) role = null;
      else if (role && x === 'BEGIN' && y === 'CTAB') from = i;
      else if (role && x === 'END' && y === 'CTAB' && from >= 0) { const part = rows.slice(from, i); add(role, () => ({ name: '', ...build(ctabV3000(part), options.keepHydrogens) })); from = -1; }
    });
  } else {
    const c = L[at0 + 4] || '', no = at0 + 5;
    counts = [c.slice(0, 3), c.slice(3, 6), c.slice(6, 9)].map(x => toInt(x, no, '分子数'));
    const starts = L.map((s, i) => (/^\$MOL\s*$/.test(s) ? i : -1)).filter(i => i >= 0);
    if (starts.length !== counts[0] + counts[1] + counts[2]) fail(no, `计数行说有 ${counts[0]} 个反应物、${counts[1]} 个产物${counts[2] ? `、${counts[2]} 个试剂` : ''}，实际有 ${starts.length} 个 $MOL`);
    starts.forEach((s, k) => add(k < counts[0] ? 'reactant' : k < counts[0] + counts[1] ? 'product' : 'agent', () => readRecord(L.slice(s + 1, starts[k + 1] ?? L.length), s + 1, options)));
  }
  if (!molecules.length) throw new ChemError('RXN 文件里没有分子（文件被截断？）');
  const of = role => molecules.filter(m => m.role === role).map(m => m.smiles), [reactants, products, agents] = roles.map(of);
  if (reactants.length !== counts[0] || products.length !== counts[1]) throw new ChemError(`计数行说有 ${counts[0]} 个反应物、${counts[1]} 个产物，实际读到 ${reactants.length} 个、${products.length} 个`);
  return {
    name: (L[at0 + 1] || '').trim(), reactants, products, agents, reaction: `${reactants.join('.')}>${agents.join('.')}>${products.join('.')}`, molecules,
    notes: molecules.flatMap(m => m.notes.map(x => `${label[m.role]}${m.name ? ` ${m.name}` : ''}：${x}`)),
  };
}

/**
 * 统一入口：.mol / .sdf / .rxn 文本 → 结构。format 省略时按内容判断。
 * readStructure(text, { format: 'mol' | 'sdf' | 'rxn', keepHydrogens: false, tolerant: false })
 *   → { format, records: [{ name, smiles, mol, data, notes, role?, error? }], reaction? }
 * rxn 的 records 带 role: 'reactant' | 'product' | 'agent'，reaction 是反应 SMILES。smiles 不含立体标记。
 */
export function readStructure(text, options = {}) {
  if (typeof text !== 'string' || !text.trim()) throw new ChemError('文件内容为空');
  const { format } = options;
  if (format != null && !['mol', 'sdf', 'rxn'].includes(format)) throw new ChemError(`format 只能是 "mol"、"sdf" 或 "rxn"，收到 ${JSON.stringify(format)}`);
  if (/^\uFEFF?\s*<(\?xml|!DOCTYPE|CDXML)/i.test(text) || text.startsWith('VjCD')) throw new ChemError('这是 ChemDraw 的 CDX / CDXML 文件，不是 MDL 格式；请用 ochem read（需要 ChemDraw 运行环境），或在 ChemDraw 里另存为 MOL / SDF / RXN');
  if (/^\s*\$(RDFILE|MDL)/.test(text)) throw new ChemError('不支持 RDF / RGfile；请另存为 MOL、SDF 或 RXN');
  const f = format || (/^\uFEFF?\s*\$RXN/.test(text) ? 'rxn' : /^\$\$\$\$/m.test(text) || /^>.*<[^>]+>/m.test(text) ? 'sdf' : 'mol');
  const record = r => ({ name: r.name, smiles: r.mol ? tidySmiles(normalizeMol(r.mol)) : null, mol: r.mol, data: r.data || {}, notes: r.notes, ...(r.error ? { error: r.error } : {}) });
  if (f === 'rxn') { const r = parseRXN(text, options); return { format: f, records: r.molecules.map(m => ({ role: m.role, ...record(m) })), reaction: r.reaction }; }
  return { format: f, records: f === 'sdf' ? parseSDF(text, options).map(record) : [record(parseMolfile(text, options))] };
}

/** 分子图 → 易读的 SMILES：能省的方括号都省掉（CCO，而不是 [CH3][CH2][OH]），读回来是同一个分子。输入同 writeSmiles。 */
export function tidySmiles(input) {
  const strict = writeSmiles(input), plain = /^\[(B|C|N|O|P|S|F|Cl|Br|I)(?:H\d*)?\]$/;
  const loose = strict.replace(/\[[^\]]*\]/g, t => (plain.exec(t) || [t, t])[1]);
  if (loose === strict) return strict;
  const want = parseSmiles(strict).atoms, got = parseSmiles(loose).atoms;
  let k = 0;
  return strict.replace(/\[[^\]]*\]/g, t => { const i = k++, m = plain.exec(t); return m && got[i].h === want[i].h ? m[1] : t; });
}
