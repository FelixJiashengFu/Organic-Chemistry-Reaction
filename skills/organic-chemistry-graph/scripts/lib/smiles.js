// SMILES → 分子图。支持：有机子集原子、方括号原子（同位素 / 氢数 / 电荷 / 原子映射号）、
// 分支、环闭合（含 %nn）、点号分隔的多组分、芳香小写原子（自动凯库勒化）。
// 立体标记 @ / @@ / / / \ 只读不进分子图：写了标记的分子带 stereoIgnored: true 与 stereoMarks（原子序号、键），
// analyze 与 render（SVG 根元素的 data-stereo-ignored）据此提示“图里没有画出立体化学”；cdxml 与 verify 目前
// 还不提示，导出的 CDXML 里 C/C=C\C 与 C/C=C/C 仍然逐字节相同（OCF-B1 的短期措施；两者与真正画出手性一并等 OCF-07）。
// 也接受对象格式 { atoms: [...], bonds: [...] }（见 normalizeMol）。纯函数，不碰 DOM。
// 写法不合法时一律抛 ChemError，不猜：电荷混写（[C+-]）、连续两个键符号（C==C、C=#C）、悬空的键符号（=C、C=、C=(O)）、不存在的同位素（[1C]）。
import { ELEMENTS, isElement, isotopePossible } from './elements.js';

const ORGANIC = { B: [3], C: [4], N: [3, 5], O: [2], P: [3, 5], S: [2, 4, 6], F: [1], Cl: [1], Br: [1], I: [1] };
const AROM_SYM = { b: 'B', c: 'C', n: 'N', o: 'O', p: 'P', s: 'S', se: 'Se', as: 'As', te: 'Te' };

export class ChemError extends Error {
  constructor(msg, detail) { super(msg); this.name = 'ChemError'; this.detail = detail; }
}

// 同位素质量数的合理性：质量数不能小于质子数（[1C]），也不能大得离谱（[300C]）
function checkIsotope(el, A, where) {
  if (isotopePossible(el, A)) return A;
  const Z = ELEMENTS[el].Z;
  throw new ChemError(A < Z ? `同位素 ${A}${el} 不存在：质量数 ${A} 小于 ${el} 的质子数 ${Z}（${where}）` : `同位素 ${A}${el} 不存在：质量数 ${A} 对 ${el}（Z = ${Z}）来说大得不可能（${where}）`);
}

function atomMapNumber(raw) {
  if ((typeof raw !== 'number' && !(typeof raw === 'string' && /^\d+$/.test(raw))) ||
      !Number.isSafeInteger(+raw) || +raw < 0) {
    throw new ChemError('映射号应为可精确表示的非负整数');
  }
  return +raw;
}

function parseBracket(body, where) {
  // 电荷部分先宽松地取下来（[+-][+-数字]*），再单独校验，好给出明确的错误
  const m = body.match(/^(\d+)?(se|as|te|[A-Z][a-z]?|[a-z]|\*)(@{1,2}(?:TH[12]|AL[12]|SP[123]|TB\d+|OH\d+)?)?(H\d*)?([+-][+\-\d]*)?(?::(\d+))?$/);
  if (!m) throw new ChemError(`无法解析方括号原子 [${body}]（位置 ${where}）`);
  let [, iso, sym, chiral, hs, chs, map] = m;
  let el = sym, aromatic = false;
  if (AROM_SYM[sym]) { el = AROM_SYM[sym]; aromatic = true; }
  if (sym === '*') el = '*';
  else if (!isElement(el)) {
    // "[CH4]" 之类不会走到这里；"[Co]" 是钴。两字母不是元素时退回一个字母
    throw new ChemError(`未知元素 ${sym}（位置 ${where}）`);
  }
  let charge = 0;
  if (chs) {
    // 合法写法只有：+、++、+++…、+2；-、--、-2。正负号混写（+-、-+）或 ++2 都不对
    if (!/^(?:[+-]\d+|\++|-+)$/.test(chs)) throw new ChemError(`方括号原子 [${body}] 的电荷 “${chs}” 写法不对：正电荷写 +、++ 或 +2，负电荷写 -、-- 或 -2（位置 ${where}）`);
    const sign = chs[0] === '+' ? 1 : -1, rest = chs.slice(1);
    charge = /^\d+$/.test(rest) ? sign * +rest : sign * chs.length;
  }
  return {
    el, aromatic, bracket: true, charge,
    // 立体标记只记录、不参与成图（见 finish 里的 stereoIgnored）
    ...(chiral ? { stereoMark: chiral } : {}),
    h: hs ? (hs.length > 1 ? +hs.slice(1) : 1) : 0,
    isotope: iso ? (el === '*' ? +iso : checkIsotope(el, +iso, `方括号原子 [${body}]，位置 ${where}`)) : undefined,
    map: map ? atomMapNumber(map) : undefined,
  };
}

