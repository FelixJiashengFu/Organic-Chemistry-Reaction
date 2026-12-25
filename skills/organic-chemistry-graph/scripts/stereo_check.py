"""Compare the stereochemistry of a mapped reaction with RDKit, over JSON stdio.

OCG 的电子账只读分子图的连接方式，不读 SMILES 里的 @ / @@ 与 / \\，所以构型翻转和构型
保持在 check 眼里一模一样。这个助手按原子映射号把反应物和产物的立体中心对上，直接比几何，
再把结论交回 Node 那边。

为什么不比两边的 R/S 或 E/Z：标签取决于取代基的优先级，换掉一个取代基、甚至远端改一个原子，
优先级就可能变，构型没动标签却变了（或者反过来）。例如 CH3-CHBr-CH2OH 上的 Br 换成 CN：
几何上是构型保持，标签却从 S 变成 R。所以：

- 四面体中心：把两侧的四个取代基（隐式氢和孤对也各算一个）一一对上，手性标记不同与取代基
  次序的奇偶不同恰好成立一个 → 构型变了。唯一换掉的那个取代基，两侧当成同一个占位原子（*）。
- 双键：以两侧都有的取代基为参照比顺 / 反。
- 对不上的（换掉的不止一个、分不清哪个是哪个）一律判“不知道”，不猜。

取代基先按映射号对，没编号的按“去掉中心之后这一支的结构”对；整支对不上时（环上别处换了取代
基，两条环链就都变了），再看它离两侧都有的映射原子有多远、近处长什么样。R/S 与 E/Z 只用来显示，
由 RDKit 的 CIP 规则实现（rdCIPLabeler）给出。
"""

import json
import sys
from collections import Counter

try:
    from rdkit import Chem, RDLogger
    from rdkit.Chem import rdCIPLabeler
except ImportError as exc:  # 没装 RDKit：退出码 3，由 stereo.mjs 换成安装提示
    print(exc, file=sys.stderr)
    sys.exit(3)

RDLogger.DisableLog("rdApp.*")

EXPECTATIONS = ("inversion", "retention", "racemize", "any")
TETRAHEDRAL = (Chem.ChiralType.CHI_TETRAHEDRAL_CW, Chem.ChiralType.CHI_TETRAHEDRAL_CCW)
# RDKit 的双键标记都相对 GetStereoAtoms() 给出的两个参照原子：True = 两个参照原子在同侧
SAME_SIDE = {
    Chem.BondStereo.STEREOZ: True, Chem.BondStereo.STEREOCIS: True,
    Chem.BondStereo.STEREOE: False, Chem.BondStereo.STEREOTRANS: False,
}
UNDETERMINED = "expectation_undetermined"
LONE_PAIR = {"map": 0, "kind": (0, 0), "branch": "lone pair", "atom": None, "steps": {}}


def parse_side(side, where):
    """把一侧的片段解析成一个分子（氢全部写成显式原子）；返回 (mol, {映射号: 元素符号})。"""
    params = Chem.SmilesParserParams()
    params.removeHs = False  # 带映射号的 [H:9] 要留着：它也是取代基
    combined, seen = None, {}
    for part in side.split("."):
        part = part.strip()
        if not part:
            continue
        mol = Chem.MolFromSmiles(part, params)
        if mol is None:
            raise ValueError(f"{where}无法解析：{part}")
        for atom in mol.GetAtoms():
            num = atom.GetAtomMapNum()
            if num:
                if num in seen:
                    raise ValueError(f"{where}映射号 {num} 出现了不止一次")
                seen[num] = atom.GetSymbol()
        mol = Chem.AddHs(mol)
        combined = mol if combined is None else Chem.CombineMols(combined, mol)
    if combined is None:
        raise ValueError(f"{where}是空的")
    combined = Chem.Mol(combined)
    Chem.SanitizeMol(combined)
    return combined, seen


