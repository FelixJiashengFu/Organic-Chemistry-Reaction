// 立体化学护栏测试：映射号对齐、翻转/保持判定、优先级互换陷阱、旁观中心、E/Z，以及 rdkit 缺失时的提示。
// 需要 rdkit 的用例在没装时自动跳过；不需要 Python 的用例（用法错误、缺失提示）始终运行。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EXPECTATIONS, checkStereochemistry, rdkitPython, rdkitStatus } from '../skills/organic-chemistry-graph/scripts/stereo.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-stereo-手性 '));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const script = path.join(root, 'skills/organic-chemistry-graph/scripts/ochem.mjs');
const cli = (args, env = {}) => spawnSync(process.execPath, [script, ...args], {
  encoding: 'utf8', cwd: dir, env: { ...process.env, ...env },
});
const absent = { OCG_RDKIT_PYTHON: path.join(dir, 'python-missing') };
const probe = spawnSync(rdkitPython(), ['-I', '-c', 'import rdkit'], { windowsHide: true });
const optional = { skip: !process.env.OCG_RDKIT_PYTHON && probe.status !== 0 && '可选测试需要 rdkit' };

// 同一个 SN2，只差产物的 @ / @@：这正是 check 分不出来、stereo 要分出来的那一对
const INVERT = '[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@@H:2]([OH:6])[CH2:4][CH3:5].[Br-:3]';
const RETAIN = '[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@H:2]([OH:6])[CH2:4][CH3:5].[Br-:3]';
// Br 换成 CN：反应物里 Br 排第一，产物里 CH2OH 升到第一、CN 退到第二，两个优先级互换。
// 几何上这一步是构型保持，但两侧的 CIP 标签却是 S → R，直接比标签会误判成翻转。
const TRAP = '[CH3:1][C@H:2]([Br:3])[CH2:4][OH:5].[C-:6]#[N:7]>>[CH3:1][C@H:2]([C:6]#[N:7])[CH2:4][OH:5].[Br-:3]';

test('不装 rdkit 时：默认命令照常跑，stereo 明确报缺失并给安装提示', () => {
  const plain = cli(['check', 'CC(=O)O.OCC>>CC(=O)OCC.O'], absent);
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(JSON.parse(plain.stdout).balanced, true);

  const missing = cli(['stereo', INVERT, '--expect', 'inversion'], absent);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /rdkit/);
  assert.match(missing.stderr, /OCG_RDKIT_PYTHON/);
});

test('用法错误不需要 Python 就能报出来', () => {
  assert.match(cli(['stereo', INVERT, '--expect', 'sideways'], absent).stderr, /--expect 只能是/);
  assert.match(cli(['stereo', INVERT, '--oops'], absent).stderr, /参数无效/);
  assert.match(cli(['stereo'], absent).stderr, /需要 反应 SMILES/);
  assert.deepEqual(EXPECTATIONS, ['inversion', 'retention', 'racemize', 'any']);
});

test('check 分不出构型，stereo 分得出', optional, () => {
  // 先确认 check 对这两条反应给出完全相同的结论——这就是这个工具存在的理由
  for (const reaction of [INVERT, RETAIN]) {
    const r = cli(['check', reaction]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).balanced, true);
  }
  const good = checkStereochemistry(INVERT, 'inversion');
  assert.equal(good.ok, true);
  assert.equal(good.summary.failed, 0);
  assert.deepEqual(good.centers.map(c => [c.map, c.before, c.after, c.verdict]), [[2, 'S', 'R', 'pass']]);

  const bad = checkStereochemistry(RETAIN, 'inversion');
  assert.equal(bad.ok, false);
  assert.equal(bad.summary.failed, 1);
  assert.match(bad.issues.find(i => i.level === 'error').msg, /预期构型翻转，实际保持/);

  // expect: retention 时两者的结论正好反过来
  assert.equal(checkStereochemistry(RETAIN, 'retention').ok, true);
  assert.equal(checkStereochemistry(INVERT, 'retention').ok, false);
  // expect: any 只报事实，不判对错
  for (const reaction of [INVERT, RETAIN]) assert.equal(checkStereochemistry(reaction, 'any').ok, true);
});