// opts.kekuleBudget：凯库勒化的工作量上限（默认 KEKULE_BUDGET；测试里调小它来验证超限时抛 ChemError）
export function parseSmiles(smiles, opts) {
  const s = String(smiles || '').trim();
  if (!s) throw new ChemError('SMILES 为空');
  if (/\s/.test(s)) throw new ChemError('SMILES 里不能有空格');
  const atoms = [], bonds = [], stack = [], rings = {};
  let i = 0, prev = null, pend = null, pendRaw = null; // pend：待用的键符号（/ \ 记作 -）；pendRaw：原样，用于报错
  // 键符号后面只能紧跟原子或环闭合数字
  const noPend = what => { if (pend != null) throw new ChemError(`键符号 “${pendRaw}” 后面紧跟着${what}（位置 ${i}）；键符号后面要直接写原子或环闭合数字`); };
  const bondOf = sym => (sym === '=' ? 2 : sym === '#' ? 3 : sym === '$' ? 4 : 1);
  const bondKeys = new Set();
  const addBond = (a, b, sym, raw) => {
    if (a === b) throw new ChemError('原子不能和自己成键');
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (bondKeys.has(key)) throw new ChemError(`原子 ${a} 与 ${b} 之间重复成键`);
    bondKeys.add(key);
    const aromatic = sym === ':' || (sym == null && atoms[a].aromatic && atoms[b].aromatic);
    // / 与 \ 只记录方向、仍按单键成图（见 finish 里的 stereoIgnored）
    bonds.push({ a, b, order: aromatic ? 1 : bondOf(sym), aromatic, ...(raw === '/' || raw === '\\' ? { stereoMark: raw } : {}) });
  };
  while (i < s.length) {
    const c = s[i];
    if (c === '(') { noPend('左括号'); if (prev == null) throw new ChemError(`分支前没有原子（位置 ${i}）`); stack.push(prev); i++; continue; }
    if (c === ')') { noPend('右括号'); if (!stack.length) throw new ChemError(`多余的右括号（位置 ${i}）`); prev = stack.pop(); i++; continue; }
    if (c === '.') { noPend('点号'); prev = null; i++; continue; }
    if ('-=#$:/\\'.includes(c)) {
      if (pend != null) throw new ChemError(`连续写了两个键符号 “${pendRaw}${c}”（位置 ${i}）；两个原子之间只能写一个键符号`);
      if (prev == null) throw new ChemError(`键符号 “${c}” 前面没有原子（位置 ${i}）`);
      pend = c === '/' || c === '\\' ? '-' : c; pendRaw = c; i++; continue;
    }
    if (/[0-9%]/.test(c)) {
      let n;
      if (c === '%') { n = s.substr(i + 1, 2); if (!/^\d\d$/.test(n)) throw new ChemError(`环闭合 %nn 格式不对（位置 ${i}）`); i += 3; }
      else { n = c; i++; }
      if (prev == null) throw new ChemError(`环闭合 ${n} 前没有原子`);
      if (rings[n]) {
        const r = rings[n];
        if (r.bond && pend && r.bond !== pend) throw new ChemError(`环闭合 ${n} 两端的键型不一致`);
        addBond(r.atom, prev, pend || r.bond, pend != null ? pendRaw : r.raw);
        delete rings[n];
      } else rings[n] = { atom: prev, bond: pend, raw: pend != null ? pendRaw : null };
      pend = null;
      continue;
    }
    let atom;
    if (c === '[') {
      const j = s.indexOf(']', i);
      if (j < 0) throw new ChemError(`方括号没有闭合（位置 ${i}）`);
      atom = parseBracket(s.slice(i + 1, j), i);
      i = j + 1;
    } else {
      const two = s.substr(i, 2);
      if (two === 'Cl' || two === 'Br') { atom = { el: two }; i += 2; }
      else if (ORGANIC[c]) { atom = { el: c }; i++; }
      else if (AROM_SYM[c] && 'bcnops'.includes(c)) { atom = { el: AROM_SYM[c], aromatic: true }; i++; }
      else if (c === '*') { atom = { el: '*' }; i++; }
      else throw new ChemError(`无法识别的字符 “${c}”（位置 ${i}）；有机子集之外的元素要写在方括号里，如 [Na+]`);
      atom.bracket = false; atom.charge = 0; atom.h = null;
    }
    const idx = atoms.push(atom) - 1;
    if (prev != null) addBond(prev, idx, pend, pend != null ? pendRaw : null);
    pend = null;
    prev = idx;
  }
  if (pend != null) throw new ChemError(`SMILES 以键符号 “${pendRaw}” 结尾，后面缺了原子`);
  if (stack.length) throw new ChemError('括号没有闭合');
  const open = Object.keys(rings);
  if (open.length) throw new ChemError(`环闭合 ${open.join(', ')} 没有配对`);
  if (atoms.some(a => a.el === '*')) throw new ChemError('不支持通配原子 *；请写出具体基团');
  kekulize(atoms, bonds, opts && Number.isFinite(opts.kekuleBudget) ? opts.kekuleBudget : KEKULE_BUDGET);
  fillHydrogens(atoms, bonds);
  return finish({ atoms, bonds }, s);
}

