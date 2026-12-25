"""Reference perception values from RDKit, for the differential test in rdkit-parity.test.mjs.

Reads {"smiles": [...]} on stdin, writes one record per molecule on stdout. No chemistry decisions
are made here: every number is whatever RDKit reports, so a difference is the engine's to explain.
Exit code 3 means RDKit is not installed (same convention as stereo_check.py), and the Node side
turns that into a skipped test.
"""

import json
import sys

try:
    from rdkit import Chem, RDLogger
    from rdkit.Chem import rdMolDescriptors as D
except ImportError as exc:  # no RDKit: the optional test is skipped
    print(exc, file=sys.stderr)
    sys.exit(3)

RDLogger.DisableLog("rdApp.*")


def record(smiles: str) -> dict:
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        return {"error": "RDKit cannot parse this SMILES"}
    stripped = Chem.Mol(mol)
    Chem.RemoveStereochemistry(stripped)
    stereo = Chem.FindPotentialStereo(stripped)
    bonds = [s.centeredOn for s in stereo if s.type == Chem.StereoType.Bond_Double]
    return {
        "atoms": mol.GetNumAtoms(),
        "h": [a.GetTotalNumHs() for a in mol.GetAtoms()],
        "arom": [a.GetIdx() for a in mol.GetAtoms() if a.GetIsAromatic()],
        "tpsa": round(D.CalcTPSA(mol), 2),
        "tpsaSP": round(D.CalcTPSA(mol, includeSandP=True), 2),
        "rotStrict": D.CalcNumRotatableBonds(mol, D.NumRotatableBondsOptions.Strict),
        "rotNonStrict": D.CalcNumRotatableBonds(mol, D.NumRotatableBondsOptions.NonStrict),
        "fsp3": round(D.CalcFractionCSP3(mol), 3),
        "hbd": sum(a.GetSymbol() in "NO" and a.GetTotalNumHs(includeNeighbors=True) > 0 for a in mol.GetAtoms()),
        "hba": sum(a.GetSymbol() in "NO" for a in mol.GetAtoms()),
        "chiral": sorted(s.centeredOn for s in stereo if s.type == Chem.StereoType.Atom_Tetrahedral),
        "ez": sorted(
            sorted((mol.GetBondWithIdx(b).GetBeginAtomIdx(), mol.GetBondWithIdx(b).GetEndAtomIdx()))
            for b in bonds
        ),
    }


def main() -> None:
    payload = json.load(sys.stdin)
    out = [record(s) for s in payload["smiles"]]
    json.dump({"rdkit": Chem.rdBase.rdkitVersion, "records": out}, sys.stdout)


if __name__ == "__main__":
    main()
