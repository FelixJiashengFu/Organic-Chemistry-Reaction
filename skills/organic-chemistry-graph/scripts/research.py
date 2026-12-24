"""Local, JSON-only RDKit and optional Chython ONNX reaction analysis."""

import hashlib
import json
import sys
import warnings
from collections import Counter
from dataclasses import asdict
from importlib.metadata import version
from pathlib import Path

try:
    from rdkit import Chem
    from rdkit.Chem import Crippen, Descriptors, rdChemReactions, rdMolDescriptors
    from rdkit.Chem.Draw import rdMolDraw2D

    # Isolated mode excludes the script directory. Load only the bundled sibling.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import stereo_check
except ImportError as exc:
    print(exc, file=sys.stderr)
    sys.exit(3)


def parse_part(text):
    # Retain explicit mapped protons. Never accept trailing molecule names or CX data.
    params = Chem.SmilesParserParams()
    params.removeHs = params.parseName = params.allowCXSMILES = False
    mol = Chem.MolFromSmiles(text, params)
    if not mol or not mol.GetNumAtoms() or any(a.GetAtomicNum() == 0 for a in mol.GetAtoms()):
        raise ValueError(f"RDKit rejected SMILES: {text[:100]}")
    return mol


def parse(reaction):
    parts = reaction.split(">")
    if len(parts) != 3 or not parts[0] or not parts[2] or any(c.isspace() for c in reaction):
        raise ValueError("Use reactants>agents>products or reactants>>products")
    return [[parse_part(s) for s in side.split(".")] if side else [] for side in parts]


def unnumbered(mol):
    copy = Chem.Mol(mol)
    for a in copy.GetAtoms():
        a.SetAtomMapNum(0)
    return Chem.RemoveHs(copy)


def canonical(sides):
    return ">".join(".".join(sorted(Chem.MolToSmiles(unnumbered(m)) for m in side)) for side in sides)


def describe(mol):
    m = unnumbered(mol)
    return {
        "smiles": Chem.MolToSmiles(m),
        "formula": rdMolDescriptors.CalcMolFormula(m, True),
        "charge": Chem.GetFormalCharge(m),
        "exactMassDa": round(Descriptors.ExactMolWt(m), 6),
        "mw": round(Descriptors.MolWt(m), 4),
        "tpsaA2": round(rdMolDescriptors.CalcTPSA(m), 3),
        "logP": round(Crippen.MolLogP(m), 4),
        "hbd": rdMolDescriptors.CalcNumHBD(m),
        "hba": rdMolDescriptors.CalcNumHBA(m),
        "rotatableBonds": rdMolDescriptors.CalcNumRotatableBonds(m),
    }


def inventory(side):
    counts = Counter()
    charge = 0
    for m in side:
        charge += Chem.GetFormalCharge(m)
        for a in Chem.AddHs(m).GetAtoms():
            counts[(a.GetAtomicNum(), a.GetIsotope())] += 1
    return counts, charge


def index_side(side):
    atoms, bonds = {}, {}
    total = 0
    for m in side:
        for a in m.GetAtoms():
            total += 1
            n = a.GetAtomMapNum()
            if n in atoms:
                raise ValueError(f"Duplicate atom map: {n}")
            if n:
                atoms[n] = a
        for b in m.GetBonds():
            pair = sorted((b.GetBeginAtom().GetAtomMapNum(), b.GetEndAtom().GetAtomMapNum()))
            if pair[0]:
                bonds[tuple(pair)] = b.GetBondTypeAsDouble()
    return atoms, bonds, total


def edits(sides):
    left, before, nl = index_side(sides[0])
    right, after, nr = index_side(sides[2])
    common = left.keys() & right.keys()
    changes, charges = [], []
    for n in sorted(common):
        a, b = left[n], right[n]
        if (a.GetAtomicNum(), a.GetIsotope()) != (b.GetAtomicNum(), b.GetIsotope()):
            raise ValueError(f"Map {n} changes element or isotope")
        if a.GetFormalCharge() != b.GetFormalCharge():
            charges.append({"map": n, "before": a.GetFormalCharge(), "after": b.GetFormalCharge()})
    for pair in sorted(before.keys() | after.keys()):
        if not common.issuperset(pair):
            continue  # An unpaired atom is not evidence of a broken bond.
        old, new = before.get(pair, 0), after.get(pair, 0)
        if old != new:
            changes.append(
                {
                    "maps": list(pair),
                    "before": old,
                    "after": new,
                    "kind": "formed" if not old else "broken" if not new else "order",
                }
            )
    return {
        "paired": len(common),
        "reactantAtoms": nl,
        "productAtoms": nr,
        "complete": len(common) == nl == nr,
        "bonds": changes,
        "charges": charges,
    }


def reshiki_figure(rs, reaction):
    """Reject a lossy native round trip, even if its element counts still balance."""

    def identities(text):
        return [sorted(Chem.MolToSmiles(m) for m in side) for side in parse(text)]

    scheme = rs.Reaction.from_smiles(reaction).clean().with_style("JACS / ACS")
    native = scheme.rsk()
    restored = rs.parse(native, format="rsk").rsmi()
    if identities(restored) != identities(reaction):
        raise ValueError("ReShiki round trip changed structures, stereochemistry or maps")
    return {
        "rsk": native.decode("utf-8"),
        "cdxml": scheme.cdxml(),
        "svg": scheme.svg(),
        "rxn": scheme.rxn(),
    }, restored


