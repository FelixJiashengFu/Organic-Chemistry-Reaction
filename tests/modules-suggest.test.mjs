// core/suggest.js：由两帧反推弯箭头、起草规格、识别可疑的“一步成环”。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { draftMechanism, forbiddenLoops, frameDelta, suggestArrows, verifyMechanism, ChemError } from '../core/index.js';

const topicsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../topics');
const topics = fs.readdirSync(topicsDir).filter(t => fs.existsSync(path.join(topicsDir, t, 'spec.json'))).map(t => [t, JSON.parse(fs.readFileSync(path.join(topicsDir, t, 'spec.json'), 'utf8'))]);
// 箭头的规范写法：与物种 id、书写次序无关
const num = r => r.split(':')[1];
const norm = a => {
  const from = Array.isArray(a.from) ? a.from.map(num).sort().join('-') : num(a.from);
  const to = Array.isArray(a.to) ? a.to.map(num).sort().join('-') : Array.isArray(a.from) || a.transfer ? num(a.to) : [num(a.from), num(a.to)].sort().join('-');
  return `${a.transfer ? 'transfer' : a.kind || 'pair'} ${from}>${to}`;
};
const set = arrows => arrows.map(norm).sort().join(' | ');
const step = rxn => { const d = draftMechanism(rxn); return { ...d.steps[0], ok: d.verify.ok, summary: d.verify.summary }; };

test('不能用旁观离子的映射号掩盖未编号反应或同位素错配', () => {
  for (const [a, b, reason] of [
    ['[Na+:1].CBr.[OH-]', '[Na+:1].CO.[Br-]', 'unmapped'],
    ['[Na+:1].CCO', '[Na+:1].COC', 'unmapped'],
    ['[Na+:1].CCO', '[Na+:1].CC', 'not_conserved'],
    ['[Na+:1].CCO', 'OCC.[Na+:1]', 'no_change'],
    ['[CH3:1]CO', '[CH2:1](C)O', 'unmapped'],
  ]) {
    const s = suggestArrows(a, b);
    assert.deepEqual([s.reason, s.ok, step(a + '>>' + b).status], [reason, reason === 'no_change', reason]);
  }
  const pair = ['[13CH4:1].[CH4:2]', '[CH4:1].[13CH4:2]'];
  for (const f of [frameDelta, suggestArrows]) assert.throws(() => f(...pair), /同位素/);
  assert.throws(() => draftMechanism(pair.join('>>')), /同位素/);
});

test('全部专题：去掉箭头再推回来，绝大多数与原稿相同，推出的都能通过核验', t => {
  let steps = 0, same = 0, listed = 0, refused = 0;
  for (const [id, spec] of topics) for (let i = 0; i + 1 < spec.frames.length; i++) {
    const { arrows = [], ...A } = spec.frames[i], B = spec.frames[i + 1], s = suggestArrows(A, B), all = [s.arrows, ...s.alternatives].map(set);
    steps++;
    if (!s.ok) { refused++; assert.ok(s.detail, `${id} 第 ${i + 1} 帧`); continue; }
    const v = verifyMechanism({ title: 'x', frames: [{ ...A, arrows: s.arrows }, { ...B, arrows: undefined }] });
    assert.ok(v.ok, `${id} 第 ${i + 1} 帧：${v.checks.filter(c => !c.ok).map(c => c.detail).join('；')}`);
    if (s.arrows.length) assert.equal(s.verify.ok, true, `${id} 第 ${i + 1} 帧：${s.verify.problems.join('；')}`);
    assert.deepEqual(s.warnings, [], `${id} 第 ${i + 1} 帧`);
    if (all[0] === set(arrows)) same++; else if (all.includes(set(arrows))) listed++;
  }
  t.diagnostic(`${topics.length} 个专题 ${steps} 步：首选相同 ${same}，在其他画法里 ${listed}，拒答 ${refused}`);
  assert.ok(steps >= 18);
  assert.ok(refused <= steps * 0.03 + 1 && same >= steps * 0.9, `${same}/${steps}，拒答 ${refused}`);
});

