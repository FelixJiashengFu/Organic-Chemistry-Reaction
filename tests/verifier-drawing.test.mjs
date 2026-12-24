// 鱼钩（单电子）箭头与卡宾的画法：SVG 与 CDXML 一致，两根鱼钩不叠在一起，卡宾不会画成 / 读回成 CH₂。
import test from 'node:test';
import assert from 'node:assert/strict';
import { scene, renderMolecule, moleculeToCDXML, scenesToCDXML, verifyMechanism, buildPage, analyze } from '../core/index.js';

const h = (from, to, more = {}) => ({ from, to, kind: 'single', ...more });
const draw = (species, arrows) => scene(Object.entries(species).map(([id, mol]) => ({ id, mol })), arrows, { bondLength: 38, includeScene: true });
const nums = s => s.match(/-?[\d.]+/g).map(Number);
const arrowsOf = svg => [...svg.matchAll(/<path class="arrow" data-k="(\d+)"( data-kind="single")? d="([^"]+)" ([^>]*)\/><polygon points="([^"]+)"/g)]
  .map(m => ({ k: +m[1], single: !!m[2], d: nums(m[3]), dashed: /stroke-dasharray/.test(m[4]), head: nums(m[5]) }));

test('均裂：两根鱼钩各从自己那一端起笔，箭头只有半边，不再画 e⁻ 小球', () => {
  const { svg, geometry } = draw({ b: 'C[O:1][O:2]C' }, [h(['b:1', 'b:2'], 'b:1'), h(['b:1', 'b:2'], 'b:2')]);
  const [x, y] = arrowsOf(svg);
  assert.ok(x.single && y.single && !x.dashed && !y.dashed);
  assert.ok(Math.hypot(x.d[0] - y.d[0], x.d[1] - y.d[1]) > 5, '两根箭头的起点要分开');
  for (const a of [x, y]) assert.equal(a.head.length, 6, '半边箭头是三角形，整箭头是四个点');
  assert.doesNotMatch(svg, /e⁻|r="5\.5"/);
  assert.equal(arrowsOf(draw({ a: '[OH-:1]', b: '[CH3:2][Br:3]' }, [{ from: 'a:1', to: 'b:2' }]).svg)[0].head.length, 8);
  assert.deepEqual(geometry.curves.map(c => c.kind), ['single', 'single']);
});

test('倒钩画在弧鼓出的一侧，SVG 与 CDXML（HalfLeft / HalfRight）一致；单电子转移是虚线', () => {
  let left = 0, right = 0;
  for (const bend of [14, -14]) for (const flip of [false, true]) {
    const sc = scene([{ id: 'na', mol: '[Na:1]' }, { id: 'k', mol: 'C[C:2](=[O:3])C', flipX: flip }], [h('na:1', 'k:2', { transfer: true, bend })], { bondLength: 38, includeScene: true });
    const [a] = arrowsOf(sc.svg), c = sc.geometry.curves[0], side = (px, py) => Math.sign((c.p2.x - c.p0.x) * (py - c.p0.y) - (c.p2.y - c.p0.y) * (px - c.p0.x));
    assert.equal(a.dashed, true);
    assert.equal(c.transfer, true);
    // 倒钩尖（第二个点）与控制点在弦的同一侧
    assert.equal(side(a.head[2], a.head[3]), side(c.c.x, c.c.y));
    const cdxml = scenesToCDXML([{ scene: sc }]);
    assert.match(cdxml, c.half === 'right' ? /ArrowheadHead="HalfRight"/ : /ArrowheadHead="HalfLeft"/);
    assert.match(cdxml, /<curve [^>]*LineType="Dashed"/);
    assert.equal(c.half === 'right', side(c.c.x, c.c.y) > 0); // y 轴朝下：沿箭头方向看，叉积为正的一侧是右手边
    if (c.half === 'right') right++; else left++;
  }
  assert.ok(left && right, '两个方向都要试到');
  assert.doesNotMatch(scenesToCDXML([{ scene: draw({ b: '[Br:1][Br:2]' }, [h(['b:1', 'b:2'], 'b:1')]) }]), /Dashed/);
});

