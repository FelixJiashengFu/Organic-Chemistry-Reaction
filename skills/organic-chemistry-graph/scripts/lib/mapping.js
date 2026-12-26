// Bounded atom assignment for balanced reactions with no user-supplied maps.
// This compares endpoint graphs, not pathways or stereochemistry. The integer
// objective is a ranking heuristic, never a probability or an energy.
import { equivalentMappings, fragmentSymmetry } from './map-equivalence.js';
import { ringProjection } from './ring-mapping.js';

const MAP_ATOM_LIMIT = 256, MAP_SEARCH_LIMIT = 1000000, MAP_KEEP = 4;
const mappingWeights = [5, 1, 2, 6]; // attached H, charge, unpaired, aromatic
const mappingNotes = {
  provided: '',
  disabled: '已关闭自动原子映射。',
  invalid: '原子价态或已有映射号无效，未自动映射。',
  unbalanced: '反应式不守恒，请先补齐反应物和产物。',
  atom_inventory: '两侧显式原子的元素或同位素清单不同，请统一氢原子的写法。',
  size_limit: '自动映射每侧最多支持 256 个显式原子。',
  search_limit: '在搜索预算内无法确定最低代价的配对，请提供原子映射号。',
};

export function mappingInfo(reason, reaction = null, pairs = []) {
  return { source: reason === 'provided' ? 'provided' : 'none', reason, reaction, pairs,
    ambiguous: false, truncated: false, symmetryCollapsed: false, alternatives: [], note: mappingNotes[reason] };
}

function mappingGraph(mol, states, kinds) {
  const labels = mol.atoms.map(a => (a.isotope ?? '') + a.el);
  const kind = labels.map(label => {
    if (!kinds.has(label)) kinds.set(label, kinds.size);
    return kinds.get(label);
  });
  const edges = labels.map(() => new Uint8Array(labels.length));
  const adjacent = labels.map(() => []);
  for (const { a, b, order, aromatic } of mol.bonds) {
    // Ignore the arbitrary single/double placement of a lowercase aromatic ring.
    edges[a][b] = edges[b][a] = aromatic ? 5 : order;
    adjacent[a].push(b);
    adjacent[b].push(a);
  }
  // Group identical local environments so e.g. hundreds of methylene
  // carbons share their cost row. This never constrains atom identities.
  const groups = new Map(), byKind = Array.from(kinds, () => []);
  const group = mol.atoms.map((a, i) => {
    byKind[kind[i]].push(i);
    const values = [a.h, a.charge, states?.[i].unpaired ?? 0, +!!a.aromatic];
    const key = [kind[i], ...values, a.radical ?? '',
      ...adjacent[i].map(x => kind[x] + ':' + edges[i][x]).sort()].join('/');
    if (!groups.has(key)) {
      const shell = new Map();
      for (const x of adjacent[i]) shell.set(kind[x], (shell.get(kind[x]) || 0) + 1);
      groups.set(key, { id: groups.size, kind: kind[i], values, shell, count: 0 });
    }
    const g = groups.get(key);
    g.count++;
    return g;
  });
  return { atoms: mol.atoms, labels, kind, edges, adjacent, byKind, group, groups: [...groups.values()],
    stereoIgnored: !!mol.stereoIgnored };
}

// An explicit hydrogen transfer changes two H bonds. Scoring them like heavy
// bonds can favor a fictitious heavy-group migration over a hydride transfer.
function mappingGap(a, b) {
  return a.endsWith('H') || b.endsWith('H') ? 5 : 12;
}

// Changing an existing bond order costs less than replacing a heavy bond.
// Aromatic-vs-Kekulé comparisons must not depend on which
// of two equivalent alternating representations was used.
function mappingEdgeCost(a, b, gap) {
  if (a === b) return 0;
  if (!a || !b) return gap;
  if (a === 5 || b === 5) return 2;
  return Math.min(12, 4 * Math.abs(a - b));
}

