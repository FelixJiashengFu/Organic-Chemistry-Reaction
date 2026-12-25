// OCB-11：常用 d 区 / f 区金属与芳香碲原子必须能解析（以前一律报“未知元素”，整条命令失败）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, toMol, descriptors, ELEMENTS, isotopeMass } from '../core/index.js';

test('元素表收录常用过渡金属、镧系与锕系：不再把有效 SMILES 判成未知元素', () => {
  // 试剂、造影剂与放射性药物里真会出现的金属（审计里 RDKit 全部能解析，本库全部报错）
  const cases = {
    '[Sc+3]': 'Sc3+',        // Sc(OTf)3 路易斯酸
    '[Y+3]': 'Y3+',
    '[Nb](Cl)(Cl)(Cl)(Cl)Cl': 'Cl5Nb',
    '[Hf](Cl)(Cl)(Cl)Cl': 'Cl4Hf',
    '[Ta](Cl)(Cl)(Cl)(Cl)Cl': 'Cl5Ta',
    'O=[Re](=O)(=O)C': 'CH3O3Re', // MeReO3
    '[La+3]': 'La3+',
    '[Sm]': 'Sm',
    '[Gd+3]': 'Gd3+',        // 钆造影剂
    '[Yb+3]': 'Yb3+',
    '[Lu+3]': 'Lu3+',
    '[U]': 'U',
    '[Th]': 'Th',
  };
  for (const [smi, display] of Object.entries(cases)) {
    const a = analyze(smi);
    assert.equal(a.display, display, smi);
    // 过渡金属按 group 0 处理：不做价键 / 八隅体检查，所以没有 error
    assert.ok(!a.issues.some(x => x.level === 'error'), `${smi}: ${JSON.stringify(a.issues)}`);
  }

  // 钆对比剂 Gd-DTPA：整条分析链（analyze → descriptors）都要跑通
  const dtpa = '[Gd+3].[O-]C(=O)CN(CCN(CC(=O)[O-])CC(=O)[O-])CCN(CC(=O)[O-])CC(=O)[O-]';
  assert.equal(analyze(dtpa).charge, -2);
  assert.ok(descriptors(dtpa).heavyAtoms > 20);
});

test('元素表新增行的原子量与单同位素质量取值合理', () => {
  for (const sym of ['Sc', 'Y', 'Nb', 'Tc', 'La', 'Sm', 'Gd', 'Yb', 'Lu', 'Hf', 'Ta', 'Re', 'U']) {
    const e = ELEMENTS[sym];
    assert.ok(e, `缺少 ${sym}`);
    // 平均原子量与最丰（或最长寿命）同位素质量相差不超过 2 u，且都在 2Z 附近
    assert.ok(Math.abs(e.mass - e.mono) < 2.2, `${sym} ${e.mass} / ${e.mono}`);
    assert.ok(e.mono > 1.9 * e.Z && e.mono < 2.7 * e.Z, `${sym} ${e.mono} 对 Z=${e.Z} 不合理`);
  }
  // 核医学核素的精确质量已收录（不再按质量数近似）
  assert.equal(isotopeMass('Tc', 99), 98.9062508);
  assert.equal(isotopeMass('Lu', 177), 176.9437615);
  assert.ok(!analyze('[99Tc]').issues.some(x => /没有收录同位素/.test(x.msg)));
});

test('芳香碲 [te] 与芳香硒 [se] 同样可写', () => {
  const m = toMol('c1cc[te]c1');
  assert.equal(m.atoms.length, 5);
  assert.equal(m.atoms[3].el, 'Te');
  assert.equal(analyze('c1cc[te]c1').elementalFormula, 'C4H4Te');
  // 碲吩的碲提供孤对电子，不分双键；凯库勒化后环上两根双键
  assert.equal(m.bonds.filter(b => b.order === 2).length, 2);
});