test('两根鱼钩汇到同一根新键：各停在自己来的一侧；从单电子那个点出发', () => {
  const { geometry, species } = draw({ a: 'CC[CH2:1]', b: 'C[CH:2]C' }, [h('a:1', ['a:1', 'b:2']), h('b:2', ['b:2', 'a:1'])]);
  const [p, q] = geometry.curves;
  assert.ok(p.p2.x < q.p2.x && Math.hypot(p.p2.x - q.p2.x, p.p2.y - q.p2.y) > 4);
  const A = species.a.atoms.find(a => a.map === 1), g = A.radAngles[0] * Math.PI / 180;
  assert.ok(Math.hypot(p.p0.x - A.x - Math.cos(g) * A.radR[0], p.p0.y - A.y - Math.sin(g) * A.radR[0]) < 5);
});

test('卡宾、氮宾：画出 C 与孤对，与 CH₂ / NH₂ 不同；CDXML 标 Radical="Singlet"，三线态标 Triplet', () => {
  assert.notEqual(renderMolecule('Cl[C]Cl'), renderMolecule('ClCCl'));
  assert.notEqual(renderMolecule('Cl[C]Cl', { lonePairs: false }), renderMolecule('ClCCl', { lonePairs: false }));
  assert.match(renderMolecule('Cl[C]Cl'), />C<\/text>/);
  for (const s of ['Cl[C]Cl', '[N]c1ccccc1', 'CN1C=CN(C)[C]1', 'C[Si]C']) assert.match(moleculeToCDXML(s), /Element="\d+" NumHydrogens="0" NeedsClean="yes" Radical="Singlet"/, s);
  for (const s of ['ClCCl', 'Nc1ccccc1', 'C[CH-]C', 'C[CH+]C', 'Cl[Sn]Cl']) assert.doesNotMatch(moleculeToCDXML(s), /Radical=/, s);
  const triplet = { atoms: [{ el: 'Cl' }, { el: 'C', radical: 2 }, { el: 'Cl' }], bonds: [{ a: 0, b: 1 }, { a: 1, b: 2 }] };
  assert.match(moleculeToCDXML(triplet), /Radical="Triplet"/);
  // 没有声明时按单线态计，并说明怎么写三线态
  assert.ok(analyze('Cl[C]Cl').issues.some(x => x.level === 'info' && /按单线态计：1 对孤对.*radical: 2/.test(x.msg)));
  assert.ok(!analyze('C[CH+]C').issues.some(x => /单线态/.test(x.msg)));
});

test('页面图例：只在用到时列出鱼钩与虚线鱼钩', () => {
  const page = arrows => buildPage({ title: 't', frames: [{ species: [{ id: 'na', smiles: '[Na:1]' }, { id: 'k', smiles: 'C[C:2](=[O:3])C' }], arrows }, { species: [{ id: 'na', smiles: '[Na+:1]' }, { id: 'k', smiles: 'C[C:2]([O-:3])C' }] }] });
  const html = page([h('na:1', 'k:2', { transfer: true }), { from: ['k:2', 'k:3'], to: 'k:3' }]);
  assert.match(html, /✓ 核验通过/);
  assert.match(html, /弯箭头：一对电子的流向/);
  assert.match(html, /虚线鱼钩：单电子转移/);
  assert.doesNotMatch(html, /半边箭头（鱼钩）/);
  assert.doesNotMatch(page([{ from: ['k:2', 'k:3'], to: 'k:3' }]), /鱼钩：/);
  assert.equal(verifyMechanism({ title: 't', frames: [{ species: [{ id: 'a', smiles: 'C' }] }] }).summary.skipped, 0);
});