// |a-b| is a sum of distances between successive levels crossed. Within
// each element/isotope pool at least |surplus| assignments have to cross
// that cut. Treating H, charge, unpaired electrons and aromaticity
// independently is a relaxation, even when their optima are incompatible.
function mappingCuts(left, right) {
  const cuts = [];
  for (let p = 0; p < mappingWeights.length; p++) {
    const delta = new Map();
    for (const side of [left, right]) for (const group of side) {
      const v = group.values[p];
      delta.set(v, (delta.get(v) || 0) + (side === left ? group.count : -group.count));
    }
    // Very many distinct charges (e.g. artificial metal inputs) would
    // need cubic storage. Score them directly when the pair is fixed.
    if (delta.size > 16) continue;
    let previous, surplus = 0;
    for (const level of [...delta.keys()].sort((a, b) => a - b)) {
      if (previous !== undefined) cuts.push({ p, level, surplus, weight: mappingWeights[p] * (level - previous) });
      surplus -= delta.get(level);
      previous = level;
    }
  }
  return cuts;
}

// A degree excess at a vertex cannot be repaired by any renumbering.
// Each missing edge can cover at most two excesses, and only an edge
// between two demanding vertices can cover two. Bound these independently
// for each element pair. This is useful for heavily branched skeletons.
function mappingDeficits(g, other, pool, side) {
  const excess = g.groups.map(a => {
    let required;
    for (const [k, count] of a.shell) {
      const d = count - other.capacity[a.kind][k];
      if (d <= 0) continue;
      const stats = pool[a.kind][k][side] ??= { sum: 0, max: 0, shared: 0 };
      stats.sum += d * a.count;
      stats.max = Math.max(stats.max, d);
      (required ??= new Map()).set(k, stats);
    }
    return required;
  });
  for (let i = 0; i < g.group.length; i++) {
    const required = excess[g.group[i].id];
    if (!required) continue;
    for (const j of g.adjacent[i]) if (j > i && required.has(g.kind[j]) && excess[g.group[j].id]?.has(g.kind[i])) {
      required.get(g.kind[j]).shared++;
    }
  }
}

// Edges fall into three disjoint sets: fixed-fixed (actual cost), fixed-free
// (surplus per fixed endpoint and free element), free-free (surplus per
// element pair). Splitting a pool with difference D into d and D-d raises
// the bound by |d| + |D-d| - |D|. At a leaf no relaxed buckets remain.
function mappingBounds(L, R) {
  const labels = L.byKind.map(ids => L.labels[ids[0]]);
  const pool = labels.map(() => []);
  let base = 0;
  for (const g of [L, R]) {
    g.capacity = labels.map(() => new Uint16Array(labels.length));
    g.open = g.group.map(({ shell }) => {
      const open = new Uint16Array(labels.length);
      for (const [key, count] of shell) open[key] = count;
      return open;
    });
    for (const a of g.groups) for (const [k, count] of a.shell) {
      g.capacity[a.kind][k] = Math.max(g.capacity[a.kind][k], count);
    }
    g.adjacent.forEach((ns, i) => {
      for (const j of ns) if (j > i) {
        const x = g.kind[i], y = g.kind[j];
        if (!pool[x][y]) pool[x][y] = pool[y][x] = { gap: mappingGap(labels[x], labels[y]), surplus: 0 };
        const bin = pool[x][y];
        bin.surplus += g === L ? 1 : -1;
      }
    });
  }
  mappingDeficits(L, R, pool, 'broken');
  mappingDeficits(R, L, pool, 'formed');
  let extra = 0;
  const required = s => s ? Math.max(s.max, Math.ceil(s.sum / 2), s.sum - s.shared) : 0;
  for (let x = 0; x < pool.length; x++) pool[x].forEach((bin, y) => {
    if (x > y) return;
    const d = bin.surplus;
    base += bin.gap * Math.abs(d);
    // Broken minus formed is d. An edit beyond the initial surplus
    // necessarily requires a compensating edit of the opposite kind.
    extra += 2 * bin.gap * Math.max(0, required(bin.broken) - Math.max(0, d),
      required(bin.formed) - Math.max(0, -d));
  });
  const rowMin = Array(L.groups.length).fill(Infinity), columnMin = Array(R.groups.length).fill(Infinity);
  const table = L.groups.map(() => []);
  for (let kind = 0; kind < labels.length; kind++) {
    const left = L.groups.filter(g => g.kind === kind), right = R.groups.filter(g => g.kind === kind);
    const cuts = mappingCuts(left, right);
    for (const cut of cuts) base += Math.abs(cut.surplus) * cut.weight;
    for (const a of left) {
      const row = table[a.id];
      for (const b of right) {
        let atomCost = 0, relaxed = 0, shell = 0;
        for (let p = 0; p < mappingWeights.length; p++) atomCost += mappingWeights[p] * Math.abs(a.values[p] - b.values[p]);
        const moves = [], bins = [];
        for (const cut of cuts) {
          const d = Number(a.values[cut.p] >= cut.level) - Number(b.values[cut.p] >= cut.level);
          if (d) { moves.push({ cut, d }); relaxed += cut.weight; }
        }
        for (const k of new Set([...a.shell.keys(), ...b.shell.keys()])) {
          const bin = pool[kind][k];
          bins.push({ bin, k });
          shell += bin.gap * Math.abs((a.shell.get(k) || 0) - (b.shell.get(k) || 0));
        }
        const star = 2 * atomCost + shell;
        rowMin[a.id] = Math.min(rowMin[a.id], star);
        columnMin[b.id] = Math.min(columnMin[b.id], star);
        row[b.id] = { moves, bins, atomCost, direct: atomCost - relaxed, rank: star + (a.values[3] === b.values[3] ? 0 : 96) };
      }
    }
  }
  return { base, floor: base + extra, pool, rows: L.group.map(a => table[a.id]),
    rowMin: L.group.map(a => rowMin[a.id]), columnMin: R.group.map(b => columnMin[b.id]) };
}

