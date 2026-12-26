// 2D 坐标：没有给坐标的分子，按“环系模板 + 锯齿链”逐原子展开，拥挤处翻转 / 局部应力优化。单位 = 键长，y 向下。
// ① 最小环集（SSSR：Horton 候选环 + GF(2) 消元），共用原子的环并成一个环系。
// ② 环系：首环画成正多边形；之后每个环只补上还没放的那几段，把每段放成“等长弦组成的圆弧”接到已放的两端——
//    稠合（共用一条边）时正好是正多边形，螺环（共用一个原子）是绕该原子的正多边形，迫位稠合（共用三个原子）也恰好闭合。
//    桥环 / 笼（降冰片烷、金刚烷、立方烷）这样拼会叠在一起：再试 Tutte 重心嵌入（每个环轮流当外框）+ 应力优化，按打分挑最好的。
// ③ 从最大的环系（无环时从最长链的一端）出发展开：链走 120° 锯齿，sp 中心（叁键、累积双键）走直线，
//    环上取代基放在环外的角平分线上，下一个环系整体旋转 / 镜像后接上。
// ④ 非键原子靠得太近：沿二者之间的最短路试“绕非环键把较小的一侧镜像翻过去”，取最好的；仍然太近再做一次只推不拉的应力优化。
// ⑤ 主轴转成水平（按 30° 取整，保持六元环与锯齿的方向）。全程不用随机数，结果确定、可复现。
import { components, subMol, ChemError } from './smiles.js';

function adjacency(mol) {
  const n = mol.atoms.length, adj = Array.from({ length: n }, () => []);
  for (const b of mol.bonds) { adj[b.a].push(b.b); adj[b.b].push(b.a); }
  return adj;
}

function bfsAll(adj) {
  const n = adj.length, D = Array.from({ length: n }, () => new Array(n).fill(Infinity));
  for (let s = 0; s < n; s++) {
    D[s][s] = 0;
    const q = [s];
    for (let k = 0; k < q.length; k++) { const u = q[k]; for (const v of adj[u]) if (D[s][v] === Infinity) { D[s][v] = D[s][u] + 1; q.push(v); } }
  }
  return D;
}

// 每条键所在的最小环（≤ 8 元），去重
export function smallRings(mol, maxSize = 8) {
  const adj = adjacency(mol), rings = [], keys = new Set();
  // Reuse BFS storage. A path of d edges closes a (d + 1)-membered ring.
  const seen = new Uint32Array(adj.length), prev = new Int32Array(adj.length);
  const depth = new Uint32Array(adj.length), q = new Uint32Array(adj.length);
  let stamp = 0;
  for (const b of mol.bonds) {
    // 去掉这条键后 a → b 的最短路
    if (adj[b.a].length < 2 || adj[b.b].length < 2) continue;
    seen[b.a] = ++stamp; prev[b.a] = -1; depth[b.a] = 0; q[0] = b.a;
    let found = false;
    for (let k = 0, end = 1; k < end && !found; k++) {
      const u = q[k];
      if (depth[u] + 2 > maxSize) break;
      for (const v of adj[u]) {
        if ((u === b.a && v === b.b) || seen[v] === stamp) continue;
        seen[v] = stamp; prev[v] = u; depth[v] = depth[u] + 1; q[end++] = v;
        if (v === b.b) { found = true; break; }
      }
    }
    if (!found) continue;
    const path = [];
    for (let x = b.b; x !== -1; x = prev[x]) path.push(x);
    const key = [...path].sort((x, y) => x - y).join(',');
    if (!keys.has(key)) { keys.add(key); rings.push(path); }
  }
  return rings;
}

const edgeKey = (a, b) => (a < b ? a + '-' + b : b + '-' + a);

// In a simple undirected molecular graph an edge is on a cycle iff it is
// not a bridge. One iterative low-link traversal covers all components,
// including long acyclic tails, without a separate search for each bond.
function ringBondFlags(n, adj, bonds) {
  const first = new Int32Array(n), low = new Int32Array(n);
  const parent = new Int32Array(n).fill(-1), next = new Int32Array(n);
  let clock = 0;
  for (let root = 0; root < n; root++) {
    if (first[root]) continue;
    let u = root;
    first[u] = low[u] = ++clock;
    while (u !== -1) {
      if (next[u] === adj[u].length) {
        const p = parent[u];
        if (p !== -1) low[p] = Math.min(low[p], low[u]);
        u = p;
        continue;
      }
      const v = adj[u][next[u]++];
      if (!first[v]) {
        first[v] = low[v] = ++clock;
        parent[v] = u;
        u = v;
      } else if (v !== parent[u]) low[u] = Math.min(low[u], first[v]);
    }
  }
  return bonds.map(({ a, b }) => parent[b] === a ? low[b] <= first[a] :
    parent[a] !== b || low[a] <= first[b]);
}

// 最小环集（SSSR）：环原子数 = 环键数 − 环原子数 + 连通分量数 个线性无关的最短环，每个环按环上顺序给出原子下标
export function sssr(mol) {
  const n = mol.atoms.length, adj = adjacency(mol);
  const flags = ringBondFlags(n, adj, mol.bonds);
  const E = mol.bonds.filter((b, k) => flags[k]);
  if (!E.length) return [];
  const radj = Array.from({ length: n }, () => []), eid = new Map();
  E.forEach((b, k) => { radj[b.a].push(b.b); radj[b.b].push(b.a); eid.set(edgeKey(b.a, b.b), BigInt(k)); });
  const systems = new Array(n);
  let comps = 0, ringAtoms = 0;
  for (let s = 0; s < n; s++) {
    if (!radj[s].length || systems[s]) continue;
    comps++;
    const sys = { root: s, edges: [], simple: true }, st = [s];
    systems[s] = sys;
    while (st.length) {
      const u = st.pop();
      ringAtoms++;
      if (radj[u].length !== 2) sys.simple = false;
      for (const v of radj[u]) if (!systems[v]) { systems[v] = sys; st.push(v); }
    }
  }
  for (const b of E) systems[b.a].edges.push(b);
  const mu = E.length - ringAtoms + comps;
  // Horton 候选：从每个环原子 v 的最短路树出发，任取一条非树边 (x, y)，P(v→x) + xy + P(y→v) 是简单环就收下
  const cand = new Map();
  const branch = new Int32Array(n);
  for (let v = 0; v < n; v++) {
    const sys = systems[v];
    // After bridges are removed, a connected 2-regular component has
    // just one cycle. Keep the first BFS for the original orientation.
    if (!sys || (sys.simple && sys.root !== v)) continue;
    const par = new Map([[v, -1]]), q = [v];
    for (let k = 0; k < q.length; k++) {
      const u = q[k];
      for (const w of radj[u]) if (!par.has(w)) {
        par.set(w, u); q.push(w);
        branch[w] = u === v ? w : branch[u];
      }
    }
    const pathTo = x => { const p = []; for (let y = x; y !== -1; y = par.get(y)) p.push(y); return p.reverse(); };
    for (const b of sys.edges) {
      const x = b.a, y = b.b;
      if (par.get(x) === y || par.get(y) === x) continue;
      // Tree paths meet only at v iff their first children differ.
      if (branch[x] === branch[y]) continue;
      const px = pathTo(x), py = pathTo(y);
      const cyc = [...px, ...py.slice(1).reverse()];
      if (sys.simple) {
        cand.set(sys, { cyc, mask: null, sorted: [...cyc].sort((a, b) => a - b) });
        break;
      }
      let mask = 0n;
      for (let k = 0; k < cyc.length; k++) mask |= 1n << eid.get(edgeKey(cyc[k], cyc[(k + 1) % cyc.length]));
      const key = mask.toString(36);
      if (!cand.has(key)) cand.set(key, { cyc, mask, sorted: [...cyc].sort((p, q2) => p - q2) });
    }
  }
  const cmp = (p, q) => { for (let k = 0; k < p.length; k++) if (p[k] !== q[k]) return p[k] - q[k]; return 0; };
  const list = [...cand.values()].sort((p, q) => p.cyc.length - q.cyc.length || cmp(p.sorted, q.sorted));
  const basis = new Map(), out = [];
  for (const c of list) {
    if (out.length >= mu) break;
    if (c.mask === null) { out.push(c.cyc); continue; }
    let v = c.mask;
    while (v) {
      const p = v.toString(2).length - 1, bv = basis.get(p);
      if (!bv) { basis.set(p, v); out.push(c.cyc); break; }
      v ^= bv;
    }
  }
  return out;
}