def predict_products(rs, molecules, draw):
    predictions, files = [], {}
    for i, product in enumerate(molecules["products"], 1):
        if not any(a.GetAtomicNum() == 6 for a in parse_part(product["smiles"]).GetAtoms()):
            continue
        item = {"product": i, "smiles": product["smiles"], "predictions": []}
        predictions.append(item)
        try:
            mol = rs.Molecule.from_smiles(item["smiles"]).clean()
            for nucleus in ("1H", "13C"):
                shifts = mol.predict_nmr(nucleus)
                matched = sum(r.ppm is not None for r in shifts)
                coverage = {"matched": matched, "sites": len(shifts.rows)}
                item["predictions"].append({**asdict(shifts), "coverage": coverage})
                if draw and matched:
                    annotated = mol.with_labels(shifts)
                    files[f"p{i}-{nucleus}.rsk"] = annotated.rsk().decode("utf-8")
                    files[f"p{i}-{nucleus}.svg"] = annotated.svg()
        except (ValueError, rs.StructureWarning) as exc:
            item["error"] = str(exc)[:300]
    return predictions, files


def analyze(row, options, mapper, rs):
    raw = row["reaction"]
    sides = parse(raw)
    original = canonical(sides)
    balanced = inventory(sides[0]) == inventory(sides[2])
    provided = any(a.HasProp("molAtomMapNumber") for side in sides for m in side for a in m.GetAtoms())
    mapping = {"source": "provided" if provided else "none", "reaction": raw}
    if mapper and not provided:
        if not balanced:
            mapping["skipped"] = "unbalanced"
        else:
            if sum(m.GetNumAtoms() for side in sides for m in side) > 300:
                raise ValueError("ONNX mapping limit: 300 explicit atoms in total")
            left, agents, right = raw.split(">")
            rxn = mapper(f"{left}>>{right}")
            result = rxn.attention_mapping(threads=1)
            if result.skipped or result.unplaced:
                raise ValueError(f"Mapping incomplete: {result.skipped or result.unplaced}")
            candidate = format(rxn, "m").replace(">>", f">{agents}>")
            mapped = parse(candidate)
            if canonical(mapped) != original:
                raise ValueError("Mapping rejected: molecular identity, isotope or stereochemistry changed")
            mapping = {"source": "chython", "reaction": candidate, "attentionScore": float(result.score)}
            sides = mapped
    mapping.update(edits(sides))
    if mapping["source"] == "chython" and not mapping["complete"]:
        raise ValueError("Mapping rejected: unpaired atoms")
    stereo = stereo_check.check({"reaction": mapping["reaction"], "expect": row["expect"]})
    molecules = {
        role: [describe(m) for m in side] for role, side in zip(("reactants", "agents", "products"), sides)
    }
    out = {
        "canonical": original,
        "molecules": molecules,
        "rdkitBalanced": balanced,
        "mapping": mapping,
        "stereo": stereo,
    }
    if options["draw"]:
        # Use the sanitized molecules, without atom numbers or free-form user labels.
        rxn = rdChemReactions.ChemicalReaction()
        for m in sides[0]:
            rxn.AddReactantTemplate(unnumbered(m))
        for m in sides[2]:
            rxn.AddProductTemplate(unnumbered(m))
        drawer = rdMolDraw2D.MolDraw2DSVG(960, 210)
        drawer.DrawReaction(rxn)
        drawer.FinishDrawing()
        out["svg"] = drawer.GetDrawingText()
    if rs and balanced and not stereo_check.contradicted(stereo):
        with warnings.catch_warnings():
            warnings.simplefilter("error", rs.StructureWarning)
            if options["reshiki"]:
                try:
                    out["drawings"], restored = reshiki_figure(rs, mapping["reaction"])
                    out["reshiki"] = {"verified": True, "reaction": restored, "style": "JACS / ACS"}
                except (ValueError, rs.StructureWarning) as exc:
                    out["reshiki"] = {"verified": False, "error": str(exc)[:300]}
            if options["nmr"]:
                out["nmr"], labels = predict_products(rs, molecules, options["draw"])
                if labels:
                    out["labels"] = labels
    return out


def main(data):
    versions = {"python": sys.version.split()[0], "rdkit": version("rdkit")}
    rs = mapper = None
    if data.get("reshiki") or data.get("nmr") or "drawing" in data:
        import reshiki as rs

        versions["reshiki"] = version("reshiki")
        if "drawing" in data:
            with warnings.catch_warnings():
                warnings.simplefilter("error", rs.StructureWarning)
                drawing = rs.parse(data["drawing"].encode("utf-8"), format="rsk")
                if not isinstance(drawing, rs.Reaction):
                    raise TypeError("Provide a ReShiki reaction scheme with one reaction arrow")
                return {"reaction": drawing.rsmi()}
    if data["map"]:
        from chython import smiles as mapper
        from chython_rxnmap import model_path

        versions.update({name: version(name) for name in ("chython", "chython-rxnmap", "onnxruntime")})
        digest = hashlib.sha256()
        with open(model_path, "rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
        versions["onnxSha256"] = digest.hexdigest()
    results = []
    for row in data["rows"]:
        try:
            results.append(analyze(row, data, mapper, rs))
        except (ValueError, TypeError, RuntimeError, UserWarning, IndexError, ArithmeticError) as exc:
            # A malformed record must not discard other reactions in the same batch.
            results.append({"error": str(exc)[:500] or type(exc).__name__})
    return {"versions": versions, "results": results}


if __name__ == "__main__":
    try:
        json.dump(main(json.load(sys.stdin)), sys.stdout, ensure_ascii=False, allow_nan=False)
    except ImportError as exc:
        print(exc, file=sys.stderr)
        sys.exit(3)
    except (TypeError, ValueError, RuntimeError, UserWarning) as exc:
        print(exc, file=sys.stderr)
        sys.exit(1)
