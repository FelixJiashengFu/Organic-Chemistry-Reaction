// Bounded atom assignment for balanced reactions with no user-supplied maps.
// This compares endpoint graphs, not pathways or stereochemistry. The integer
// objective is a ranking heuristic, never a probability or an energy.
const MAP_ATOM_LIMIT = 64, MAP_SEARCH_LIMIT = 400000, MAP_KEEP = 4;
const mappingNotes = {
  provided: '',
  disabled: '已关闭自动原子映射。',
  invalid: '原子价态或已有映射号无效，未自动映射。',
  unbalanced: '反应式不守恒，请先补齐反应物和产物。',
  atom_inventory: '两侧显式原子的元素或同位素清单不同，请统一氢原子的写法。',
  size_limit: '自动映射每侧最多支持 64 个显式原子。',
  search_limit: '在搜索预算内无法确定最低代价的配对，请提供原子映射号。',
};

export function mappingInfo(reason, reaction = null, pairs = []) {
  return { source: reason === 'provided' ? 'provided' : 'none', reason, reaction, pairs,
    ambiguous: false, truncated: false, alternatives: [], note: mappingNotes[reason] };
}

function mappingGraph(mol) {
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
  return { atoms: mol.atoms, labels, edges, adjacent, shells };
}

// Each missing or newly introduced bond costs 12. Changing an existing bond
// order costs less. Aromatic-vs-Kekulé comparisons must not depend on which
// of two equivalent alternating representations was used.
function mappingEdgeCost(a, b) {
  if (a === b) return 0;
  if (!a || !b) return 12;
  if (a === 5 || b === 5) return 2;
  return Math.min(12, 4 * Math.abs(a - b));
}

// Lower bound on incident edits, counting each neighbor by element/isotope.
// Even a free permutation of neighbors cannot avoid these deletions/additions.
function mappingShellBound(a, b) {
  let loss = 0;
  for (const [k, n] of a) loss += Math.abs(n - (b.get(k) || 0));
  for (const [k, n] of b) if (!a.has(k)) loss += n;
  return 12 * loss;
}

function assignmentSearch(L, R) {
  const n = L.atoms.length;
  const options = L.atoms.map((a, i) => R.atoms.flatMap((b, j) => {
    if (L.labels[i] !== R.labels[j]) return [];
    // Do not trade a spurious hydrogen transfer for two fewer pi-bond edits
    // in a cycloaddition. Aromatic labels are a preference, not a constraint.
    const atomCost = 5 * Math.abs(a.h - b.h) + Math.abs(a.charge - b.charge)
      + (Boolean(a.aromatic) !== Boolean(b.aromatic) ? 6 : 0);
    const shell = mappingShellBound(L.shells[i], R.shells[j]);
    return [{ j, atomCost, shell }];
  }));
  // Grow a connected frontier, starting with rare labels. This makes bond
  // disagreements visible early. Ties always follow the input atom order.
  const order = [], seen = new Set();
  while (order.length < n) {
    let next = -1, best = -Infinity;
    for (let i = 0; i < n; i++) if (!seen.has(i)) {
      const links = L.adjacent[i].filter(x => seen.has(x)).length;
      const priority = links * 1000 - options[i].length * 10 + L.adjacent[i].length;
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
  const forward = new Int16Array(n).fill(-1), reverse = new Int16Array(n).fill(-1);
  let best = Infinity, solutions = [], overflow = false, exhausted = false;
  let budget = MAP_SEARCH_LIMIT;
  function visit(k, cost, lower) {
    if (k === n) {
      if (cost < best) { best = cost; solutions = []; overflow = false; }
      if (solutions.length < MAP_KEEP) solutions.push(Array.from(forward));
      else overflow = true;
      return;
    }
    const i = order[k], choices = [];
    for (const { j, atomCost, shell } of options[i]) {
      if (reverse[j] !== -1) continue;
      if (--budget < 0) { exhausted = true; return; }
      let links = 0, leftFree = 0, rightFree = 0;
      for (const x of L.adjacent[i]) {
        const y = forward[x];
        if (y < 0) leftFree++;
        else links += mappingEdgeCost(L.edges[i][x], R.edges[j][y]);
      }
      for (const y of R.adjacent[j]) {
        const x = reverse[y];
        if (x < 0) rightFree++;
        else if (!L.edges[i][x]) links += 12;
      }
      const exact = cost + atomCost + links;
      // Two independent lower bounds. The second sums per-atom bounds, so
      // bonds appear twice. Never add that quantity to the exact edge cost.
      const bound = lower + 2 * atomCost + Math.max(shell, links + 12 * Math.abs(leftFree - rightFree));
      const min = Math.max(exact + remaining[k + 1], (bound + star[k + 1]) / 2);
      // Explore ring-preserving candidates first, even if preserving a ring
      // requires editing its attachment. This affects order only, not score.
      const ringPenalty = Boolean(L.atoms[i].aromatic) === Boolean(R.atoms[j].aromatic) ? 0 : 96;
      if (min <= best) choices.push({ j, exact, bound, min, rank: 3 * links + 2 * atomCost + shell + ringPenalty });
    }
    choices.sort((a, b) => a.rank - b.rank || a.j - b.j);
    for (const c of choices) {
      if (c.min > best || (overflow && c.min === best)) continue;
      forward[i] = c.j; reverse[c.j] = i;
      visit(k + 1, c.exact, c.bound);
      reverse[c.j] = -1; forward[i] = -1;
      if (exhausted) return;
    }
  }
  visit(0, 0, 0);
  // On budget exhaustion the best traversal seen may still be suboptimal.
  // Allow a partial enumeration only when the root bound certifies its cost.
  if (exhausted && 2 * best !== star[0]) return null;
  // Rank equally good assignments without masking the tie. Prefer preserving
  // alkyl C–O bonds (e.g. alcohol oxygen retained in Fischer esterification).
  // An isotope label always wins, because it is a hard constraint above.
  const alkoxy = [];
  L.atoms.forEach((a, i) => {
    if (a.el !== 'C' || L.adjacent[i].some(j => L.edges[i][j] !== 1)) return;
    for (const j of L.adjacent[i]) if (L.atoms[j].el === 'O') alkoxy.push([i, j]);
  });
  const retained = ids => alkoxy.filter(([i, j]) => R.edges[ids[i]][ids[j]] === 1).length;
  if (alkoxy.length) solutions.sort((p, q) => retained(q) - retained(p));
  return { solutions, truncated: overflow || exhausted };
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

export function inferAtomMapping(left, right, agents) {
  const n = left.atoms.length;
  if (n !== right.atoms.length) return mappingInfo('atom_inventory');
  if (n > MAP_ATOM_LIMIT) return mappingInfo('size_limit');
  const a = mappingGraph(left), b = mappingGraph(right);
  const inventory = g => [...g.labels].sort().join('|');
  if (inventory(a) !== inventory(b)) return mappingInfo('atom_inventory');
  const found = assignmentSearch(a, b);
  if (!found || !found.solutions.length) return mappingInfo('search_limit');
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
    ambiguous, truncated: found.truncated, alternatives: reactions.slice(1),
    note: '基于结构变化代价推断，不能证明实际机理、立体化学或原子来源。'
      + (ambiguous ? '存在等代价配对，可能涉及对称原子。' : '')
      + (found.truncated ? '未列出全部可能配对。' : ''),
  };
}