function ringSystems(rings) {
  const parent = rings.map((_, k) => k);
  const find = k => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  const owner = new Map();
  rings.forEach((r, k) => r.forEach(a => { if (owner.has(a)) parent[find(k)] = find(owner.get(a)); else owner.set(a, k); }));
  const groups = new Map();
  rings.forEach((r, k) => { const g = find(k); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
  return [...groups.values()].map(rs => ({ rings: rs, atoms: [...new Set(rs.flat())].sort((x, y) => x - y) }));
}

function linearCenters(bonds, adj) {
  const pi = new Uint16Array(adj.length);
  for (const { a, b, order } of bonds) if (order === 2 || order === 3) {
    pi[a] += order - 1; pi[b] += order - 1;
  }
  return adj.map((ns, i) => ns.length === 2 && pi[i] >= 2);
}

// ───────── 几何小工具（坐标是 {x, y}） ─────────
const gdist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const gang = (p, q) => Math.atan2(q.y - p.y, q.x - p.x);
const gnorm = t => { t %= 2 * Math.PI; return t < 0 ? t + 2 * Math.PI : t; };
function segCross(a, b, c, d) {
  const cr = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d), e = 1e-9;
  return ((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e));
}
function insidePoly(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

// u、v 之间补 s 个原子：s + 1 段长为 1 的弦组成的圆弧，向 (nx, ny) 一侧鼓出。u = v 时就是过 u 的正 (s+1) 边形。
function arcFill(u, v, s, nx, ny) {
  const d = gdist(u, v), out = [];
  if (d >= s + 1 - 1e-9) {
    for (let k = 1; k <= s; k++) out.push({ x: u.x + (v.x - u.x) * k / (s + 1), y: u.y + (v.y - u.y) * k / (s + 1) });
    return out;
  }
  // 每段弦对的圆心角 α：sin((s+1)α/2) / sin(α/2) = d，在 (0, 2π/(s+1)] 上单调
  let lo = 0, hi = 2 * Math.PI / (s + 1);
  for (let it = 0; it < 64; it++) {
    const md = (lo + hi) / 2;
    if (Math.sin((s + 1) * md / 2) / Math.sin(md / 2) > d) lo = md; else hi = md;
  }
  const al = (lo + hi) / 2, rho = 1 / (2 * Math.sin(al / 2)), th = (s + 1) * al;
  const cx = (u.x + v.x) / 2 - nx * rho * Math.cos(th / 2), cy = (u.y + v.y) / 2 - ny * rho * Math.cos(th / 2);
  const pu = Math.atan2(u.y - cy, u.x - cx);
  let df = Math.atan2(ny, nx) - pu;
  while (df > Math.PI) df -= 2 * Math.PI;
  while (df <= -Math.PI) df += 2 * Math.PI;
  const sg = df >= 0 ? 1 : -1;
  for (let k = 1; k <= s; k++) { const g = pu + sg * k * al; out.push({ x: cx + rho * Math.cos(g), y: cy + rho * Math.sin(g) }); }
  return out;
}

// 拥挤度：新点到已放点的 Σ 1/(d² + 0.01)
function crowd(pts, others) {
  let p = 0;
  for (const a of pts) for (const b of others) p += 1 / ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + 0.01);
  return p;
}

// 环系模板（圆弧拼接）。start：先画成正多边形的那个环（默认取与别的环共用原子最多的）
function arcTemplate(sys, start = null) {
  const { rings } = sys, pos = new Map();
  let r0 = start;
  if (!r0) {
    const share = rings.map((r, k) => rings.reduce((c, q, j) => c + (j !== k && q.some(a => r.includes(a)) ? 1 : 0), 0));
    const pref = k => share[k] * 10 - Math.abs(rings[k].length - 6);
    let first = 0;
    for (let k = 1; k < rings.length; k++) if (pref(k) > pref(first)) first = k;
    r0 = rings[first];
  }
  const m0 = r0.length, R0 = 1 / (2 * Math.sin(Math.PI / m0));
  const th0 = m0 % 4 === 0 ? -Math.PI / 2 + Math.PI / m0 : -Math.PI / 2; // 六元环尖朝上、四 / 八元环边水平
  r0.forEach((a, k) => pos.set(a, { x: R0 * Math.cos(th0 + 2 * Math.PI * k / m0), y: R0 * Math.sin(th0 + 2 * Math.PI * k / m0) }));
  const done = new Set(rings.filter(r => r.every(a => pos.has(a))));
  while (done.size < rings.length) {
    let best = null, bc = 0;
    for (const r of rings) { if (done.has(r)) continue; const c = r.filter(a => pos.has(a)).length; if (c > bc) { bc = c; best = r; } }
    if (!best) break;
    done.add(best);
    fillRing(best, pos);
  }
  return pos;
}

// 两个共用一段路径的环，去掉公共边后剩下的大环（降冰片烷的六元环、桥环的“外框”）
function envelopes(rings) {
  const out = [], keys = new Set(rings.map(r => [...r].sort((a, b) => a - b).join(',')));
  for (let i = 0; i < rings.length; i++) for (let j = i + 1; j < rings.length; j++) {
    const ea = new Set(rings[i].map((a, k) => edgeKey(a, rings[i][(k + 1) % rings[i].length])));
    const eb = rings[j].map((a, k) => edgeKey(a, rings[j][(k + 1) % rings[j].length]));
    if (!eb.some(e => ea.has(e))) continue;
    const x = new Set(ea);
    for (const e of eb) { if (x.has(e)) x.delete(e); else x.add(e); }
    const nb = new Map();
    for (const e of x) { const [a, b] = e.split('-').map(Number); for (const [p, q] of [[a, b], [b, a]]) { if (!nb.has(p)) nb.set(p, []); nb.get(p).push(q); } }
    if ([...nb.values()].some(v => v.length !== 2) || nb.size > 12) continue;
    const start = Math.min(...nb.keys()), cyc = [start];
    let prev = -1, cur = start;
    for (;;) { const nx = nb.get(cur).find(v => v !== prev); if (nx === start) break; cyc.push(nx); prev = cur; cur = nx; if (cyc.length > nb.size) break; }
    const key = [...cyc].sort((a, b) => a - b).join(',');
    if (cyc.length === nb.size && !keys.has(key)) { keys.add(key); out.push(cyc); }
  }
  return out;
}

function fillRing(r, pos) {
  const m = r.length, k0 = r.findIndex(a => pos.has(a));
  const rr = [...r.slice(k0), ...r.slice(0, k0)];
  let k = 0;
  while (k < m) {
    if (pos.has(rr[(k + 1) % m])) { k++; continue; }
    let e = k + 1;
    while (!pos.has(rr[e % m])) e++;
    const u = pos.get(rr[k]), v = pos.get(rr[e % m]), seg = rr.slice(k + 1, e), s = seg.length;
    const placed = [...pos.values()], d = gdist(u, v);
    const cands = [];
    if (d < 1e-6) for (let t = 0; t < 36; t++) cands.push(arcFill(u, v, s, Math.cos(t * Math.PI / 18), Math.sin(t * Math.PI / 18)));
    else { const nx = -(v.y - u.y) / d, ny = (v.x - u.x) / d; cands.push(arcFill(u, v, s, nx, ny), arcFill(u, v, s, -nx, -ny)); }
    let best = cands[0], bp = Infinity;
    for (const c of cands) { const p = crowd(c, placed); if (p < bp - 1e-9) { bp = p; best = c; } }
    seg.forEach((a, t) => pos.set(a, best[t]));
    k = e;
  }
}

// 环系内部的应力目标：键 1；同一小环内 = 正多边形弦长；隔一个原子 √3；其余 ≈ 0.866·拓扑距离
function systemTargets(atoms, adjL, rings) {
  const n = atoms.length, idx = new Map(atoms.map((a, k) => [a, k]));
  const ladj = atoms.map(a => adjL[a].filter(b => idx.has(b)).map(b => idx.get(b)));
  const G = bfsAll(ladj), T = G.map(r => r.map((g, j) => 0.866 * g + 0.134));
  for (let i = 0; i < n; i++) {
    T[i][i] = 0;
    for (const j of ladj[i]) T[i][j] = 1;
    for (const j of ladj[i]) for (const k of ladj[j]) if (k !== i && G[i][k] === 2) T[i][k] = Math.sqrt(3);
  }
  for (const r of [...rings].sort((a, b) => b.length - a.length)) {
    const m = r.length;
    for (let p = 0; p < m; p++) for (let q = p + 1; q < m; q++) {
      const kk = Math.min(q - p, m - (q - p)), d = Math.sin(Math.PI * kk / m) / Math.sin(Math.PI / m);
      T[idx.get(r[p])][idx.get(r[q])] = T[idx.get(r[q])][idx.get(r[p])] = d;
    }
  }
  return T;
}

// 局部应力优化（逐点 SMACOF）。oneSided[i][j] 为真的对只在“太近”时起作用（只推不拉）。fixed[i] 为真的点不动。
// 内层循环用扁平的 Float64Array、不在每一步分配新对象（150 个原子时这里曾是主要耗时）；收敛了就提前停。
// budget.left：共用的工作量（每轮记 n²），用完就停
function stressRelax(P, T, W, iters, oneSided = null, fixed = null, budget = null) {
  const n = P.length, X = new Float64Array(n), Y = new Float64Array(n);
  const t = new Float64Array(n * n), w = new Float64Array(n * n), one = oneSided ? new Uint8Array(n * n) : null;
  for (let i = 0; i < n; i++) {
    X[i] = P[i].x; Y[i] = P[i].y;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      t[i * n + j] = T[i][j]; w[i * n + j] = W[i][j] || 0;
      if (one && oneSided[i][j]) one[i * n + j] = 1;
    }
  }
  for (let it = 0; it < iters; it++) {
    if (budget) { if (budget.left <= 0) break; budget.left -= n * n; }
    let moved = 0;
    for (let i = 0; i < n; i++) {
      if (fixed && fixed[i]) continue;
      const r = i * n, xi = X[i], yi = Y[i];
      let sx = 0, sy = 0, sw = 0;
      for (let j = 0; j < n; j++) {
        const wij = w[r + j];
        if (!wij) continue;
        let dx = xi - X[j], dy = yi - Y[j], d = Math.sqrt(dx * dx + dy * dy);
        if (one && one[r + j] && d >= t[r + j]) continue;
        if (d < 1e-6) { const g = (i * 2.399 + j * 0.7) % (2 * Math.PI); dx = Math.cos(g) * 1e-3; dy = Math.sin(g) * 1e-3; d = 1e-3; }
        const k = t[r + j] / d;
        sx += wij * (X[j] + k * dx); sy += wij * (Y[j] + k * dy); sw += wij;
      }
      if (sw > 0) { const nx = sx / sw, ny = sy / sw; moved = Math.max(moved, Math.abs(nx - xi) + Math.abs(ny - yi)); X[i] = nx; Y[i] = ny; }
    }
    if (moved < 1e-7) break;
  }
  for (let i = 0; i < n; i++) P[i] = { x: X[i], y: Y[i] };
  return P;
}

