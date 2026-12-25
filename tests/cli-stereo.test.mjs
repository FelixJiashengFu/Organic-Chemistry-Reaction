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

test('环上的 SN2：两个中心都编了号、环碳没编号，也判得了；旁观的中心不算变', optional, () => {
  // 离去基团一换，另一个中心的两条环链就都不一样了：不能因此把旁观中心当成“也许参与了反应”
  for (const [left, inverted, retained] of [
    ['C[C@H:5]1CC[C@@H:2](Br)CC1.[N-]=[N+]=[N-]', 'C[C@H:5]1CC[C@H:2](N=[N+]=[N-])CC1.[Br-]', 'C[C@H:5]1CC[C@@H:2](N=[N+]=[N-])CC1.[Br-]'], // 1,4：两条链一样长
    ['C[C@H:5]1CCC[C@@H:2](Br)C1.[OH-]', 'C[C@H:5]1CCC[C@H:2](O)C1.[Br-]', 'C[C@H:5]1CCC[C@@H:2](O)C1.[Br-]'], // 1,3：一长一短
    ['[CH3:1][C@H:5]1[CH2:6][CH2:7][C@@H:2]([Br:3])[CH2:8][CH2:9]1.[OH-:4]', '[CH3:1][C@H:5]1[CH2:6][CH2:7][C@H:2]([OH:4])[CH2:8][CH2:9]1.[Br-:3]', '[CH3:1][C@H:5]1[CH2:6][CH2:7][C@@H:2]([OH:4])[CH2:8][CH2:9]1.[Br-:3]'],
  ]) for (const [right, changed] of [[inverted, true], [retained, false]]) {
    const r = checkStereochemistry(`${left}>>${right}`, 'inversion');
    assert.deepEqual([r.ok, r.undetermined, centre(r, 2).configurationChanged], [changed, false, changed], right);
    assert.deepEqual([centre(r, 5).reacting, centre(r, 5).configurationChanged, centre(r, 5).verdict], [false, false, 'pass'], right);
  }
  // 两处同时换：相对构型一样，看不出是都翻转还是都保持
  const both = checkStereochemistry('Br[C@H:5]1CC[C@@H:2](Br)CC1.[OH-].[OH-]>>O[C@@H:5]1CC[C@H:2](O)CC1.[Br-].[Br-]', 'inversion');
  assert.deepEqual([both.ok, both.undetermined, centre(both, 2).reason], [false, true, 'relative_only']);
  // 没有中心参与反应，顺式却画成了反式
  const ring = '[CH3:1][C@H:5]1[CH2:6][CH2:7][C@@H:2]([OH:3])[CH2:8][CH2:9]1.[CH3:4][I:10]>>[CH3:1][C@H:5]1[CH2:6][CH2:7]';
  assert.deepEqual(checkStereochemistry(ring + '[C@@H:2]([O:3][CH3:4])[CH2:8][CH2:9]1.[IH:10]').issues, []);
  assert.equal(checkStereochemistry(ring + '[C@H:2]([O:3][CH3:4])[CH2:8][CH2:9]1.[IH:10]').ok, false);
  // 两条链都改过、又没有别的映射原子作参照：不猜
  assert.equal(centre(checkStereochemistry('C[C@:1](F)(CCO)CCBr>>C[C@:1](F)(CC=O)CCI'), 1).reason, 'symmetric_branches');
});

test('环氧开环、糖环：氧没编号也不把旁观中心判成“该翻转而没翻”', optional, () => {
  const states = (reaction, expect) => { const r = checkStereochemistry(reaction, expect); return [r.ok, r.undetermined, r.centers.map(c => `${c.map}${c.configurationChanged ? '翻' : ''}:${c.verdict}`).join(' ')]; };
  // 水、醇从背面打开环氧：一个氧变两个，翻转的那个中心就是被进攻的，另一个留着原来的氧
  const oxide = 'C1C[C@H:1]2O[C@@H:2]2C1.O>>', trans = 'C1C[C@H:1](O)[C@H:2](O)C1', cis = 'C1C[C@@H:1](O)[C@H:2](O)C1';
  assert.deepEqual(states(oxide + trans, 'inversion'), [true, false, '1翻:pass 2:pass']);
  assert.deepEqual(states(oxide + trans, 'retention'), [false, false, '1翻:fail 2:pass']);
  assert.deepEqual(states(oxide + cis, 'inversion'), [false, false, '1:fail 2:fail']);
  assert.deepEqual(states('C[C@H:2]1O[C@@H:4]1C.CO>>C[C@H:4]([C@@H:2](OC)C)O', 'inversion'), [true, false, '2翻:pass 4:pass']);
  assert.deepEqual(states(`${trans}>>C1C[C@H:1]2O[C@@H:2]2C1.O`, 'inversion'), [true, false, '1翻:pass 2:pass']); // 反过来关环
  // 吡喃糖上一个 OH 换成 OAc：环氧原子没编号，但它还接着别的映射原子，没有被换掉
  assert.deepEqual(states('CC(=O)[O-].O[C@H:7]1[C@H:5](Br)O[C@H:3](CO)[C@@H:11](O)[C@@H:9]1O>>CC(=O)O[C@@H:7]1[C@H:5](Br)O[C@H:3](CO)[C@@H:11](O)[C@@H:9]1O.[OH-]', 'inversion'),
    [true, false, '3:pass 5:pass 7翻:pass 9:pass 11:pass']);
  // 两个 OH 都酯化，只有一个翻转：另一个是没参与断键还是画错了，看不出来
  const both = checkStereochemistry('C[C@H:1](O)CC[C@H:2](O)CC.CC(=O)O.CC(=O)O>>C[C@@H:1](OC(C)=O)CC[C@H:2](OC(C)=O)CC.O.O', 'inversion');
  assert.deepEqual([both.ok, both.undetermined, centre(both, 2).verdict, centre(both, 2).reason], [false, true, 'unknown', 'substituent_not_mapped']);
});