class Side:
    """反应的一侧：分子、映射号索引、显示用的 CIP 标签，以及哪些位置有可能是立体中心。"""

    def __init__(self, text, where):
        self.mol, self.maps = parse_side(text, where)
        self.atoms = {a.GetAtomMapNum(): a for a in self.mol.GetAtoms() if a.GetAtomMapNum()}
        # 映射号会参与 RDKit 旧版 CIP 排序，两个相同的甲基编了不同的号就成了“立体中心”：
        # 先清掉旧标签，再让 rdCIPLabeler（不看映射号）重新标。
        labelled = Chem.Mol(self.mol)
        for item in (*labelled.GetAtoms(), *labelled.GetBonds()):
            item.ClearProp("_CIPCode")
        rdCIPLabeler.AssignCIPLabels(labelled)
        self.atom_label = {a.GetIdx(): a.GetProp("_CIPCode") for a in labelled.GetAtoms() if a.HasProp("_CIPCode")}
        self.bond_label = {b.GetIdx(): b.GetProp("_CIPCode") for b in labelled.GetBonds() if b.HasProp("_CIPCode")}
        # 只看连接方式的副本：去掉映射号与立体标记，留下同位素
        self.flat = Chem.Mol(self.mol)
        for atom in self.flat.GetAtoms():
            atom.SetAtomMapNum(0)
        possible = Chem.FindPotentialStereo(self.flat)
        Chem.RemoveStereochemistry(self.flat)
        self.possible_atoms = {s.centeredOn for s in possible if s.type == Chem.StereoType.Atom_Tetrahedral}
        self.possible_bonds = {s.centeredOn for s in possible if s.type == Chem.StereoType.Bond_Double}

    def label(self, atom):
        return self.atom_label.get(atom.GetIdx())

    def ligands(self, atom, total, without=None):
        """atom 的取代基，按 RDKit 手性标记所用的次序；差一个满 total 时末尾补一对孤对（RDKit 的约定就是末位）。"""
        out = []
        for nb in atom.GetNeighbors():
            if nb.GetIdx() == without:
                continue
            steps = self.steps(atom.GetIdx(), nb.GetIdx())
            out.append({
                "map": nb.GetAtomMapNum(), "kind": (nb.GetAtomicNum(), nb.GetIsotope()),
                "branch": self.fragment(nb.GetIdx(), steps), "atom": nb.GetIdx(), "steps": steps,
            })
        if len(out) == total - 1:
            out.append(LONE_PAIR)
        return out

    def steps(self, centre, start):
        """拿掉中心原子后，从 start 出发能走到的那一支：{原子序号: 离 start 几根键}。"""
        out, queue = {start: 0}, [start]
        for i in queue:
            for nb in self.flat.GetAtomWithIdx(i).GetNeighbors():
                j = nb.GetIdx()
                if j != centre and j not in out:
                    out[j] = out[i] + 1
                    queue.append(j)
        return out

    def fragment(self, start, steps, radius=None):
        """那一支（或其中离 start 不超过 radius 根键的部分）的规范 SMILES，不含立体与映射号。"""
        root = self.flat.GetAtomWithIdx(start)
        root.SetAtomMapNum(1)  # 标出从哪个原子连到中心：同一支从不同位置连上去是两种取代基
        text = Chem.MolFragmentToSmiles(self.flat, atomsToUse=sorted(i for i, d in steps.items() if radius is None or d <= radius))
        root.SetAtomMapNum(0)
        return text

    def anchors(self, ligand, shared):
        """ligand 离两侧都有的各个映射原子多远：没编号的环碳靠它认出是哪一条。"""
        found = ((self.mol.GetAtomWithIdx(i).GetAtomMapNum(), d) for i, d in ligand["steps"].items())
        return tuple(sorted((n, d) for n, d in found if n in shared))

    def piece(self, atom):
        """atom 所在的那个分子：全部原子的序号。"""
        return set(next(f for f in Chem.GetMolFrags(self.mol) if atom.GetIdx() in f))

    def stereo_bonds(self):
        """{(映射号, 映射号): 键}：标了顺反、两端都有映射号的双键；第二项是标了顺反但缺映射号的根数。"""
        out, unmapped = {}, 0
        for bond in self.mol.GetBonds():
            if bond.GetStereo() not in SAME_SIDE or len(bond.GetStereoAtoms()) != 2:
                continue
            a, b = bond.GetBeginAtom().GetAtomMapNum(), bond.GetEndAtom().GetAtomMapNum()
            if a and b:
                out[tuple(sorted((a, b)))] = bond
            elif bond.GetIdx() in self.bond_label:
                unmapped += 1
        return out, unmapped

    def possible_double_bond(self, key):
        """这一侧的 key 是不是一根可以有顺反、只是没标的双键。"""
        a, b = (self.atoms.get(n) for n in key)
        bond = a is not None and b is not None and self.mol.GetBondBetweenAtoms(a.GetIdx(), b.GetIdx())
        return bool(bond) and bond.GetIdx() in self.possible_bonds