// 点到线段的距离（标量版，内层循环用）
function dSegXY(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  let t = L2 > 1e-12 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - ax - t * dx, ey = py - ay - t * dy;
  return Math.sqrt(ex * ex + ey * ey);
}
function crossXY(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx), d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  return d1 * d2 < -1e-12 && d3 * d4 < -1e-12;
}

// 保持平面性的应力优化：逐点 SMACOF，但每一步都不许让这个原子的键与别的键新增交叉、
// 也不许让它离别的原子 / 键（或别的原子离它的键）近到比 0.3 还近（本来就更近的不许更糟）；走不通就减半步长，三次不行就不动。
// 从没有交叉的嵌入（Tutte、圆弧模板）出发，结果仍没有交叉，键长却均匀得多——笼、桥环里被挤扁的内圈靠它撑开。
// budget.left：整个分子共用的工作量（按内层循环的次数记，不按时间，结果才确定），用完就停
function guardedRelax(P, T, W, edges, iters, oneSided = null, maxStep = 0.2, budget = null) {
  const n = P.length, m = edges.length, X = new Float64Array(n), Y = new Float64Array(n);
  P.forEach((p, i) => { X[i] = p.x; Y[i] = p.y; });
  const inc = Array.from({ length: n }, () => []), bonded = new Set();
  edges.forEach(([a, b], e) => { inc[a].push(e); inc[b].push(e); bonded.add(a * n + b); bonded.add(b * n + a); });
  const EA = Int32Array.from(edges.map(e => e[0])), EB = Int32Array.from(edges.map(e => e[1]));
  // 原子 i 放在 (x, y) 时：它的键与别的键的交叉数、离别的键 / 原子的最近距离、别的原子离它的键的最近距离
  const local = (i, x, y) => {
    let c = 0, near = Infinity;
    if (budget) budget.left -= (inc[i].length + 1) * (m + n);
    for (const e of inc[i]) {
      const j = EA[e] === i ? EB[e] : EA[e], xj = X[j], yj = Y[j];
      for (let f = 0; f < m; f++) {
        const a = EA[f], b = EB[f];
        if (a === i || b === i || a === j || b === j) continue;
        if (crossXY(x, y, xj, yj, X[a], Y[a], X[b], Y[b])) c++;
      }
      for (let k = 0; k < n; k++) if (k !== i && k !== j) { const d = dSegXY(X[k], Y[k], x, y, xj, yj); if (d < near) near = d; }
    }
    for (let f = 0; f < m; f++) { const a = EA[f], b = EB[f]; if (a === i || b === i) continue; const d = dSegXY(x, y, X[a], Y[a], X[b], Y[b]); if (d < near) near = d; }
    for (let k = 0; k < n; k++) if (k !== i && !bonded.has(i * n + k)) { const d = 0.6 * Math.hypot(x - X[k], y - Y[k]); if (d < near) near = d; }
    return { c, near };
  };
  for (let it = 0; it < iters && !(budget && budget.left <= 0); it++) {
    let moved = 0;
    for (let i = 0; i < n; i++) {
      let sx = 0, sy = 0, sw = 0;
      for (let j = 0; j < n; j++) {
        const wij = i === j ? 0 : W[i][j];
        if (!wij) continue;
        let dx = X[i] - X[j], dy = Y[i] - Y[j], d = Math.sqrt(dx * dx + dy * dy);
        if (oneSided && oneSided[i][j] && d >= T[i][j]) continue;
        if (d < 1e-6) { const g = (i * 2.399 + j * 0.7) % (2 * Math.PI); dx = Math.cos(g) * 1e-3; dy = Math.sin(g) * 1e-3; d = 1e-3; }
        sx += wij * (X[j] + T[i][j] * dx / d); sy += wij * (Y[j] + T[i][j] * dy / d); sw += wij;
      }
      if (!sw) continue;
      let tx = sx / sw - X[i], ty = sy / sw - Y[i];
      const L = Math.hypot(tx, ty);
      if (L < 1e-5) continue;
      if (L > maxStep) { tx *= maxStep / L; ty *= maxStep / L; }
      const before = local(i, X[i], Y[i]), floor = Math.min(0.3, before.near);
      for (let h = 0; h < 3; h++, tx /= 2, ty /= 2) {
        const after = local(i, X[i] + tx, Y[i] + ty);
        if (after.c <= before.c && after.near >= floor) { X[i] += tx; Y[i] += ty; moved = Math.max(moved, Math.abs(tx) + Math.abs(ty)); break; }
      }
    }
    if (moved < 1e-4) break;
  }
  return P.map((_, i) => ({ x: X[i], y: Y[i] }));
}

// Tutte 重心嵌入：外框是正多边形，内部原子 = 邻居的平均
function tutte(atoms, adjL, outer) {
  const inSys = new Set(atoms), pos = new Map(), m = outer.length;
  const Rr = Math.max(1 / (2 * Math.sin(Math.PI / m)), 0.75 * Math.sqrt(atoms.length));
  const th0 = m % 4 === 0 ? -Math.PI / 2 + Math.PI / m : -Math.PI / 2;
  outer.forEach((a, k) => pos.set(a, { x: Rr * Math.cos(th0 + 2 * Math.PI * k / m), y: Rr * Math.sin(th0 + 2 * Math.PI * k / m) }));
  const inner = atoms.filter(a => !pos.has(a));
  inner.forEach((a, k) => pos.set(a, { x: 0.01 * Math.cos(k * 2.399), y: 0.01 * Math.sin(k * 2.399) }));
  for (let it = 0; it < 400; it++) {
    for (const a of inner) {
      const nb = adjL[a].filter(b => inSys.has(b));
      let x = 0, y = 0;
      for (const b of nb) { x += pos.get(b).x; y += pos.get(b).y; }
      pos.set(a, { x: x / nb.length, y: y / nb.length });
    }
  }
  // 平均键长缩放到 1
  let s = 0, c = 0;
  for (const a of atoms) for (const b of adjL[a]) if (b > a && inSys.has(b)) { s += gdist(pos.get(a), pos.get(b)); c++; }
  const f = c && s > 1e-9 ? c / s : 1;
  for (const a of atoms) { const p = pos.get(a); pos.set(a, { x: p.x * f, y: p.y * f }); }
  return pos;
}

