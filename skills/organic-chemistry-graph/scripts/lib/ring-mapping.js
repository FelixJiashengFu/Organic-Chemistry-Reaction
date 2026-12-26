import { fragmentSymmetry } from './map-equivalence.js';

// A bounded proof pass for ring expansions/contractions. A collection of
// disjoint chordless cycles is sufficient. Neither a particular ring basis
// nor finding every cycle is required for correctness.
function ringBlocks(g) {
  const level = new Int16Array(g.atoms.length).fill(-1), path = [], blocks = [];
  const taken = new Uint8Array(level.length);
  let all = true;
  function dfs(i, parent) {
    level[i] = path.length;
    path.push(i);
    for (const j of g.adjacent[i]) {
      if (level[j] < 0) { dfs(j, i); continue; }
      if (j === parent || level[j] >= level[i]) continue;
      if (path.length - level[j] > 10) { all = false; continue; }
      const ring = path.slice(level[j]);
      if (ring.some(v => taken[v] || g.adjacent[v].filter(u => ring.includes(u)).length !== 2)) {
        all = false; continue;
      }
      for (const v of ring) taken[v] = 1;
      blocks.push(ring);
    }
    path.pop();
  }
  for (let i = 0; i < level.length; i++) if (level[i] < 0) dfs(i, -1);
  return { blocks, taken, all, covered: blocks.reduce((s, c) => s + c.length, 0) };
}

