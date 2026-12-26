"""Independently rescore the primary edits from benchmark-mapping.mjs --json.

    node tools/benchmark-mapping.mjs --baseline ../baseline280 --json > mapping.json
    python tools/benchmark-mapping-symmetry.py mapping.json

Requires Python 3.10+ and RDKit. One reactant automorphism must explain both
edit sets. No product permutations, alternative predictions or mapper internals
are consulted. This measures agreement with the teaching examples only.
"""

import argparse
from collections import Counter
import json
from pathlib import Path
import re

from rdkit import Chem, rdBase


def automorphisms(side, limit):
    """Index RDKit's map-free self-matches by the original reactant labels."""
    labels = side["left"]  # includes stable @indices for originally unnumbered atoms
    smiles = re.sub(r":\d+(?=\])", "", side["reaction"].split(">>")[0])
    params = Chem.SmilesParserParams()
    params.removeHs = False
    mol = Chem.MolFromSmiles(smiles, params)
    if mol is None:
        return [], False, "rdkit_parse"
    if mol.GetNumAtoms() != len(labels) or len(set(labels)) != len(labels):
        return [], False, "reactant_index_mismatch"
    states = [
        (a.GetAtomicNum(), a.GetIsotope(), a.GetFormalCharge(), a.GetTotalNumHs(),
         a.GetNumRadicalElectrons(), a.GetIsAromatic())
        for a in mol.GetAtoms()
    ]
    # uniquify=True would coalesce all permutations covering the same atoms.
    hits = mol.GetSubstructMatches(mol, uniquify=False, useChirality=True, maxMatches=limit + 1)
    matches = [
        {labels[i]: labels[j] for i, j in enumerate(hit)}
        for hit in hits[:limit]
        if all(states[i] == states[j] for i, j in enumerate(hit))
    ]
    return matches, len(hits) > limit, None if matches else "no_valid_self_match"


def signature(edits, rename):
    # Only atom labels may change. Preserve multiplicity, every state entry
    # and the direction of each bond order change, including additions/losses.
    bonds = Counter((frozenset((rename[i], rename[j])), before, after)
                    for (i, j), before, after in edits["bonds"])
    atoms = Counter((rename[i], tuple(before), tuple(after))
                    for i, before, after in edits["atoms"])
    return bonds, atoms


def score(run, cases, order, symmetries):
    rows = {row["id"]: row for row in run["rows"]}
    if rows.keys() != cases.keys() or len(rows) != len(run["rows"]) or len(rows) != run["eligible"]:
        raise ValueError(f"{order}: expected one prediction per eligible reference")
    strict, rescued, misses, failures = 0, [], {}, Counter()
    for key, row in rows.items():
        if row.get("failure"):
            failures[row["failure"]] += 1
            misses[key] = row["failure"]
            continue
        identity = {i: i for i in cases[key][order]["left"]}
        target = signature(cases[key]["expected"], identity)
        exact = signature(row["predicted"], identity) == target
        if exact != row["joint"]:
            raise ValueError(f"{order} {key}: strict agreement differs from the JS benchmark")
        if exact:
            strict += 1
            continue
        matches, capped, error = symmetries[key]
        if any(signature(row["predicted"], rename) == target for rename in matches):
            rescued.append(key)
        else:
            misses[key] = error or ("match_cap" if capped else "different_edits")
    if strict != run["joint"] or strict + len(rescued) + len(misses) != run["eligible"]:
        raise ValueError(f"{order}: inconsistent totals")
    if run["mapped"] != len(cases) - failures.total() or failures != run["failures"]:
        raise ValueError(f"{order}: inconsistent mapping coverage")
    return {
        "eligible": len(cases), "mapped": run["mapped"], "mapping_failures": run["failures"],
        "strict_joint": strict, "symmetry_joint": strict + len(rescued),
        "matched_after_relabeling": rescued, "misses": misses,
    }


def audit(data, limit):
    reference = data["reference"]
    cases = {c["id"]: c for c in reference["cases"]}
    if len(cases) != len(reference["cases"]) or len(cases) + len(reference["excluded"]) != reference["steps"]:
        raise ValueError("Inconsistent benchmark corpus")
    runs = {name: {"version": run["version"]} for name, run in data["runs"].items()}
    coverage = {}
    for order in ("original", "reversed"):
        sym = {key: automorphisms(case[order], limit) for key, case in cases.items()}
        coverage[order] = {
            "checked": sum(error is None for _, _, error in sym.values()),
            "max_automorphisms": max(len(hits) for hits, _, _ in sym.values()),
            "capped": [key for key, (_, capped, _) in sym.items() if capped],
            "errors": {key: error for key, (_, _, error) in sym.items() if error},
        }
        for name, run in data["runs"].items():
            runs[name][order] = score(run[order], cases, order, sym)
    return {
        "rdkit": rdBase.rdkitVersion, "max_matches_per_reactant_side": limit,
        "measure": "Primary atom and bond edits together, allowing a single reactant relabeling. "
                   "RDKit sanitized graphs, explicit H retained, chirality enabled. "
                   "Reversed repeats the same steps with species order reversed. "
                   "Failures count as misses. Capped counts are lower bounds.",
        "steps": reference["steps"], "excluded": reference["excluded"],
        "coverage": coverage, "runs": runs,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("benchmark", type=Path, help="JSON from tools/benchmark-mapping.mjs --json")
    parser.add_argument("--max-matches", type=int, default=10_000, help="Self-match cap per input (default 10000)")
    args = parser.parse_args()
    if args.max_matches < 1:
        parser.error("--max-matches must be positive")
    data = json.loads(args.benchmark.read_text(encoding="utf-8-sig"))
    print(json.dumps(audit(data, args.max_matches), indent=2))
