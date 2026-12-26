import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as lib from '../core/index.js';
import { specInEnglish } from '../app/catalog-en.mjs';
import { specTopics } from '../tools/topic-facts.mjs';
import { createDeck, createQuestion, checkMove } from '../practice/model.js';

const root = new URL('../', import.meta.url);
const topics = specTopics(fileURLToPath(root)).map(id => ({
  id, spec: JSON.parse(fs.readFileSync(new URL(`topics/${id}/spec.json`, root), 'utf8')),
}));
const questions = createDeck(lib, topics).map(entry => createQuestion(lib, entry));
const find = id => questions.find(q => q.id === id);

test('练习覆盖全部带箭头的专题步骤，保留原帧号，跳过纯构象变化', () => {
  const ids = topics.flatMap(t => t.spec.frames.flatMap((f, i) => f.arrows?.length ? [t.id + '/' + (i + 1)] : []));
  assert.deepEqual(questions.map(q => q.id), ids);
  assert.deepEqual([new Set(questions.map(q => q.topic.id)).size, questions.length,
    questions.reduce((n, q) => n + q.moves.length, 0)], [19, 67, 143]);
  assert.equal(find('diels-alder/1'), undefined);
  assert.equal(find('diels-alder/2').index, 1);
});

test('过滤核验失败、跳过电子账、带警告及暂不支持的转移或混合步骤', () => {
  const sn2 = find('sn2-azide-inversion/1').topic.spec;
  const bad = structuredClone(sn2), skipped = structuredClone(sn2), indexed = structuredClone(sn2);
  bad.frames[0].arrows[1].to = 'rbr:1';
  skipped.frames[0].checkArrows = false;
  indexed.frames[0].arrows[0].from = 'az#0';
  const draft = rxn => lib.draftMechanism(rxn).spec;
  const warned = draft('[CH2:1]=[CH2:2].[H:3][H:4]>>[H:3][CH2:1][CH2:2][H:4]');
  const set = draft('[Na:1].C[C:2](C)=[O:3]>>[Na+:1].C[C:2](C)[O-:3]');
  const mixed = draft('[OH-:1].[CH3:2][Br:3].[Br:4][Br:5]>>[OH:1][CH3:2].[Br-:3].[Br:4].[Br:5]');
  const many = draft('[OH-:1].[CH3:2][Br:3].[OH-:4].[CH3:5][Br:6].[OH-:7].[CH3:8][Br:9]>>[OH:1][CH3:2].[Br-:3].[OH:4][CH3:5].[Br-:6].[OH:7][CH3:8].[Br-:9]');
  assert.equal(lib.verifyMechanism(bad).ok, false);
  assert.equal(lib.verifyMechanism(skipped).coverage.complete, false);
  assert.ok(lib.verifyMechanism(warned).summary.warnings);
  for (const spec of [set, mixed, indexed, many]) {
    const r = lib.verifyMechanism(spec);
    assert.deepEqual([r.ok, r.coverage.complete, r.summary.warnings], [true, true, 0]);
  }
  const cases = [bad, skipped, warned, set, mixed, indexed, many];
  assert.deepEqual(createDeck(lib, [{ id: 'no-spec' }, ...cases.map((spec, id) => ({ spec, id }))]), []);
});

test('SN2：接受先画离去，不把画反、重复或指错成键端的箭头计入进度', () => {
  const q = find('sn2-azide-inversion/1');
  const attack = { from: '5', to: '1-5' }, leave = { from: '1-2', to: '2' };
  assert.deepEqual(checkMove(q, [], leave).remaining, [attack]);
  assert.equal(checkMove(q, [], { from: '1-2', to: '1' }).ok, false);
  assert.equal(checkMove(q, [leave], { from: '5', to: '2-5' }).ok, false);
  assert.equal(checkMove(q, [leave], leave).ok, false);
  assert.equal(checkMove(q, [leave], attack).complete, true);
  assert.deepEqual([q.bonds['1-2'], q.after.bonds['1-2'], q.after.bonds['1-5']], [1, undefined, 1]);
  assert.deepEqual([q.atoms[2].pairs, q.after.atoms[2].pairs, q.after.atoms[2].charge], [3, 4, -1]);
});

test('Diels–Alder 两种闭环方向都能完成，不能混用，提示只保留可完成的方向', () => {
  const q = find('diels-alder/2');
  const other = [{ from: '1-2', to: '2-3' }, { from: '5-6', to: '1-5' }, { from: '3-4', to: '4-6' }];
  assert.equal(q.paths.length, 2);
  assert.deepEqual(checkMove(q, [], other[0]).remaining, other.slice(1));
  assert.equal(checkMove(q, [other[0]], { from: '5-6', to: '4-6' }).ok, false);
  assert.equal(checkMove(q, other).alternate, true);
  assert.equal(checkMove(q, q.moves).alternate, false);
});

test('鱼钩箭头：均裂时同源异端，偶联时异源同端，两半不可互相替代', () => {
  for (const [step, a, b] of [[1, { from: '3-4', to: '3' }, { from: '3-4', to: '4' }],
    [4, { from: '4', to: '4-6' }, { from: '6', to: '4-6' }]]) {
    const q = find('radical-bromination/' + step);
    assert.ok(q.single);
    assert.equal(checkMove(q, [], a).complete, false);
    assert.equal(checkMove(q, [a], a).ok, false);
    assert.equal(checkMove(q, [a], b).complete, true);
    assert.equal((q.draw([a, b]).svg.match(/data-kind="single"/g) || []).length, 2);
  }
});

test('每种画法在任意顺序下都可完成，重新写入原规格后通过逐键与逐原子电子账核验', () => {
  function checkOrders(q, placed, rest) {
    const r = checkMove(q, placed);
    assert.deepEqual([r.ok, r.complete], [true, !rest.length], q.id);
    rest.forEach((move, i) => checkOrders(q, [...placed, move], rest.filter((_, j) => j !== i)));
  }
  for (const q of questions) for (const path of q.paths) {
    checkOrders(q, [], path);
    const spec = structuredClone(q.topic.spec);
    spec.frames[q.index].arrows = path.map(q.asArrow);
    const r = lib.verifyMechanism(spec);
    assert.deepEqual([r.ok, r.coverage.complete, r.summary.warnings], [true, true, 0], q.id);
  }
});

test('空白图和产物图不泄露弯箭头、箭头尖或步骤标题，切换语言不改变原子映射', () => {
  for (const q of questions) {
    const en = specInEnglish(q.topic.spec);
    const blank = q.draw([]), full = q.draw(q.moves), product = q.draw(q.moves, true, en);
    assert.doesNotMatch(blank.svg + product.svg, /class="arrow"|var\(--arrow|<title>|NaN|Infinity/, q.id);
    assert.doesNotMatch(product.svg, /[\u3400-\u9fff]/, q.id);
    assert.equal((full.svg.match(/class="arrow"/g) || []).length, q.moves.length, q.id);
    for (const { ref } of Object.values(q.atoms)) {
      const a = blank.resolve(ref).A, b = full.resolve(ref).A;
      assert.deepEqual([a.x, a.y], [b.x, b.y], q.id);
    }
    for (const [map, { ref }] of Object.entries(q.after.atoms)) assert.equal(product.resolve(ref).A.map, +map, q.id);
  }
});
