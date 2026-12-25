// RDKit 差分测试（可选，装了 rdkit 才跑；没装就整文件跳过）。
// 这个库自己实现芳香性、TPSA、可旋转键、Csp³ 比例、HBD / HBA 与潜在立体中心，所以每一项都可能
// 跟公认实现悄悄分家。这里逐项对照 RDKit，并且要求：凡是对不上的，必须在 KNOWN 里写明原因；
// 出现没有登记的分歧就判失败（新的分歧要么是回归，要么是需要先想清楚再登记的设计选择）。
//
// 分子清单的来源：审计用的 2664 分子集合里“手写”那部分（审计作者逐类手写的 hand.tsv：fused、
// charged、nsp、het、drug、bridged、isotope、radical…），这里按本车道碰过的感知功能挑了 63 个，
// 名字与 SMILES 原样抄过来。其余的 2600 多个来自 RDKit Contrib 自带的数据文件，由合并者在
// GitHub 上整套跑，本地只跑这一小份（内存紧张，见 oc-perception.md）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { rdkitPython } from '../skills/organic-chemistry-graph/scripts/stereo.mjs';
import { aromaticRings, ertlTPSA, descriptors, stereocenters, toMol } from '../core/index.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const helper = path.join(root, 'tests/rdkit_parity.py');

// name, SMILES。括号里是这一行为什么在清单里。
const MOLECULES = [
  // 稠环芳香（OCB-05）
  ['naphthalene', 'c1ccc2ccccc2c1'],
  ['anthracene', 'c1ccc2cc3ccccc3cc2c1'],
  ['phenanthrene', 'c1ccc2c(c1)ccc1ccccc12'],
  ['pyrene', 'c1cc2ccc3cccc4ccc(c1)c2c34'],
  ['perylene', 'c1cc2cccc3c4cccc5cccc(c(c1)c23)c45'],
  ['coronene', 'c1cc2ccc3ccc4ccc5ccc6ccc1c1c2c3c4c5c61'],
  ['benzopyrene', 'c1ccc2c(c1)cc1ccc3cccc4ccc2c1c34'],
  ['triphenylene', 'c1ccc2c(c1)c1ccccc1c1ccccc21'],
  ['fluoranthene', 'c1ccc2c(c1)-c1cccc3cccc-2c13'],
  ['acenaphthylene', 'C1=Cc2cccc3cccc1c23'],
  ['azulene', 'c1ccc2cccc2cc1'],
  ['pentalene', 'C1=CC2=CC=CC2=C1'],
  ['heptalene', 'C1=CC=C2C=CC=CC=C2C=C1'],
  ['fluorene', 'C1c2ccccc2-c2ccccc12'],
  ['pquinone', 'O=C1C=CC(=O)C=C1'],
  ['anthraquinone', 'O=C1c2ccccc2C(=O)c2ccccc12'],
  // 杂环
  ['pyridine', 'c1ccncc1'],
  ['pyrrole', 'c1cc[nH]c1'],
  ['furan', 'c1ccoc1'],
  ['thiophene', 'c1ccsc1'],
  ['pyridine_N_oxide', '[O-][n+]1ccccc1'],
  ['indole', 'c1ccc2[nH]ccc2c1'],
  ['imidazole', 'c1c[nH]cn1'],
  // 带电的 N / O（OCB-08）
  ['tetramethylammonium', 'C[N+](C)(C)C'],
  ['acylium', 'CC#[O+]'],
  ['oxonium', 'C[O+](C)C'],
  ['hydronium', '[OH3+]'],
  ['hydroxide', '[OH-]'],
  ['ammonium', '[NH4+]'],
  ['amide_anion', '[NH2-]'],
  ['nitrilium', 'CC#[NH+]'],
  ['betaine', 'C[N+](C)(C)CC(=O)[O-]'],
  ['glycine_zw', '[NH3+]CC(=O)[O-]'],
  ['phenoxide', '[O-]c1ccccc1'],
  ['phenylazide', '[N-]=[N+]=Nc1ccccc1'],
  ['nitromethane', 'C[N+](=O)[O-]'],
  ['nitrobenzene', '[O-][N+](=O)c1ccccc1'],
  ['TMAO', 'C[N+](C)(C)[O-]'],
  // 自由基（OCB-08）
  ['TEMPO', 'CC1(C)CCCC(C)(C)N1[O]'],
  // 硫与磷（OCB-06、OCB-09）
  ['DMSO', 'CS(C)=O'],
  ['sulfolane', 'O=S1(=O)CCCC1'],
  ['dimethylsulfate', 'COS(=O)(=O)OC'],
  ['sulfinate', 'CS(=O)O'],
  ['sulfonamide', 'Cc1ccc(cc1)S(N)(=O)=O'],
  ['thioacetamide', 'CC(N)=S'],
  ['thioester', 'CCSC(C)=O'],
  ['disulfide', 'CSSC'],
  ['isocyanate', 'CN=C=O'],
  ['isothiocyanate', 'CN=C=S'],
  ['phosphoricacid', 'OP(O)(O)=O'],
  ['HMPA', 'CN(C)P(=O)(N(C)C)N(C)C'],
  ['sarin', 'CC(C)OP(C)(F)=O'],
  // 药物（综合）
  ['aspirin', 'CC(=O)Oc1ccccc1C(=O)O'],
  ['paracetamol', 'CC(=O)Nc1ccc(O)cc1'],
  ['caffeine', 'Cn1cnc2c1c(=O)n(C)c(=O)n2C'],
  ['sulfamethoxazole', 'Cc1cc(NS(=O)(=O)c2ccc(N)cc2)no1'],
  ['busulfan', 'CS(=O)(=O)OCCCCOS(C)(=O)=O'],
  ['omeprazole', 'COc1ccc2[nH]c(nc2c1)S(=O)Cc1ncc(C)c(OC)c1C'],
  // 桥环（OCB-10 里还没解决的一类）
  ['norbornane', 'C1CC2CCC1C2'],
  ['adamantane', 'C1C2CC3CC1CC(C2)C3'],
  ['camphor', 'CC1(C)C2CCC1(C)C(=O)C2'],
  // 其它
  ['azobenzene', 'c1ccc(cc1)/N=N/c1ccccc1'],
  ['allene', 'C=C=C'],
];