def pair_ligands(lside, rside, left, right):
    """把两侧的取代基一一对上。

    返回 (partner, gone, come, twins, unclear, by_look)：partner[i] 是左侧第 i 个取代基在右侧的位
    置（对不上是 None）；gone / come 是换掉和换上的位置；twins 表示有几支长得一样、分不出谁是谁，
    已按个数抵掉；unclear 表示换掉的恰好是这几支中的一支；by_look 表示有碳或杂原子是没有映射号、
    按结构认出来的。
    """
    partner = [None] * len(left)
    taken, twins, unclear, by_look = set(), False, False, False
    shared = set(lside.maps) & set(rside.maps)
    # 量远近只用两侧都还和这个中心连着的映射原子：离去基团走了，不该让所有环链都变得“不一样”
    linked = shared & {n for x in left for n, _ in lside.anchors(x, shared)} & {n for x in right for n, _ in rside.anchors(x, shared)}

    def loose(item):
        # 编了号、而且那个号就在另一侧别的地方：它确实走了（或刚来），不能再按长相去认
        return item["map"] not in shared

    def rest():
        return ([i for i, p in enumerate(partner) if p is None], [j for j in range(len(right)) if j not in taken])

    def settled(key, side, x):
        # 碳和氢不会被另一个碳、氢原位换掉；杂原子会，除非它还接着别的映射原子、远近也没变（如糖环里的氧）
        return x["kind"][0] in (1, 6) or (key is where and bool(side.anchors(x, linked)))

    def groups(key, light):
        """还没对上的取代基按 key 归类；light：只看不会被同种原子原位换掉的。"""
        gone, come = rest()
        out = {}
        for side, items, places, n in ((lside, left, gone, 0), (rside, right, come, 1)):
            for i in places:
                if loose(items[i]) and (not light or settled(key, side, items[i])):
                    out.setdefault(key(side, items[i]), ([], []))[n].append(i)
        return [g for g in out.values() if g[0] and g[1]]

    for i, x in enumerate(left):
        for j, y in enumerate(right):
            if x["map"] and x["map"] == y["map"]:
                partner[i] = j
                taken.add(j)

    whole = lambda side, x: x["branch"]
    where = lambda side, x: (x["kind"], side.anchors(x, linked))
    near = lambda radius: lambda side, x: (x["kind"], side.fragment(x["atom"], x["steps"], radius))
    # 整支一样的先对；其余只认 settled 的（只能是远端变了）：先看离映射原子的远近，再看近处的结构，
    # 范围从大到小，最后只剩一个碳或一个氢时直接对上
    for key, light in ((whole, False), (where, True), *((near(n), True) for n in (4, 3, 2, 1)), (lambda side, x: x["kind"], True)):
        for a, b in groups(key, light):
            if len(a) == len(b) == 1 and not (left[a[0]]["map"] and right[b[0]]["map"]):
                partner[a[0]] = b[0]
                taken.add(b[0])
                by_look |= left[a[0]]["kind"][0] > 1
    gone, come = rest()
    # 剩下长得一样的几支按个数抵掉，抵完还多出来的才是换掉的
    for key, light in ((whole, False), (where, True)):
        for a, b in groups(key, light):
            a, b = [i for i in a if i in gone], [j for j in b if j in come]
            if not a or not b or (light and len(a) != len(b)):
                continue
            if all(left[i]["map"] for i in a) and all(right[j]["map"] for j in b):
                continue  # 两侧都编了号而号不同：写明了是换掉的，不是长得一样的两支
            n, twins = min(len(a), len(b)), True
            unclear |= len(a) != len(b)
            gone, come = [i for i in gone if i not in a[:n]], [j for j in come if j not in b[:n]]
    return partner, gone, come, twins, unclear, by_look