function mappingUpdate(L, R, i, j, entry, dir) {
  for (const { cut, d } of entry.moves) cut.surplus -= dir * d;
  for (const { bin, k } of entry.bins) bin.surplus -= dir * (L.open[i][k] - R.open[j][k]);
  for (const x of L.adjacent[i]) L.open[x][L.kind[i]] -= dir;
  for (const y of R.adjacent[j]) R.open[y][R.kind[j]] -= dir;
}

// Atom twins with exactly the same neighbors can be interchanged without
// altering either graph. Keep just the first unused member at each branch.
function mappingTwins(g) {
  const last = new Map();
  return g.atoms.map((a, i) => {
    const key = [g.group[i].id,
      ...g.adjacent[i].map(j => j + ':' + g.edges[i][j]).sort()].join('/');
    const previous = last.get(key);
    last.set(key, i);
    return previous ?? -1;
  });
}

// Pick a reproducible representative for equivalent labels: prefer edits at
// lower input locants. This convention is not chemical evidence and does not
// affect the score. Use both adjacency lists to include entirely new bonds.
function mappingLocants(L, R, p) {
  const n = p.length, edits = [], inverse = new Int16Array(n);
  p.forEach((j, i) => { inverse[j] = i; });
  for (let i = 0; i < n; i++) {
    for (const x of L.adjacent[i]) if (x > i && L.edges[i][x] !== R.edges[p[i]][p[x]]) edits.push(i * n + x);
    for (const y of R.adjacent[p[i]]) if (inverse[y] > i && !L.edges[i][inverse[y]]) edits.push(i * n + inverse[y]);
  }
  return edits.sort((a, b) => a - b);
}