test('取代基优先级互换时，直接比 CIP 标签会误判，哑原子对齐不会', optional, () => {
  const r = checkStereochemistry(TRAP, 'inversion');
  const centre = r.centers.find(c => c.map === 2);
  // 标签确实变了（S → R），但几何上是构型保持，所以不该算翻转
  assert.equal(centre.before, 'S');
  assert.equal(centre.after, 'R');
  assert.equal(centre.method, 'dummy-aligned');
  assert.equal(centre.configurationChanged, false);
  assert.equal(centre.verdict, 'fail');
  assert.equal(r.ok, false);
  // 同一条反应按 retention 判就该通过
  assert.equal(checkStereochemistry(TRAP, 'retention').ok, true);
});

test('没参与反应的立体中心变了一律报错，与 expect 无关', optional, () => {
  const reaction = '[CH3:1][C@H:2]([Br:3])[C@H:7]([OH:8])[CH3:9].[OH-:6]'
    + '>>[CH3:1][C@@H:2]([OH:6])[C@@H:7]([OH:8])[CH3:9].[Br-:3]';
  for (const expect of ['inversion', 'any']) {
    const r = checkStereochemistry(reaction, expect);
    assert.equal(r.ok, false, expect);
    const spectator = r.centers.find(c => c.map === 7);
    assert.equal(spectator.reacting, false);
    assert.equal(spectator.verdict, 'fail');
    assert.match(r.issues.find(i => i.level === 'error').msg, /没有参与成键或断键/);
    // 参与反应的那个中心照常按 expect 判
    assert.equal(r.centers.find(c => c.map === 2).reacting, true);
  }
});

test('双键的 E/Z 变化会报出来，没标构型的中心只给 warning', optional, () => {
  const ez = checkStereochemistry('[CH3:1]/[CH:2]=[CH:3]/[CH3:4]>>[CH3:1]/[CH:2]=[CH:3]\\[CH3:4]', 'any');
  assert.deepEqual(ez.doubleBonds, [{ maps: [2, 3], before: 'E', after: 'Z', changed: true }]);
  assert.equal(ez.summary.doubleBondsChanged, 1);

  // 产物没写构型：判不了，给 warning 而不是错判；写明的预期没得到检验，所以整体不算通过
  const half = checkStereochemistry(
    '[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][CH:2]([OH:6])[CH2:4][CH3:5].[Br-:3]', 'inversion');
  assert.equal(half.centers.find(c => c.map === 2)?.verdict, 'unknown');
  assert.ok(half.issues.some(i => i.level === 'warning' && /没写构型/.test(i.msg)));
  assert.equal(half.ok, false);
  assert.equal(half.undetermined, true);
});

test('没有立体中心的反应与守恒结论一起回传；映射号元素不一致直接报错', optional, () => {
  const none = cli(['stereo', '[CH3:1][CH2:2][Br:3].[OH-:4]>>[CH3:1][CH2:2][OH:4].[Br-:3]', '--expect', 'inversion']);
  assert.equal(none.status, 2, none.stderr); // 预期了翻转却没有中心可判：不能算通过
  const parsed = JSON.parse(none.stdout);
  assert.equal(parsed.undetermined, true);
  assert.equal(parsed.summary.centers, 0);
  assert.equal(parsed.balance.balanced, true);

  const swapped = checkStereochemistry('[CH3:1][CH2:2][Br:3].[OH-:4]>>[CH3:1][CH2:2][OH:3].[Br-:4]', 'any');
  assert.equal(swapped.ok, false);
  assert.equal(swapped.issues.filter(i => i.level === 'error').length, 2);
});

test('不守恒的反应即使构型没问题也以退出码 2 结束', optional, () => {
  const r = cli(['stereo', '[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@@H:2]([OH:6])[CH2:4][CH3:5]']);
  assert.equal(r.status, 2, r.stderr);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.balance.balanced, false);
  assert.equal(parsed.ok, true); // 构型本身没问题，是守恒不过
});

test('rdkitStatus 不抛错，缺失时给安装提示', () => {
  const status = rdkitStatus();
  assert.equal(typeof status.available, 'boolean');
  if (status.available) assert.match(status.version, /^\d{4}\./);
  else assert.match(status.hint, /rdkit/);
});