// 每个原子的键级和（一次遍历算好；逐原子扫全部键是 O(原子数 × 键数)）
function bondSums(atoms, bonds) {
  const s = new Array(atoms.length).fill(0);
  for (const b of bonds) { s[b.a] += b.order; s[b.b] += b.order; }
  return s;
}

// 凯库勒化的工作量上限（扫一个原子 / 一根键各算一步）。算法是多项式的，500 字符以内的 SMILES 只用几千步
// （52 环并苯、498 元环、六角形 C96H24 都在 2000 步以内）；上限只是最后一道保险：超了就抛 ChemError，而不是卡住。
const KEKULE_BUDGET = 20000000;

// 芳香体系 → 交替单双键（凯库勒式）＝ 在“需要分到一根双键的芳香原子”之间沿芳香键找完美匹配。
//  1. 这些原子沿芳香键连成的块互不影响，逐块单独求解；先对所有块做快速判定（奇数个原子，或块是二分图而两侧个数不等，
//     都不可能两两配成双键），哪块不行立即报错并点名其中的原子。旧版把所有块放在一起回溯，一块无解就要试遍
//     其他块的全部组合：19 个苯环加一个环丙烯基就要几秒，24 个要几分钟。
//  2. 每块用 Edmonds 带花算法求最大匹配，配不满就是确实无解（报出落单的原子）。
//  3. 能配满时，按旧版回溯的顺序定下单双键：先做强制步（只剩一个可配对象的原子直接配上，直到没有为止），
//     再在可选对象最少的原子上依次看它的选项，取第一个“配上之后剩下的原子仍能配满”的——用第 2 步的匹配作见证，
//     换选项时找一条交替路改道即可判断，所以不需要回溯。得到的凯库勒式与旧版的回溯逐键相同
//     （渲染出的双键、机理里指向某根 π 键的箭头都不变），而总工作量是多项式的。
//  4. 总步数超过上限（默认 KEKULE_BUDGET）就抛 ChemError（芳香体系过于复杂），不会卡死。
function kekulize(atoms, bonds, limit) {
  const arom = atoms.map((a, i) => (a.aromatic ? i : -1)).filter(i => i >= 0);
  if (!arom.length) return;
  for (const b of bonds) if (b.aromatic && !(atoms[b.a].aromatic && atoms[b.b].aromatic)) throw new ChemError('芳香键只能连接两个芳香原子');
  const sums = bondSums(atoms, bonds), multi = new Array(atoms.length).fill(false);
  for (const b of bonds) if (!b.aromatic && b.order >= 2) multi[b.a] = multi[b.b] = true;
  const need = new Set();
  for (const i of arom) {
    // 已经有显式双键 / 三键的芳香原子（环外 C=O，或直接写出的 c1=cc=cc=c1），p 轨道已经用在这根 π 键上，
    // 不能再从芳香键里分到双键；否则 c1=cc=cc=c1 会被凯库勒化成六根双键。
    if (multi[i]) continue;
    const a = atoms[i], used = sums[i] + (a.bracket ? a.h : 0);
    const eg = (ELEMENTS[a.el]?.group || 14) - (a.charge || 0);
    const target = { 13: 3, 14: 4, 15: 3, 16: 2, 17: 1 }[eg];
    if (target == null) continue;
    let needs;
    if (a.bracket) needs = target - used >= 1;
    else if (a.el === 'C') needs = used <= 3;
    else if (a.el === 'N' || a.el === 'P' || a.el === 'B') needs = used === 2;
    else needs = false; // o、s 提供孤对电子
    if (needs) need.add(i);
  }
  const nb = new Map();
  for (const i of need) nb.set(i, []);
  for (const b of bonds) if (b.aromatic && need.has(b.a) && need.has(b.b)) { nb.get(b.a).push(b); nb.get(b.b).push(b); }
  // 按芳香键拆块。块内原子的排序决定最后落在哪几根键上（算法从序号小的原子开始定）：
  //  · 块里有原子映射号时按映射号排（没编号的排在后面，按 SMILES 序号），邻居也按同一顺序遍历，
  //    于是凯库勒式只由“分子图 + 映射号”决定，与 SMILES 从哪个环原子写起无关。机理逐帧核验按映射号
  //    对照键级，换个写法就不会再冒出整圈 ±1 的假变化（OCB-01）。
  //  · 没有映射号的块仍按 SMILES 序号、邻居按成键顺序，与旧版逐键相同（渲染出的双键位置不变）。
  const byMap = (x, y) => {
    const mx = atoms[x].map, my = atoms[y].map;
    if (mx != null && my != null) return mx - my || x - y;
    if (mx != null) return -1;
    if (my != null) return 1;
    return x - y;
  };
  const blocks = [], seen = new Set();
  for (const s of need) {
    if (seen.has(s)) continue;
    const blk = [s];
    seen.add(s);
    for (let k = 0; k < blk.length; k++) for (const b of nb.get(blk[k])) {
      const j = b.a === blk[k] ? b.b : b.a;
      if (!seen.has(j)) { seen.add(j); blk.push(j); }
    }
    const mapped = blk.some(i => atoms[i].map != null);
    blocks.push(kekuleBlock(atoms, blk.sort(mapped ? byMap : (x, y) => x - y), nb, mapped));
  }
  const budget = { left: limit, limit }, pick = new Set();
  for (const blk of blocks) blk.precheck(budget); // 先把一眼就无解的块挑出来，不必先解完前面的块
  for (const blk of blocks) blk.solve(budget, pick);
  for (const b of bonds) if (b.aromatic) b.order = pick.has(b) ? 2 : 1;
}