// 环系打分：越小越好（交叉、重叠、原子落进别的环、键长、环的变形）
// ctx.deg[a]：原子 a 的总连接数；ctx.plain[a]：骨架式里不写元素符号的碳（键角拉直了就“消失”）
function systemScore(pos, atoms, bonds, rings, ctx = null) {
  let s = 0;
  const pts = [], adj = [];
  for (const a of atoms) { pts[a] = pos.get(a); adj[a] = []; }
  const segments = bonds.map(b => {
    const p = pts[b.a], q = pts[b.b];
    adj[b.a].push(b.b); adj[b.b].push(b.a);
    const d = gdist(p, q);
    s += 20 * (d - 1) ** 2;
    // 读者靠键长认原子：短于 0.7 或长于 1.4 个键长的键一律重罚，比一处交叉还重
    if (d < 0.7) s += 150 + 400 * (0.7 - d); else if (d > 1.4) s += 150 + 400 * (d - 1.4);
    return { p, q, x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), y0: Math.min(p.y, q.y), y1: Math.max(p.y, q.y) };
  });
  for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) {
    const a = atoms[i], b = atoms[j], p = pts[a], q = pts[b];
    if (Math.abs(p.x - q.x) >= 0.8 || Math.abs(p.y - q.y) >= 0.8 || adj[a].includes(b)) continue;
    const d = gdist(p, q);
    // 两个原子几乎重合（读者看不出那里有两个原子）和一处交叉一样糟
    if (d < 0.35) s += xpen(atoms.length);
    if (d < 0.6) s += 150 + 400 * (0.6 - d);
    else if (d < 0.8) s += 40 * (0.8 - d);
  }
  for (let i = 0; i < bonds.length; i++) for (let j = i + 1; j < bonds.length; j++) {
    const a = segments[i], b = segments[j];
    if (a.x0 > b.x1 || a.x1 < b.x0 || a.y0 > b.y1 || a.y1 < b.y0) continue;
    if (segCross(a.p, a.q, b.p, b.q)) s += xpen(atoms.length);
  }
  // 原子贴在一根不相连的键上：几乎压上去的（看着像连着）和一处交叉一样糟，靠得近的按距离加分
  for (const a of atoms) {
    const p = pts[a];
    for (const b of segments) {
      if (b.p === p || b.q === p) continue;
      if (p.x < b.x0 - 0.45 || p.x > b.x1 + 0.45 || p.y < b.y0 - 0.45 || p.y > b.y1 + 0.45) continue;
      const d = dSegXY(p.x, p.y, b.p.x, b.p.y, b.q.x, b.q.y);
      if (d < 0.2) s += xpen(atoms.length); else if (d < 0.45) s += 150 * (0.45 - d);
    }
  }
  // 只有两个环系邻居的原子被拉成一条直线（桥被画成对角线）时，看起来像一根键，读者数不出原子；
  // 没有别的取代基、又不写元素符号的碳（CH2 桥）尤其如此，重罚
  for (const a of atoms) {
    const nb = adj[a];
    if (nb.length !== 2) continue;
    let t = Math.abs(gang(pts[a], pts[nb[0]]) - gang(pts[a], pts[nb[1]]));
    if (t > Math.PI) t = 2 * Math.PI - t;
    const bare = ctx && ctx.deg[a] === 2 && ctx.plain[a];
    if (t > Math.PI * 165 / 180) s += bare ? 80 : 12;
  }
  for (const r of rings) {
    if (r.length > 8) continue;
    const poly = r.map(a => pos.get(a)), m = r.length, ideal = Math.PI * (m - 2) / m;
    // 环里包着别的原子：要么一个都不包（是一个面），要么全包（是外框），只包一部分说明画法有叠压
    const ins = atoms.filter(a => !r.includes(a) && insidePoly(pos.get(a), poly)).length;
    if (ins && ins < atoms.length - m) s += 20 * ins;
    // 内角偏离正多边形；凹进去的角（与多数角转向相反）另外重罚
    const crs = poly.map((B, k) => { const A = poly[(k + m - 1) % m], C = poly[(k + 1) % m]; return (B.x - A.x) * (C.y - B.y) - (B.y - A.y) * (C.x - B.x); });
    const sg = Math.sign(crs.reduce((t, c) => t + Math.sign(c), 0)) || 1;
    for (let k = 0; k < m; k++) {
      const A = poly[(k + m - 1) % m], B = poly[k], C = poly[(k + 1) % m];
      let t = Math.abs(gang(B, A) - gang(B, C));
      if (t > Math.PI) t = 2 * Math.PI - t;
      if (crs[k] * sg < -1e-9) t = 2 * Math.PI - t, s += 25;
      s += 4 * (t - ideal) ** 2;
    }
  }
  return s;
}

