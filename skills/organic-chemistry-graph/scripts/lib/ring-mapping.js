import { fragmentSymmetry } from './map-equivalence.js';

// A bounded proof pass for ring expansions/contractions. A collection of
// disjoint chordless cycles is sufficient. Neither a particular ring basis
// nor finding every cycle is required for correctness.
function ringBlocks(g) {
  const level = new Int16Array(g.atoms.length).fill(-1), path = [], blocks = [];
  const taken = new Uint8Array(level.length);
  let all = true;
  const cursor = new Uint16Array(level.length);
  for (let i = 0; i < level.length; i++) {
    if (level[i] >= 0) continue;
    path.push(i); level[i] = 0;
    while (path.length) {
      const x = path[path.length - 1];
      if (cursor[x] === g.adjacent[x].length) { path.pop(); continue; }
      const j = g.adjacent[x][cursor[x]++];
      if (level[j] < 0) { level[j] = path.length; path.push(j); continue; }
      if (j === path[path.length - 2] || level[j] >= level[x]) continue;
      if (path.length - level[j] > 10) { all = false; continue; }
      const ring = path.slice(level[j]);
      if (ring.some(v => taken[v] || g.adjacent[v].filter(u => ring.includes(u)).length !== 2)) {
        all = false; continue;
      }
      for (const v of ring) taken[v] = 1;
      blocks.push(ring);
    }
  }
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
    const outside = new Uint32Array(n);
    let tick = 0;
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
        tick++;
        for (let s = 0; s < m; s++) if (external[s].length) {
          let available = 0;
          for (const v of B.adjacent[trail[s]]) if (!used[v]) {
            available++;
            if (outside[v] !== tick) { outside[v] = tick; distinct++; }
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

  let collapsed = false;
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
      if (!A.stereoIgnored && !B.stereoIgnored && !outside.size) {
        proof.keys = wholeComponents(ring, proof.rows);
        // Identical whole-component images consume the same vertices in
        // every orientation. Keep one orientation per proven orbit here,
        // but defer swapping different copies until checking availability.
        const seen = new Set();
        proof.rows = proof.rows.filter(row => {
          const key = proof.keys.get(row);
          if (!key) return true;
          const id = Math.min(...row) + key;
          if (seen.has(id)) { collapsed = true; return false; }
          seen.add(id);
          return true;
        });
      }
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
  const order = [], blockOf = new Array(n);
  for (const [id, block] of blocks.entries()) {
    block.id = id;
    block.links = [];
    block.vertices.forEach((x, t) => { blockOf[x] = { block, t }; });
  }
  for (const block of blocks) block.degree = block.vertices.reduce((d, i) =>
    d + A.adjacent[i].filter(j => blockOf[j].block !== block).length, 0);
  const compare = (a, b) => b.links.length - a.links.length || a.degree - b.degree ||
    a.rows.length - b.rows.length || a.id - b.id;
  const seed = blocks.slice().sort(compare), frontier = new Set(), indexes = new Map();
  let first = 0, remaining = n;
  while (order.length < blocks.length) {
    let block;
    if (!frontier.size) {
      while (seed[first].placed) first++;
      block = seed[first++];
    } else {
      for (const next of frontier) if (!block || compare(next, block) < 0) block = next;
      frontier.delete(block);
    }
    block.placed = true;
    remaining -= block.vertices.length;
    block.remaining = remaining;
    for (const y of block.vertices) for (const x of A.adjacent[y]) {
      const { block: other, t } = blockOf[x];
      if (other.placed) continue;
      other.links.push({ t, y, order: A.edges[x][y] });
      frontier.add(other);
    }
    // A repeated environment shares both its path rows and its lookup by
    // entry vertex. Never materialize a rows x copies lookup table.
    if (block.links.length) {
      const t = block.links[0].t;
      if (!indexes.has(block.rows)) indexes.set(block.rows, []);
      const byPort = indexes.get(block.rows);
      if (!byPort[t]) {
        const index = byPort[t] = [];
        for (const row of block.rows) (index[row[t]] ??= []).push(row);
      }
      block.index = byPort[t];
    }
    order.push(block);
  }
  // Add vertices in reverse order to determine which source suffixes are
  // connected. Each component in such a suffix must retain a spanning path.
  const parent = new Int16Array(n).fill(-1);
  function root(x) {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  }
  let pieces = 0;
  for (let k = order.length - 1; k >= 0; k--) {
    order[k].connectedRest = pieces <= 1;
    for (const x of order[k].vertices) {
      parent[x] = x; pieces++;
      for (const y of A.adjacent[x]) if (parent[y] >= 0) {
        const a = root(x), b = root(y);
        if (a !== b) { parent[b] = a; pieces--; }
      }
    }
  }
  const queue = new Uint16Array(n), seen = new Uint32Array(n), cycle = new Uint16Array(n);
  if (target.all) target.blocks.forEach((block, i) => block.forEach(x => { cycle[x] = i + 1; }));
  let stamp = 0;
  function connected(row, remaining, previouslyConnected) {
    if (!remaining) return true;
    let first = -1, multiple = false, bridge = false;
    for (const x of row) for (const y of B.adjacent[x]) if (!used[y]) {
      if (first < 0) first = y;
      if (first !== y) multiple = true;
      // With a disjoint cycle basis, edges outside those cycles are
      // bridges. Two outside neighbors cannot reconnect around a bridge
      // after the connected row is removed.
      if (target.all && (!cycle[x] || cycle[x] !== cycle[y])) bridge = true;
      if (bridge && multiple) return false;
    }
    if (previouslyConnected && !multiple) return true;
    let start = 0;
    while (used[start]) start++;
    queue[0] = start;
    seen[start] = ++stamp;
    let end = 1;
    for (let t = 0; t < end; t++) for (const j of B.adjacent[queue[t]]) {
      if (used[j] || seen[j] === stamp) continue;
      queue[end++] = j;
      seen[j] = stamp;
    }
    return end === remaining;
  }
  const p = new Int16Array(n), inverse = new Int16Array(n).fill(-1);
  const allowSymmetry = !A.stereoIgnored && !B.stereoIgnored;
  const fragmentBudget = { left: 100000 };
  let interchangeable;
  let found = false, stopped = false;
  function prepare(block) {
    block.ports = block.links.length ? B.adjacent[p[block.links[0].y]] : [-1];
    block.cursor = block.port = 0;
    block.tried = block.keys && new Set();
    block.singletons = block.vertices.length === 1 && allowSymmetry && new Map();
  }
  function nextRow(block) {
    const { ports, rows, links, index, keys, tried, singletons } = block;
    while (block.port < ports.length) {
      const port = ports[block.port], list = port < 0 ? rows : index[port];
      if (!list || block.cursor === list.length || (port >= 0 && used[port])) {
        block.port++; block.cursor = 0;
        continue;
      }
      if (--budget.left < 0) return;
      const row = list[block.cursor++];
      if (links.some(e => B.edges[row[e.t]][p[e.y]] !== e.order) || row.some(j => used[j])) continue;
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
      return row;
    }
  }
  prepare(order[0]);
  for (let k = 0; k >= 0 && budget.left >= 0 && !stopped;) {
    const block = order[k];
    if (block.selected) {
      for (const j of block.selected) { used[j] = 0; inverse[j] = -1; }
      block.selected = null;
    }
    const row = nextRow(block);
    if (!row) { k--; continue; }
    block.selected = row;
    for (let t = 0; t < row.length; t++) {
      const x = block.vertices[t], y = row[t];
      used[y] = 1; p[x] = y; inverse[y] = x;
    }
    if (k + 1 === order.length) {
      found = true;
      stopped = accept(invert ? inverse : p, floor);
    } else if (!block.connectedRest || connected(row, block.remaining, k && order[k - 1].connectedRest)) {
      prepare(order[++k]);
    }
  }
  return found ? { truncated: stopped || budget.left < 0, collapsed } : null;
}