// 报错时点名原子：芳香原子写成小写（与 SMILES 一致），# 后是原子在 SMILES 里的序号（从 0 数起）
function kekuleNames(atoms, idxs) {
  const name = i => { const a = atoms[i]; return `${a.aromatic ? a.el.toLowerCase() : a.el}${a.map != null ? ':' + a.map : ''}#${i}`; };
  return idxs.slice(0, 8).map(name).join('、') + (idxs.length > 8 ? ' 等' : '');
}

// 一个块的凯库勒化。blk：块内原子（全局序号，按 kekulize 定的顺序）；nb：原子 → 能分到双键的芳香键。
// 块内一律用局部序号，所以“序号小的先定”跟着 blk 的顺序走。
// canonical：blk 按映射号排过（见 kekulize），此时邻居也按同一顺序遍历，结果与 SMILES 写法无关。
function kekuleBlock(atoms, blk, nb, canonical) {
  const n = blk.length, loc = new Map(blk.map((g, k) => [g, k]));
  const adj = blk.map(g => nb.get(g).map(b => ({ j: loc.get(b.a === g ? b.b : b.a), b })));
  if (canonical) for (const list of adj) list.sort((p, q) => p.j - q.j);
  const where = `原子 ${kekuleNames(atoms, blk)}（共 ${n} 个，都需要分到一根双键，沿芳香键连成一块）`;
  // detail.atoms：这一块的原子（全局序号）；detail.unmatched：最大匹配里落单的原子
  const fail = (why, unmatched) => new ChemError(`芳香体系无法写成凯库勒式：${where}${why}；检查吡咯型 N 是否写成了 [nH]，或芳香环原子数是否正确`, unmatched ? { atoms: blk, unmatched } : { atoms: blk });
  const spend = (budget, c) => {
    if ((budget.left -= c) < 0) throw new ChemError(`芳香体系过于复杂：${where}算了 ${budget.limit} 步仍没排出单双键；请把这部分直接写成凯库勒式（大写原子 + 显式的 = 键）`, { atoms: blk });
  };

  // ── Edmonds 带花算法：在 off[v] = 0 的原子之间，从未配的 root 找增广路，找到就沿路翻转 W ──
  const W = new Int32Array(n).fill(-1); // 当前的完美 / 最大匹配（第 3 步里作“剩下的还能配满”的见证）
  const off = new Uint8Array(n); // 已经定下来的原子不再参与
  // 搜索树只复原上一次碰过的原子（tree），所以一次搜索的代价只与它走到的范围有关，不随整块的大小增长
  const inTree = new Uint8Array(n), par = new Int32Array(n).fill(-1), base = Int32Array.from(adj, (_, i) => i);
  const mark = new Int32Array(n), tree = [], q = [];
  let stamp = 0;
  const lca = (a, b) => {
    const s = ++stamp;
    for (;;) { a = base[a]; mark[a] = s; if (W[a] < 0) break; a = par[W[a]]; }
    for (;;) { b = base[b]; if (mark[b] === s) return b; b = par[W[b]]; }
  };
  const markPath = (v, b, child, s) => {
    while (base[v] !== b) { mark[base[v]] = mark[base[W[v]]] = s; par[v] = child; child = W[v]; v = par[W[v]]; }
  };
  const augment = (budget, root) => {
    spend(budget, tree.length + 1);
    for (const v of tree) { inTree[v] = 0; par[v] = -1; base[v] = v; }
    tree.length = 0; q.length = 0;
    inTree[root] = 1; tree.push(root); q.push(root);
    for (let h = 0; h < q.length; h++) {
      const v = q[h];
      spend(budget, 1 + adj[v].length);
      for (const { j: to } of adj[v]) {
        if (off[to] || base[v] === base[to] || W[v] === to) continue;
        if (to === root || (W[to] >= 0 && par[W[to]] >= 0)) { // 奇环：缩成一朵花
          const cb = lca(v, to), s = ++stamp;
          markPath(v, cb, to, s); markPath(to, cb, v, s);
          spend(budget, tree.length);
          for (let k = 0, m = tree.length; k < m; k++) {
            const i = tree[k];
            if (mark[base[i]] === s) { base[i] = cb; if (!inTree[i]) { inTree[i] = 1; q.push(i); } }
          }
        } else if (par[to] < 0) {
          par[to] = v; tree.push(to);
          if (W[to] < 0) { // 到了另一个未配原子：沿路翻转
            for (let u = to; u >= 0;) { const pv = par[u], next = W[pv]; W[u] = pv; W[pv] = u; u = next; }
            return true;
          }
          inTree[W[to]] = 1; tree.push(W[to]); q.push(W[to]);
        }
      }
    }
    return false;
  };
  // 把 x 改配给 y（y ≠ W[x]）后剩下的原子还能否配满：拆掉 x–W[x] 与 y–W[y]，看能否从 W[x] 找到通向 W[y] 的增广路。
  // 能就把 W 改成新的完美匹配，不能就原样恢复。
  const reroute = (budget, x, y) => {
    const a = W[x], b = W[y];
    off[x] = off[y] = 1; W[x] = y; W[y] = x; W[a] = W[b] = -1;
    if (augment(budget, a)) return true;
    off[x] = off[y] = 0; W[x] = a; W[a] = x; W[y] = b; W[b] = y;
    return false;
  };

  return {
    // 快速判定：奇数个，或是二分图而两侧个数不等
    precheck(budget) {
      const side = new Int8Array(n).fill(-1);
      let ones = 0, bipartite = true;
      side[0] = 0;
      for (const st = [0]; st.length;) {
        const u = st.pop();
        ones += side[u];
        for (const { j } of adj[u]) if (side[j] < 0) { side[j] = side[u] ^ 1; st.push(j); } else if (side[j] === side[u]) bipartite = false;
      }
      spend(budget, n);
      if (n % 2) throw fail('是奇数个，没法两两配成双键');
      if (bipartite && ones * 2 !== n) throw fail('在环上隔一个取一个分成两组后，两组个数不等，没法两两配成双键');
    },
    solve(budget, pick) {
      // 最大匹配：先贪心配一遍，再从每个落单的原子找一次增广路（此刻找不到的，以后也找不到）
      for (let x = 0; x < n; x++) if (W[x] < 0) for (const { j } of adj[x]) if (W[j] < 0) { W[x] = j; W[j] = x; break; }
      for (let x = 0; x < n; x++) if (W[x] < 0) augment(budget, x);
      const alone = [];
      for (let x = 0; x < n; x++) if (W[x] < 0) alone.push(blk[x]);
      if (alone.length) throw fail(`找不到单双键交替的排法：最多只能配出 ${(n - alone.length) / 2} 对，总有 ${alone.length} 个原子落单（如 ${kekuleNames(atoms, alone)}）`, alone);
      // 按旧版回溯的顺序定下来。旧版里 SMILES 第 0 号原子从不被选作分支点或强制步的起点（只会被别的原子配走），
      // 这里照样处理，才能保证结果与旧版逐键相同；这对能否配满没有影响。
      // 按映射号排过的块不留这个豁免：它看的是 SMILES 序号，会把写法带回结果里（OCB-01）。
      const skip = !canonical && blk[0] === 0 ? 0 : -1;
      const mate = new Int32Array(n).fill(-1), cnt = Int32Array.from(adj, e => e.length), queue = [];
      // 分支点 = 可选对象最少的未配原子，同数取序号小的。按可选对象数分桶放进最小堆（按序号），取的时候丢掉过期项，
      // 这样整块只花 O((原子 + 键) · log 原子)，而不是每个分支点都扫一遍全块
      const heaps = [];
      const push = x => {
        const h = heaps[cnt[x]] || (heaps[cnt[x]] = []);
        let i = h.push(x) - 1;
        while (i > 0) { const p = (i - 1) >> 1; if (h[p] <= x) break; h[i] = h[p]; i = p; }
        h[i] = x;
      };
      const pop = h => {
        const last = h.pop();
        if (!h.length) return;
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= h.length) break;
          if (c + 1 < h.length && h[c + 1] < h[c]) c++;
          if (h[c] >= last) break;
          h[i] = h[c]; i = c;
        }
        h[i] = last;
      };
      const nextBranch = () => {
        for (let c = 0; c < heaps.length; c++) {
          const h = heaps[c];
          while (h && h.length && (mate[h[0]] >= 0 || cnt[h[0]] !== c)) pop(h);
          if (h && h.length) return h[0];
        }
        return -1;
      };
      const match = (x, e) => {
        const y = e.j;
        mate[x] = y; mate[y] = x; off[x] = off[y] = 1;
        pick.add(e.b);
        spend(budget, 1 + adj[x].length + adj[y].length);
        for (const u of [x, y]) for (const { j } of adj[u]) if (mate[j] < 0) {
          if (--cnt[j] === 1) queue.push(j);
          if (j !== skip) push(j);
        }
      };
      for (let x = 0; x < n; x++) {
        if (cnt[x] === 1) queue.push(x);
        if (x !== skip) push(x);
      }
      for (;;) {
        // 强制步：唯一的可配对象必定就是见证匹配里的那个，W 始终是已定部分的延伸
        while (queue.length) {
          const x = queue.pop();
          if (mate[x] < 0 && x !== skip && cnt[x] === 1) match(x, adj[x].find(f => mate[f.j] < 0));
        }
        const best = nextBranch();
        if (best < 0) break;
        // 第一个配上之后剩下的仍能配满的选项（见证里的那个一定可以，所以总能找到）
        match(best, adj[best].find(f => mate[f.j] < 0 && (f.j === W[best] || reroute(budget, best, f.j))));
      }
    },
  };
}