def odd(order):
    return sum(order[j] > order[i] for i in range(len(order)) for j in range(i)) % 2 == 1


def took_part(left, right, gone, come, lmaps, rmaps):
    """中心有没有换取代基：True / False；换没换看不出来（同种元素、没编号）时 None。"""
    if not gone and not come:
        return False
    for side, items, other in ((left, gone, rmaps), (right, come, lmaps)):
        if any(side[i]["map"] and side[i]["map"] in other for i in items):
            return True
    if Counter(left[i]["kind"] for i in gone) != Counter(right[j]["kind"] for j in come):
        return True
    return True if all(x["map"] for x in (*(left[i] for i in gone), *(right[j] for j in come))) else None


def pictures(side, atom, cuts):
    """整个分子的规范 SMILES，另给一份把中心翻过来的；cuts 里的 (原子, 取代基) 换成占位原子。

    取代基里有长得一样的两支（如 4-取代环己烷的两条环链）时用它：对称的两支不必分清谁是谁。
    """
    mol = Chem.RWMol(side.mol)
    centre = atom.GetIdx()
    for a in mol.GetAtoms():
        a.SetAtomMapNum(1 if a.GetIdx() == centre else 0)
    done = set()
    for owner, ligand in cuts:
        if ligand is LONE_PAIR:
            mol.AddBond(owner, mol.AddAtom(Chem.Atom(0)), Chem.BondType.SINGLE)
            continue
        x = mol.GetAtomWithIdx(ligand["atom"])
        if ligand["atom"] in done:
            return None  # 同一个原子换到了两处（如环氧的 O），不能只画成一个占位原子
        done.add(ligand["atom"])
        for nb in [n.GetIdx() for n in x.GetNeighbors() if n.GetIdx() != owner]:
            mol.RemoveBond(ligand["atom"], nb)
        mol.GetBondBetweenAtoms(owner, ligand["atom"]).SetBondType(Chem.BondType.SINGLE)
        x.SetAtomicNum(0)
        x.SetFormalCharge(0)
        x.SetIsotope(0)
        x.SetNumExplicitHs(0)
        x.SetNoImplicit(True)
        x.SetIsAromatic(False)
    out = []
    for flip in (False, True):
        copy = Chem.RWMol(mol)
        if flip:
            copy.GetAtomWithIdx(centre).InvertChirality()
        Chem.SanitizeMol(copy)
        kept = next(f for f in Chem.GetMolFrags(copy) if centre in f)
        text = Chem.MolFragmentToSmiles(copy, atomsToUse=kept)
        again = Chem.MolFromSmiles(text)
        if again is None:
            return None
        out.append(Chem.MolToSmiles(again))
    return out


def by_picture(lside, rside, la, ra, lcuts, rcuts):
    """比两侧的图：中心没变 False，翻了 True，两样都对不上或都对得上时 None。"""
    try:
        a, b = pictures(lside, la, lcuts), pictures(rside, ra, rcuts)
    except (ValueError, RuntimeError):  # RDKit 不接受换上占位原子之后的分子
        return None
    if not a or not b or (a[0] == b[0]) == (a[1] == b[0]):
        return None
    return a[1] == b[0]