// 一个环系的局部坐标（候选，按分数从好到坏）：圆弧模板合格就只用它；
// 不合格（桥环、笼）再加上换个起始环 / 外框的圆弧模板、Tutte 嵌入及它们应力优化后的结果，留几个给整体拼装时挑（取代基要有地方放）
// 整个分子里环系候选的优化共用的工作量（内层循环次数）：WORK 给保持平面性的应力优化，STRESS_WORK 给普通应力优化。
// 真实分子的笼、桥环用不完（吗啡、二金刚烷约 1000 万）；150 个原子、十几个稠密环系的人造图到这里就停手，布局才能在几百毫秒内完成
const WORK = 1.2e7, STRESS_WORK = 1.5e7;
// 一处交叉（或两个原子重合、原子压在键上）的罚分。≤ 40 个原子的笼、桥环先比交叉数，再比键长、间距、拉直的桥
// （篮烷、高立方烷、二金刚烷宁可键长不匀也不交叉）；更大的环系（C60）没有交叉的嵌入键长差几十倍，仍按旧的权衡
const XPEN = 1000, xpen = n => (n <= 40 ? XPEN : 100);
function placeSystem(sys, adjL, bonds, ctx = null) {
  const inSys = new Set(sys.atoms);
  const sb = bonds.filter(b => inSys.has(b.a) && inSys.has(b.b));
  const tpl = arcTemplate(sys);
  const base = systemScore(tpl, sys.atoms, sb, sys.rings, ctx);
  // 正多边形模板的角度误差为 0：只有交叉、重叠或拉长的键才会让分数明显上升。单个环（哪怕是大环）永远画正多边形
  if (base < 1 || sys.rings.length === 1) return [{ pos: tpl, score: base }];
  const n = sys.atoms.length;
  // 工作量预算（按原子数，不按时间，结果才确定）：≤ 40 个原子的笼、桥环全力找；
  // 原子多、环又密的大环系按 n² 与 n × 键数缩减外框数与迭代数，150 个原子、210 根键也只要几百毫秒
  const effort = Math.min(1, 1600 / (n * n), 1500 / (n * sb.length));
  const nFrames = Math.max(2, Math.round(12 * effort)), relaxIters = Math.max(20, Math.round(300 * effort));
  const T = systemTargets(sys.atoms, adjL, sys.rings), W = T.map((r, i) => r.map((d, j) => (i === j ? 0 : 1 / (d * d))));
  const relax = pos => {
    const P = sys.atoms.map(a => ({ ...pos.get(a) }));
    stressRelax(P, T, W, relaxIters, null, null, stressWork);
    return new Map(sys.atoms.map((a, k) => [a, P[k]]));
  };
  const idx = new Map(sys.atoms.map((a, k) => [a, k])), edges = sb.map(b => [idx.get(b.a), idx.get(b.b)]);
  // 逐点、带交叉检查的优化每步都要扫一遍全部键，代价约 n × 键数：真实分子里的笼、桥环（马钱子碱 ≈ 800）做，
  // 更密的（人造的高密度环图）不做
  const polishEnabled = n * sb.length <= 1500, work = (ctx && ctx.work) || { left: Infinity };
  const stressWork = (ctx && ctx.stress) || { left: Infinity };
  // 收尾打磨：只管键长（= 1）和不相连原子的间距（不近于 0.75，只推不拉），逐点移动、每步不许新增交叉。
  // 从排名靠前、只差一两根过长 / 过短键的候选出发很管用（整体被挤扁的 Tutte 起点推不动，所以不拿它们来磨）
  const bondedL = polishEnabled && new Set(edges.flatMap(([a, b]) => [a * n + b, b * n + a]));
  const TP = polishEnabled && sys.atoms.map((_, i) => sys.atoms.map((_, j) => (bondedL.has(i * n + j) ? 1 : 0.75)));
  const WP = polishEnabled && sys.atoms.map((_, i) => sys.atoms.map((_, j) => (i === j ? 0 : 1)));
  const oneP = polishEnabled && sys.atoms.map((_, i) => sys.atoms.map((_, j) => !bondedL.has(i * n + j)));
  // 没有交叉的嵌入（Tutte 的内圈常被挤得很小）做保持平面性的应力优化，把键长撑匀：
  // 一种按环系目标距离，一种只当弹簧（键 = 1，不相连的只推不拉）
  const T2 = polishEnabled && T.map((r, i) => r.map((d, j) => (d === 1 ? 1 : i === j ? 0 : Math.abs(d - Math.sqrt(3)) < 1e-9 ? 1.35 : 1)));
  const W2 = WP;
  const one2 = polishEnabled && T.map(r => r.map(d => d !== 1));
  const tidy = (pos, springs = false) => {
    const P = sys.atoms.map(a => pos.get(a)), it = 200;
    const Q = springs ? guardedRelax(P, T2, W2, edges, it, one2, 0.2, work) : guardedRelax(P, T, W, edges, it, null, 0.2, work);
    return new Map(sys.atoms.map((a, k) => [a, Q[k]]));
  };
  const polish = pos => {
    const Q = guardedRelax(sys.atoms.map(a => pos.get(a)), TP, WP, edges, 300, oneP, 0.05, work);
    return new Map(sys.atoms.map((a, k) => [a, Q[k]]));
  };
  const hasCrossing = pos => {
    for (let i = 0; i < sb.length; i++) for (let j = i + 1; j < sb.length; j++) {
      const p = sb[i], q = sb[j];
      if (p.a === q.a || p.a === q.b || p.b === q.a || p.b === q.b) continue;
      if (segCross(pos.get(p.a), pos.get(p.b), pos.get(q.a), pos.get(q.b))) return true;
    }
    return false;
  };
  // Tutte 嵌入里，夹在两个邻居正中间的桥原子三点共线，看上去像一根键；
  // 把它们往同一侧推开一点，得到常见的“弯桥”画法（对称的应力推不弯它，只能显式给出这个候选）
  const bend = (pos, sgn) => {
    const out = new Map(pos);
    let moved = false;
    for (const a of sys.atoms) {
      const nb = sb.filter(b => b.a === a || b.b === a).map(b => pos.get(b.a === a ? b.b : b.a));
      if (nb.length !== 2) continue;
      const p = pos.get(a), ux = nb[1].x - nb[0].x, uy = nb[1].y - nb[0].y, un = Math.hypot(ux, uy) || 1;
      if (Math.abs(((p.x - nb[0].x) * -uy + (p.y - nb[0].y) * ux) / un) > 0.05) continue;
      let nx = -uy / un, ny = ux / un;
      if (nx * 0.6 + ny * 0.8 < 0) { nx = -nx; ny = -ny; }
      out.set(a, { x: p.x + sgn * 0.3 * nx, y: p.y + sgn * 0.3 * ny });
      moved = true;
    }
    return moved ? out : null;
  };
  // 外框：“两环拼成的大环”（降冰片烷、金刚烷的常见画法）和 SSSR 环本身（五棱柱烷要用五元环当外框）都要有
  const byLen = (a, b) => b.length - a.length;
  const env = envelopes(sys.rings).sort(byLen), own = [...sys.rings].sort(byLen), kEnv = Math.ceil(nFrames * 0.6);
  const frames = [...env.slice(0, kEnv), ...own.slice(0, nFrames - Math.min(kEnv, env.length))];
  // SMACOF 的折中常把几个不相连的原子挤到一起：把太近的原子对、过短 / 过长的键加大权重，再优化几轮
  const declash = pos => {
    const P = sys.atoms.map(a => ({ ...pos.get(a) })), T3 = T.map(r => r.slice()), W3 = W.map(r => r.slice());
    for (let round = 0; round < 8; round++) {
      let changed = false;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const d = gdist(P[i], P[j]);
        if (T[i][j] === 1) { if (d < 0.8 || d > 1.25) { W3[i][j] = W3[j][i] = W3[i][j] * 4; changed = true; } }
        else if (d < 0.95) { T3[i][j] = T3[j][i] = Math.max(T3[i][j], 1.2); W3[i][j] = W3[j][i] = W3[i][j] * 8 + 1; changed = true; }
      }
      if (!changed || stressWork.left <= 0) break;
      stressRelax(P, T3, W3, Math.max(20, Math.round(relaxIters / 3)), null, null, stressWork);
    }
    return new Map(sys.atoms.map((a, k) => [a, P[k]]));
  };
  const prism = prismTemplate(sys, adjL);
  const opts = [tpl, relax(tpl)], plane = [tpl];
  if (prism) opts.push(prism);
  opts.push(declash(opts[1]));
  for (const r of frames) {
    const a = arcTemplate(sys, r), t = tutte(sys.atoms, adjL, r), ra = relax(a), rt = relax(t);
    opts.push(a, ra, t, rt, declash(ra), declash(rt));
    plane.push(a, t);
    for (const sg of [1, -1]) { const k = bend(t, sg); if (k) { opts.push(k); plane.push(k); } }
  }
  // 第一轮的外框选法（SSSR 环与外框混在一起按大小取前 10 个）也留着当候选：
  // 篮烷、高立方烷、二金刚烷靠它们才有不交叉的画法，再交给下面的打磨把键长撑匀
  if (n <= 40) {
    const seen = new Set(frames);
    for (const r of [...sys.rings, ...envelopes(sys.rings)].sort(byLen).slice(0, 10)) {
      if (seen.has(r) || frames.some(f => f.length === r.length && f.every(a => r.includes(a)))) continue;
      const a = arcTemplate(sys, r), t = tutte(sys.atoms, adjL, r);
      opts.push(a, relax(a), t, relax(t));
      plane.push(a, t);
      for (const sg of [1, -1]) { const k = bend(t, sg); if (k) { opts.push(k); plane.push(k); } }
    }
  }
  // 取代基要有地方放：在每个带环外取代基的原子的环外空隙里放“虚拟取代基”，与环系原子 / 彼此太近就加分
  const ext = sys.atoms.map(a => adjL[a].filter(b => !sys.atoms.includes(b)).length);
  const subScore = pos => {
    let s = 0;
    const virt = [];
    sys.atoms.forEach((a, k) => {
      if (!ext[k]) return;
      const nb = adjL[a].filter(b => sys.atoms.includes(b)).map(b => pos.get(b));
      const cents = sys.rings.filter(r => r.includes(a)).map(r => ({ x: r.reduce((t, b) => t + pos.get(b).x, 0) / r.length, y: r.reduce((t, b) => t + pos.get(b).y, 0) / r.length }));
      const gp = bestGap(pos.get(a), nb, cents);
      if (gp.score < gp.size - 1) s += 30 * ext[k];
      for (let t = 1; t <= ext[k]; t++) { const g = gp.start + gp.size * t / (ext[k] + 1); virt.push({ a, p: { x: pos.get(a).x + Math.cos(g), y: pos.get(a).y + Math.sin(g) } }); }
    });
    const hit = d => (d < 0.6 ? 100 + 200 * (0.6 - d) : d < 0.9 ? 60 * (0.9 - d) : 0);
    virt.forEach((v, i) => {
      for (const b of sys.atoms) if (b !== v.a) s += hit(gdist(v.p, pos.get(b)));
      for (let j = i + 1; j < virt.length; j++) s += hit(gdist(v.p, virt[j].p));
    });
    return s;
  };
  const rate = pos => ({ pos, score: systemScore(pos, sys.atoms, sb, sys.rings, ctx) + subScore(pos) });
  if (prism && prism.textbook) return [rate(prism)];
  // 只去掉形状完全相同的（旋转 / 平移 / 镜像后重合的，用原子两两距离判断；组装时还会再试旋转和镜像）。
  // 对称的环系里分数相同、形状不同的候选，放上取代基后可能大不一样，要保留
  const sig = pos => { const q = sys.atoms.map(a => pos.get(a)), t = []; for (let i = 0; i < q.length; i++) for (let j = i + 1; j < q.length; j++) t.push(Math.round(gdist(q[i], q[j]) * 20)); return t.join(','); };
  const uniq = list => { const out = [], seen = new Set(); for (const c of list) { const g = sig(c.pos); if (!seen.has(g)) { seen.add(g); out.push(c); } } return out; };
  const byScore = (a, b) => a.score - b.score;
  // 没有交叉的起点只挑分数最好的几个来撑（全都撑一遍太慢：150 个原子的环系要好几秒）
  // Dense systems never enter guarded polishing. Skip its plane tests and
  // the second identical sort/deduplication pass in that case.
  if (!polishEnabled) return uniq(opts.map(rate).sort(byScore)).slice(0, 8);
  const flat = uniq(plane.filter(p => !hasCrossing(p)).map(rate).sort(byScore)).slice(0, 4);
  for (const c of flat) opts.push(tidy(c.pos), tidy(c.pos, true));
  const first = uniq(opts.map(rate).sort(byScore));
  // 排名靠前的几个再打磨一遍，与原样的一起重新排名
  // （没有交叉的也单独挑几个：交叉的候选磨完键长全是 1，不能让它们只因为键长好看就压过平面的）
  const top = [...first.slice(0, 6), ...first.filter(c => !hasCrossing(c.pos)).slice(0, 3)];
  let polished = [...new Set(top)].map(c => rate(polish(c.pos)));
  // 小环系（≤ 40 个原子）：没有交叉的再多磨两遍（二金刚烷第一遍磨完还有 1.5 倍长的键）
  if (n <= 40) polished = polished.concat(polished.filter(c => !hasCrossing(c.pos)).map(c => rate(polish(polish(c.pos)))));
  return uniq([...first, ...polished].sort(byScore)).slice(0, 8);
}