function fillHydrogens(atoms, bonds) {
  const sums = bondSums(atoms, bonds);
  atoms.forEach((a, i) => {
    if (a.bracket) return;
    const used = sums[i], vals = ORGANIC[a.el];
    const v = vals.find(x => x >= used);
    a.h = v == null ? 0 : v - used;
  });
}

// stereoIgnored：SMILES 里写了 @ / @@ 或 / \，但分子图不保存立体化学（见文件头与 OCF-07）。
// 下游（analyze、render、cdxml）据此提示“图里没有画出立体化学”，而不是默默丢掉。
// stereoMarks.atoms / .bonds 是写了标记的原子序号与键（[a, b] 原子对），供提示文字点名。
function stereoSummary(mol) {
  const atoms = [], bonds = [];
  mol.atoms.forEach((a, i) => { if (a.stereoMark) atoms.push(i); });
  for (const b of mol.bonds) if (b.stereoMark) bonds.push([b.a, b.b]);
  return atoms.length || bonds.length ? { atoms, bonds } : null;
}

function finish(mol, source) {
  mol.atoms.forEach((a, i) => {
    a.idx = i;
    a.charge = a.charge || 0;
    a.h = a.h || 0;
    if (a.radical == null) a.radical = undefined;
    delete a.bracket;
  });
  mol.bonds.forEach(b => { b.aromatic = !!b.aromatic; });
  const stereo = stereoSummary(mol);
  if (stereo) { mol.stereoIgnored = true; mol.stereoMarks = stereo; }
  mol.source = source;
  return mol;
}