def exchanges(lside, rside, lcentre, rcentre):
    """中心所在的分子里，各个映射原子上换掉和换上的取代基，写成 pictures 的 cuts；画不成占位原子时返回 None。"""
    lpiece, rpiece = lside.piece(lcentre), rside.piece(rcentre)
    # 骨架：两侧都和中心在同一个分子里的映射原子。离去基团与亲核试剂只有一侧连着，不算
    core = {n for n in lside.atoms if n in rside.atoms
            and lside.atoms[n].GetIdx() in lpiece and rside.atoms[n].GetIdx() in rpiece}
    lcuts, rcuts = [], []
    for num in sorted(core):
        la, ra = lside.atoms[num], rside.atoms[num]
        tetrahedral = la.GetChiralTag() in TETRAHEDRAL and ra.GetChiralTag() in TETRAHEDRAL
        left = lside.ligands(la, 4 if tetrahedral else la.GetDegree())
        right = rside.ligands(ra, 4 if tetrahedral else ra.GetDegree())
        _, gone, come, *_ = pair_ligands(lside, rside, left, right)
        lcuts += [(la.GetIdx(), left[i]) for i in gone]
        rcuts += [(ra.GetIdx(), right[j]) for j in come]
    if any(ligand["map"] in core for _, ligand in lcuts + rcuts):
        return None  # 骨架里有键断开或生成（重排、关环）
    return lcuts, rcuts


def compare_centre(lside, rside, la, ra):
    """返回 (configurationChanged, reacting, method, matched, reason)。

    判不了时第一项是 None，reason 说明原因。matched：取代基是全凭映射号对上的（maps），还是有几个
    按结构认出来的（structure）。
    """
    left, right = lside.ligands(la, 4), rside.ligands(ra, 4)
    partner, gone, come, twins, unclear, by_look = pair_ligands(lside, rside, left, right)
    matched = "structure" if by_look or twins else "maps"
    reacting = took_part(left, right, gone, come, lside.maps, rside.maps)
    tags = la.GetChiralTag(), ra.GetChiralTag()
    if Chem.ChiralType.CHI_UNSPECIFIED in tags:
        missing = (lside, la) if tags[0] == Chem.ChiralType.CHI_UNSPECIFIED else (rside, ra)
        possible = missing[1].GetIdx() in missing[0].possible_atoms
        return None, reacting, None, matched, "unspecified" if possible else "not_a_stereocentre"
    if any(t not in TETRAHEDRAL for t in tags) or len(left) != 4 or len(right) != 4:
        return None, reacting, None, matched, "not_tetrahedral"
    if len(gone) > 1 or len(come) > 1:
        return None, reacting, None, matched, "several_changed"
    method = "dummy-aligned" if gone else "geometry"
    # 小写的 r / s（如 4-取代环己醇）：两支本来就一样，只有相对别的中心才谈得上构型。编了映射号
    # 也不能直接比，RDKit 等程序写这类 SMILES 时会把两个中心一起翻过来，分子还是同一个。
    relative = {lside.label(la), rside.label(ra)} & {"r", "s"}
    if twins or relative:
        changed = None if unclear else by_picture(
            lside, rside, la, ra, [(la.GetIdx(), left[i]) for i in gone], [(ra.GetIdx(), right[j]) for j in come])
        if changed is None:
            return None, reacting, None, matched, "identical_branches" if unclear else "relative_only" if relative else "symmetric_branches"
        return changed, reacting, method, matched, None
    if gone:
        partner[gone[0]] = come[0]
    return (tags[0] != tags[1]) != odd(partner), reacting, method, matched, None


def settle(lside, rside, found):
    """第二遍：别处也换了取代基、单看自己对不上的中心，把各处换掉的都画成占位原子再比。

    r / s 的旁观中心看上去变了、而同一分子里参与反应的中心确实变了时，相对关系的变化算在后者头上。
    """
    active = [row for row in found if row[5] is not False and row[2] in ("r", "s")]
    out = []
    for row in found:
        num, atom, before, after, changed, reacting, method, matched, reason = row
        piece = lside.piece(atom)
        others = [x for x in active if x[0] != num and x[1].GetIdx() in piece]
        if reason in ("relative_only", "symmetric_branches") and not (others and reacting is not False) and len(others) < 2:
            cuts = exchanges(lside, rside, atom, rside.atoms[num])
            changed = by_picture(lside, rside, atom, rside.atoms[num], *cuts) if cuts else None
            if changed is not None:
                reason, method = None, "dummy-aligned"
        moved = any(x[4] and x[5] is not False and x[0] != num and x[1].GetIdx() in piece for x in found)
        if changed and (others or moved) and reacting is False and {before, after} & {"r", "s"}:
            changed = False
        out.append((num, atom, before, after, changed, reacting, method, matched, reason))
    return out


