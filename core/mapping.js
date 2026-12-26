// Bounded atom assignment for balanced reactions with no user-supplied maps.
// This compares endpoint graphs, not pathways or stereochemistry. The integer
// objective is a ranking heuristic, never a probability or an energy.
import { equivalentMappings } from './map-equivalence.js';

const MAP_ATOM_LIMIT = 256, MAP_SEARCH_LIMIT = 1000000, MAP_KEEP = 4;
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

function mappingGraph(mol, states) {
  const labels = mol.atoms.map(a => (a.isotope ?? '') + a.el);
  const edges = labels.map(() => new Uint8Array(labels.length));
  const adjacent = labels.map(() => []);
  for (const { a, b, order, aromatic } of mol.bonds) {
    // Ignore the arbitrary single/double placement of a lowercase aromatic ring.
    edges[a][b] = edges[b][a] = aromatic ? 5 : order;
    adjacent[a].push(b);
    adjacent[b].push(a);
  }
  const shells = adjacent.map(ns => {
    const counts = new Map();
    for (const n of ns) counts.set(labels[n], (counts.get(labels[n]) || 0) + 1);
    return counts;
  });
  return { atoms: mol.atoms, labels, edges, adjacent, shells, stereoIgnored: !!mol.stereoIgnored,
    unpaired: mol.atoms.map((_, i) => states?.[i].unpaired ?? 0) };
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

// Lower bound on incident edits, counting each neighbor by element/isotope.
// Even a free permutation of neighbors cannot avoid these deletions/additions.
function mappingShellBound(label, a, b) {
  let loss = 0;
  for (const [k, n] of a) loss += mappingGap(label, k) * Math.abs(n - (b.get(k) || 0));
  for (const [k, n] of b) if (!a.has(k)) loss += mappingGap(label, k) * n;
  return loss;
}

// For every element/isotope pair we know the excess of reactant over product
// bonds before search. A surplus of D bonds means every solution pays for at
// least D deletions. Every additional insertion then forces another deletion.
// Charging that insertion twice (and deletions zero) is exact at a leaf.
function mappingEdgeBound(L, R) {
  const delta = new Map(), edgeKey = (x, y) => x < y ? x + '/' + y : y + '/' + x;
  let base = 0;
  for (const g of [L, R]) g.adjacent.forEach((neighbors, i) => {
    for (const j of neighbors) if (j > i) {
      const x = g.labels[i], y = g.labels[j], key = edgeKey(x, y);
      const old = delta.get(key) || 0, next = old + (g === L ? 1 : -1);
      delta.set(key, next);
      base += (Math.abs(next) - Math.abs(old)) * mappingGap(x, y);
    }
  });
  function penalties(g, sign) {
    return g.adjacent.map((neighbors, i) => {
      const costs = new Uint8Array(g.atoms.length);
      for (const j of neighbors) {
        const x = g.labels[i], y = g.labels[j];
        costs[j] = mappingGap(x, y) * (1 + sign * Math.sign(delta.get(edgeKey(x, y))));
      }
      return costs;
    });
  }
  return { base, broken: penalties(L, -1), formed: penalties(R, 1) };
}

// Atom twins with exactly the same neighbors can be interchanged without
// altering either graph. Keep just the first unused member at each branch.
function mappingTwins(g) {
  const last = new Map();
  return g.atoms.map((a, i) => {
    const key = [g.labels[i], a.h, a.charge, +!!a.aromatic, a.radical ?? '',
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

function assignmentSearch(L, R) {
  const n = L.atoms.length;
  const edgeBound = mappingEdgeBound(L, R);
  const allowSymmetry = !L.stereoIgnored && !R.stereoIgnored;
  const twins = allowSymmetry ? mappingTwins(R) : Array(n).fill(-1);
  const hasTwins = twins.some(j => j >= 0);
  const columnMin = Array(n).fill(Infinity);
  const options = L.atoms.map((a, i) => R.atoms.flatMap((b, j) => {
    if (L.labels[i] !== R.labels[j]) return [];
    // Do not trade a spurious hydrogen transfer for two fewer pi-bond edits
    // in a cycloaddition. Aromatic labels are a preference, not a constraint.
    const atomCost = 5 * Math.abs(a.h - b.h) + Math.abs(a.charge - b.charge)
      + 2 * Math.abs(L.unpaired[i] - R.unpaired[j])
      + (Boolean(a.aromatic) !== Boolean(b.aromatic) ? 6 : 0);
    const shell = mappingShellBound(L.labels[i], L.shells[i], R.shells[j]);
    columnMin[j] = Math.min(columnMin[j], 2 * atomCost + shell);
    return [{ j, atomCost, shell }];
  }));
  // Grow a connected frontier, starting with rare labels. This makes bond
  // disagreements visible early. Ties always follow the input atom order.
  const patterns = L.atoms.map((a, i) => [L.labels[i], a.h, a.charge,
    ...L.adjacent[i].map(x => L.labels[x] + ':' + L.edges[i][x]).sort()].join('/'));
  const counts = new Map();
  for (const pattern of patterns) counts.set(pattern, (counts.get(pattern) || 0) + 1);
  const order = [], seen = new Set();
  while (order.length < n) {
    let next = -1, best = -Infinity;
    for (let i = 0; i < n; i++) if (!seen.has(i)) {
      const links = L.adjacent[i].filter(x => seen.has(x)).length;
      const priority = links * 4096 - Math.min(100, options[i].length) * 4
        - Math.min(160, counts.get(patterns[i]) * 2) + L.adjacent[i].length;
      if (priority > best) { best = priority; next = i; }
    }
    seen.add(next); order.push(next);
  }
  const remaining = Array(n + 1).fill(0), star = remaining.slice();
  for (let k = n - 1; k >= 0; k--) {
    const choices = options[order[k]];
    remaining[k] = remaining[k + 1] + Math.min(...choices.map(o => o.atomCost));
    star[k] = star[k + 1] + Math.min(...choices.map(o => 2 * o.atomCost + o.shell));
  }
  const columnTotal = columnMin.reduce((s, c) => s + c, 0);
  const rootBound = Math.max(edgeBound.base + remaining[0], star[0] / 2, columnTotal / 2);
  const forward = new Int16Array(n).fill(-1), reverse = new Int16Array(n).fill(-1);
  let best = Infinity, solutions = [], overflow = false, exhausted = false, collapsed = false;
  const symmetryBudget = { left: 400000 };
  let budget = MAP_SEARCH_LIMIT;
  function visit(k, cost, lower, columns) {
    if (k === n) {
      if (!solutions.length || cost < best) { best = cost; solutions = []; overflow = false; collapsed = hasTwins; }
      // Compare before applying the four-candidate cap. Never collapse on
      // equal cost, identical changed-site count or a fingerprint alone.
      const same = allowSymmetry ? solutions.findIndex(p => equivalentMappings(L, R, p, forward, symmetryBudget)) : -1;
      if (same >= 0) {
        collapsed = true;
        if (cost && compareLocants(mappingLocants(L, R, forward), mappingLocants(L, R, solutions[same])) < 0) {
          solutions[same] = Array.from(forward);
        }
        return;
      }
      if (solutions.length < MAP_KEEP) solutions.push(Array.from(forward));
      else overflow = true;
      return;
    }
    const i = order[k], choices = [];
    for (const { j, atomCost, shell } of options[i]) {
      if (reverse[j] !== -1) continue;
      if (--budget < 0) { exhausted = true; return; }
      if (twins[j] >= 0 && reverse[twins[j]] === -1) continue;
      let links = 0, excess = 0, leftFree = 0, rightFree = 0;
      for (const x of L.adjacent[i]) {
        const y = forward[x], gap = mappingGap(L.labels[i], L.labels[x]);
        if (y < 0) leftFree += gap;
        else {
          const edit = mappingEdgeCost(L.edges[i][x], R.edges[j][y], gap);
          links += edit;
          excess += R.edges[j][y] ? edit : edgeBound.broken[i][x];
        }
      }
      for (const y of R.adjacent[j]) {
        const x = reverse[y];
        const gap = mappingGap(R.labels[j], R.labels[y]);
        if (x < 0) rightFree += gap;
        else if (!L.edges[i][x]) { links += gap; excess += edgeBound.formed[j][y]; }
      }
      const exact = cost + atomCost + excess;
      // Remaining atom pairs must consume each unused row AND each unused
      // column. Each incident-edge bound counts both ends, hence the / 2.
      const bound = lower + 2 * atomCost + Math.max(shell, links + Math.abs(leftFree - rightFree));
      const min = Math.max(exact + remaining[k + 1], (bound + Math.max(star[k + 1], columns - columnMin[j])) / 2);
      // Explore ring-preserving candidates first, even if preserving a ring
      // requires editing its attachment. This affects order only, not score.
      const ringPenalty = Boolean(L.atoms[i].aromatic) === Boolean(R.atoms[j].aromatic) ? 0 : 96;
      if (min <= best) choices.push({ j, exact, bound, min, rank: 3 * links + 2 * atomCost + shell + ringPenalty });
    }
    choices.sort((a, b) => a.rank - b.rank || a.j - b.j);
    for (const c of choices) {
      if (c.min > best || (overflow && c.min === best)) continue;
      forward[i] = c.j; reverse[c.j] = i;
      visit(k + 1, c.exact, c.bound, columns - columnMin[c.j]);
      reverse[c.j] = -1; forward[i] = -1;
      if (exhausted) return;
      // Any zero-cost mapping is an isomorphism. Once a second permutation
      // is known, every other zero-cost solution is equivalent to it.
      if (allowSymmetry && !best && collapsed) return;
    }
  }
  // First search narrow score bands. For a local reaction at the end of a
  // long chain this prunes expensive chain permutations before the first leaf.
  // Widen only when the band has no solution. All passes share one budget.
  for (const allowance of [8, 20, Infinity]) {
    best = rootBound + allowance;
    visit(0, edgeBound.base, 0, columnTotal);
    if (solutions.length || exhausted) break;
  }
  // On budget exhaustion the best traversal seen may still be suboptimal.
  // Allow a partial enumeration only when the root bound certifies its cost.
  if (exhausted && best !== rootBound) return null;
  return { solutions, truncated: overflow || exhausted, collapsed };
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

export function inferAtomMapping(left, right, agents, leftStates, rightStates) {
  const n = left.atoms.length;
  if (n !== right.atoms.length) return mappingInfo('atom_inventory');
  if (n > MAP_ATOM_LIMIT) return mappingInfo('size_limit');
  const a = mappingGraph(left, leftStates), b = mappingGraph(right, rightStates);
  const inventory = g => [...g.labels].sort().join('|');
  if (inventory(a) !== inventory(b)) return mappingInfo('atom_inventory');
  let found = assignmentSearch(a, b);
  // Scores are symmetric. If the first frontier stalls, a product-side
  // anchor may be much more selective. Invert back to reactant numbering.
  if (!found) {
    found = assignmentSearch(b, a);
    if (found) found.solutions = found.solutions.map(p => {
      const inverse = Array(n);
      p.forEach((i, j) => { inverse[i] = j; });
      return inverse;
    });
  }
  if (!found || !found.solutions.length) return mappingInfo('search_limit');
  rankMappings(a, b, found.solutions);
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