// 对象格式：{ atoms: [{ id?, el, charge?, h?, x?, y?, map?, radical?, isotope? }], bonds: [{ a, b, order? }] }
// a / b 可以是原子下标，也可以是 id。坐标单位 = 键长。
// radical = 该原子的单电子数（1 = 自由基，2 = 三线态卡宾 / 氮宾）；isotope = 质量数（13 表示 ¹³C）。
export function normalizeMol(obj) {
  if (!obj || !Array.isArray(obj.atoms)) throw new ChemError('分子对象需要 atoms 数组');
  const ids = {};
  const atoms = obj.atoms.map((a, i) => {
    const el = a.el || a.element || a.symbol;
    if (!isElement(el)) throw new ChemError(`第 ${i} 个原子的元素 “${el}” 未知`);
    if (a.id != null) ids[a.id] = i;
    // 整数字段：写错（"1+"、1.5、负的氢数）直接报错，不悄悄当 0
    const int = (v, what, min) => {
      const n = typeof v === 'string' ? +v.trim().replace(/^−/, '-') : +v;
      if (!Number.isInteger(n) || (min != null && n < min)) throw new ChemError(`第 ${i} 个原子的 ${what} 应为${min != null ? '非负' : ''}整数，收到 ${JSON.stringify(v)}`);
      return n;
    };
    const o = { el, charge: a.charge == null ? 0 : int(a.charge, 'charge'), h: int(a.h ?? a.hydrogens ?? 0, 'h', 0), aromatic: false };
    if (a.map != null) o.map = atomMapNumber(a.map);
    if (a.radical != null) o.radical = int(a.radical, 'radical', 0);
    if (a.isotope != null) o.isotope = checkIsotope(el, int(a.isotope, 'isotope', 0), `第 ${i} 个原子`);
    if (a.x != null && a.y != null) { o.x = +a.x; o.y = +a.y; }
    if (a.id != null) o.id = String(a.id);
    return o;
  });
  const ref = r => {
    if (typeof r === 'number' && atoms[r]) return r;
    if (ids[r] != null) return ids[r];
    throw new ChemError(`键引用了不存在的原子 ${JSON.stringify(r)}`);
  };
  const seen = new Set();
  const bonds = (obj.bonds || []).map(b => {
    const order = b.order == null ? 1 : +b.order;
    if (![1, 2, 3].includes(order)) throw new ChemError(`键级必须是 1、2、3，收到 ${b.order}`);
    const x = ref(b.a), y = ref(b.b), k = x < y ? `${x}-${y}` : `${y}-${x}`;
    if (x === y) throw new ChemError(`原子 ${JSON.stringify(b.a)} 不能和自己成键`);
    if (seen.has(k)) throw new ChemError(`原子 ${JSON.stringify(b.a)} 与 ${JSON.stringify(b.b)} 之间重复成键`);
    seen.add(k);
    return { a: x, b: y, order, aromatic: false };
  });
  const hasXY = atoms.every(a => a.x != null);
  const mol = finish({ atoms, bonds }, obj.name || 'object');
  if (hasXY) mol.coords = true;
  return mol;
}