function compareLocants(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

function assignmentSearch(L, R, projectRings) {
  const n = L.atoms.length;
  const { base, floor, pool, rows, rowMin, columnMin } = mappingBounds(L, R);
  const allowSymmetry = !L.stereoIgnored && !R.stereoIgnored;
  const twins = allowSymmetry ? mappingTwins(R) : Array(n).fill(-1);
  let hasSymmetry = twins.some(j => j >= 0);
  // Grow a connected frontier, starting with rare labels. This makes bond
  // disagreements visible early. Ties always follow the input atom order.
  const priority = L.group.map((g, i) => -Math.min(100, R.byKind[g.kind].length) * 4
    - Math.min(160, g.count * 2) + L.adjacent[i].length);
  const order = [];
  while (order.length < n) {
    let next = 0;
    for (let i = 1; i < n; i++) if (priority[i] > priority[next]) next = i;
    order.push(next);
    priority[next] = -Infinity;
    for (const x of L.adjacent[next]) priority[x] += 4096;
  }
  const star = Array(n + 1).fill(0);
  for (let k = n - 1; k >= 0; k--) star[k] = star[k + 1] + rowMin[order[k]];
  // The traversal order is fixed across branches. Cache its earlier
  // neighbors and reuse one candidate buffer per recursion depth.
  const depth = new Uint16Array(n);
  order.forEach((i, k) => { depth[i] = k; });
  const earlier = L.adjacent.map((ns, i) => ns.filter(x => depth[x] < depth[i]).map(x =>
    ({ x, order: L.edges[i][x], gap: pool[L.kind[i]][L.kind[x]].gap, y: -1, penalty: 0 })));
  const buffers = order.map(() => []);
  const byRank = (a, b) => a.rank - b.rank || a.j - b.j;
  const columnTotal = columnMin.reduce((s, c) => s + c, 0);
  const rootBound = Math.ceil(Math.max(floor, star[0] / 2, columnTotal / 2));
  const forward = new Int16Array(n).fill(-1), reverse = new Int16Array(n).fill(-1);
  let best = Infinity, solutions = [], overflow = false, exhausted = false, collapsed = false;
  const symmetryBudget = { left: 400000 };
  const fragmentBudget = { left: 400000 };
  let interchangeable;
  let budget = MAP_SEARCH_LIMIT;
  function record(solution, cost) {
    if (!solutions.length || cost < best) { best = cost; solutions = []; overflow = false; collapsed = hasSymmetry; }
    // Compare before applying the four-candidate cap. Never collapse on
    // equal cost, identical changed-site count or a fingerprint alone.
    const same = allowSymmetry ? solutions.findIndex(p => equivalentMappings(L, R, p, solution, symmetryBudget)) : -1;
    if (same >= 0) {
      collapsed = true;
      if (cost && compareLocants(mappingLocants(L, R, solution), mappingLocants(L, R, solutions[same])) < 0) {
        solutions[same] = Array.from(solution);
      }
      return false;
    }
    if (solutions.length < MAP_KEEP) solutions.push(Array.from(solution));
    else overflow = true;
    return overflow;
  }
  if (projectRings) {
    const limit = Math.floor(MAP_SEARCH_LIMIT / 4), projectionBudget = { left: limit };
    const projected = ringProjection(L, R, {
      gap: mappingGap, edit: mappingEdgeCost, atom: (i, j) => rows[i][R.group[j].id].atomCost,
      hWeight: mappingWeights[0], accept: record,
    }, projectionBudget);
    if (projected) return { solutions, best, method: 'ring_projection',
      truncated: projected.truncated, collapsed: projected.collapsed || collapsed };
    budget -= limit - Math.max(0, projectionBudget.left);
  }
  function visit(k, cost, lower, columns, atomExcess) {
    if (k === n) { record(forward, cost); return; }
    const i = order[k], kind = L.kind[i], choices = buffers[k], fixed = earlier[i];
    let count = 0;
    // If a missing bond at a fixed endpoint would exceed the whole
    // remaining allowance, only its product neighbors are candidates.
    let domain = R.byKind[kind];
    for (const edge of fixed) {
      const x = edge.x, y = forward[x];
      edge.y = y;
      edge.penalty = L.open[x][kind] <= R.open[y][kind] ? 2 * edge.gap : 0;
      if (cost + edge.penalty > best && R.adjacent[y].length < domain.length) domain = R.adjacent[y];
    }
    for (const j of domain) {
      if (reverse[j] !== -1 || R.kind[j] !== kind) continue;
      if (--budget < 0) { exhausted = true; return; }
      if (twins[j] >= 0 && reverse[twins[j]] === -1) continue;
      const entry = rows[i][R.group[j].id];
      let links = 0, next = cost + entry.direct, incident = 0;
      for (const { cut, d } of entry.moves) if (cut.surplus * d <= 0) next += 2 * cut.weight;
      const extra = atomExcess + (next - cost);
      if (next > best || floor + extra > best) continue;
      for (const edge of fixed) {
        const after = R.edges[j][edge.y];
        const edit = mappingEdgeCost(edge.order, after, edge.gap);
        links += edit;
        next += after ? edit : edge.penalty;
      }
      if (next > best) continue;
      for (const y of R.adjacent[j]) {
        const x = reverse[y];
        if (x < 0 || L.edges[i][x]) continue;
        const gap = pool[kind][R.kind[y]].gap;
        links += gap;
        if (R.open[y][kind] <= L.open[x][kind]) next += 2 * gap;
      }
      if (next > best) continue;
      for (const { bin, k: key } of entry.bins) {
        const d = L.open[i][key] - R.open[j][key];
        if (!d) continue;
        incident += bin.gap * Math.abs(d);
        next += bin.gap * (Math.abs(d) + Math.abs(bin.surplus - d) - Math.abs(bin.surplus));
      }
      // Remaining atom pairs must consume each unused row AND each unused
      // column. Each incident-edge bound counts both ends, hence the / 2.
      const bound = lower + 2 * entry.atomCost + links + incident;
      const min = Math.max(next, floor + extra, Math.ceil((bound + Math.max(star[k + 1], columns - columnMin[j])) / 2));
      // Explore ring-preserving candidates first, even if preserving a ring
      // requires editing its attachment. This affects order only, not score.
      if (min > best || (overflow && min === best)) continue;
      const rank = 3 * links + entry.rank;
      const c = choices[count];
      if (!c) choices.push({ j, next, bound, min, entry, extra, rank });
      else {
        c.j = j; c.next = next; c.bound = bound; c.min = min;
        c.entry = entry; c.extra = extra; c.rank = rank;
      }
      count++;
    }
    if (!count) return;
    if (count > 8) {
      choices.length = count;
      choices.sort(byRank);
    } else for (let t = 1; t < count; t++) {
      let s = t;
      const saved = choices[t];
      while (s && byRank(choices[s - 1], saved) > 0) { choices[s] = choices[s - 1]; s--; }
      choices[s] = saved;
    }
    let representatives;
    for (let t = 0; t < count; t++) {
      const c = choices[t];
      if (c.min > best || (overflow && c.min === best)) continue;
      if (allowSymmetry && count > 1 && fragmentBudget.left > 0) {
        representatives ??= new Map();
        const group = R.group[c.j], previous = representatives.get(group);
        if (previous !== undefined) {
          interchangeable ??= fragmentSymmetry(R, reverse, fragmentBudget);
          if (interchangeable(previous, c.j)) {
            hasSymmetry = collapsed = true;
            continue;
          }
        }
        representatives.set(group, c.j);
      }
      forward[i] = c.j; reverse[c.j] = i;
      mappingUpdate(L, R, i, c.j, c.entry, 1);
      visit(k + 1, c.next, c.bound, columns - columnMin[c.j], c.extra);
      mappingUpdate(L, R, i, c.j, c.entry, -1);
      reverse[c.j] = -1; forward[i] = -1;
      if (exhausted || (overflow && best === rootBound)) return;
      // Any zero-cost mapping is an isomorphism. Once a second permutation
      // is known, every other zero-cost solution is equivalent to it.
      if (allowSymmetry && !best && collapsed) return;
    }
  }
  // First search narrow score bands. For a local reaction at the end of a
  // long chain this prunes expensive chain permutations before the first leaf.
  // Widen only when the band has no solution. All passes share one budget.
  for (const allowance of [8, 20, 32, Infinity]) {
    best = rootBound + allowance;
    visit(0, base, 0, columnTotal, 0);
    if (solutions.length || exhausted) break;
  }
  // On budget exhaustion the best traversal seen may still be suboptimal.
  // Allow a partial enumeration only when the root bound certifies its cost.
  if (exhausted && best !== rootBound) return null;
  return { solutions, best, method: 'branch_and_bound', truncated: overflow || exhausted, collapsed };
}

// Independently sum the original, unshifted objective. This checks the
// certificate against the returned permutation, including a reverse search.
function mappingScore(L, R, p) {
  const result = { hydrogen: 0, charge: 0, unpaired: 0, aromatic: 0, broken: 0, formed: 0, order: 0 };
  const keys = ['hydrogen', 'charge', 'unpaired', 'aromatic'];
  const inverse = new Int16Array(p.length).fill(-1);
  for (let i = 0; i < p.length; i++) {
    const j = p[i];
    if (inverse[j] !== -1 || L.labels[i] !== R.labels[j]) return null;
    inverse[j] = i;
    const a = L.group[i].values, b = R.group[j].values;
    for (let k = 0; k < keys.length; k++) result[keys[k]] += Math.abs(a[k] - b[k]) * mappingWeights[k];
    for (const x of L.adjacent[i]) if (i < x) {
      const after = R.edges[j][p[x]];
      const gap = mappingGap(L.labels[i], L.labels[x]);
      if (after) result.order += mappingEdgeCost(L.edges[i][x], after, gap);
      else result.broken += gap;
    }
  }
  for (let j = 0; j < p.length; j++) for (const y of R.adjacent[j]) {
    if (j < y && !L.edges[inverse[j]][inverse[y]]) result.formed += mappingGap(R.labels[j], R.labels[y]);
  }
  result.total = Object.values(result).reduce((s, x) => s + x, 0);
  return result;
}

function rankMappings(L, R, solutions) {
  // Rank equally good assignments without masking the tie. Prefer preserving
  // alkyl C–O bonds (e.g. alcohol oxygen retained in Fischer esterification).
  // An isotope label always wins, because it is a hard constraint above.
  const alkoxy = [];
  L.atoms.forEach((a, i) => {
    if (a.el !== 'C' || L.adjacent[i].some(j => L.edges[i][j] !== 1)) return;
    for (const j of L.adjacent[i]) if (L.atoms[j].el === 'O') alkoxy.push([i, j]);
  });
  const retained = ids => alkoxy.filter(([i, j]) => R.edges[ids[i]][ids[j]] === 1).length;
  solutions.sort((p, q) => retained(q) - retained(p) ||
    compareLocants(mappingLocants(L, R, p), mappingLocants(L, R, q)));
}

// Preserve original atom order, branching, ring digits, isotopes, @/@@ and
// slash marks. A bare organic token needs its implicit H count made explicit
// when put in brackets. This grammar follows the subset in parseSmiles.
function numberSide(mol, numbers) {
  let i = 0;
  return mol.source.replace(/\[[^\]]+\]|Cl|Br|[BCNOPSFIbcnops]/g, token => {
    const id = numbers[i], atom = mol.atoms[i++];
    if (token.startsWith('[')) return token.slice(0, -1) + ':' + id + ']';
    const h = atom.h > 1 ? 'H' + atom.h : atom.h ? 'H' : '';
    return '[' + token + h + ':' + id + ']';
  });
}

