// 立体检查按几何比，不比 R/S 与 E/Z 标签；明确写了预期却没有东西可判时不能算通过。需要 rdkit，没装时跳过。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkStereochemistry, rdkitPython } from '../skills/organic-chemistry-graph/scripts/stereo.mjs';
import { research } from '../skills/organic-chemistry-graph/scripts/research.mjs';

const scripts = fileURLToPath(new URL('../skills/organic-chemistry-graph/scripts/', import.meta.url));
const python = (code, input) => spawnSync(rdkitPython(), ['-I', '-B', '-X', 'utf8', '-c', code, scripts], { encoding: 'utf8', input, windowsHide: true });
const optional = { skip: !process.env.OCG_RDKIT_PYTHON && python('import rdkit').status !== 0 && '可选测试需要 rdkit' };
const cli = (...args) => {
  const r = spawnSync(process.execPath, [scripts + 'ochem.mjs', 'stereo', ...args], { encoding: 'utf8' });
  return { status: r.status, stderr: r.stderr, json: r.stdout ? JSON.parse(r.stdout) : null };
};
const centre = (r, map) => r.centers.find(c => c.map === map);

test('写了 --expect 却没有东西可判：ok 为 false、undetermined 为 true、退出码 2', optional, () => {
  for (const reaction of [
    'C[C@@H](Br)CC.[OH-]>>C[C@@H](O)CC.[Br-]', // README 的反例：没有映射号
    'CCBr.[OH-]>>CCO.[Br-]', // 根本没有立体中心
    '[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][CH:2]([OH:6])[CH2:4][CH3:5].[Br-:3]', // 产物没写构型
    '[CH3:1][C@H:2]([CH2:3][Cl:4])[CH2:5][Br:6].[OH-:7]>>[CH3:1][C@H:2]([CH2:3][Cl:4])[CH2:5][OH:7].[Br-:6]', // 只有旁观中心
  ]) for (const expect of ['inversion', 'retention']) {
    const r = cli(reaction, '--expect', expect);
    assert.equal(r.status, 2, reaction + r.stderr);
    assert.equal(r.json.ok, false);
    assert.equal(r.json.undetermined, true);
    assert.equal(r.json.issues.filter(i => i.code === 'expectation_undetermined').length, 1);
  }
  // 没有预期（any）时照旧只报事实
  const any = cli('C[C@@H](Br)CC.[OH-]>>C[C@@H](O)CC.[Br-]');
  assert.equal(any.status, 0);
  assert.equal(any.json.undetermined, false);
  // 单份结构证明不了消旋：标出来，但不算矛盾
  const racemize = checkStereochemistry('[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@@H:2]([OH:6])[CH2:4][CH3:5].[Br-:3]', 'racemize');
  assert.deepEqual([racemize.ok, racemize.undetermined, centre(racemize, 2).verdict], [true, true, 'unknown']);
});

test('换掉的取代基编没编号，结论都一样；README 与 --help 的例子不再带提醒', optional, () => {
  const mapped = '[CH3:1][C@H:2]([Br:3])[CH2:4][OH:5].[C-:6]#[N:7]>>[CH3:1][C@H:2]([C:6]#[N:7])[CH2:4][OH:5].[Br-:3]';
  const partly = '[CH3:1][C@H:2](Br)[CH2:4][OH:5].[C-]#N>>[CH3:1][C@H:2](C#N)[CH2:4][OH:5].[Br-]';
  const bare = 'C[C@H:2](Br)CO.[C-]#N>>C[C@H:2](C#N)CO.[Br-]';
  for (const reaction of [mapped, partly, bare]) {
    assert.equal(checkStereochemistry(reaction, 'retention').ok, true, reaction);
    const bad = checkStereochemistry(reaction, 'inversion');
    assert.deepEqual([bad.ok, bad.undetermined, centre(bad, 2).configurationChanged], [false, false, false], reaction);
  }
  for (const reaction of ['C[C@@H:1](Br)CC.[OH-]>>C[C@H:1](O)CC.[Br-]', 'C[C@H:1](Br)CC.[OH-]>>C[C@@H:1](O)CC.[Br-]']) {
    const r = checkStereochemistry(reaction, 'inversion');
    assert.equal(r.ok, true);
    assert.deepEqual(r.issues, []);
  }
});

