// 开源化学信息学描述符测试：Ertl TPSA、芳香环、杂化、官能团识别（含反例）、IR/pKa 参考、手性/顺反、Morgan Tanimoto 与分子对比。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aromaticRings, hybridization, ertlTPSA, detectFunctionalGroups, predictIR, estimatePkaSites,
  stereocenters, descriptors, morganFingerprint, compareMolecules, toMol,
} from '../core/index.js';

test('一次分析共享感知结果，下一次调用重新读取结构和所有可变字段', () => {
  const mol = toMol('CCO');
  function verify(input) {
    const d = descriptors(input);
    assert.deepEqual(d.functionalGroups, detectFunctionalGroups(input));
    assert.deepEqual(d.irBands, predictIR(input).bands);
    assert.deepEqual(d.pkaSites, estimatePkaSites(input).sites);
    assert.deepEqual(d.stereocenters, stereocenters(input));
    assert.deepEqual(d.hybridization.map(x => x.hybridization), hybridization(input));
    assert.equal(d.tpsa, ertlTPSA(input));
    assert.equal(d.aromaticRingCount, aromaticRings(input).rings.length);
    return d;
  }
  const first = verify(mol);
  first.functionalGroups.length = 0;
  assert.deepEqual(verify(mol), descriptors('CCO'));
  mol.bonds[1].order = 2;
  mol.atoms[1].h = 1;
  mol.atoms[2].h = 0;
  assert.deepEqual(verify(mol), descriptors('CC=O'));
  for (const s of ['C1CO1', 'O=C1NCCC1', '[13CH3]CO.[Na+]', 'CC(=O)Oc1ccccc1C(=O)O', 'NCC(=O)'.repeat(9) + 'O']) {
    verify(s);
  }
});

test('Ertl TPSA：经典药物与有机分子与文献 / RDKit 基准一致，且与凯库勒/小写写法无关', () => {
  const cases = {
    'CC(=O)Oc1ccccc1C(=O)O': 63.6,    // 阿司匹林
    'COc1ccccc1C(=O)O': 46.53,        // 邻甲氧基苯甲酸
    CCO: 20.23,                       // 乙醇
    c1ccncc1: 12.89,                  // 吡啶（芳香小写）
    'C1=CC=NC=C1': 12.89,             // 吡啶（凯库勒式）
    Nc1ccccc1: 26.02,                 // 苯胺
    'CC(=O)N': 43.09,                 // 乙酰胺
    NCCO: 46.25,                      // 2-氨基乙醇
    'Cn1cnc2c1c(=O)n(C)c(=O)n2C': 58.44, // 咖啡因（5元咪唑芳香、6元嘧啶二酮非芳香）
    '[O-][N+](=O)c1ccccc1': 43.14,    // 硝基苯（两性离子写法）
    'C1OC1': 12.53,                   // 环氧乙烷
    'CC#N': 23.79,                    // 乙腈
  };
  for (const [smi, want] of Object.entries(cases)) assert.equal(ertlTPSA(smi), want, smi);
  assert.equal(ertlTPSA('CS(C)=O'), 17.07);
  assert.equal(ertlTPSA('CS(C)=O', { includeSP: true }), 36.28);
});

test('芳香环检测：Hückel 4n+2 同时认得小写与凯库勒式，正确排除醌与环外 C=O', () => {
  assert.equal(aromaticRings('c1ccccc1').rings.length, 1);
  assert.equal(aromaticRings('C1=CC=CC=C1').rings.length, 1);
  assert.equal(aromaticRings('c1ccc2[nH]ccc2c1').rings.length, 2);
  assert.equal(aromaticRings('Cn1cnc2c1c(=O)n(C)c(=O)n2C').rings.length, 1);
  assert.equal(aromaticRings('O=C1C=CC(=O)C=C1').rings.length, 0);
  assert.equal(aromaticRings('O=C1CCc2ccccc12').rings.length, 1);
});

