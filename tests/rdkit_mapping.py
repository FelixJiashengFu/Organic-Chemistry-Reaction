"""Generate atom-order perturbations with known edits, without using a mapper.

These are synthetic graph transformations. Spectator copies and alternative
SMILES traversals are deliberate. They do not model experimental selectivity.
"""

import ast
import json
import random

from rdkit import Chem, rdBase

ROOTS = [
    "C", "CC(C)C", "CCC(C)C", "C1CCCC1C", "CC1CCC(C)CC1C", "NCC(=O)NC",
    "O=C1N(CC(=O)O)CCCC1C", "CCOCC(OC)CC", "c1ccccc1C", "c1ccc2ccccc2c1C",
    "COc1ccc(C(=O)O)cc1C", "c1ccncc1C", "N#CCC([13CH3])CC", "OCC(O)CC(O)C",
    "FC1CCC2CCC1C2C", "CC(C)(C)c1ccc(-c2ccncc2)cc1CC", "C" * 30, "C" * 80, "C" * 180,
]
# In the first reactant the last atom and its sole neighbor identify the
# reaction site. The second reactant supplies the incoming atom(s).
TRANSFORMS = [
    ("substitution", ["Br", "[OH-]"], ["O", "[Br-]"]),
    ("thiol", ["Cl", "[SH-]"], ["S", "[Cl-]"]),
    ("acyl", ["C(=O)Cl", "[OH-]"], ["C(=O)O", "[Cl-]"]),
    ("addition", ["C=C", "BrBr"], ["C(Br)CBr"]),
    ("proton", ["C(=O)O", "N"], ["C(=O)[O-]", "[NH4+]"]),
    ("isotope", ["[81Br]", "[18OH-]"], ["[18OH]", "[81Br-]"]),
]
SPECTATORS = [[], ["COC(=O)C"] * 4, ["c1ccccc1"] * 4, ["CCCOCCCC"] * 5,
              ["O"] * 8 + ["[Na+]", "[Cl-]"]]


def shuffled(parts, rng):
    molecules = []
    for k, part in enumerate(parts):
        mol = Chem.MolFromSmiles(part)
        indices = list(range(mol.GetNumAtoms()))
        rng.shuffle(indices)
        renumbered = Chem.RenumberAtoms(mol, indices)
        s = Chem.MolToSmiles(renumbered, canonical=False)
        # Renumbering alone does not fix traversal order inside a branch or
        # ring. Read back the writer's actual visit sequence for this SMILES.
        order = ast.literal_eval(renumbered.GetProp("_smilesAtomOutputOrder"))
        molecules.append((s, [(k, indices[i]) for i in order]))
    rng.shuffle(molecules)
    labels = [identity for _, entries in molecules for identity in entries]
    return ".".join(s for s, _ in molecules), {label: i + 1 for i, label in enumerate(labels)}


def generate():
    rng = random.Random(20261226)
    for root in ROOTS:
        for kind, before, after in TRANSFORMS:
            substrate = root + before[0]
            mol = Chem.MolFromSmiles(substrate)
            last = mol.GetNumAtoms() - 1
            neighbors = mol.GetAtomWithIdx(last).GetNeighbors()
            assert len(neighbors) == 1
            anchor = neighbors[0].GetIdx()
            for extra in SPECTATORS:
                left, ids = shuffled([substrate, *before[1:], *extra], rng)
                right, _ = shuffled([root + after[0], *after[1:], *extra], rng)
                sites = [ids[0, anchor], ids[0, last], ids[1, 0]]
                if kind == "addition":
                    sites.append(ids[1, 1])
                yield dict(kind=kind, reaction=left + ">>" + right, sites=sites)