test('教科书步骤：SN2、E2、加成、迁移、碳正离子重排', () => {
  for (const [name, rxn, want] of [
    ['SN2', '[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]', 'pair 1>1-2 | pair 2-3>3'],
    ['E2', '[OH-:1].[H:2][CH2:3][CH:4](C)[Br:5]>>[H:2][OH:1].[CH2:3]=[CH:4]C.[Br-:5]', 'pair 1>1-2 | pair 2-3>3-4 | pair 4-5>5'],
    ['HBr 的亲电加成', '[H:1][Br:2].[CH2:3]=[CH:4]C>>[H:1][CH2:3][CH+:4]C.[Br-:2]', 'pair 1-2>2 | pair 3-4>1-3'],
    ['甲基迁移', 'C[C:1](C)([CH3:3])[CH+:2]C>>C[C+:1](C)[CH:2]([CH3:3])C', 'pair 1-3>2-3'],
    ['共轭加成', '[CH3-:1].[CH2:2]=[CH:3][C:4](=[O:5])C>>[CH3:1][CH2:2][CH:3]=[C:4]([O-:5])C', 'pair 1>1-2 | pair 2-3>3-4 | pair 4-5>5'],
    ['烯醇负离子共振', '[CH2-:1][CH:2]=[O:3]>>[CH2:1]=[CH:2][O-:3]', 'pair 1>1-2 | pair 2-3>3'],
  ]) {
    const s = step(rxn);
    assert.deepEqual([s.status, s.arrows.map(norm).sort().join(' | '), s.ok, s.summary.warnings], ['unique', want, true, 0], name);
  }
});

test('箭头按电子流动的次序写出，id 指向前一帧的物种', () => {
  const s = suggestArrows('[OH-:1].[H:2][CH2:3][CH:4](C)[Br:5]', '[H:2][OH:1].[CH2:3]=[CH:4]C.[Br-:5]');
  assert.deepEqual(s.species, [{ id: 's1', smiles: '[OH-:1]' }, { id: 's2', smiles: '[H:2][CH2:3][CH:4](C)[Br:5]' }]);
  assert.deepEqual(s.arrows, [{ from: 's1:1', to: 's2:2' }, { from: ['s2:2', 's2:3'], to: ['s2:3', 's2:4'] }, { from: ['s2:4', 's2:5'], to: 's2:5' }]);
  assert.deepEqual([s.ok, s.reason, s.alternatives, s.unmapped, s.warnings, s.verify], [true, 'unique', [], [], [], { ok: true, errors: 0, warnings: 0, problems: [] }]);
  assert.match(s.note, /不是反应按这条途径进行的证据/);
});

test('周环反应两个方向都列出', () => {
  const s = step('[CH2:1]=[CH:2][CH:3]=[CH2:4].[CH2:5]=[CH2:6]>>[CH2:1]1[CH:2]=[CH:3][CH2:4][CH2:5][CH2:6]1');
  assert.deepEqual([s.status, s.arrows.length, s.alternatives.length, s.ok], ['ambiguous', 3, 1, true]);
  assert.notEqual(set(s.arrows), set(s.alternatives[0]));
});

test('单电子步骤用鱼钩：均裂、夺氢、加成、β-断裂、偶联', () => {
  for (const [name, rxn, want] of [
    ['均裂', '[Br:1][Br:2]>>[Br:1].[Br:2]', 'single 1-2>1 | single 1-2>2'],
    ['夺氢', '[Br:1].[H:2][CH2:3]C>>[Br:1][H:2].[CH2:3]C', 'single 1>1-2 | single 2-3>1-2 | single 2-3>3'],
    ['自由基加成', '[Br:1].[CH2:2]=[CH:3]C>>[Br:1][CH2:2][CH:3]C', 'single 1>1-2 | single 2-3>1-2 | single 2-3>3'],
    ['β-断裂', '[CH3:3][C:1](C)(C)[O:2]>>[CH3:3].C[C:1](C)=[O:2]', 'single 1-3>1-2 | single 1-3>3 | single 2>1-2'],
    ['自由基偶联', '[CH3:1].[CH3:2]>>[CH3:1][CH3:2]', 'single 1>1-2 | single 2>1-2'],
  ]) { const s = step(rxn); assert.deepEqual([s.status, set(s.arrows), s.ok], ['unique', want, true], name); }
});