// 棱柱类的笼（立方烷、五棱柱烷、六棱柱烷：两个 k 元环由 k 根键一一相连）：外圈正 k 边形，内圈小一号、转半个扇区。
// 内外圈半径之比取“最长键 / 最短键”最小的那个（同时让内圈顶点离外圈的边不太近），再缩放到键长的几何平均 = 1：
// 立方烷 0.72–1.39、五棱柱烷 0.74–1.35，平面、没有交叉。应力优化从对称的“方中方”出发转不出这一步，只能直接给出
function prismTemplate(sys, adjL) {
  const n = sys.atoms.length, k = n / 2, inS = new Set(sys.atoms);
  if (n % 2 || k < 4 || k > 8) return null;
  const nb = a => adjL[a].filter(b => inS.has(b));
  if (sys.atoms.some(a => nb(a).length !== 3)) return null;
  for (const outer of sys.rings) {
    if (outer.length !== k) continue;
    const inO = new Set(outer), match = outer.map(a => nb(a).filter(b => !inO.has(b)));
    if (match.some(m => m.length !== 1)) continue;
    const inner = match.map(m => m[0]);
    if (new Set(inner).size !== k || !inner.every((a, i) => nb(a).includes(inner[(i + 1) % k]))) continue;
    const sn = Math.sin(Math.PI / k), cs = Math.cos(Math.PI / k);
    if (k === 4) {
      // 立方烷：课本上的“方中方”，内外两个正方形同向、四根键沿对角线相连。内圈边长 = 连接键长（q = √2 − 1）时
      // 最长键 / 最短键最小（2.41），内圈顶点离外圈的边 0.53 个键长；再缩放到键长的几何平均 = 1
      const q = Math.SQRT2 - 1, g = Math.cbrt(2 * sn * (2 * sn * q) * (1 - q)), R = 1 / g, pos = new Map();
      outer.forEach((a, i) => { const t = -Math.PI / 4 + Math.PI / 2 * i; pos.set(a, { x: R * Math.cos(t), y: R * Math.sin(t) }); });
      inner.forEach((a, i) => { const t = -Math.PI / 4 + Math.PI / 2 * i; pos.set(a, { x: R * q * Math.cos(t), y: R * q * Math.sin(t) }); });
      pos.textbook = true;
      return pos;
    }
    let best = null;
    for (let q = 0.3; q <= 0.95 + 1e-9; q += 0.005) {
      const a = 2 * sn, b = 2 * sn * q, sp = Math.sqrt(1 + q * q - 2 * q * cs), hi = Math.max(a, b, sp), lo = Math.min(a, b, sp);
      if (cs - q < 0.12 * a) continue;
      if (!best || hi / lo < best.ratio - 1e-12) best = { q, ratio: hi / lo, g: Math.sqrt(hi * lo) };
    }
    if (!best) return null;
    const R = 1 / best.g, pos = new Map(), th0 = -Math.PI / 2;
    outer.forEach((a, i) => { const t = th0 + 2 * Math.PI * i / k; pos.set(a, { x: R * Math.cos(t), y: R * Math.sin(t) }); });
    inner.forEach((a, i) => { const t = th0 + 2 * Math.PI * i / k + Math.PI / k; pos.set(a, { x: R * best.q * Math.cos(t), y: R * best.q * Math.sin(t) }); });
    return pos;
  }
  return null;
}

// 从 c 看出去、在 nbPts 方向之间找最大的空隙；落在环内部（含某个环心方向）的空隙不要，除非别无选择
function bestGap(c, nbPts, ringCentres) {
  const dirs = nbPts.map(p => gnorm(gang(c, p))).sort((a, b) => a - b);
  const inner = ringCentres.map(p => gnorm(gang(c, p)));
  let best = null;
  for (let k = 0; k < dirs.length; k++) {
    const a = dirs[k], b = k + 1 < dirs.length ? dirs[k + 1] : dirs[0] + 2 * Math.PI, size = dirs.length === 1 ? 2 * Math.PI : b - a;
    const isInner = inner.some(t => { const u = gnorm(t - a); return u > 1e-6 && u < size - 1e-6; });
    const score = size - (isInner ? 10 : 0);
    if (!best || score > best.score + 1e-9) best = { start: a, size, score };
  }
  return best;
}

