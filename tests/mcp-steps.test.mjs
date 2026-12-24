// suggestSteps：整份规格逐步推箭头时，各步的 arrows 与 rewrite 合起来也要核验通过（suggest_arrows 工具用它）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestArrows, suggestSteps, verifyMechanism } from '../core/index.js';

const frame = (...smiles) => ({ title: 't', species: smiles.map((x, k) => ({ id: 's' + k, smiles: x })) });
const accept = (frames, steps) => {
  const spec = { title: 't', frames: structuredClone(frames) };
  for (const s of steps) {
    spec.frames[s.frame - 1].arrows = s.arrows;
    for (const x of s.rewrite || []) spec.frames[x.frame === 'after' ? s.frame : s.frame - 1].species.find(sp => sp.id === x.id).smiles = x.smiles;
  }
  return verifyMechanism(spec).ok;
};
const ring = ['[c:4]1[cH:5][cH:6][cH:7][cH:8][cH:9]1', '[c:4]1[cH:9][cH:8][cH:7][cH:6][cH:5]1'];
const benzyl = (i, j, k, l) => [
  frame('[OH-:1]', `[CH2:2]([Br:3])${ring[i]}`, '[H:10][Cl:11]'), frame(`[OH:1][CH2:2]${ring[j]}`, '[Br-:3]', '[H:10][Cl:11]'),
  frame(`[OH+:1]([H:10])[CH2:2]${ring[k]}`, '[Br-:3]', '[Cl-:11]'), frame(`[CH2:2]([Br:3])${ring[l]}`, '[OH:1][H:10]', '[Cl-:11]')];

test('芳香环在前后两步里用同一种凯库勒式：16 种书写次序的组合都通过', () => {
  let alone = 0;
  for (let n = 0; n < 16; n++) {
    const frames = benzyl(n & 1, n >> 1 & 1, n >> 2 & 1, n >> 3), steps = suggestSteps(frames);
    assert.deepEqual(steps.map(s => [s.frame, s.reason, s.arrows.length, s.verify.ok]), [[1, 'unique', 2, true], [2, 'unique', 2, true], [3, 'unique', 2, true]]);
    assert.equal(accept(frames, steps), true, String(n));
    alone += accept(frames, frames.slice(1).map((_, i) => ({ frame: i + 1, ...suggestArrows(frames[i], frames[i + 1]) })));
  }
  assert.ok(alone < 16, '各步单独推时有的组合合起来通不过：这正是要 suggestSteps 的原因');
});

test('σ 配合物写死了排法：先推它两侧的步骤，前后的步骤迁就它', () => {
  const N = '[N+:20](=[O:21])=[O:22]';
  for (const alcohol of ['[OH:1][CH2:2][c:4]1[cH:5][cH:6][c:7]([H:12])[cH:8][cH:9]1', '[H:12][c:7]1[cH:6][cH:5][c:4]([CH2:2][OH:1])[cH:9][cH:8]1']) {
    const frames = [
      frame('[OH-:1]', '[CH2:2]([Br:3])[c:4]1[cH:5][cH:6][c:7]([H:12])[cH:8][cH:9]1', N, '[F-:30]'), frame(alcohol, '[Br-:3]', N, '[F-:30]'),
      frame('[OH:1][CH2:2][C:4]1=[CH:5][CH+:6][C:7]([H:12])([N+:20](=[O:21])[O-:22])[CH:8]=[CH:9]1', '[Br-:3]', '[F-:30]'),
      frame('[OH:1][CH2:2][c:4]1[cH:5][cH:6][c:7]([N+:20](=[O:21])[O-:22])[cH:8][cH:9]1', '[Br-:3]', '[H:12][F:30]')];
    const steps = suggestSteps(frames);
    assert.ok(steps.every(s => s.ok && s.verify.ok), JSON.stringify(steps.map(s => s.reason)));
    assert.equal(accept(frames, steps), true);
  }
});

test('只推指定的步骤、输入不改动、写错时报 ChemError', () => {
  const frames = benzyl(0, 1, 0, 1), before = JSON.stringify(frames);
  assert.deepEqual(suggestSteps(frames, { steps: [2] }).map(s => s.frame), [2]);
  assert.equal(JSON.stringify(frames), before);
  for (const args of [[[frame('C')]], ['C>>C'], [[{}, {}]], [frames, { steps: [0] }], [frames, { steps: [4] }], [frames, { steps: '1' }], [[frame('C1CC'), frame('C')]]]) assert.throws(() => suggestSteps(...args), { name: 'ChemError' });
});