// 已登记的分歧：分子名 → { 项: 原因 }。没登记的分歧一律判失败。
const KNOWN = {
  // 环外 C=O 的环不算芳香，是本库写在文档里的选择：咖啡因 TPSA 58.44 与 PubChem 一致，RDKit 给 61.82
  caffeine: { arom: '环外 C=O 的嘧啶二酮环不算芳香（与 PubChem 的 TPSA 58.44 一致，RDKit 61.82）', tpsa: '同前', tpsaSP: '同前' },
  // 只由环几何打破对称的桥头碳：WL 颜色分不开，stereocenters 的 note 里已写明（OCB-10 未解决的一类）
  norbornane: { chiral: '桥头碳的两条环支路在构造上等价，拓扑判定分不出' },
  adamantane: { chiral: '同上' },
};

const probe = spawnSync(rdkitPython(), ['-I', '-c', 'import rdkit'], { windowsHide: true });
const optional = { skip: !process.env.OCG_RDKIT_PYTHON && probe.status !== 0 && '可选测试需要 rdkit' };

test('感知结果与 RDKit 的差分：没登记的分歧一律失败', optional, () => {
  const run = spawnSync(rdkitPython(), ['-I', helper], {
    encoding: 'utf8', windowsHide: true,
    input: JSON.stringify({ smiles: MOLECULES.map(m => m[1]) }),
  });
  if (run.status === 3) return; // 运行时才发现没装 rdkit
  assert.equal(run.status, 0, run.stderr);
  const { rdkit, records } = JSON.parse(run.stdout);
  assert.equal(records.length, MOLECULES.length);

  const unexpected = [];
  const registered = [];
  MOLECULES.forEach(([name, smi], k) => {
    const ref = records[k];
    assert.ok(!ref.error, `${name}: ${ref.error}`);
    const mol = toMol(smi);
    const d = descriptors(mol);
    const st = stereocenters(mol);
    const mine = {
      atoms: mol.atoms.length,
      h: mol.atoms.map(a => a.h || 0),
      arom: [...aromaticRings(mol).atomSet].sort((x, y) => x - y),
      tpsa: ertlTPSA(mol),
      tpsaSP: ertlTPSA(mol, { includeSP: true }),
      rotStrict: d.rotatableBonds,
      rotNonStrict: d.rotatableBonds,
      fsp3: d.fsp3,
      hbd: d.hbd,
      hba: d.hba,
      chiral: st.chiralCandidates,
      ez: st.ezCandidates.map(p => [...p].sort((x, y) => x - y)),
    };
    for (const key of Object.keys(mine)) {
      const a = JSON.stringify(mine[key]), b = JSON.stringify(ref[key]);
      if (a === b) continue;
      // 可旋转键：与 Strict / NonStrict 任一相同就算对得上
      if ((key === 'rotStrict' || key === 'rotNonStrict') && (mine.rotStrict === ref.rotStrict || mine.rotStrict === ref.rotNonStrict)) continue;
      if (KNOWN[name]?.[key]) { registered.push(`${name}.${key}`); continue; }
      unexpected.push(`${name}.${key}: 本库 ${a}，RDKit ${b}`);
    }
  });
  console.log(`rdkit ${rdkit}；${MOLECULES.length} 个分子 × 11 项；已登记的分歧 ${registered.length} 处：${registered.join('、') || '无'}`);
  assert.deepEqual(unexpected, [], '出现没登记的分歧：\n' + unexpected.join('\n'));
});