// 统一入口：字符串当 SMILES，对象当分子对象
export function toMol(input) {
  if (typeof input === 'string') return parseSmiles(input);
  if (input && typeof input === 'object') {
    if (typeof input.smiles === 'string') return parseSmiles(input.smiles);
    return normalizeMol(input);
  }
  throw new ChemError('分子需要是 SMILES 字符串或 { atoms, bonds } 对象');
}

// 按连通分量拆开（点号分隔的组分）
export function components(mol) {
  const n = mol.atoms.length, adj = Array.from({ length: n }, () => []), seen = new Array(n).fill(false), out = [];
  for (const b of mol.bonds) { adj[b.a].push(b.b); adj[b.b].push(b.a); }
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const st = [s], mem = [];
    seen[s] = true;
    while (st.length) { const u = st.pop(); mem.push(u); for (const v of adj[u]) if (!seen[v]) { seen[v] = true; st.push(v); } }
    out.push(mem.sort((x, y) => x - y));
  }
  return out;
}

export function subMol(mol, idxs) {
  const remap = new Map(idxs.map((v, k) => [v, k]));
  const sub = {
    atoms: idxs.map((i, k) => ({ ...mol.atoms[i], idx: k })),
    bonds: mol.bonds.filter(b => remap.has(b.a) && remap.has(b.b)).map(b => ({ ...b, a: remap.get(b.a), b: remap.get(b.b) })),
    coords: mol.coords,
    source: mol.source,
  };
  const stereo = stereoSummary(sub);
  if (stereo) { sub.stereoIgnored = true; sub.stereoMarks = stereo; }
  return sub;
}
