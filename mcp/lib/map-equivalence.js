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
  const parent = new Uint16Array(n), cursor = new Uint16Array(n), discovered = new Uint32Array(n);
  function match(x, y) {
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
    return true;
  }
  return (u, v) => {
    stamp++;
    if (g.stereoIgnored || reverse[u] !== -1 || reverse[v] !== -1 || !match(u, v)) return false;
    // Discover the source component in BFS order, lazily. Every vertex
    // after the root must map next to the known image of its parent.
    queue[0] = u;
    if (n > 1) cursor[1] = 0;
    discovered[u] = stamp;
    let head = 0, end = 1, depth = 1;
    while (depth > 0 && budget.left > 0) {
      if (depth === end) {
        while (head < end) {
          const from = queue[head++];
          for (const x of g.adjacent[from]) if (reverse[x] === -1 && discovered[x] !== stamp) {
            discovered[x] = stamp;
            parent[end] = from;
            queue[end++] = x;
          }
          if (depth < end) break;
        }
        if (depth === end) return true;
      }
      const x = queue[depth], domain = g.adjacent[image[parent[depth]]];
      if (seen[x] === stamp) { seen[x] = 0; used[image[x]] = 0; }
      if (cursor[depth] === domain.length) { depth--; continue; }
      const y = domain[cursor[depth]++];
      if (reverse[y] === -1 && used[y] !== stamp && match(x, y)) {
        depth++;
        if (depth < n) cursor[depth] = 0;
      }
    }
    return false;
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
  const stack = [];
  for (const seed of [...choices.keys()].sort(priority)) {
    if (seen.has(seed)) continue;
    stack.push(seed);
    while (stack.length) {
      const i = stack.pop();
      if (seen.has(i)) continue;
      seen.add(i); order.push(i);
      a.adj[i].sort(priority);
      for (let k = a.adj[i].length - 1; k >= 0; k--) if (!seen.has(a.adj[i][k])) stack.push(a.adj[i][k]);
    }
  }
  const f = new Int32Array(n).fill(-1), rev = new Int32Array(n).fill(-1);
  const cursor = new Uint32Array(n);
  let depth = 0;
  while (depth >= 0 && depth < n) {
    const i = order[depth];
    if (f[i] >= 0) { rev[f[i]] = -1; f[i] = -1; }
    // Earlier assignments stay fixed while this cursor is active.
    let domain = choices[i];
    for (const k of a.adj[i]) if (f[k] >= 0 && b.adj[f[k]].length < domain.length) domain = b.adj[f[k]];
    while (cursor[depth] < domain.length) {
      const j = domain[cursor[depth]++];
      if (!spend(1)) return false;
      if (rev[j] !== -1 || a.labels[i] !== b.labels[j]) continue;
      if (!spend(1 + a.adj[i].length + b.adj[j].length)) return false;
      if (a.adj[i].some(k => f[k] >= 0 && edge(p, i, k) !== edge(q, j, f[k]))) continue;
      if (b.adj[j].some(k => rev[k] >= 0 && edge(q, j, k) !== edge(p, i, rev[k]))) continue;
      f[i] = j; rev[j] = i;
      break;
    }
    if (f[i] < 0) depth--;
    else if (++depth < n) cursor[depth] = 0;
  }
  return depth === n;
}
