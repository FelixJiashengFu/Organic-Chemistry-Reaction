// Before taking a branch, prove that two available product vertices can
// be exchanged while every assigned one stays fixed. Matching the free
// components rooted at u and v gives either an automorphism of one component
// or a swap of two disjoint ones (using the inverse for the return trip).
// Match the boundary bonds to their actual fixed vertices, not just colors.
export function fragmentSymmetry(g, reverse, budget) {
  const n = g.atoms.length, queue = new Uint16Array(n);
  const image = new Uint16Array(n), inverse = new Uint16Array(n);
  const seen = new Uint32Array(n), used = new Uint32Array(n);
  let stamp = 0;
  function match(x, y, head, end) {
    budget.left -= 1 + g.adjacent[x].length + g.adjacent[y].length;
    if (budget.left < 0 || g.group[x] !== g.group[y] || g.adjacent[x].length !== g.adjacent[y].length) return false;
    for (const a of g.adjacent[x]) {
      const b = reverse[a] !== -1 ? a : seen[a] === stamp ? image[a] : -1;
      if (b !== -1 && g.edges[x][a] !== g.edges[y][b]) return false;
    }
    for (const b of g.adjacent[y]) {
      const a = reverse[b] !== -1 ? b : used[b] === stamp ? inverse[b] : -1;
      if (a !== -1 && g.edges[x][a] !== g.edges[y][b]) return false;
    }
    seen[x] = used[y] = stamp;
    image[x] = y; inverse[y] = x;
    queue[end++] = x;
    // Input order may differ even for identical fragments. Try each
    // possible image of the next free neighbor. On budget exhaustion
    // fail closed: the assignment search retains both candidates.
    for (; head < end; head++) {
      const from = queue[head];
      for (const a of g.adjacent[from]) {
        if (reverse[a] !== -1 || seen[a] === stamp) continue;
        for (const b of g.adjacent[image[from]]) {
          if (budget.left <= 0) break;
          if (reverse[b] === -1 && used[b] !== stamp && match(a, b, head, end)) return true;
        }
        seen[x] = used[y] = 0;
        return false;
      }
    }
    return true;
  }
  return (u, v) => {
    stamp++;
    return !g.stereoIgnored && reverse[u] === -1 && reverse[v] === -1 && match(u, v, 0, 0);
  };
}