export function inferAtomMapping(left, right, agents, leftStates, rightStates, explanation, projectRings = true) {
  const n = left.atoms.length;
  if (n !== right.atoms.length) return mappingInfo('atom_inventory');
  if (n > MAP_ATOM_LIMIT) return mappingInfo('size_limit');
  const kinds = new Map();
  const a = mappingGraph(left, leftStates, kinds), b = mappingGraph(right, rightStates, kinds);
  const inventory = g => [...g.labels].sort().join('|');
  if (inventory(a) !== inventory(b)) return mappingInfo('atom_inventory');
  let found = assignmentSearch(a, b, projectRings);
  // Scores are symmetric. If the first frontier stalls, a product-side
  // anchor may be much more selective. Invert back to reactant numbering.
  if (!found) {
    // The projection has already considered the more covered side.
    found = assignmentSearch(b, a, false);
    if (found) found.solutions = found.solutions.map(p => {
      const inverse = Array(n);
      p.forEach((i, j) => { inverse[i] = j; });
      return inverse;
    });
  }
  if (!found || !found.solutions.length || !Number.isSafeInteger(found.best)) return mappingInfo('search_limit');
  rankMappings(a, b, found.solutions);
  if (explanation || found.method === 'ring_projection') {
    const costs = found.solutions.map(p => mappingScore(a, b, p));
    if (costs.some(c => !c || !Number.isSafeInteger(c.total) || c.total !== found.best)) {
      return mappingInfo('search_limit');
    }
    if (explanation) {
      explanation.method = found.method;
      explanation.costs = costs;
    }
  }
  const lhs = numberSide(left, a.atoms.map((_, i) => i + 1));
  const reactions = found.solutions.map(solution => {
    const ids = Array(n);
    solution.forEach((j, i) => { ids[j] = i + 1; });
    return lhs + '>' + agents + '>' + numberSide(right, ids);
  });
  const pairs = found.solutions[0].map((j, i) => ({ map: i + 1, left: i, right: j, el: a.atoms[i].el }));
  const ambiguous = reactions.length > 1;
  return {
    source: 'inferred', reason: 'inferred', reaction: reactions[0], pairs,
    ambiguous, truncated: found.truncated, symmetryCollapsed: found.collapsed, alternatives: reactions.slice(1),
    note: '基于结构变化代价推断，不能证明实际机理、立体化学或原子来源。'
      + (found.collapsed ? '已合并对称等价的编号方案。' : '')
      + (ambiguous ? '存在其他等代价配对。' : '')
      + (found.truncated ? '未列出全部可能配对。' : ''),
  };
}