def opened(lside, rside, found):
    """环氧被水、醇打开（或反过来关环）而氧没编号：一个氧变两个，两个中心里必有一个换了氧。

    只有一个的构型变了，就是它参与了反应；返回这些映射号。
    """
    def bridges(side, *pair):
        near = [{n.GetIdx() for n in side.atoms[num].GetNeighbors()} for num in pair]
        return len(near[0] & near[1])

    unsure = [(row[0], row[4]) for row in found if row[5] is None]
    return {num for num, changed in unsure if changed
            and any(still is False and bridges(lside, num, other) != bridges(rside, num, other) for other, still in unsure)}


def compare_bond(lside, rside, lbond, rbond):
    """双键两端各找一个两侧都有的取代基作参照，比顺 / 反有没有变；对不上返回 None。"""

    def reference(side, bond, num):
        """num 那一端：(取代基列表, 参照原子在其中的位置)。"""
        atom = side.atoms[num]
        ref = bond.GetStereoAtoms()[0 if bond.GetBeginAtomIdx() == atom.GetIdx() else 1]
        items = side.ligands(atom, 2, without=bond.GetOtherAtomIdx(atom.GetIdx()))
        return items, next((i for i, x in enumerate(items) if x["atom"] == ref), None)

    changed = SAME_SIDE[lbond.GetStereo()] != SAME_SIDE[rbond.GetStereo()]
    for num in (lbond.GetBeginAtom().GetAtomMapNum(), lbond.GetEndAtom().GetAtomMapNum()):
        (left, i), (right, j) = reference(lside, lbond, num), reference(rside, rbond, num)
        if i is None or j is None or len(left) != len(right):
            return None
        partner, gone, come, twins, _, _ = pair_ligands(lside, rside, left, right)
        if twins or len(gone) > 1 or len(gone) != len(come):
            return None
        if gone:
            partner[gone[0]] = come[0]
        changed ^= partner[i] != j
    return changed


def judge(changed, reacting, expect, others, moved=False):
    """一个中心的结论。others：另有确实参与反应的中心；moved：另有构型变了、但看不出参没参与反应的中心。"""
    if changed is None:
        return "unknown"
    if reacting is False or (reacting is None and not changed and (others or expect == "any")):
        return "fail" if changed else "pass"  # 旁观的立体中心不该动，和 expect 无关
    if expect == "racemize" or (expect == "any" and reacting is None):
        return "unknown"
    if expect == "any":
        return "pass"
    if expect == "inversion" and reacting is None and not changed and moved:
        return "unknown"  # 翻转的是别的中心，这个可能根本没参与
    return "pass" if changed == (expect == "inversion") else "fail"


WHY = {
    "not_tetrahedral": "不是普通的四面体中心，这里不判",
    "several_changed": "换掉或改动的取代基不止一个，对不上；请给它的每个取代基都编上映射号",
    "identical_branches": "有几个没编号的取代基长得一样，分不清谁是谁；请给它们编上映射号",
    "symmetric_branches": "有几支没编号的取代基在结构上分不开，别处又有变化；请给它们编上映射号",
    "relative_only": "的两支取代基相同，构型只有相对分子里别的中心才有意义；别处也变了，单独判不了",
}