test('旁观中心：远端取代只换了优先级不算变，真的翻了才算', optional, () => {
  const left = '[CH3:1][C@H:2]([CH2:3][Cl:4])[CH2:5][Br:6].[OH-:7]>>';
  const kept = checkStereochemistry(left + '[CH3:1][C@H:2]([CH2:3][Cl:4])[CH2:5][OH:7].[Br-:6]');
  assert.equal(kept.ok, true);
  assert.notEqual(centre(kept, 2).before, centre(kept, 2).after); // 标签确实变了
  assert.deepEqual([centre(kept, 2).reacting, centre(kept, 2).configurationChanged, centre(kept, 2).verdict], [false, false, 'pass']);
  const flipped = checkStereochemistry(left + '[CH3:1][C@@H:2]([CH2:3][Cl:4])[CH2:5][OH:7].[Br-:6]');
  assert.equal(centre(flipped, 2).before, centre(flipped, 2).after); // 标签反而一样
  assert.deepEqual([flipped.ok, centre(flipped, 2).configurationChanged], [false, true]);
  assert.match(flipped.issues[0].msg, /没有参与成键或断键/);
});

test('双键：同一个烯烃两种编号不算变；Suzuki 换掉 I 保持顺反；真的变了报出来', optional, () => {
  const bonds = r => checkStereochemistry(r).doubleBonds;
  assert.deepEqual(bonds('[CH3:1]/[CH:2]=[C:3]([CH2:4][Cl:5])/[CH2:6][OH:8]>>[CH3:1]/[CH:2]=[C:3](CCl)/CO'), [{ maps: [2, 3], before: 'Z', after: 'Z', changed: false }]);
  assert.deepEqual(bonds('[CH3:1]/[CH:2]=[CH:3]/I.Bc1ccccc1>>[CH3:1]/[CH:2]=[CH:3]/c1ccccc1.BI'), [{ maps: [2, 3], before: 'E', after: 'E', changed: false }]);
  assert.deepEqual(bonds('[CH3:1]/[CH:2]=[N:3]/[OH:4]>>[CH3:1]/[CH:2]=[N:3]\\[OH:4]'), [{ maps: [2, 3], before: 'E', after: 'Z', changed: true }]);
  // 加氢之后双键没了：正常，不提醒
  assert.deepEqual(checkStereochemistry('[CH3:1]/[CH:2]=[CH:3]/[CH3:4].[HH]>>[CH3:1][CH2:2][CH2:3][CH3:4]').issues, []);
});

test('孤对与对称的环也能比；同种元素换没换看不出来时不乱说', optional, () => {
  const verdict = (reaction, expect, map) => centre(checkStereochemistry(reaction, expect), map).verdict;
  // 膦氧化、亚砜亚胺化：孤对算一个取代基
  assert.equal(verdict('C[P@:1](CC)c1ccccc1.O=O>>C[P@:1](=O)(CC)c1ccccc1', 'retention', 1), 'pass');
  assert.equal(verdict('C[S@:1](=O)c1ccccc1>>C[S@@:1](=O)(=N)c1ccccc1', 'retention', 1), 'pass');
  // 4-甲基环己基溴 + N3−：环的两条链一样，看整个分子的顺反
  const ring = 'C[C@H]1CC[C@@H:2](Br)CC1.[N-]=[N+]=[N-]>>';
  assert.equal(verdict(ring + 'C[C@H]1CC[C@H:2](N=[N+]=[N-])CC1.[Br-]', 'inversion', 2), 'pass');
  assert.equal(verdict(ring + 'C[C@H]1CC[C@@H:2](N=[N+]=[N-])CC1.[Br-]', 'inversion', 2), 'fail');
  // Mitsunobu：O 换 O 又没编号。翻转只能来自断键，所以按 inversion 判得了；只问事实时说看不出来
  const mitsunobu = 'C[C@H:2](O)CC.CC(=O)O>>C[C@@H:2](OC(C)=O)CC.O';
  assert.equal(verdict(mitsunobu, 'inversion', 2), 'pass');
  const any = checkStereochemistry(mitsunobu, 'any');
  assert.deepEqual([any.ok, centre(any, 2).reacting, centre(any, 2).verdict, centre(any, 2).reason], [true, null, 'unknown', 'substituent_not_mapped']);
  // 两个中心同时换掉两个取代基：判不了就说判不了
  assert.equal(centre(checkStereochemistry('[CH3:1][C@:2]([F:3])([Cl:4])[Br:5].[OH-:6].[NH2-:7]>>[CH3:1][C@:2]([F:3])([OH:6])[NH2:7].[Cl-:4].[Br-:5]'), 2).reason, 'several_changed');
  // 反应中新生成的中心没有“翻转 / 保持”
  assert.equal(centre(checkStereochemistry('C[C:2](=O)CC.[HH]>>C[C@H:2](O)CC'), 2).reason, 'not_a_stereocentre');
});