// For any complete bijection, insertion cost minus deletion cost equals
// the difference in total bond weights on the two sides. Thus we may charge
// deletions twice, insertions zero, and add the constant difference. The
// analogous shift for H counts lets us charge transfers at just one end.
// Both transformations are exact regardless of the number of molecules.
export function ringProjection(L, R, { gap, edit, atom, hWeight, accept }, budget) {
  const n = L.atoms.length;
  if (n < 6) return null;
  const left = ringBlocks(L), right = ringBlocks(R);
  const signature = x => x.blocks.map(b => b.length).sort().join();
  if (signature(left) === signature(right)) return null;
  const invert = left.covered < right.covered;
  const [A, B, selected] = invert ? [R, L, right] : [L, R, left];
  const target = invert ? left : right;
  if (selected.blocks.length < 2 || selected.covered < n / 2) return null;
  const weight = g => g.atoms.reduce((s, a, i) => {
    for (const j of g.adjacent[i]) if (i < j) s += gap(g.labels[i], g.labels[j]);
    return s + hWeight * a.h;
  }, 0);
  // The relaxed blocks can all prefer the very same intact target ring.
  // Distribute a replacement cost over its *vertices*, so even a path
  // borrowing just part of the ring pays its share. Each target atom is
  // used exactly once in every bijection: subtracting the total prices
  // below makes this score shift exact, even for a partially cut ring.
  const prices = new Uint16Array(n), used = new Uint8Array(n);
  for (const ring of target.blocks) {
    const m = ring.length;
    if (selected.blocks.filter(r => r.length === m).length <= target.blocks.filter(r => r.length === m).length) continue;
    const price = 2 * (gap(B.labels[ring[0]], B.labels[ring[1]]) + hWeight);
    ring.forEach((v, i) => { prices[v] = Math.floor(price / m) + Number(i < price % m); });
  }
  const atomCost = (x, y) => (invert ? atom(y, x) : atom(x, y)) +
    hWeight * (A.atoms[x].h - B.atoms[y].h) + prices[y];
  let floor = weight(B) - weight(A) - prices.reduce((a, b) => a + b, 0);

  // A ring with at most one broken edge embeds as a simple path in B.
  // Try each possible closing edge, counting an intact cycle just once.
  // Two or more cuts already cost twice the two smallest edge weights.
  function project(block, outsideCount) {
    const m = block.length, trail = new Int16Array(m);
    const costs = block.map((x, i) => gap(A.labels[x], A.labels[block[(i + 1) % m]]));
    const cheap = costs.slice().sort((a, b) => a - b);
    const twoCuts = 2 * (cheap[0] + cheap[1]);
    // If every DFS back edge gave a disjoint cycle, there cannot be
    // another simple cycle formed from those disjoint edge sets.
    const mayClose = !target.all || target.blocks.some(b => b.length === m);
    const external = block.map(x => A.adjacent[x].filter(v => !block.includes(v))
      .map(v => gap(A.labels[x], A.labels[v])).sort((a, b) => a - b));
    const lightest = external.flat().sort((a, b) => a - b);
    const outside = new Uint8Array(n);
    let min = twoCuts, needsLoss = false;
    const rows = [];
    function walk(start, step, cost) {
      if (step === m) {
        const last = (start + m - 1) % m;
        const close = B.edges[trail[last]][trail[start]];
        if (close && start !== 0) return;
        if (close) cost += edit(A.edges[block[last]][block[start]], close, costs[last]);
        else if (!start && mayClose) cost += 2 * costs[last];
        if (cost > min) return;
        // An external neighbor has to land outside the path. Charge
        // unavoidable missing incidences once per endpoint (at most twice
        // per lost external edge), ignoring identities for this relaxation.
        let missing = 0, distinct = 0;
        outside.fill(0);
        for (let s = 0; s < m; s++) if (external[s].length) {
          let available = 0;
          for (const v of B.adjacent[trail[s]]) if (!used[v]) {
            available++;
            if (!outside[v]) { outside[v] = 1; distinct++; }
          }
          for (let k = 0; k < external[s].length - available; k++) missing += external[s][k];
        }
        // Two attachment sites may lead to the same outside atom. A
        // bijection cannot use it twice for different source neighbors.
        let shortage = 0;
        for (let k = 0; k < outsideCount - distinct; k++) shortage += lightest[k];
        missing = Math.max(missing, shortage);
        cost += missing;
        if (cost > min || cost >= twoCuts) return;
        if (cost < min) { rows.length = 0; min = cost; needsLoss = false; }
        if (missing) needsLoss = true;
        rows.push(trail.slice());
        return;
      }
      const i = (start + step) % m, x = block[i], prev = (i + m - 1) % m;
      const options = step ? B.adjacent[trail[prev]] : B.byKind[A.kind[x]];
      for (const y of options) {
        if (--budget.left < 0) return;
        if (used[y] || A.kind[x] !== B.kind[y]) continue;
        let next = cost + atomCost(x, y);
        if (step) next += edit(A.edges[block[prev]][x], B.edges[trail[prev]][y], costs[prev]);
        if (next > min || next >= twoCuts) continue;
        used[y] = 1; trail[i] = y;
        walk(start, step + 1, next);
        used[y] = 0;
        if (budget.left < 0) return;
      }
    }
    for (let start = 0; start < m && budget.left > 0; start++) {
      walk(start, 0, start || !mayClose ? 2 * costs[(start + m - 1) % m] : 0);
    }
    // Only use a complete local proof. Otherwise the ordinary mapper runs.
    if (!rows.length || budget.left <= 0 || needsLoss) return null;
    return { min, rows };
  }

  // For a whole isolated component, two rows are interchangeable if a
  // rotation/reflection of the source cycle preserves every atom and edge
  // and induces identical product atoms and adjacency. Keep the full key
  // (not a hash). Only use it after checking availability at this depth.
  function wholeComponents(block, rows) {
    const m = block.length, permutations = [];
    for (let start = 0; start < m; start++) for (const dir of [1, -1]) {
      const p = block.map((_, i) => (start + dir * i + m) % m);
      if (block.every((v, i) => A.group[v] === A.group[block[p[i]]] &&
        A.edges[v][block[(i + 1) % m]] === A.edges[block[p[i]]][block[p[(i + 1) % m]]])) permutations.push(p);
    }
    const keys = new Map();
    for (const row of rows) {
      if (row.some(y => B.adjacent[y].some(j => !row.includes(j)))) continue;
      let smallest;
      for (const p of permutations) {
        let key = '';
        for (let i = 0; i < m; i++) {
          const v = row[p[i]];
          key += '/' + B.group[v].id + ':';
          for (let j = 0; j < i; j++) key += B.edges[v][row[p[j]]];
        }
        if (smallest === undefined || key < smallest) smallest = key;
      }
      keys.set(row, smallest);
    }
    return keys;
  }

  const blocks = [], cache = new Map();
  for (const cycle of selected.blocks) {
    // The relaxation only reads atom environments and cyclic edge orders.
    // Rotate to the same origin before looking up a shared cost table.
    const outside = new Set(cycle.flatMap(x => A.adjacent[x].filter(v => !cycle.includes(v))));
    const tokens = cycle.map((x, i) => A.group[x].id + ':' + A.edges[x][cycle[(i + 1) % cycle.length]]);
    let key, ring;
    for (let i = 0; i < cycle.length; i++) {
      const signature = outside.size + '|' + tokens.slice(i).concat(tokens.slice(0, i)).join('/');
      if (key === undefined || signature < key) { key = signature; ring = cycle.slice(i).concat(cycle.slice(0, i)); }
    }
    if (!cache.has(key)) {
      const proof = project(ring, outside.size);
      if (!proof) return null;
      if (!A.stereoIgnored && !B.stereoIgnored && !outside.size) proof.keys = wholeComponents(ring, proof.rows);
      cache.set(key, proof);
    }
    const proof = cache.get(key);
    floor += proof.min;
    blocks.push({ vertices: ring, rows: proof.rows, keys: proof.keys });
  }
  for (let i = 0; i < n; i++) if (!selected.taken[i]) {
    const options = B.byKind[A.kind[i]];
    budget.left -= options.length;
    if (budget.left <= 0) return null;
    const min = Math.min(...options.map(j => atomCost(i, j)));
    blocks.push({ vertices: [i], rows: options.filter(j => atomCost(i, j) === min).map(j => [j]) });
    floor += min;
  }
  // At the sum of local minima every block must attain its own minimum
  // and all external bonds must survive with unchanged orders. Join only
  // disjoint images satisfying those constraints, checking each link once.
  const placed = new Uint8Array(n), order = [];
  for (const block of blocks) block.degree = block.vertices.reduce((d, i) =>
    d + A.adjacent[i].filter(j => !block.vertices.includes(j)).length, 0);
  const queue = new Uint16Array(n), seen = new Uint32Array(n);
  let stamp = 0;
  function connected(graph, occupied, remaining) {
    if (!remaining) return true;
    let root = 0;
    while (occupied[root]) root++;
    queue[0] = root;
    seen[root] = ++stamp;
    let end = 1;
    for (let t = 0; t < end; t++) for (const j of graph.adjacent[queue[t]]) {
      if (occupied[j] || seen[j] === stamp) continue;
      queue[end++] = j;
      seen[j] = stamp;
    }
    return end === remaining;
  }
  let remaining = n;
  while (blocks.length) {
    let best = -1, links;
    for (let k = 0; k < blocks.length; k++) {
      const next = [];
      blocks[k].vertices.forEach((x, t) => {
        for (const y of A.adjacent[x]) if (placed[y]) next.push({ t, y, order: A.edges[x][y] });
      });
      if (best < 0 || next.length > links.length || (next.length === links.length &&
        (blocks[k].degree < blocks[best].degree || (blocks[k].degree === blocks[best].degree &&
        blocks[k].rows.length < blocks[best].rows.length)))) {
        best = k; links = next;
      }
    }
    const [block] = blocks.splice(best, 1);
    for (const x of block.vertices) placed[x] = 1;
    remaining -= block.vertices.length;
    const index = [];
    if (links.length) for (const row of block.rows) (index[row[links[0].t]] ??= []).push(row);
    order.push({ ...block, links, index, remaining, connectedRest: connected(A, placed, remaining) });
  }
  const p = new Int16Array(n), inverse = new Int16Array(n).fill(-1);
  const allowSymmetry = !A.stereoIgnored && !B.stereoIgnored;
  const fragmentBudget = { left: 100000 };
  let interchangeable;
  let found = false, stopped = false, collapsed = false;
  function join(k) {
    if (k === order.length) {
      found = true;
      stopped = accept(invert ? inverse : p, floor);
      return;
    }
    const { vertices, rows, links, index, remaining, connectedRest, keys } = order[k];
    const options = links.length ? B.adjacent[p[links[0].y]] : [-1];
    const tried = keys && new Set();
    const singletons = vertices.length === 1 && allowSymmetry && new Map();
    for (const port of options) {
      if (port >= 0 && (used[port] || !index[port])) continue;
      outer: for (const row of (port < 0 ? rows : index[port])) {
        if (--budget.left < 0) return;
        for (const e of links) if (B.edges[row[e.t]][p[e.y]] !== e.order) continue outer;
        for (const j of row) if (used[j]) continue outer;
        if (keys?.has(row)) {
          const key = keys.get(row);
          if (tried.has(key)) { collapsed = true; continue; }
          tried.add(key);
        }
        if (singletons && fragmentBudget.left > 0) {
          const group = B.group[row[0]], prev = singletons.get(group);
          if (prev !== undefined) {
            interchangeable ??= fragmentSymmetry(B, inverse, fragmentBudget);
            if (interchangeable(prev, row[0])) { collapsed = true; continue; }
          }
          singletons.set(group, row[0]);
        }
        for (let t = 0; t < row.length; t++) {
          used[row[t]] = 1; p[vertices[t]] = row[t]; inverse[row[t]] = vertices[t];
        }
        // Each remaining ring keeps at least a spanning path. A connected
        // remainder of A must therefore have a connected image in B.
        if (!connectedRest || connected(B, used, remaining)) join(k + 1);
        for (const j of row) { used[j] = 0; inverse[j] = -1; }
        if (stopped || budget.left < 0) return;
      }
    }
  }
  join(0);
  return found ? { truncated: stopped || budget.left < 0, collapsed } : null;
}