test('单电子转移：Na → 酮、Na → 苯环，带 transfer: true 并能通过核验', () => {
  const ketyl = step('[Na:1].C[C:2](C)=[O:3]>>[Na+:1].C[C:2](C)[O-:3]');
  assert.equal(ketyl.ok, true);
  assert.deepEqual(ketyl.arrows[0], { from: 's1:1', to: 's2:3', kind: 'single', transfer: true });
  const birch = step('[Na:1].[CH:2]1=[CH:3][CH:4]=[CH:5][CH:6]=[CH:7]1>>[Na+:1].[CH-:2]1[CH:3]=[CH:4][CH:5][CH:6]=[CH:7]1');
  assert.ok(birch.ok && birch.arrows[0].transfer);
});

test('离去基团没画进下一帧（写在 hidden）时照样推出异裂；电子去向看不出来时拒答', () => {
  const A = { species: [{ id: 'nu', smiles: '[OH-:1]' }, { id: 'me', smiles: '[CH3:2][Br:3]' }] };
  const s = suggestArrows(A, { species: [{ id: 'p', smiles: '[OH:1][CH3:2]' }], hidden: ['[Br-]'] });
  assert.deepEqual([s.reason, s.left, s.arrows, s.verify.ok], ['unique', [3], [{ from: 'nu:1', to: 'me:2' }, { from: ['me:2', 'me:3'], to: 'me:3' }], true]);
  const h = suggestArrows('[CH3:7][CH2-:1].[H:5][CH2:2][P+:3](C)(C)C', '[CH2-:2][P+:3](C)(C)C');
  assert.deepEqual([h.ok, h.reason, h.arrows], [false, 'unmapped', []]);
  assert.match(h.detail, /H5 在下一帧里没有画出/);
});

test('小写芳香环：书写次序不影响结果，没参加反应的苯环不出现“共振”箭头', () => {
  const start = '[OH-:1].[CH2:2]([Br:3])[c:4]1[cH:5][cH:6][cH:7][cH:8][cH:9]1', want = 'pair 1>1-2 | pair 2-3>3';
  for (const end of ['[OH:1][CH2:2][c:4]1[cH:5][cH:6][cH:7][cH:8][cH:9]1', '[cH:5]1[cH:6][cH:7][cH:8][cH:9][c:4]1[CH2:2][OH:1]', '[cH:9]1[cH:8][cH:7][cH:6][cH:5][c:4]1[CH2:2][OH:1]', '[cH:7]1[cH:8][cH:9][c:4]([CH2:2][OH:1])[cH:5][cH:6]1']) {
    const s = step(`${start}>>${end}.[Br-:3]`);
    assert.deepEqual([s.status, set(s.arrows), s.ok, s.summary.warnings], ['unique', want, true, 0], end);
  }
  // 环只有一部分编了号、萘环
  const half = step('[OH-:1].[CH2:2]([Br:3])[c:4]1[cH:5]cccc1>>c1[cH:5][c:4](ccc1)[CH2:2][OH:1].[Br-:3]');
  assert.deepEqual([half.status, set(half.arrows), half.ok], ['unique', want, true]);
  const naph = step('[OH-:1].[CH2:2]([Br:3])[c:4]1[cH:5][cH:6][c:7]2[cH:8][cH:9][cH:10][cH:11][c:12]2[cH:13]1>>[cH:9]1[cH:10][cH:11][c:12]2[c:7]([cH:8]1)[cH:6][cH:5][c:4]([cH:13]2)[CH2:2][OH:1].[Br-:3]');
  assert.deepEqual([naph.status, set(naph.arrows), naph.ok], ['unique', want, true]);
});