test('随机改写 SMILES、随机去掉映射号：该变的变、不该变的不变，判错 0 次', optional, () => {
  const r = python(`
import json, random, sys
sys.path.insert(0, sys.argv[1])
import stereo_check as S
from rdkit import Chem
rng = random.Random(20261224)
mols = """C[C@@H](C(=O)O)N
C[C@]12CC[C@H]3[C@@H](CC=C4C[C@@H](O)CC[C@]34C)[C@@H]1CC[C@@H]2[C@H](C)CCCC(C)C
CC1(C)S[C@@H]2[C@H](NC(=O)Cc3ccccc3)C(=O)N2[C@H]1C(=O)O
C[C@H]1CC[C@@H](C(C)C)C[C@@H]1O
C[C@H](Cl)[C@@H](Br)CO
O=C(O)[C@H](O)[C@@H](O)C(=O)O
C[S@](=O)c1ccc(C)cc1
CO[C@@H]1C[C@H](C)O[C@H](OC)[C@H]1Cl
C/C=C/[C@H](O)C(=O)OC""".split()
count = {"right": 0, "unknown": 0, "wrong": []}
for t in range(300):
    left = Chem.MolFromSmiles(rng.choice(mols))
    numbers = list(range(1, left.GetNumAtoms() + 1)); rng.shuffle(numbers)
    for a, n in zip(left.GetAtoms(), numbers): a.SetAtomMapNum(n)
    right, inverted = Chem.RWMol(left), set()
    for a in right.GetAtoms():
        if a.GetChiralTag() in S.TETRAHEDRAL and rng.random() < .35:
            a.InvertChirality(); inverted.add(a.GetAtomMapNum())
    halogen = [a for a in right.GetAtoms() if a.GetSymbol() in ("Cl", "Br")]
    if halogen and rng.random() < .6:
        a = rng.choice(halogen); a.SetAtomicNum(9); a.SetAtomMapNum(900)
    share, sides = rng.choice((0, .5, 1)), []
    for m in (left, right.GetMol()):
        m = Chem.Mol(m); Chem.SanitizeMol(m)
        for a in m.GetAtoms():
            if a.GetChiralTag() not in S.TETRAHEDRAL and rng.random() < share: a.SetAtomMapNum(0)
        sides.append(Chem.MolToSmiles(m, doRandom=True))
    for c in S.check({"reaction": ">>".join(sides)})["centers"]:
        if c["configurationChanged"] is None: count["unknown"] += 1
        elif c["configurationChanged"] == (c["map"] in inverted): count["right"] += 1
        else: count["wrong"].append([">>".join(sides), c])
print(json.dumps(count))
`);
  assert.equal(r.status, 0, r.stderr);
  const { right, unknown, wrong } = JSON.parse(r.stdout);
  assert.deepEqual(wrong, []);
  assert.ok(right > 800, `只比了 ${right} 次`);
  assert.ok(unknown < right * 0.1, `${unknown} 次判不了`);
});

test('research：没得到检验与构型矛盾分开报', optional, () => {
  const spectator = '[CH3:1][C@H:2]([CH2:3][Cl:4])[CH2:5][Br:6].[OH-:7]>>[CH3:1][C@H:2]([CH2:3][Cl:4])[CH2:5][OH:7].[Br-:6]';
  const retained = '[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@H:2]([OH:6])[CH2:4][CH3:5].[Br-:3]';
  const { records } = research([spectator, { reaction: spectator, expect: 'inversion' }, { reaction: retained, expect: 'inversion' }, { reaction: retained, expect: 'racemize' }]);
  assert.deepEqual(records.map(r => r.problems), [[], ['stereo_undetermined'], ['stereochemistry'], ['stereo_undetermined']]);
});
