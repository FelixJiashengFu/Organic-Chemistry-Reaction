"""Fit an offline Tanimoto kernel ridge classifier. No Python objects are serialized."""

import argparse
import csv
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np
from rdkit import Chem
from sklearn.kernel_ridge import KernelRidge
from sklearn.metrics import f1_score
from sklearn.model_selection import LeaveOneGroupOut

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data/reaction-families.csv"
OUTPUT = ROOT / "skills/organic-chemistry-graph/assets/reaction-model.json"
ALPHA = 0.25
MIN_SIMILARITY = 0.25
MIN_MARGIN = 0.06
# Absolute floor on the winning score: a reaction outside the trained families still has a nearest
# neighbour and still wins a class, it just wins with almost no evidence, and the classifier used to
# report that guess as a confident label (OCF-B3). Measured on this training set: eight out-of-domain
# probes (hydrogenation, aromatic nitration, decarboxylation, radical chlorination, alkyne
# hydrogenation, retro Diels-Alder, amide hydrolysis, alcohol oxidation) win with 0.15-0.50, and
# held-out members of the trained families mostly win with 0.32-0.95. The floor is a trade: at 0.30
# it refuses radical chlorination (0.267), which 0.25 labelled alkene_halogenation, and it also
# refuses a genuine Michael addition that wins with 0.279; leave-one-group-out coverage goes from
# 187 of 210 at 0.25 to 185 at 0.30. Reactions below it are refused with reason out_of_domain.
MIN_SCORE = 0.30

# Feed JSON through stdin. The app and the trainer must hash the same molecular environments.
EXTRACT = """
import fs from 'node:fs';
import { checkReaction, reactionFeatures, REACTION_ENCODING } from './core/index.js';
const bits = JSON.parse(fs.readFileSync(0, 'utf8')).map(r => {
  if (!checkReaction(r).balanced) throw new Error('Unbalanced: ' + r);
  return reactionFeatures(r);
});
console.log(JSON.stringify({bits, encoding: REACTION_ENCODING}));
"""


def train(source: Path):
    raw = source.read_text(encoding="utf-8-sig")
    rows = list(csv.DictReader(raw.splitlines()))
    if not 2 <= len(rows) <= 2000:
        raise ValueError("Expected 2–2000 rows for this small dense kernel")
    groups = np.array([r["group"] for r in rows])
    labels = np.array([r["label"] for r in rows])
    classes, y = np.unique(labels, return_inverse=True)
    if len(classes) < 2 or "" in groups or "" in labels or not 2 <= len(set(groups)) <= 50:
        raise ValueError("Use at least two classes and 2–50 nonempty validation groups")
    for row in rows:
        for side in row["reaction"].split(">"):
            if side and Chem.MolFromSmiles(side) is None:
                raise ValueError(f"Invalid SMILES: {side}")
    result = subprocess.run(
        ["node", "--input-type=module", "-e", EXTRACT],
        cwd=ROOT,
        check=True,
        input=json.dumps([r["reaction"] for r in rows]),
        encoding="utf-8",
        stdout=subprocess.PIPE,
    )
    features = json.loads(result.stdout)
    bits = features["bits"]
    seen = set()
    group_for_pair = {}
    x = np.zeros((len(rows), 8192))
    for i, indices in enumerate(bits):
        if not indices or tuple(indices) in seen:
            raise ValueError(f"Empty or duplicate fingerprint in line {i + 2}")
        seen.add(tuple(indices))
        pair = tuple(sorted(b % 4096 for b in indices))
        if group_for_pair.setdefault(pair, groups[i]) != groups[i]:
            raise ValueError(f"Group reverse reactions together (line {i + 2})")
        x[i, indices] = 1
    intersection = x @ x.T
    counts = np.diag(intersection)
    kernel = intersection / (counts[:, None] + counts - intersection)
    target = np.eye(len(classes))[y]

    def fit(idx):
        return KernelRidge(alpha=ALPHA, kernel="precomputed").fit(kernel[np.ix_(idx, idx)], target[idx])

    scores = np.zeros_like(target)
    closest = np.zeros(len(y))
    for train_idx, test_idx in LeaveOneGroupOut().split(x, y, groups):
        if len(set(y[train_idx])) != len(classes):
            raise ValueError("Every training fold must contain all classes")
        held = kernel[np.ix_(test_idx, train_idx)]
        scores[test_idx] = fit(train_idx).predict(held)
        closest[test_idx] = held.max(axis=1)
    pred = scores.argmax(axis=1)
    margin = np.diff(np.sort(scores)[:, -2:], axis=1).ravel()
    top = np.sort(scores)[:, -1]
    covered = (closest >= MIN_SIMILARITY) & (margin >= MIN_MARGIN) & (top >= MIN_SCORE)
    weights = fit(np.arange(len(y))).dual_coef_.round(10).tolist()
    fingerprint = hashlib.sha256(raw.encode()).hexdigest()
    return {
        "id": "ocg-family-v1-" + fingerprint[:12],
        "trainingSha256": fingerprint,
        "encoding": features["encoding"],
        "classes": classes.tolist(),
        "alpha": ALPHA,
        "minSimilarity": MIN_SIMILARITY,
        "minMargin": MIN_MARGIN,
        "minScore": MIN_SCORE,
        "validation": {
            "split": "leave-one-group-out",
            "groups": len(set(groups)),
            "n": len(y),
            "correct": int((pred == y).sum()),
            "macroF1": round(float(f1_score(y, pred, average="macro")), 4),
            "covered": int(covered.sum()),
            "correctCovered": int(((pred == y) & covered).sum()),
            "minTopScore": round(float(top.min()), 4),
        },
        "references": [
            {"label": r["label"], "reaction": r["reaction"], "bits": b, "weights": w}
            for r, b, w in zip(rows, bits, weights)
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=SOURCE)
    parser.add_argument("--out", type=Path, default=OUTPUT)
    parser.add_argument("--check", action="store_true", help="Recompute and compare without writing")
    args = parser.parse_args()
    model = train(args.data)
    print(json.dumps(model["validation"]))
    if args.check:
        saved = json.loads(args.out.read_text(encoding="utf-8"))
        for current, prior in zip(model["references"], saved["references"]):
            np.testing.assert_allclose(current.pop("weights"), prior.pop("weights"), atol=1e-8)
        if saved != model:
            raise SystemExit("Model metadata, features or validation drifted")
    else:
        if args.data.resolve() != SOURCE.resolve() and args.out.resolve() == OUTPUT.resolve():
            parser.error("Choose --out for a custom model")
        args.out.write_text(json.dumps(model, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