// 一个连通分量的坐标
function layoutComponent(mol) {
  const n = mol.atoms.length;
  if (n === 1) return [{ x: 0, y: 0 }];
  const adj = adjacency(mol), bonds = mol.bonds;
  const rings = sssr(mol), systems = ringSystems(rings);
  const sysOf = new Array(n).fill(-1);
  systems.forEach((s, k) => s.atoms.forEach(a => { sysOf[a] = k; }));
  const ringsOf = Array.from({ length: n }, () => []);
  rings.forEach(r => r.forEach(a => ringsOf[a].push(r)));
  const lin = linearCenters(bonds, adj);
  // 分子越大，拼装、去拥挤本身越费时，留给环系候选的工作量按 (40 / n)² 缩小
  const share = Math.min(1, (40 / n) ** 2);
  const ctx = { deg: adj.map(l => l.length), plain: mol.atoms.map(a => a.el === 'C' && !a.isotope), work: { left: WORK * share }, stress: { left: STRESS_WORK * share } };
  systems.forEach(s => { s.cands = placeSystem(s, adj, bonds, ctx); });
  const maxSys = Math.max(0, ...systems.map(s => s.atoms.length));
  // 去掉 i 之后从 j 能走到的原子数（子树大小）
  const weight = (i, j) => {
    const seen = new Uint8Array(n); seen[i] = 1; seen[j] = 1;
    const q = [j];
    for (let k = 0; k < q.length; k++) for (const v of adj[q[k]]) if (!seen[v]) { seen[v] = 1; q.push(v); }
    return q.length;
  };
  const bonded = new Set(bonds.map(b => Math.min(b.a, b.b) * n + Math.max(b.a, b.b)));
  const total = (P, choice) => {
    let s = systems.reduce((t, sys, k) => t + sys.cands[choice[k]].score, 0) + xpen(maxSys) * crossings(P, bonds);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (bonded.has(i * n + j) || (sysOf[i] >= 0 && sysOf[i] === sysOf[j])) continue;
      const d = gdist(P[i], P[j]);
      if (d < 0.6) s += 100 + 200 * (0.6 - d); else if (d < 0.85) s += 40 * (0.85 - d);
    }
    return s;
  };
  const assemble = choice => {
    const P = new Array(n).fill(null), turn = new Array(n).fill(0), queue = [];
    const placedPts = () => P.filter(Boolean);
    const ringCentresAt = i => ringsOf[i].map(r => ({ x: r.reduce((s, a) => s + P[a].x, 0) / r.length, y: r.reduce((s, a) => s + P[a].y, 0) / r.length }));
    // 把环系 k 整体放下：原子 j 落在 at，j 的环外方向指向 back（弧度，从 j 指回父原子）
    const putSystem = (k, j, at, back) => {
      const sys = systems[k], tpl = sys.cands[choice[k]].pos;
      const tj = tpl.get(j), nbs = adj[j].filter(b => sysOf[b] === k).map(b => tpl.get(b));
      const cents = ringsOf[j].map(r => ({ x: r.reduce((s, a) => s + tpl.get(a).x, 0) / r.length, y: r.reduce((s, a) => s + tpl.get(a).y, 0) / r.length }));
      const gp = bestGap(tj, nbs, cents), exit = gp.start + gp.size / 2;
      const others = placedPts();
      let best = null;
      for (const mir of [false, true]) {
        // 镜像：沿 exit 方向的轴翻转，exit 方向不变
        const pts = sys.atoms.map(a => {
          let x = tpl.get(a).x - tj.x, y = tpl.get(a).y - tj.y;
          if (mir) { const c2 = Math.cos(2 * exit), s2 = Math.sin(2 * exit); [x, y] = [x * c2 + y * s2, x * s2 - y * c2]; }
          const t = back - exit, c = Math.cos(t), s = Math.sin(t);
          return { x: at.x + x * c - y * s, y: at.y + x * s + y * c };
        });
        const p = crowd(pts, others);
        if (!best || p < best.p - 1e-9) best = { p, pts };
      }
      sys.atoms.forEach((a, t) => { P[a] = best.pts[t]; });
      for (const a of sys.atoms) queue.push(a);
    };
    if (systems.length) {
      let root = 0;
      systems.forEach((s, k) => { if (s.atoms.length > systems[root].atoms.length) root = k; });
      const tpl = systems[root].cands[choice[root]].pos;
      systems[root].atoms.forEach(a => { P[a] = { ...tpl.get(a) }; queue.push(a); });
    } else {
      // 无环：从最长链（两次 BFS 求出的伪直径）的一端出发
      const far = s => { const D = new Array(n).fill(-1), q = [s]; D[s] = 0; for (let k = 0; k < q.length; k++) for (const v of adj[q[k]]) if (D[v] < 0) { D[v] = D[q[k]] + 1; q.push(v); } let b = s; for (let i = 0; i < n; i++) if (D[i] > D[b]) b = i; return b; };
      const root = far(far(0));
      P[root] = { x: 0, y: 0 }; queue.push(root);
    }
    const D30 = Math.PI / 6, D60 = Math.PI / 3;
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi];
      const todo = adj[i].filter(j => !P[j]);
      if (!todo.length) continue;
      const done = adj[i].filter(j => P[j]);
      todo.sort((a, b) => weight(i, b) - weight(i, a) || a - b);
      const k = todo.length, out = []; // [方向, 锯齿符号]
      if (done.length === 0) {
        for (let t = 0; t < k; t++) out.push([-D30 + t * 2 * Math.PI / k, -1]);
      } else if (done.length === 1) {
        const tin = gang(P[i], P[done[0]]), fwd = tin + Math.PI;
        let sg = -turn[i];
        if (!sg) {
          // 不知道上一段往哪边拐（环上取代基、链的起点）：试两边，取不挤的；一样挤就取 +1
          const probe = s => crowd([{ x: P[i].x + Math.cos(fwd + s * D60), y: P[i].y + Math.sin(fwd + s * D60) }], placedPts());
          sg = probe(-1) < probe(1) - 1e-9 ? -1 : 1;
        }
        if (k === 1) out.push(lin[i] ? [fwd, turn[i] || sg] : [fwd + sg * D60, sg]);
        else if (k === 2) out.push([fwd + sg * D60, sg], [fwd - sg * D60, -sg]);
        else if (k === 3) out.push([fwd, 0], [tin + Math.PI / 2, 0], [tin - Math.PI / 2, 0]);
        else for (let t = 1; t <= k; t++) out.push([tin + t * 2 * Math.PI / (k + 1), 0]);
      } else {
        const gp = bestGap(P[i], done.map(j => P[j]), ringCentresAt(i));
        for (let t = 1; t <= k; t++) out.push([gp.start + gp.size * t / (k + 1), 0]);
      }
      todo.forEach((j, t) => {
        const [g, sg] = out[t], at = { x: P[i].x + Math.cos(g), y: P[i].y + Math.sin(g) };
        if (sysOf[j] >= 0) putSystem(sysOf[j], j, at, g + Math.PI);
        else { P[j] = at; turn[j] = sg; queue.push(j); }
      });
    }
    resolveClashes(P, adj, bonds, sysOf, n, lin);
    return P;
  };
  // 先用每个环系最好的模板；整体仍拥挤时，逐个环系换用备选模板（桥环的取代基可能换个外框就有地方放）。
  // 每次重新拼装都是 O(n²) 起步，原子多时限制重拼的次数（按原子数定，结果确定）
  let choice = systems.map(() => 0), P = assemble(choice);
  let best = systems.some(s => s.cands.length > 1) ? total(P, choice) : 0;
  let tries = n <= 40 ? 64 : n <= 80 ? 12 : 4;
  if (best >= 1) {
    systems.forEach((s, k) => {
      for (let c = 1; c < s.cands.length && tries > 0; c++, tries--) {
        const ch = choice.slice(); ch[k] = c;
        const Q = assemble(ch), sc = total(Q, ch);
        if (sc < best - 1e-6) { best = sc; P = Q; choice = ch; }
      }
    });
  }
  bendStraight(P, adj, bonds, lin, ctx);
  return orient(P);
}

// ───────── 拉直的 sp3 原子 ─────────
// 只连两个原子、不写元素符号的碳（CH2 桥、链上的 CH2），键角接近 180° 时两根键连成一条线，读者数不出这个原子
// （双环[3.3.1]壬烷会和十氢萘一模一样）。最后再查一遍：超过 165° 的，沿两个邻居连线的法向推出去，
// 键角约 145°；两侧、两种推出距离都试，只接受不新增交叉、不贴近别的原子 / 键的那个（都不行就留着）。
function bendStraight(P, adj, bonds, lin, ctx) {
  const n = P.length, LIM = Math.PI * 165 / 180;
  const angleAt = i => { const [a, b] = adj[i]; let t = Math.abs(gang(P[i], P[a]) - gang(P[i], P[b])); return t > Math.PI ? 2 * Math.PI - t : t; };
  const bondedTo = (i, k) => adj[i].includes(k);
  // 原子 i 放在 q 时：它两根键与别的键的交叉数、离别的原子 / 键（别的原子离它的键）最近的距离
  const local = (i, q) => {
    let c = 0, near = Infinity;
    for (const j of adj[i]) {
      for (const b of bonds) {
        if (b.a === i || b.b === i || b.a === j || b.b === j) continue;
        if (segCross(q, P[j], P[b.a], P[b.b])) c++;
      }
      for (let k = 0; k < n; k++) if (k !== i && k !== j) near = Math.min(near, dSegXY(P[k].x, P[k].y, q.x, q.y, P[j].x, P[j].y) * 1.6);
    }
    for (let k = 0; k < n; k++) if (k !== i && !bondedTo(i, k)) near = Math.min(near, gdist(q, P[k]));
    for (const b of bonds) if (b.a !== i && b.b !== i) near = Math.min(near, dSegXY(q.x, q.y, P[b.a].x, P[b.a].y, P[b.b].x, P[b.b].y) * 1.6);
    return { c, near };
  };
  for (let i = 0; i < n; i++) {
    if (adj[i].length !== 2 || lin[i] || !ctx.plain[i] || angleAt(i) <= LIM) continue;
    const [a, b] = adj[i], d = gdist(P[a], P[b]);
    if (d < 1e-6) continue;
    const ux = (P[b].x - P[a].x) / d, uy = (P[b].y - P[a].y) / d, t = (P[i].x - P[a].x) * ux + (P[i].y - P[a].y) * uy;
    const foot = { x: P[a].x + ux * t, y: P[a].y + uy * t }, h = (d / 2) * Math.tan(Math.PI * 17.5 / 180);
    const now = local(i, P[i]);
    let best = null;
    for (const f of [1, 0.75, 0.5]) for (const s of [1, -1]) {
      const q = { x: foot.x - uy * s * h * f, y: foot.y + ux * s * h * f }, r = local(i, q);
      // 弯得少（f = 0.5，约 162°）时允许离得更近一点：挤在笼子中间的桥原子往哪边弯都会靠近别的原子
      if (r.c > now.c || r.near < Math.min(f < 0.6 ? 0.6 : 0.75, now.near)) continue;
      const key = r.c * 100 - Math.min(r.near, 0.85) - f * 0.1;
      if (!best || key < best.key - 1e-9) best = { key, q };
    }
    if (best) P[i] = best.q;
  }
}

// ───────── 拥挤处理 ─────────
function clashScore(P, bonds, bonded, n) {
  let s = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (bonded.has(i * n + j)) continue;
    const d2 = (P[i].x - P[j].x) ** 2 + (P[i].y - P[j].y) ** 2;
    s += 1 / Math.max(d2, 1e-4);
  }
  return s + 50 * crossings(P, bonds);
}
function crossings(P, bonds) {
  // 先比外接矩形，绝大多数键对在这里就排除了（去拥挤时这里要算上百次）
  const m = bonds.length, X0 = new Float64Array(m), X1 = new Float64Array(m), Y0 = new Float64Array(m), Y1 = new Float64Array(m);
  bonds.forEach((b, k) => { const p = P[b.a], q = P[b.b]; X0[k] = Math.min(p.x, q.x); X1[k] = Math.max(p.x, q.x); Y0[k] = Math.min(p.y, q.y); Y1[k] = Math.max(p.y, q.y); });
  let c = 0;
  for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) {
    if (X0[i] > X1[j] || X0[j] > X1[i] || Y0[i] > Y1[j] || Y0[j] > Y1[i]) continue;
    const p = bonds[i], q = bonds[j];
    if (p.a === q.a || p.a === q.b || p.b === q.a || p.b === q.b) continue;
    if (segCross(P[p.a], P[p.b], P[q.a], P[q.b])) c++;
  }
  return c;
}
function clashPairs(P, bonded, n, lim) {
  const out = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (Math.abs(P[i].x - P[j].x) >= lim || Math.abs(P[i].y - P[j].y) >= lim) continue;
    if (bonded.has(i * n + j)) continue;
    const d = gdist(P[i], P[j]);
    if (d < lim) out.push([i, j, d]);
  }
  return out.sort((a, b) => a[2] - b[2]);
}