def stereo_controls():
    """The central CHF has two identical arms. Only their writing changes."""
    rng = random.Random(9912332)
    groups = [
        "C12C3C4C1C5C2C3C45", "C1CC2CCC1C2", "C1CCC2(CC1)CCC2", "C1CC2CC3CC1CC(C2)C3",
        "c1ccccc1F", "c1cnccc1", "c1cccc2ccccc12", "c1cc2c(cc1)ccc1ccccc12", "C1=CC=CCC1",
        "C1CC(C)CC1", "CCC(=O)CCN", "CCCCCCOC", "C1CC2C3C(C1)C23", "C1CCC2CCCC(C1)C2", "c1ccc(C)cc1",
    ]
    for arm in groups:
        original = Chem.MolFromSmiles("FC(" + arm + ")" + arm)
        for _ in range(50):
            indices = list(range(original.GetNumAtoms()))
            rng.shuffle(indices)
            mol = Chem.RenumberAtoms(original, indices)
            smiles = Chem.MolToSmiles(mol, canonical=False, kekuleSmiles=bool(rng.randrange(2)))
            order = ast.literal_eval(mol.GetProp("_smilesAtomOutputOrder"))
            yield dict(smiles=smiles, center=order.index(indices.index(1)))


def ring_controls():
    """Alternative traversals of connected, formally balanced ring edits."""
    rng = random.Random(7172)

    def write(s):
        mol = Chem.MolFromSmiles(s)
        indices = list(range(mol.GetNumAtoms()))
        rng.shuffle(indices)
        return Chem.MolToSmiles(Chem.RenumberAtoms(mol, indices), canonical=False)

    for size in range(4, 11):
        for count in (3, 8, 256 // size):
            before = ("C1" + "C" * (size - 1) + "1") * count
            after = ("C1" + "C" * (size - 2) + "1C") * count
            for _ in range(4):
                left, right = write(before), write(after)
                for a, b in ((left, right), (right, left)):
                    yield dict(size=size, count=count, reaction=a + ">>" + b)


def transfer_controls():
    """Known bond rewrites, generated without invoking a mapping algorithm.

    An acyl transfer retains both alkyl arms. Opening a symmetric cyclic
    ether exchanges a ring C-O bond for a C-X bond. Either end of that ring
    is a valid equivalent reference. These are graph controls, not yields.
    """
    rng = random.Random(575321)
    # Different acyl groups, leaving groups and incoming fragments. Both
    # directions are tested in two independent SMILES traversals each.
    for acyl in ("C", "CC", "C(C)(C)C", "c1ccccc1", "C1CC1", "C=C"):
        carbonyl = acyl + "C(=O)"
        carbon = Chem.MolFromSmiles(acyl).GetNumAtoms()
        for x in ("O", "N", "S"):
            for small, large in (("C", "CC"), ("C", "C(C)C"), ("CC", "CCC"), ("CC", "Cc1ccccc1")):
                for old, new in ((small, large), (large, small)):
                    for _ in range(2):
                        left, ids = shuffled([carbonyl + x + old, x + new], rng)
                        right, _ = shuffled([carbonyl + x + new, x + old], rng)
                        sites = [ids[0, carbon], ids[0, carbon + 2], ids[1, 0]]
                        yield dict(kind="acyl-" + x, reaction=left + ">>" + right, sites=[sites])

    for length in range(2, 6):
        ring = "O1" + "C" * length + "1"
        for x in ("O", "N", "S"):
            for arm in ("C", "CC", "C(C)C", "CCC", "Cc1ccccc1", "C(C)(C)C"):
                for _ in range(4):
                    left, ids = shuffled([ring, x + arm], rng)
                    right, _ = shuffled(["O" + "C" * length + x + arm], rng)
                    sites = [[ids[0, i], ids[0, 0], ids[1, 0]] for i in (1, length)]
                    yield dict(kind="ring-" + x, reaction=left + ">>" + right, sites=sites)


if __name__ == "__main__":
    print(json.dumps(dict(rdkit=rdBase.rdkitVersion, cases=list(generate()), stereo=list(stereo_controls()),
                          rings=list(ring_controls()), transfer=list(transfer_controls()))))