test('离去基团编了号、环碳只编了一部分；双键上换掉的碳编了号；换完才成为 r / s 的旁观中心', optional, () => {
  const ring = checkStereochemistry('C1[C@H:2]([Br:1])[CH2:8]C[C@@H:5](C1)C.C[O-]>>C1[C@@H:2](OC)[CH2:8]C[C@H:5](C)C1.[Br-:1]', 'inversion');
  assert.deepEqual([ring.ok, ring.undetermined, centre(ring, 5).reacting, centre(ring, 5).verdict], [true, false, false, 'pass']);
  assert.deepEqual(checkStereochemistry('[CH3:3]/[C:1]([CH2:4][OH:5])=[CH:2]/[CH3:6]>>[CH3:3]/[C:1]([C:7]#[N:8])=[CH:2]/[CH3:6]').doubleBonds.map(b => b.changed), [false]);
  const meso = checkStereochemistry('C1[C@H:7](C)C[C@@H:2](F)C[C@H:4]1Br.[2H-].[2H-]>>[C@@H:2]1([2H])C[C@H:4]([2H])C[C@H:7](C)C1.[F-].[Br-]', 'inversion');
  assert.deepEqual([meso.ok, centre(meso, 2).configurationChanged, centre(meso, 4).configurationChanged, centre(meso, 7).configurationChanged], [true, true, true, false]);
});

test('随机的 SN2（环、桥环、甾体、链）：给出的翻转 / 保持每次都判对，只编中心也一样', optional, () => {
  const r = python(`
import json, random, sys
sys.path.insert(0, sys.argv[1])
import stereo_check as S
from rdkit import Chem
rng = random.Random(20261225)
mols = """C[C@H]1CC[C@@H](Br)CC1
CC(C)(C)[C@H]1CC[C@@H](Br)CC1
C[C@H]1CCC[C@@H](Br)C1
O[C@@H]1C[C@H](Br)C1
CC(=O)O[C@H]1CC[C@@H](Br)[C@@H](C)C1
C[C@@H]1CN(C)C[C@H](Br)C1
C[C@@H]1CC[C@H]2C[C@@H](Br)CC[C@@H]2C1
C[C@H](Br)CC[C@@H](C)O
C[C@]12CC[C@H]3[C@@H](CC[C@@H]4C[C@@H](Br)CC[C@]34C)[C@@H]1CCC2=O""".split()
wrong, count = [], 0
for t in range(60):
    left = Chem.MolFromSmiles(rng.choice(mols))
    numbers = list(range(1, left.GetNumAtoms() + 1)); rng.shuffle(numbers)
    for a, n in zip(left.GetAtoms(), numbers): a.SetAtomMapNum(n)
    right, inverted = Chem.RWMol(left), rng.random() < .5
    leaving = next(a for a in right.GetAtoms() if a.GetSymbol() == "Br")
    if inverted: leaving.GetNeighbors()[0].InvertChirality()
    leaving.SetAtomicNum(rng.choice((8, 9, 16))); leaving.SetAtomMapNum(900)
    for only_centres in (False, True):
        sides = []
        for m in (left, right.GetMol()):
            m = Chem.Mol(m); Chem.SanitizeMol(m)
            for a in m.GetAtoms():
                if only_centres and a.GetChiralTag() not in S.TETRAHEDRAL: a.SetAtomMapNum(0)
            sides.append(Chem.MolToSmiles(m, doRandom=True))
        for expect in ("inversion", "retention"):
            out = S.check({"reaction": ">>".join(sides), "expect": expect}); count += 1
            if out["undetermined"] or out["ok"] != (inverted == (expect == "inversion")): wrong.append([">>".join(sides), expect, out["centers"]])
print(json.dumps({"count": count, "wrong": wrong}))
`);
  assert.equal(r.status, 0, r.stderr);
  const { count, wrong } = JSON.parse(r.stdout);
  assert.deepEqual(wrong, []);
  assert.equal(count, 240);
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
