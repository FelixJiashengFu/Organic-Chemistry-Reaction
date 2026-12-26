// Exhaustively check the ring pass and its fallback on colored graph
// families. Independent of the RDKit traversal tests. Synthetic edits only.
import assert from 'node:assert/strict';
import { writeSmiles } from '../core/index.js';
import { checkOptimum } from './check-mapping-optima.mjs';

const labels = [['C'], ['C', 13], ['N'], ['N', 15], ['C', 12], ['N', 14],
  ['Si'], ['Si', 29], ['Si', 30], ['Si', 28]];
const total = { checked: 0, projected: 0, permutations: 0, capped: 0 };
let seed = 20261226;
const rand = n => Math.floor((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32 * n);
function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function sketch(size, shorten, connected, colors, double) {
  const atoms = colors.map(([el, isotope]) => ({ el, isotope, h: el === 'N' ? 3 : 4 }));
  const bonds = [];
  function bond(a, b, order = 1) {
    bonds.push({ a, b, order });
    atoms[a].h -= order; atoms[b].h -= order;
  }
  for (let k = 0; k < 2; k++) {
    const start = size * k, end = start + size - 1;
    for (let i = start; i < end; i++) bond(i, i + 1, i === double ? 2 : 1);
    bond(start, end - Number(shorten[k]));
  }
  if (connected) bond(size - 1, size);
  assert.ok(atoms.every(a => a.h >= 0));
  return writeSmiles({ atoms, bonds: shuffle(bonds) });
}

const trials = Number(process.argv[2] ?? 32);
assert.ok(Number.isSafeInteger(trials) && trials >= 1);
for (let size = 4; size <= 10; size++) {
  for (let i = 0; i < trials; i++) {
    const palette = shuffle(labels.slice(0, size));
    const left = shuffle([...palette, ...palette]);
    const right = i % 3 ? left : shuffle(left.slice());
    const connected = i % 4 !== 0;
    const double = size > 4 && i % 5 === 0 ? 1 : -1;
    const a = sketch(size, [false, false], connected, left, double);
    const b = sketch(size, [true, i % 2 === 0], connected, right, double);
    for (const raw of [a + '>>' + b, b + '>>' + a]) {
      const result = checkOptimum(raw);
      total.checked++; total.projected += +result.projected;
      total.permutations += result.permutations; total.capped += +result.capped;
    }
  }
}
// Scarce intact target rings, plus several interchangeable monatomic
// spectators. Constrain the extra atoms with labels so enumeration stays small.
for (const spectator of ['C1CC1', 'C1CCC1', 'OC1CCC1', 'O.O.O', 'C1NCC1']) {
  const a = '[13CH2]1NC[15N]1C1[13CH2]CN1.' + spectator;
  const b = spectator + '.[13CH2]1NC1[15NH]C1[13CH2]C1N';
  for (const raw of [a + '>>' + b, b + '>>' + a]) {
    const result = checkOptimum(raw);
    total.checked++; total.projected += +result.projected;
    total.permutations += result.permutations; total.capped += +result.capped;
  }
}
console.log(total);
