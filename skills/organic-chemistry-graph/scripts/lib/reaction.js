// The same directional representation runs during training, CLI/MCP inference and in the offline app.
import { morganFingerprint } from './descriptors.js';
import { analyze, checkReaction, parseReaction } from './chem.js';
import { toMol } from './smiles.js';

// v2: the Morgan bits key on aromaticity, and fused-ring aromatic perception changed in v2.5.0
// (pyrene, perylene, coronene and the other benzenoid PAHs are now aromatic, OCB-05), so the same
// molecule can hash differently than under v1. The name is bumped so an old model file is rejected
// instead of being scored against features it was never trained on.
export const REACTION_ENCODING = 'ocg-morgan-r2-delta-4096x2-v2';

// The first half encodes features lost, the second features gained. Middle-field agents
// are deliberately excluded. This is a set fingerprint, not atom mapping or a mass balance.
export function reactionFeatures(reaction) {
  const { left, right } = parseReaction(reaction);
  const size = 4096;
  function side(s) {
    if (!s || /(^\.|\.\.|\.$|\s)/.test(s)) throw new Error('Expected nonempty SMILES on each side');
    const mol = toMol(s);
    if (mol.atoms.length > 300) throw new Error('Reaction model limit: 300 atoms per side');
    const a = analyze(mol);
    if (!a.ok) throw new Error(a.issues.find(x => x.level === 'error').msg);
    return new Set(morganFingerprint(mol, { radius: 2, bits: size }).onBits);
  }
  const before = side(left), after = side(right);
  return [...[...before].filter(b => !after.has(b)), ...[...after].filter(b => !before.has(b)).map(b => b + size)];
}

// The model file contains data only. Kernel ridge scores are uncalibrated, never probabilities.
export function classifyReaction(reaction, model) {
  if (model?.encoding !== REACTION_ENCODING || !model.references?.length || !model.classes?.length) {
    throw new Error('Incompatible reaction model');
  }
  const base = { model: model.id, label: null, candidates: [], neighbors: [] };
  if (!checkReaction(reaction, { autoMap: false }).balanced) return { ...base, reason: 'unbalanced' };
  const bits = new Set(reactionFeatures(reaction));
  if (!bits.size) return { ...base, reason: 'no_change' };
  const scores = model.classes.map(() => 0);
  const matches = model.references.map(ref => {
    let n = 0;
    for (const bit of ref.bits) if (bits.has(bit)) n++;
    const similarity = n / (bits.size + ref.bits.length - n);
    for (let i = 0; i < scores.length; i++) scores[i] += similarity * ref.weights[i];
    return { label: ref.label, reaction: ref.reaction, similarity };
  }).sort((a, b) => b.similarity - a.similarity);
  const ranked = model.classes.map((label, i) => ({ label, score: scores[i] })).sort((a, b) => b.score - a.score);
  // Three ways to refuse, all of them before a label is named (OCF-B3):
  //   out_of_domain  no reference reaction is similar enough, or the winning score is below an
  //                  absolute floor - a reaction outside the trained families still has a nearest
  //                  neighbour and still wins a class, it just wins with almost no evidence
  //                  (the audit's Claisen condensation won ester_hydrolysis with 0.245).
  //   ambiguous      two classes are within minMargin of each other.
  // minScore may be missing from a model file written before this check existed; it then stays inert.
  const reason = matches[0].similarity < model.minSimilarity ? 'out_of_domain'
    : ranked[0].score < (model.minScore ?? 0) ? 'out_of_domain'
    : ranked[0].score - ranked[1].score < model.minMargin ? 'ambiguous' : null;
  return {
    ...base, reason, label: reason ? null : ranked[0].label,
    candidates: ranked.slice(0, 3).map(s => ({ ...s, score: +s.score.toFixed(5) })),
    neighbors: matches.filter(x => x.similarity > 0).slice(0, 3).map(m => ({ ...m, similarity: +m.similarity.toFixed(5) })),
  };
}