// A candidate ties each left atom i to a right atom p[i]. Two candidates
// describe the same change iff some permutation f preserves L and induces
// an automorphism p[i] -> q[f(i)] of R. Never merge on a fingerprint alone.
export function equivalentMappings(L, R, p, q, budget) {
  const n = L.atoms.length;
  if (n !== R.atoms.length || p.length !== n || q.length !== n || !Number.isSafeInteger(budget?.left)) return false;
  function spend(work) {
    if (budget.left < work) { budget.left = 0; return false; }
    budget.left -= work;
    return true;
  }
  if (!spend(n + 1)) return false;
  const inverseP = new Int32Array(n).fill(-1), inverseQ = new Int32Array(n).fill(-1), moved = [];
  let stereo = L.stereoIgnored || R.stereoIgnored;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = q[i];
    if (!Number.isInteger(a) || !Number.isInteger(b) || inverseP[a] !== -1 || inverseQ[b] !== -1) return false;
    inverseP[a] = inverseQ[b] = i;
    if (a !== b) moved.push(i);
    if (L.atoms[i].stereoMark || R.atoms[i].stereoMark) stereo = true;
  }
  if (!moved.length) return true;
  // The caller also excludes directional bonds, which are absent from edges.
  if (stereo) return false;

  const state = a => [a.el, a.isotope ?? '', a.h ?? 0, a.charge ?? 0, +!!a.aromatic, a.radical ?? ''].join(',');
  // Most ties swap equivalent ends of a single molecule or identical copies
  // of a fragment. Only edges incident to moved vertices can differ.
  function symmetry(g, vertex, image) {
    for (const k of moved) {
      const i = vertex(k), j = image(i);
      if (!spend(1 + g.adjacent[i].length) || state(g.atoms[i]) !== state(g.atoms[j])) return false;
      for (const v of g.adjacent[i]) if (g.edges[i][v] !== g.edges[j][image(v)]) return false;
    }
    return true;
  }
  if (symmetry(R, i => p[i], j => q[inverseP[j]]) || symmetry(L, i => i, i => inverseQ[p[i]])) return true;

  // Pull the product graph back onto the reactant indices. Each edge has an
  // ordered pair of bond types (0 absent, 1..4 ordinary, 5 aromatic).
  const edge = (map, i, j) => 8 * L.edges[i][j] + R.edges[map[i]][map[j]];
  function transition(map, inverse) {
    const adj = [], labels = [];
    let work = n;
    for (let i = 0; i < n; i++) {
      if (!spend(1 + L.adjacent[i].length + R.adjacent[map[i]].length)) return null;
      const ns = L.adjacent[i].slice();
      for (const j of R.adjacent[map[i]]) if (!L.edges[i][inverse[j]]) ns.push(inverse[j]);
      adj.push(ns);
      labels.push(state(L.atoms[i]) + '>' + state(R.atoms[map[i]]));
      work += ns.length;
    }
    return { map, adj, labels, work };
  }
  const a = transition(p, inverseP), b = transition(q, inverseQ);
  if (!a || !b) return false;

  // Shared, collision-free colors only restrict the candidate sets. A few
  // rounds suffice for pruning; even indistinguishable colors still require
  // the exact adjacency checks below.
  let bins, classes = 0;
  for (let round = 0; round <= 3; round++) {
    if (!spend(round ? a.work + b.work : 2 * n)) return false;
    const ids = new Map();
    for (const g of [a, b]) {
      g.labels = g.labels.map((label, i) => {
        const key = round ? label + '/' + g.adj[i].map(j => edge(g.map, i, j) + ':' + g.labels[j]).sort().join(',') : label;
        if (!ids.has(key)) ids.set(key, ids.size);
        return ids.get(key);
      });
    }
    bins = Array.from({ length: ids.size }, () => []);
    b.labels.forEach((color, j) => bins[color].push(j));
    const counts = bins.map(bin => bin.length);
    for (const color of a.labels) if (--counts[color] < 0) return false;
    if (ids.size === classes || ids.size === n) break;
    classes = ids.size;
  }
  // Start each connected component at a rare color, then follow neighbors
  // so most incompatible branches fail as soon as a vertex is considered.
  const choices = a.labels.map(color => bins[color]), order = [], seen = new Set();
  const priority = (i, j) => choices[i].length - choices[j].length || a.adj[j].length - a.adj[i].length;
  function grow(i) {
    if (seen.has(i)) return;
    seen.add(i); order.push(i);
    a.adj[i].sort(priority).forEach(grow);
  }
  [...choices.keys()].sort(priority).forEach(grow);
  const f = new Int32Array(n).fill(-1), rev = new Int32Array(n).fill(-1);
  function match(depth) {
    if (depth === n) return true;
    const i = order[depth];
    // A matched neighbor is also an exact constraint. In long chains
    // it has a much smaller domain than a whole repeated color class.
    let domain = choices[i];
    for (const k of a.adj[i]) if (f[k] >= 0 && b.adj[f[k]].length < domain.length) domain = b.adj[f[k]];
    for (const j of domain) {
      if (!spend(1)) return false;
      if (rev[j] !== -1 || a.labels[i] !== b.labels[j]) continue;
      if (!spend(1 + a.adj[i].length + b.adj[j].length)) return false;
      if (a.adj[i].some(k => f[k] >= 0 && edge(p, i, k) !== edge(q, j, f[k]))) continue;
      if (b.adj[j].some(k => rev[k] >= 0 && edge(q, j, k) !== edge(p, i, rev[k]))) continue;
      f[i] = j; rev[j] = i;
      if (match(depth + 1)) return true;
      f[i] = rev[j] = -1;
    }
    return false;
  }
  return match(0);
}