def check(payload):
    reaction = payload.get("reaction")
    if not isinstance(reaction, str) or not reaction.strip():
        raise ValueError("reaction 必须是反应 SMILES 字符串")
    expect = payload.get("expect") or "any"
    if expect not in EXPECTATIONS:
        raise ValueError("expect 只能是 " + " / ".join(EXPECTATIONS))

    parts = reaction.split(">")
    if len(parts) != 3:
        raise ValueError('反应要写成 "反应物>>产物" 或 "反应物>试剂>产物"')
    lside, rside = Side(parts[0], "反应物侧："), Side(parts[2], "产物侧：")

    issues = []

    def note(level, msg, **extra):
        issues.append({"level": level, "msg": msg, **extra})

    for num, symbol in sorted(lside.maps.items()):
        other = rside.maps.get(num)
        if other is None:
            note("warning", f"映射号 {num}（{symbol}）在产物侧没有对应原子，跳过")
        elif other != symbol:
            note("error", f"映射号 {num} 左边是 {symbol}，右边变成了 {other}")

    # 两侧都有的四面体立体中心
    found = []
    for num in sorted(set(lside.atoms) & set(rside.atoms)):
        la, ra = lside.atoms[num], rside.atoms[num]
        before, after = lside.label(la), rside.label(ra)
        if (before is None and after is None) or la.GetAtomicNum() != ra.GetAtomicNum():
            continue
        found.append((num, la, before, after, *compare_centre(lside, rside, la, ra)))

    found = settle(lside, rside, found)
    attacked = opened(lside, rside, found)
    found = [(*row[:5], True, *row[6:]) if row[0] in attacked else row for row in found]
    centres = []
    certain = {row[0] for row in found if row[5]}
    moved = {row[0] for row in found if row[4] and row[5] is None}
    for num, atom, before, after, changed, reacting, method, matched, reason in found:
        verdict = judge(changed, reacting, expect, bool(certain - {num}), bool(moved - {num}))
        centre = {
            "map": num, "element": atom.GetSymbol(), "before": before, "after": after,
            "reacting": reacting, "configurationChanged": changed,
            "method": method, "matchedBy": matched, "verdict": verdict,
        }
        centres.append(centre)
        labels = f"{before or '无标签'} → {after or '无标签'}"
        if changed is not None and changed != (before != after):
            labels += "；取代基的优先级也变了，标签不能直接比"
        guess = "。有取代基没编映射号，是按结构对上的" if matched == "structure" else ""
        if reason:
            centre["reason"] = reason
            missing = "反应物" if before is None else "产物"
            if reason == "unspecified":
                note("warning", f"映射号 {num} 在{missing}侧没写构型，这个中心判不了")
            elif reason == "not_a_stereocentre":
                born = "这一步新生成了这个中心" if before is None else "这一步之后它不再是立体中心"
                note("warning", f"映射号 {num} 在{missing}侧不是立体中心（{born}），谈不上翻转或保持")
            else:
                note("warning", f"映射号 {num} {WHY[reason]}")
        elif reacting is None and changed and expect == "any":
            note("warning", f"映射号 {num} 的构型变了（{labels}），但换掉的取代基是同种元素又没编号，"
                            "分不清它参与了反应还是画错了；请给这个取代基编上映射号")
            centre["reason"] = "substituent_not_mapped"
        elif reacting is None and verdict == "unknown" and expect == "inversion":
            note("warning", f"映射号 {num} 的构型没变（{labels}），但有个取代基换没换看不出来（同种元素、没编号），"
                            "分不清它是旁观的还是该翻转而没翻；请给这个取代基编上映射号")
            centre["reason"] = "substituent_not_mapped"
        elif verdict == "unknown":
            centre["reason"] = "one_structure"  # 单份结构证明不了消旋
        if verdict == "fail" and reacting is False:
            note("error", f"映射号 {num} 没有参与成键或断键，构型却变了（{labels}）{guess}")
        elif verdict == "fail":
            want, got = ("翻转", "保持") if expect == "inversion" else ("保持", "翻转")
            if reacting is None and not certain:
                got += "（没编号，看不出它有没有参与反应）"
            note("error", f"映射号 {num} 预期构型{want}，实际{got}（{labels}）{guess}")

    # 未编号的立体中心与双键：对不上，提醒一句
    lbonds, lloose = lside.stereo_bonds()
    rbonds, rloose = rside.stereo_bonds()
    for side, where, loose in ((lside, "反应物", lloose), (rside, "产物", rloose)):
        unmapped = sum(1 for a in side.mol.GetAtoms() if side.label(a) and not a.GetAtomMapNum())
        if unmapped:
            note("warning", f"{where}侧有 {unmapped} 个立体中心没有映射号，无法与另一侧对应")
        if loose:
            note("warning", f"{where}侧有 {loose} 根标了 E/Z 的双键两端没有都编映射号，无法与另一侧对应")

    bonds = []
    for key in sorted(set(lbonds) & set(rbonds)):
        before = lside.bond_label.get(lbonds[key].GetIdx())
        after = rside.bond_label.get(rbonds[key].GetIdx())
        if before is None and after is None:
            continue  # 有一端的两个取代基相同，本来就没有顺反
        changed = compare_bond(lside, rside, lbonds[key], rbonds[key])
        bonds.append({"maps": list(key), "before": before, "after": after, "changed": changed})
        if changed is None:
            note("warning", f"双键 {key[0]}={key[1]} 两侧的取代基对不上，顺反有没有变判不了；请给它的取代基编上映射号")
    for key in sorted(set(lbonds) ^ set(rbonds)):
        # 另一侧要么没写 E/Z（提醒），要么这根双键本来就不在了（加成、消除都算正常，不提）
        here, other, where = (lside, rside, "反应物") if key in lbonds else (rside, lside, "产物")
        bond = lbonds.get(key) or rbonds.get(key)
        if bond.GetIdx() in here.bond_label and other.possible_double_bond(key):
            note("warning", f"双键 {key[0]}={key[1]} 的 E/Z 只在{where}侧标了，这根键判不了")

    # 明确写了预期却没有东西可判：不能算通过
    undetermined = False
    if expect != "any":
        candidates = [c for c in centres if c["reacting"] is not False]
        blind = [str(c["map"]) for c in candidates if c["verdict"] == "unknown"]
        undetermined = bool(blind) or not candidates
        if undetermined and expect != "racemize":  # 单份结构本来就证明不了消旋，只标出来
            want = "翻转" if expect == "inversion" else "保持"
            why = (f"映射号 {'、'.join(blind)} 判不了" if blind
                   else "没有找到参与反应、带映射号、写了 @ / @@ 的立体中心")
            note("error", f"预期构型{want}没有得到检验：{why}。请给立体中心和它的取代基编上映射号，两侧都写出构型",
                 code=UNDETERMINED)

    errors = sum(1 for i in issues if i["level"] == "error")
    return {
        "ok": errors == 0 and all(c["verdict"] != "fail" for c in centres),
        "expect": expect,
        "undetermined": undetermined,
        "summary": {
            "centers": len(centres),
            "reacting": sum(1 for c in centres if c["reacting"]),
            "passed": sum(1 for c in centres if c["verdict"] == "pass"),
            "failed": sum(1 for c in centres if c["verdict"] == "fail"),
            "unknown": sum(1 for c in centres if c["verdict"] == "unknown"),
            "doubleBonds": len(bonds),
            "doubleBondsChanged": sum(1 for b in bonds if b["changed"]),
            "errors": errors,
            "warnings": len(issues) - errors,
        },
        "centers": centres,
        "doubleBonds": bonds,
        "issues": issues,
        "rdkitVersion": Chem.rdBase.rdkitVersion,
    }


def contradicted(result):
    """结构与预期（或映射号）矛盾；只是“没有得到检验”不算。"""
    return any(i["level"] == "error" and i.get("code") != UNDETERMINED for i in result["issues"])


if __name__ == "__main__":
    try:
        json.dump(check(json.load(sys.stdin)), sys.stdout, ensure_ascii=False)
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        print(exc, file=sys.stderr)
        sys.exit(1)