function resolveClashes(P, adj, bonds, sysOf, n, lin) {
  const bonded = new Set(bonds.map(b => Math.min(b.a, b.b) * n + Math.max(b.a, b.b)));
  const bad = () => clashPairs(P, bonded, n, 0.8).length > 0 || crossings(P, bonds) > 0;
  if (!bad()) return;
  // 1) 绕非环键翻转
  const flags = ringBondFlags(n, adj, bonds);
  const acyclic = new Set(bonds.filter((b, k) => !flags[k]).map(b => Math.min(b.a, b.b) * n + Math.max(b.a, b.b)));
  const side = (a, b) => { const seen = new Uint8Array(n); seen[a] = 1; seen[b] = 1; const q = [b]; for (let k = 0; k < q.length; k++) for (const v of adj[q[k]]) if (!seen[v]) { seen[v] = 1; q.push(v); } return q; };
  const path = (s, t) => { const par = new Array(n).fill(-2); par[s] = -1; const q = [s]; for (let k = 0; k < q.length && par[t] === -2; k++) for (const v of adj[q[k]]) if (par[v] === -2) { par[v] = q[k]; q.push(v); } const p = []; for (let x = t; x >= 0; x = par[x]) p.push(x); return p; };
  let cur = clashScore(P, bonds, bonded, n);
  // 每试翻一次都要 O(n² + 键数²) 重新打分：原子多时限制试翻的总次数（小分子远远用不完）
  let budget = Math.max(60, Math.floor(6e6 / (n * n + bonds.length * bonds.length)));
  for (let round = 0; round < 40 && budget > 0; round++) {
    const pairs = clashPairs(P, bonded, n, 0.8).slice(0, 12);
    const axes = new Set();
    for (const [i, j] of pairs) { const p = path(i, j); for (let k = 0; k + 1 < p.length; k++) { const a = Math.min(p[k], p[k + 1]), b = Math.max(p[k], p[k + 1]); if (acyclic.has(a * n + b)) axes.add(a * n + b); } }
    if (!axes.size && crossings(P, bonds)) for (const key of acyclic) axes.add(key);
    let best = null;
    for (const key of axes) {
      if (budget-- <= 0) break;
      const a = Math.floor(key / n), b = key % n;
      let s = side(a, b);
      if (s.length * 2 > n) s = side(b, a);
      const o = s[0] === b ? a : b, piv = P[o], ax = P[s[0]], ux = ax.x - piv.x, uy = ax.y - piv.y, ul = Math.hypot(ux, uy) || 1;
      const cx = ux / ul, cy = uy / ul, save = s.map(v => P[v]);
      for (const v of s) { const dx = P[v].x - piv.x, dy = P[v].y - piv.y, t = dx * cx + dy * cy; P[v] = { x: piv.x + 2 * t * cx - dx, y: piv.y + 2 * t * cy - dy }; }
      const sc = clashScore(P, bonds, bonded, n);
      s.forEach((v, t) => { P[v] = save[t]; });
      if (sc < cur - 1e-6 && (!best || sc < best.sc)) best = { sc, s, piv, cx, cy };
    }
    if (!best) break;
    for (const v of best.s) { const dx = P[v].x - best.piv.x, dy = P[v].y - best.piv.y, t = dx * best.cx + dy * best.cy; P[v] = { x: best.piv.x + 2 * t * best.cx - dx, y: best.piv.y + 2 * t * best.cy - dy }; }
    cur = best.sc;
    if (!bad()) return;
  }
  if (clashPairs(P, bonded, n, 0.6).length === 0 && crossings(P, bonds) === 0) return;
  // 2) 只推不拉的应力优化：键长 1；同一环系内的距离保持模板；隔一个原子的按理想键角（sp 180°、四个邻居 90°、其余 120°）；
  //    其余原子对只要求不近于 min(1.2, 0.866·拓扑距离 + 0.134)
  const T = [], W = [], one = [];
  const G = bfsAll(adj);
  for (let i = 0; i < n; i++) {
    T.push(new Array(n).fill(0)); W.push(new Array(n).fill(0)); one.push(new Array(n).fill(false));
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const same = sysOf[i] >= 0 && sysOf[i] === sysOf[j];
      if (same) T[i][j] = gdist(P[i], P[j]);
      else if (G[i][j] === 1) T[i][j] = 1;
      else if (G[i][j] === 2) {
        const mid = adj[i].find(k => adj[j].includes(k));
        T[i][j] = lin[mid] ? 2 : adj[mid].length >= 4 ? Math.SQRT2 : Math.sqrt(3);
      } else { T[i][j] = Math.min(1.2, 0.866 * G[i][j] + 0.134); W[i][j] = 2; one[i][j] = true; continue; }
      W[i][j] = 4 / (T[i][j] * T[i][j]);
    }
  }
  const before = P.map(p => ({ ...p })), sc0 = clashScore(P, bonds, bonded, n);
  // 每轮 O(n²)：原子多时少迭代几轮（100 个原子以上 200 → 100）
  stressRelax(P, T, W, n > 100 ? 100 : 200, one);
  if (clashScore(P, bonds, bonded, n) > sc0) before.forEach((p, k) => { P[k] = p; });
}

// 主轴水平（按 30° 取整，近似各向同性时不转）；第一个原子放在左上；保证结果确定
function orient(P) {
  const n = P.length, cx = P.reduce((s, p) => s + p.x, 0) / n, cy = P.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of P) { const dx = p.x - cx, dy = p.y - cy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const aniso = Math.hypot(sxx - syy, 2 * sxy) / ((sxx + syy) || 1);
  let th = 0;
  if (aniso > 0.15) th = Math.round(0.5 * Math.atan2(2 * sxy, sxx - syy) / (Math.PI / 6)) * (Math.PI / 6);
  const c = Math.cos(-th), s = Math.sin(-th);
  let Q = P.map(p => ({ x: (p.x - cx) * c - (p.y - cy) * s, y: (p.x - cx) * s + (p.y - cy) * c }));
  if (Q[0].x > 1e-6) Q = Q.map(p => ({ x: -p.x, y: p.y }));
  if (Q.length > 1 && Q[0].y > 0.001) Q = Q.map(p => ({ x: p.x, y: -p.y }));
  return Q.map(p => ({ x: Math.abs(p.x) < 1e-9 ? 0 : p.x, y: Math.abs(p.y) < 1e-9 ? 0 : p.y }));
}

// 给 mol.atoms 写入 x / y（单位：键长，y 向下）。已有坐标（mol.coords）的不动，但必须是有限数。
export function layout(mol) {
  if (mol.coords || (mol.atoms.length && mol.atoms.every(a => a.x != null && a.y != null))) {
    mol.atoms.forEach((a, i) => {
      if (!Number.isFinite(+a.x) || !Number.isFinite(+a.y)) throw new ChemError(`第 ${i} 个原子（${a.el}）的坐标不是有限数：x = ${a.x}，y = ${a.y}`);
      a.x = +a.x; a.y = +a.y;
    });
    mol.coords = true;
    return mol;
  }
  const comps = components(mol);
  let cursor = 0;
  for (const c of comps) {
    const sub = subMol(mol, c), P = layoutComponent(sub);
    const minX = Math.min(...P.map(p => p.x)), maxX = Math.max(...P.map(p => p.x));
    c.forEach((idx, k) => { mol.atoms[idx].x = P[k].x - minX + cursor; mol.atoms[idx].y = P[k].y; });
    cursor += maxX - minX + 1.6;
  }
  mol.coords = true;
  return mol;
}

export function transform(mol, { rotate = 0, flipX = false, flipY = false } = {}) {
  const deg0 = rotate == null || rotate === '' ? 0 : Number(rotate);
  if (!Number.isFinite(deg0)) throw new ChemError(`rotate 必须是角度（数字），收到 ${JSON.stringify(rotate)}`);
  const r = deg0 * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  for (const a of mol.atoms) {
    const x = flipX ? -a.x : a.x, y = flipY ? -a.y : a.y;
    a.x = x * c - y * s; a.y = x * s + y * c;
  }
  return mol;
}