test('官能团识别：覆盖 30+ 官能团且高优先级不误报低优先级子结构', () => {
  const has = (smi, ids) => {
    const got = detectFunctionalGroups(smi).map(g => g.id);
    for (const id of ids) assert.ok(got.includes(id), `${smi}: 缺少 ${id}（得到 ${got.join(', ')}）`);
  };
  const lacks = (smi, ids) => {
    const got = detectFunctionalGroups(smi).map(g => g.id);
    for (const id of ids) assert.ok(!got.includes(id), `${smi}: 不应误报 ${id}（得到 ${got.join(', ')}）`);
  };

  has('COc1ccccc1C(=O)O', ['aromatic_ring', 'carboxylic_acid', 'ether', 'conjugated_carbonyl']);
  lacks('COc1ccccc1C(=O)O', ['ketone', 'alcohol', 'ester', 'phenol']);

  has('CC(=O)Oc1ccccc1C(=O)O', ['aromatic_ring', 'ester', 'carboxylic_acid']);
  lacks('CC(=O)Oc1ccccc1C(=O)O', ['ketone', 'alcohol', 'ether']);

  has('CC(=O)N', ['amide']);
  lacks('CC(=O)N', ['ketone', 'amine_primary']);
  has('CC(=O)NC', ['amide']);
  lacks('CC(=O)NC', ['ketone', 'amine_secondary']);

  has('Oc1ccccc1', ['aromatic_ring', 'phenol']);
  lacks('Oc1ccccc1', ['alcohol']);

  has('[O-][N+](=O)c1ccccc1', ['aromatic_ring', 'nitro']);
  lacks('[O-][N+](=O)c1ccccc1', ['amine_tertiary', 'quaternary_ammonium']);

  has('C1OC1', ['epoxide']);
  lacks('C1OC1', ['ether']);

  has('CC(=O)OC(=O)C', ['anhydride']);
  lacks('CC(=O)OC(=O)C', ['ester', 'ketone', 'ether']);

  has('CC(=O)Cl', ['acyl_halide']);
  lacks('CC(=O)Cl', ['ketone', 'alkyl_halide']);

  has('CC(=O)[O-]', ['carboxylate']);
  lacks('CC(=O)[O-]', ['carboxylic_acid', 'ketone']);

  has('CC#N', ['nitrile']);
  has('CC#C', ['alkyne']);
  has('CS(=O)(=O)C', ['sulfone']);
  has('CS(C)=O', ['sulfoxide']);
  has('CC(=O)C', ['ketone']);
  has('CC=O', ['aldehyde']);
  has('c1ccc(Br)cc1', ['aromatic_ring', 'aryl_halide']);
  has('CC(Br)C', ['alkyl_halide']);
});

test('杂化、红外预测（共轭与环张力）与参考 pKa 位点', () => {
  const am = hybridization('CC(=O)N');
  assert.deepEqual(am, ['sp3', 'sp2', 'sp2', 'sp2']); // 酰胺 N 共轭为 sp2
  assert.deepEqual(hybridization('CC#N'), ['sp3', 'sp', 'sp']);

  const irSat = predictIR('O=C1CCCCC1').bands.find(b => b.group === '酮');
  const irConj = predictIR('O=C1C=CCCC1').bands.find(b => b.group === '酮');
  const irR4 = predictIR('O=C1CCC1').bands.find(b => b.group === '酮');
  assert.ok(irConj.peak < irSat.peak && irSat.peak < irR4.peak, `${irConj.peak} < ${irSat.peak} < ${irR4.peak}`);
  assert.ok(predictIR('CC=O').bands.some(b => /Fermi/.test(b.mode)));
  assert.ok(predictIR('CC(=O)O').bands.some(b => /2500–3300/.test(b.range)));

  assert.ok(estimatePkaSites('CC(=O)CC(=O)C').sites.some(s => /β-二羰基/.test(s.group)));
  assert.ok(estimatePkaSites('c1ccncc1').sites.some(s => /吡啶/.test(s.group)));
  assert.ok(estimatePkaSites('Nc1ccccc1').sites.some(s => /芳胺/.test(s.group)));
});

test('潜在立体中心与综合描述符（Lipinski / Fsp3 / 可旋转键）', () => {
  assert.deepEqual(stereocenters('CC(O)C(=O)O').chiralCandidates, [1]);
  assert.deepEqual(stereocenters('CC(C)O').chiralCandidates, []);
  assert.deepEqual(stereocenters('CC=CC').ezCandidates, [[1, 2]]);
  assert.deepEqual(stereocenters('CC(C)=C').ezCandidates, []);

  const d = descriptors('CC(=O)Oc1ccccc1C(=O)O');
  assert.equal(d.hbd, 1);
  assert.equal(d.hba, 4);
  assert.equal(d.rotatableBonds, 3);
  assert.equal(d.tpsa, 63.6);
  assert.equal(d.lipinski.mwOk, true);
});

test('Morgan 指纹与结构对比：显式 H 不变性、异构体、同系物与凯库勒等价', () => {
  const sameH = compareMolecules('CCO', '[H]OCC');
  assert.equal(sameH.tanimoto, 1);
  assert.equal(sameH.sameConnectivity, true);
  assert.equal(sameH.relationship, '相同连接性');

  const sameAr = compareMolecules('c1ccncc1', 'C1=CC=NC=C1');
  assert.equal(sameAr.tanimoto, 1);
  assert.equal(sameAr.sameConnectivity, true);

  const iso = compareMolecules('CCO', 'COC');
  assert.equal(iso.sameFormula, true);
  assert.equal(iso.sameConnectivity, false);
  assert.equal(iso.relationship, '构造异构体（同分异构）');
  assert.equal(iso.delta.addedGroups[0].id, 'ether');
  assert.equal(iso.delta.removedGroups[0].id, 'alcohol');

  const hom = compareMolecules('CCO', 'CCCO');
  assert.match(hom.relationship, /同系物（相差 1 个 CH₂）/);
  assert.ok(morganFingerprint('CCO').count > 0);
});
