// A move uses atom-map numbers as strings, or a canonical pair such as "1-4".
// Compare chemistry endpoints, never the arrowhead chosen by SVG collision avoidance.
const bond = (a, b) => [+a, +b].sort((x, y) => x - y).join('-');
const sameMove = (a, b) => a.from === b.from && a.to === b.to;

export function createDeck(lib, topics) {
  const deck = [];
  for (const topic of topics) {
    if (!topic.spec) continue;
    const report = lib.verifyMechanism(topic.spec);
    if (!report.ok || report.summary.warnings || !report.coverage.complete) continue;
    topic.spec.frames.slice(0, -1).forEach((frame, index) => {
      const arrows = frame.arrows || [], single = arrows[0]?.kind === 'single';
      // One electron count per exercise. SET and mixed steps need separate controls.
      if (!arrows.length || arrows.length > 4 || arrows.some(a =>
        a.transfer || (a.kind === 'single') !== single ||
        ![a.from, a.to].flat().every(ref => /:\d+$/.test(ref)))) return;
      deck.push({ id: topic.id + '/' + (index + 1), topic, index, single });
    });
  }
  return deck;
}

function sites(lib, frame) {
  const atoms = {}, bonds = {};
  for (const s of frame.species) {
    const mol = lib.toMol(s.mol ?? s.smiles);
    mol.atoms.forEach((a, i) => {
      if (a.map == null) return;
      const e = lib.atomElectrons(mol, i);
      atoms[a.map] = { label: a.el + a.map, ref: s.id + ':' + a.map,
        charge: a.charge, pairs: e.lonePairs, unpaired: e.unpaired };
    });
    for (const b of mol.bonds) {
      const a = mol.atoms[b.a].map, z = mol.atoms[b.b].map;
      if (a != null && z != null) bonds[bond(a, z)] = b.order;
    }
  }
  return { atoms, bonds };
}

function endpoints(arrow) {
  const map = ref => ref.slice(ref.lastIndexOf(':') + 1);
  const site = ref => Array.isArray(ref) ? bond(...ref.map(map)) : map(ref);
  const from = site(arrow.from), to = site(arrow.to);
  // An atom donating to another atom means forming or strengthening their bond.
  return { from, to: !from.includes('-') && !to.includes('-') ? bond(from, to) : to };
}

// Some pericyclic steps can be drawn in either direction. Try the finite set of
// pairings of the same donors and acceptors, and re-verify each alternative.
// A source is consumed once per arrow, including each half of a homolysis.
function pathsFor(lib, spec, index, moves, asArrow) {
  const paths = [moves], seen = new Set();
  const key = path => path.map(m => m.from + '>' + m.to).sort().join(',');
  seen.add(key(moves));
  function visit(path, left) {
    if (!left.length) {
      const k = key(path);
      if (seen.has(k)) return;
      seen.add(k);
      const frames = spec.frames.slice();
      frames[index] = { ...frames[index], arrows: path.map(asArrow) };
      const report = lib.verifyMechanism({ ...spec, frames });
      if (report.ok && report.coverage.complete && !report.summary.warnings) paths.push(path);
      return;
    }
    const { from } = moves[path.length];
    left.forEach((to, i) => {
      if (from === to || !from.split('-').some(a => to.split('-').includes(a))) return;
      visit([...path, { from, to }], left.filter((_, j) => i !== j));
    });
  }
  visit([], moves.map(m => m.to));
  return paths;
}

export function createQuestion(lib, entry) {
  const { topic: { spec }, index, single } = entry;
  const frame = spec.frames[index], next = spec.frames[index + 1];
  const { atoms, bonds } = sites(lib, frame);
  const after = sites(lib, next);
  const moves = frame.arrows.map(endpoints);
  const ref = id => id.includes('-') ? id.split('-').map(n => atoms[n].ref) : atoms[id].ref;
  function asArrow(move) {
    const original = moves.findIndex(m => sameMove(move, m));
    if (original >= 0) return frame.arrows[original];
    return { from: ref(move.from), to: ref(move.to), ...(single && { kind: 'single' }) };
  }
  const paths = pathsFor(lib, spec, index, moves, asArrow);
  // Keep the same numbered atoms visible on the blank and completed drawings.
  function draw(path, product = false, localized = spec) {
    const f = localized.frames[index + Number(product)];
    return lib.scene(f.species.map(s => ({ ...s, mol: s.mol ?? s.smiles })),
      product ? [] : path.map(asArrow), {
        showMaps: true, lonePairs: 'all', bondLength: f.bondLength || spec.bondLength || 42,
        highlight: f.highlight || spec.highlight,
      });
  }
  return { ...entry, moves, atoms, bonds, after, paths, draw, asArrow };
}

// Keep only completions consistent with every arrow already placed. In particular
// a locally plausible pairing cannot leave the learner with an impossible last move.
export function checkMove(question, placed, candidate) {
  const selected = candidate ? [...placed, candidate] : placed;
  const choices = [];
  question.paths.forEach((path, index) => {
    const rest = path.slice();
    for (const move of selected) {
      const at = rest.findIndex(m => sameMove(move, m));
      if (at < 0) return;
      rest.splice(at, 1);
    }
    choices.push({ index, rest });
  });
  if (!choices.length) return { ok: false, complete: false, remaining: [] };
  return {
    ok: true, complete: choices[0].rest.length === 0, alternate: choices[0].index !== 0,
    remaining: choices.flatMap(c => c.rest),
  };
}