test('推了苯环 π 电子的草稿改写成凯库勒式；直接问箭头时在 rewrite 里给出', () => {
  const d = draftMechanism('[cH:1]1[cH:2][cH:3][cH:4][cH:5][c:6]1[H:7].[Br:9][Br:8]>>[CH+:1]1[CH:2]=[CH:3][CH:4]=[CH:5][C:6]1([H:7])[Br:8].[Br-:9]>>[cH:3]1[cH:4][cH:5][c:6]([Br:8])[cH:1][cH:2]1.[H:7][Br:9]');
  assert.deepEqual([d.verify.ok, d.verify.summary.warnings, d.steps.map(s => [s.status, s.arrows.length])], [true, 0, [['unique', 2], ['unique', 2]]]);
  assert.doesNotMatch(d.spec.frames[0].species[0].smiles, /\[c/);
  const s = suggestArrows('[cH:1]1[cH:2][cH:3][cH:4][cH:5][c:6]1[H:7].[Br:9][Br:8]', '[CH+:1]1[CH:2]=[CH:3][CH:4]=[CH:5][C:6]1([H:7])[Br:8].[Br-:9]');
  assert.deepEqual([s.rewrite.map(x => [x.frame, x.id]), s.verify.ok, s.verify.warnings], [[['before', 's1']], true, 0]);
  assert.doesNotMatch(s.rewrite[0].smiles, /c/);
});

test('拒答：没编号、氢没编号、电荷画错、中间缺一帧', () => {
  const no = (rxn, reason, re) => { const s = step(rxn); assert.deepEqual([s.status, s.arrows, s.alternatives], [reason, [], []], rxn); assert.match(s.detail, re); return s; };
  no('CBr.[OH-]>>CO.[Br-]', 'unmapped', /没有共同的映射号/);
  const h = no('[OH-:1].C[CH:4](C)[Br:5]>>[OH2:1].C[CH:4]=C.[Br-:5]', 'unmapped', /O1（氢数 1 → 2）.*\[H:n\]/);
  assert.deepEqual(h.unmapped, [{ map: 1, el: 'O', change: 1, h: [1, 2] }, { map: 4, el: 'C', change: 1 }]);
  no('[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br:3]', 'not_conserved', /电子数不等/);
  no('[CH3-:1].C[CH+:2]C.[CH3:3][CH3:4]>>[CH3:1].C[CH-:2]C.[CH3:3][CH3:4]', 'not_conserved', /C1|C2/);
  no('[N-:1](C)C.[CH3:2][CH:3]=[O:4].[Cl:5][Cl:6]>>[N+:1](C)C.[CH3:2][CH:3]=[O:4].[Cl-:5].[Cl-:6]', 'no_single_step', /缺一帧/);
  no('[CH3+:2]>>[CH3:2][OH2+:9]', 'unmapped', /映射号 9/);
  assert.equal(step('[CH3:1][OH:2]>>[CH3:1][OH:2]').status, 'no_change');
});

test('输入校验：映射号重复、换元素、空帧、多余的 >、参数类型', () => {
  for (const [f, re] of [
    [() => suggestArrows('[CH3:1][CH3:1]', '[CH3:1]'), /映射号 1 重复/], [() => suggestArrows('[CH3:1]Br', '[NH2:1]Br'), /前一帧是 C，后一帧变成 N/], [() => suggestArrows('CC(', 'C'), /\S/],
    [() => suggestArrows(null, 'C'), /前一帧应为帧对象/], [() => suggestArrows([], 'C'), /前一帧/], [() => suggestArrows([{ id: 'a', smiles: 'C(' }], 'C'), /物种 a：/], [() => suggestArrows('C', 'C', { max: 0 }), /max 应为/],
    [() => draftMechanism('CCO'), /至少要两帧/], [() => draftMechanism(''), /帧1>>帧2/], [() => draftMechanism('C>>>>C'), /第 2 帧是空的/], [() => draftMechanism('C>O>C>>C'), /多余的 “>”/], [() => draftMechanism('C(>>C'), /第 1 帧 “C\(”/],
    [() => draftMechanism('C>>C', { id: '' }), /id 应为/], [() => draftMechanism(Array(42).fill('C').join('>>')), /最多 40 帧/], [() => suggestArrows(`[CH3:1]${'C'.repeat(401)}`, '[CH4:1]'), /超过 400 个原子/],
  ]) assert.throws(f, e => e instanceof ChemError && re.test(e.message), String(f));
});

test('搜索有界：长共轭链直接推出，乱序连接在预算内停下', () => {
  let a = '[CH2-:1]', b = '[CH2:1]';
  for (let i = 2; i <= 41; i++) { a += (i % 2 ? '=' : '') + `[CH:${i}]`; b += (i % 2 ? '' : '=') + (i === 41 ? '[CH-:41]' : `[CH:${i}]`); }
  const s = suggestArrows(a, b);
  assert.deepEqual([s.reason, s.arrows.length, s.verify.ok], ['unique', 21, true]);
  const n = 60, line = k => Array.from({ length: n }, (_, i) => `[C:${(i * k) % n + 1}]`).join(''), t = Date.now();
  const hard = suggestArrows(line(1), line(7));
  assert.ok(['too_complex', 'no_single_step', 'ambiguous'].includes(hard.reason) && Date.now() - t < 20000);
  // 多个互不相干的反应：组合数有上限
  const k = [0, 4, 8, 12, 16, 20, 24], many = suggestArrows(k.map(c => `[CH2:${c + 1}]=[CH2:${c + 2}].[H:${c + 3}][H:${c + 4}]`).join('.'), k.map(c => `[H:${c + 3}][CH2:${c + 1}][CH2:${c + 2}][H:${c + 4}]`).join('.'), { max: 20 });
  assert.deepEqual([many.reason, many.alternatives.length, many.truncated], ['ambiguous', 19, true]);
});

test('可疑的一步成环：一步酯化等要报，允许的周环反应不报', () => {
  const flagged = {
    '酯化写成一步': 'C[C:1](=[O:2])[O:3][H:7].CC[O:4][H:6]>>C[C:1](=[O:2])[O:4]CC.[H:6][O:3][H:7]', '酰胺化写成一步': 'C[C:1](=[O:2])[O:3][H:7].C[NH:4][H:6]>>C[C:1](=[O:2])[NH:4]C.[H:6][O:3][H:7]',
    'H2 直接加到乙烯上': '[CH2:1]=[CH2:2].[H:3][H:4]>>[H:3][CH2:1][CH2:2][H:4]', 'Br2 一步成二溴化物': '[CH2:1]=[CH2:2].[Br:3][Br:4]>>[Br:3][CH2:1][CH2:2][Br:4]',
    '热 [2+2]': '[CH2:1]=[CH2:2].[CH2:3]=[CH2:4]>>[CH2:1]1[CH2:2][CH2:3][CH2:4]1', '酮式直接变烯醇式': '[H:1][CH2:2][C:3](C)=[O:4]>>[CH2:2]=[C:3](C)[O:4][H:1]',
  };
  const allowed = {
    'Diels–Alder': '[CH2:1]=[CH:2][CH:3]=[CH2:4].[CH2:5]=[CH2:6]>>[CH2:1]1[CH:2]=[CH:3][CH2:4][CH2:5][CH2:6]1', 'Claisen 重排': '[CH2:1]=[CH:2][O:3][CH2:4][CH:5]=[CH2:6]>>[CH2:1]([CH2:6][CH:5]=[CH2:4])[CH:2]=[O:3]',
    '硼氢化': '[CH2:1]=[CH2:2].[H:3][BH2:4]>>[H:3][CH2:2][CH2:1][BH2:4]', '环丁烯开环（顺旋）': '[CH2:1]1[CH2:2][CH:3]=[CH:4]1>>[CH2:1]=[CH:4][CH:3]=[CH2:2]',
    'Nazarov 环化': '[CH2:1]=[CH:2][C+:3](O)[CH:4]=[CH2:5]>>[CH2:1]1[CH+:2][C:3](O)=[CH:4][CH2:5]1', '羧酸二聚体的双质子转移': '[H:1][O:2][C:3](C)=[O:4].[H:5][O:6][C:7](C)=[O:8]>>[O:2]=[C:3](C)[O:4][H:5].[O:6]=[C:7](C)[O:8][H:1]',
    '烯酮 [2+2]': '[CH2:1]=[C:2]=O.[CH2:3]=[CH2:4]>>[CH2:1]1[C:2](=O)[CH2:3][CH2:4]1', '苯的共振': '[CH:1]1=[CH:2][CH:3]=[CH:4][CH:5]=[CH:6]1>>[CH:1]1[CH:2]=[CH:3][CH:4]=[CH:5][CH:6]=1',
  };
  for (const [name, rxn] of Object.entries(flagged)) { const s = step(rxn); assert.equal(s.warnings?.[0]?.type, 'forbidden_loop', name); assert.equal(s.warnings[0].pairs % 2, 0); assert.match(s.warnings[0].message, /几步并成了一步/); }
  for (const [name, rxn] of Object.entries(allowed)) { const s = step(rxn); assert.ok(s.arrows.length, name); assert.equal(s.warnings, undefined, name); }
  for (const [id, spec] of topics) for (const f of spec.frames) assert.deepEqual(forbiddenLoops(f.arrows, f), [], id);
});

test('起草规格：schematic、空 caption、同一物种沿用 id、多帧连推', () => {
  const d = draftMechanism('[C-:1]#N.[CH:2](=[O:3])C.[H:4][OH:5]>>N#[C:1][CH:2]([O-:3])C.[H:4][OH:5]>>N#[C:1][CH:2]([O:3][H:4])C.[OH-:5]', { title: '氰醇', id: 'cyanohydrin' });
  assert.deepEqual([d.spec.id, d.spec.title, d.spec.frames.length, d.verify.ok, d.verify.summary.warnings], ['cyanohydrin', '氰醇', 3, true, 0]);
  assert.ok(d.spec.frames.every(f => f.layer === 'schematic' && f.caption === ''));
  assert.deepEqual(d.steps.map(s => [s.frame, s.status, s.arrows.length]), [[1, 'unique', 2], [2, 'unique', 2]]);
  assert.deepEqual(d.spec.frames[0].arrows, d.steps[0].arrows);
  assert.equal(d.spec.frames[0].species[2].id, d.spec.frames[1].species[1].id, '没变的水在两帧里是同一个 id');
  assert.deepEqual(d.reactingMaps, [1, 2, 3, 4, 5]);
  assert.deepEqual(JSON.parse(JSON.stringify(d)), d, '可以直接写成 JSON');
  assert.equal(draftMechanism('O.O.[OH-:1].[CH3:2][Br:3]>>O.O.[OH:1][CH3:2].[Br-:3]').verify.ok, true, '同一帧里有两个一样的物种');
});

test('frameDelta：键、非键电子、没编号的变化、离去与进场', () => {
  assert.deepEqual(frameDelta('[OH-:1].[CH3:2][Br:3]', '[OH:1][CH3:2].[Br-:3]'), {
    bonds: [{ maps: [1, 2], change: 1 }, { maps: [2, 3], change: -1 }], atoms: [{ map: 1, el: 'O', change: -2 }, { map: 3, el: 'Br', change: 2 }], unmapped: [], lost: [], gained: [],
  });
  const d = frameDelta('[CH3:2][Br:3]', '[CH3:2][OH:4]');
  assert.deepEqual([d.lost, d.gained], [[3], [4]]);
});
