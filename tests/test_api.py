"""Tests of the typed API, the engine process behind it, ochem() and the console commands.

    python tests/test_api.py -v        # also collected by pytest

Needs Node.js >= 18. The mypy test is skipped where mypy is not installed.
"""

import importlib.util
import json
import multiprocessing
import os
import pickle
import shutil
import signal
import subprocess
import sys
import threading
import time
import unittest
import warnings
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock
from xml.etree import ElementTree

import organic_chemistry_reaction as ocr
from organic_chemistry_reaction import _node, api, cli, ochem

ESTER = "CC(=O)O.OCC>>CC(=O)OCC.O"
SN2 = "[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]"
FISCHER = ocr.skill_dir() / "assets" / "fischer-esterification.json"
WINDOWS = os.name == "nt"

# Stands in for batch.mjs to behave badly on request.
FAKE_ENGINE = r"""
import fs from 'node:fs';
let rest = '';
process.stdin.setEncoding('utf8').on('data', chunk => {
  const lines = (rest + chunk).split('\n'); rest = lines.pop();
  for (const q of lines.map(l => JSON.parse(l))) {
    const reply = result => process.stdout.write(JSON.stringify({ id: q.id, ok: true, result }) + '\n');
    if (q.op === 'die') { fs.appendFileSync(q.log, 'x'); process.stderr.write('out of luck 倒霉\n'); process.exitCode = 3; process.stdin.destroy(); return; }
    if (q.op === 'die_once' && !fs.existsSync(q.log)) { fs.writeFileSync(q.log, 'x'); process.exit(3); }
    if (q.op === 'sleep') { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, q.seconds * 1000); reply('late'); } // busy, like a long calculation
    else if (q.op === 'deaf') { process.stdin.pause(); setInterval(() => {}, 1000); reply('deaf'); }
    else reply(q.op === 'length' ? q.text.length : q.op);
  }
});
"""


def alive(pid):
    if WINDOWS:
        out = subprocess.run(["tasklist", "/FI", f"PID eq {pid}", "/NH"], capture_output=True, text=True).stdout
        return str(pid) in out
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def wait_until(condition, seconds=10):
    end = time.monotonic() + seconds
    while not condition() and time.monotonic() < end:
        time.sleep(0.02)
    return condition()


def node_pid(engine):
    return engine._process.popen.pid


def python(code, *args, **options):
    return subprocess.run([sys.executable, *args, "-c", code], capture_output=True, encoding="utf-8", timeout=60, **options)


def formula(smiles):  # at module level for multiprocessing
    return ocr.analyze(smiles).formula, node_pid(api._shared)


def bad_smiles(_):
    ocr.analyze("C(")


class Results(unittest.TestCase):
    def assertReport(self, raw, *args):
        """The typed call and ochem() carry the same data (ochem may add keys of its own)."""
        report = ochem(*args)
        self.assertEqual(raw, {key: report[key] for key in raw})

    def test_same_answers_as_ochem(self):
        self.assertReport(ocr.analyze("CC(=O)Oc1ccccc1C(=O)O").raw, "analyze", "CC(=O)Oc1ccccc1C(=O)O")
        for reaction in (ESTER, "CC(=O)O.OCC>>CC(=O)OCC"):
            self.assertReport(ocr.check(reaction).raw, "check", reaction)
        self.assertReport(ocr.classify(ESTER).raw, "classify", ESTER)
        marked = "[CH3:1][CH2:2]O"
        self.assertEqual(ocr.render(marked, highlight={1: "teal", 2: "amber"}), ochem("render", marked, "--hl", "1:teal,2:amber"))
        self.assertNotEqual(ocr.render(marked, highlight={1: "teal"}), ocr.render(marked))
        self.assertEqual(ocr.to_cdxml("CCO").strip(), ochem("cdxml", "CCO"))
        raw = json.loads(json.dumps(ocr.verify(FISCHER).raw))
        for frame in raw["frames"]:
            self.assertTrue(frame.pop("svg").startswith("<svg"))
        self.assertEqual(raw, ochem("verify", str(FISCHER)))  # the whole report, nothing left out
        engine = ocr.Engine()
        self.addCleanup(engine.close)
        self.assertReport(engine.call("groups", smiles="CC(=O)O"), "groups", "CC(=O)O")
        self.assertReport(engine.call("compare", smiles_a="CCO", smiles_b="COC"), "compare", "CCO", "COC")

    def test_page_and_cdxml_files_match_the_command(self):
        with TemporaryDirectory(prefix="ocg 化学 ") as tmp:
            out = Path(tmp) / "a"
            ochem("page", str(FISCHER), "-o", str(out))
            self.assertEqual(ocr.page(FISCHER), out.read_text("utf-8"))
            ochem("cdxml", str(FISCHER), "--frame", "2,3", "-o", str(out))
            self.assertEqual(ocr.to_cdxml(FISCHER, frames=[2, 3]), out.read_text("utf-8"))

    def test_reaction_center(self):
        with ocr.Engine() as engine:
            center = ocr.reaction_center(SN2, engine=engine)
            self.assertEqual(center, ocr.check(SN2, engine=engine).center)
        self.assertIsInstance(center, ocr.ReactionCenter)
        self.assertEqual((center.status, center.matched, center.maps), ("complete", 3, (1, 2, 3)))
        self.assertEqual([(b.maps, b.kind) for b in center.bonds], [((1, 2), "formed"), ((2, 3), "broken")])
        self.assertEqual([(a.map, a.before.charge, a.after.charge) for a in center.atoms], [(1, -1, 0), (3, 0, -1)])
        self.assertEqual(center.atoms[0].before.nonbonding, 6)
        self.assertEqual((center.mapping.source, center.mapped_reaction), ("provided", SN2))
        inferred = ocr.reaction_center(ESTER)
        self.assertEqual((inferred.status, inferred.mapping.source), ("complete", "inferred"))
        self.assertTrue(inferred.bonds)
        skipped = ocr.reaction_center(ESTER, auto_map=False)
        self.assertEqual((skipped.status, skipped.mapping.reason, skipped.mapped_reaction), ("unmapped", "disabled", None))
        self.assertEqual(ocr.check(SN2, auto_map=False).center.mapping, center.mapping)
        self.assertEqual(ocr.check("[CH3:1]O>>[OH:1]C").center.reason, "identity_mismatch")
        self.assertEqual(ocr.reaction_center("[CH4:1]>>[CH4:2]").missing_left, (2,))
        self.assertEqual(ocr.reaction_center("[CH4:1]>>[CH4:2]").missing_right, (1,))
        self.assertEqual(pickle.loads(pickle.dumps(center)), center)

    def test_automatic_mapping(self):
        reaction = "CBr.[OH-]>>CO.[Br-]"
        with ocr.Engine() as engine:
            report = ocr.check(reaction, engine=engine)
            mapping = ocr.map_reaction(reaction, engine=engine)
        # Reading the mapping and the center requires no additional engine call.
        self.assertEqual(report.reaction, reaction)
        self.assertTrue(report.balanced)
        center = report.center
        self.assertEqual(center.mapping, mapping)
        self.assertEqual(mapping.raw, report.raw["center"]["mapping"])
        self.assertIsInstance(mapping, ocr.AtomMapping)
        self.assertEqual((mapping.source, mapping.reason), ("inferred", "inferred"))
        self.assertEqual((mapping.ambiguous, mapping.truncated, mapping.alternatives), (False, False, ()))
        self.assertEqual(mapping.pairs, (
            ocr.AtomPair(1, 0, 0, "C"), ocr.AtomPair(2, 1, 2, "Br"), ocr.AtomPair(3, 2, 1, "O"),
        ))
        self.assertEqual((center.status, center.maps, center.matched), ("complete", (1, 2, 3), 3))
        self.assertEqual([(b.maps, b.kind) for b in center.bonds], [((1, 2), "broken"), ((1, 3), "formed")])
        self.assertTrue(center.mapped_reaction)
        self.assertEqual(ocr.reaction_center(center.mapped_reaction, auto_map=False).bonds, center.bonds)
        self.assertEqual(ocr.check(reaction, auto_map=False).center.mapping.source, "none")
        self.assertEqual(ocr.map_reaction("CBr.[OH-]>O>CO.[Br-]").pairs, mapping.pairs)
        self.assertFalse(mapping.symmetry_collapsed)
        with self.assertRaises(AttributeError):
            mapping.ambiguous = True
        with self.assertRaises(AttributeError):
            mapping.pairs[0].map = 9

    def test_symmetry_and_distinct_mappings(self):
        for reaction in ("CC>>CC", "C=C.BrBr>>BrCCBr"):
            mapping = ocr.map_reaction(reaction)
            self.assertTrue(mapping.symmetry_collapsed)
            self.assertTrue(mapping.raw["symmetryCollapsed"])
            self.assertEqual((mapping.ambiguous, mapping.alternatives), (False, ()))
            self.assertTrue(mapping.note)
            self.assertEqual(pickle.loads(pickle.dumps(mapping)), mapping)
        ester = ocr.reaction_center("CC(=O)O.CCO>>CC(=O)OCC.O")
        self.assertTrue(ester.mapping.ambiguous)
        self.assertEqual(len(ester.mapping.alternatives), 1)
        other = ocr.reaction_center(ester.mapping.alternatives[0])
        self.assertNotEqual(ester.bonds, other.bonds)
        # Older serialized reports have no symmetry flag.
        legacy = dict(ester.mapping.raw)
        del legacy["symmetryCollapsed"]
        self.assertFalse(ocr.AtomMapping._decode(legacy).symmetry_collapsed)

    def test_mapping_frontier_and_repeated_fragments(self):
        with ocr.Engine() as engine:
            spectator = ".c1ccccc1" * 6
            raw = f"CCBr.[OH-]{spectator}>>CCO.[Br-]{spectator}"
            sn2 = ocr.reaction_center(raw, engine=engine)
            self.assertEqual(sn2.maps, (2, 3, 4))
            self.assertTrue(sn2.mapping.symmetry_collapsed)
            self.assertFalse(sn2.mapping.ambiguous or sn2.mapping.truncated)
            chain = "C" * 256
            branch = "C" * 127 + "(C)" + "C" * 128
            center = ocr.reaction_center(f"{chain}>>{branch}", engine=engine)
            self.assertEqual((center.status, center.matched), ("complete", 256))
            self.assertEqual(sorted(b.kind for b in center.bonds), ["broken", "formed"])
            self.assertEqual(len(center.mapping.alternatives), 3)
            self.assertEqual(ocr.reaction_center(center.mapped_reaction, engine=engine).bonds, center.bonds)
            self.assertEqual(ocr.reaction_center(raw, engine=engine), sn2)

    def test_mapping_analysis(self):
        raw = "CC(=O)O.CCO>>CC(=O)OCC.O"
        with ocr.Engine() as engine:
            m = ocr.map_reaction(raw, explain_mapping=True, engine=engine)
            a = m.analysis
            self.assertIsInstance(a, ocr.MappingAnalysis)
            self.assertEqual(a, ocr.check(raw, explain_mapping=True, engine=engine).center.mapping.analysis)
            self.assertEqual(a.common_maps, (4, 7))
            self.assertEqual(a.variable_maps, (2, 6))
            self.assertEqual((a.common_bonds, a.common_atoms), ((), ()))
            self.assertEqual(a.products, ("C4H8O2", "H2O"))
            self.assertEqual(a.destinations[3], ocr.AtomDestination(4, "O", None, (6, 3), (1, 0), (0, 3), 18))
            self.assertEqual(a.destinations[6].components, (0, 1))
            self.assertEqual(pickle.loads(pickle.dumps(m)), m)
            for candidate, text in zip(a.candidates, (m.reaction, *m.alternatives)):
                self.assertIsInstance(candidate, ocr.MappingCandidate)
                self.assertEqual(candidate.cost, ocr.MappingCost(10, 0, 0, 0, 12, 12, 0, 34))
                self.assertEqual(candidate.bonds, ocr.reaction_center(text, engine=engine).bonds)
            rings = "C1CCCCC1" * 8 + ">>" + "C1CCCC1C" * 8
            report = ocr.reaction_center(rings, explain_mapping=True, engine=engine).mapping.analysis
            self.assertEqual(report.method, "ring_projection")
            self.assertEqual([c.cost.total for c in report.candidates], [272, 272])
            self.assertFalse(report.truncated)
            self.assertIsNone(ocr.map_reaction(raw, engine=engine).analysis)
            for text in (SN2, "C>>CC", "[CH3:8]C>>C[CH3:8]"):
                self.assertIsNone(ocr.map_reaction(text, explain_mapping=True, engine=engine).analysis)
            with self.assertRaises(ocr.ChemInputError):
                ocr.map_reaction(raw, explain_mapping=1, engine=engine)
            for i, tag in enumerate(("[18OH2]", "[18O]")):
                trial = ocr.map_reaction(raw, probe_map=4, probe_index=i, engine=engine).analysis.probe
                self.assertIsInstance(trial, ocr.IsotopeProbe)
                self.assertIn(tag, trial.reaction.split(">>")[1])
                self.assertEqual(trial.center, ocr.reaction_center(trial.reaction, engine=engine))
                self.assertFalse(trial.center.mapping.ambiguous)
                self.assertEqual(trial.center.bonds, a.candidates[i].bonds)
                self.assertIsNone(trial.center.mapping.analysis)
            for options in ({"probe_map": True}, {"probe_index": 1}, {"probe_map": 4, "probe_index": 2},
                            {"probe_map": 4, "auto_map": False}):
                with self.assertRaises(ocr.ChemInputError):
                    ocr.check(raw, engine=engine, **options)

    def test_automatic_mapping_limits(self):
        chain = "C" * 254
        center = ocr.reaction_center(f"{chain}Br.[OH-]>>{chain}O.[Br-]")
        self.assertEqual((center.status, center.matched), ("complete", 256))
        self.assertEqual([(b.kind, b.maps) for b in center.bonds], [("broken", (254, 255)), ("formed", (254, 256))])
        with ocr.Engine() as engine:
            for n in (257, 512, 1024, 2048):
                tail = "C" * (n - 2)
                m = ocr.map_reaction(f"{tail}Br.[OH-]>>[Br-].O{tail}", probe_map=n, engine=engine)
                self.assertEqual(len(m.pairs), n)
                self.assertEqual(m.analysis.probe.center.matched, n)
                self.assertEqual(m.analysis.probe.isotope, 18)
                self.assertEqual(ocr.reaction_center(m.reaction, engine=engine).matched, n)
        larger = "C" * 2047
        skipped = ocr.check(f"{larger}Br.[OH-]>>{larger}O.[Br-]")
        self.assertTrue(skipped.balanced)
        self.assertEqual((skipped.center.status, skipped.center.mapping.reason), ("unmapped", "size_limit"))
        self.assertIsNone(skipped.center.mapped_reaction)
        self.assertFalse(skipped.center.mapping.symmetry_collapsed)

    def test_mapping_preserves_input_and_reports_skips(self):
        partial = "[CH3:42]Br.[OH-]>>[CH3:42]O.[Br-]"
        center = ocr.reaction_center(partial)
        self.assertEqual((center.status, center.mapping.source, center.mapped_reaction), ("partial", "provided", partial))
        self.assertEqual(center.mapping.pairs, (ocr.AtomPair(42, 0, 0, "C"),))
        for reaction, reason in (("C>>O", "unbalanced"), ("[H]O[H]>>O", "atom_inventory")):
            mapping = ocr.map_reaction(reaction)
            self.assertEqual((mapping.source, mapping.reason, mapping.reaction, mapping.pairs), ("none", reason, None, ()))
        for bad in ("false", 1, None):
            with self.assertRaisesRegex(ocr.ChemInputError, "auto_map"):
                ocr.check(ESTER, auto_map=bad)

    def test_fields(self):
        molecule = ocr.analyze("CC(=O)[O-]")
        self.assertEqual((molecule.formula, molecule.charge, molecule.unsaturation, molecule.ok), ("C2H3O2", -1, 1, True))
        self.assertAlmostEqual(molecule.molecular_weight, 59.04, 1)
        self.assertEqual(ocr.check("CC(=O)O.OCC>>CC(=O)OCC").difference, {"H": -2, "O": -1})
        self.assertTrue(ocr.check(ESTER).balanced)
        completed = ocr.balance("CC(=O)O.OCC>>CC(=O)OCC")
        self.assertEqual((completed.status, completed.reactions[0]), ("completed", "CC(=O)O.OCC>>CC(=O)OCC.O"))
        self.assertIn("H2O*", completed.equations[0])
        self.assertEqual(ocr.balance("CC(=O)O.OCC>>CC(=O)OCC", extra=False).status, "impossible")
        half = ocr.balance("CCO>>CC=O", medium="acid")
        self.assertEqual((half.status, half.reactions), ("completed", (None,)))
        self.assertIn("半反应", half.detail)
        nitration = ocr.balance("Cc1ccccc1.O[N+](=O)[O-]>>Cc1ccccc1[N+](=O)[O-].Cc1ccc([N+](=O)[O-])cc1.O")
        self.assertEqual((nitration.status, nitration.equations), ("not_unique", ()))
        self.assertTrue(nitration.raw["examples"][0]["equation"])
        self.assertEqual(ocr.classify(ESTER).label, "esterification")
        self.assertEqual(ocr.classify("C>>O").reason, "unbalanced")
        drafted = ocr.draft(SN2, title="SN2")
        self.assertTrue(drafted.ok)
        self.assertEqual(drafted.spec["title"], "SN2")
        self.assertTrue(ocr.verify(drafted.spec).ok)
        suggested = ocr.suggest_arrows(*SN2.split(">>"))
        self.assertEqual((suggested.reason, len(suggested.arrows)), ("unique", 2))
        self.assertEqual((suggested.detail, suggested.warnings, drafted.warnings), (None, (), ()))
        refused = ocr.suggest_arrows("[CH3:1][Br:2]", "[CH3:1][Cl:3]")
        self.assertEqual((refused.ok, refused.reason, refused.arrows), (False, "unmapped", ()))
        self.assertIn("映射号", refused.detail)
        merged = ("[CH3:1][C:2](=[O:3])[O:4][H:5].[CH3:6][O:7][H:8]", "[CH3:1][C:2](=[O:3])[O:7][CH3:6].[H:5][O:4][H:8]")
        self.assertIn("几步并成了一步", ocr.suggest_arrows(*merged).warnings[0])
        self.assertRegex(ocr.draft(">>".join(merged)).warnings[0], "^1: .*几步并成了一步")
        first = drafted.spec["frames"][0]["species"]
        self.assertEqual(ocr.suggest_arrows(first, drafted.spec["frames"][1]["species"]).arrows, suggested.arrows)

    def test_failed_verification(self):
        spec = json.loads(FISCHER.read_text("utf-8"))
        spec["frames"][0]["title"] = "<script>"
        del spec["frames"][-1]["species"][0]
        report = ocr.verify(spec)
        self.assertFalse(report.ok)
        self.assertLess(report.passed, report.total)
        with self.assertRaises(ocr.VerificationError) as caught:
            report.raise_if_failed()
        self.assertEqual(caught.exception.errors, report.errors)
        shown = report._repr_html_()
        self.assertNotIn("<script>", shown)
        self.assertEqual(shown.count("<svg"), len(spec["frames"]))
        self.assertIn("<li", shown)
        for build in (ocr.page, ocr.to_cdxml):
            with self.assertRaises(ocr.VerificationError) as caught:
                build(spec)
            self.assertEqual(caught.exception.errors, report.errors)
        self.assertIn("核验未通过", ocr.page(spec, force=True))
        passed = ocr.verify(FISCHER)
        self.assertIs(passed.raise_if_failed(), passed)

    def test_checks_that_were_not_made(self):
        spec = json.loads(FISCHER.read_text("utf-8"))
        spec["frames"][0]["checkArrows"] = False
        report = ocr.verify(spec)
        self.assertTrue(report.ok)
        self.assertEqual(report.total, report.passed + len(report.errors) + len(report.warnings) + len(report.skipped))
        self.assertEqual("not checked" in report._repr_html_(), bool(report.skipped))
        shown = ocr.Verification(True, (), (), 3, 4, ("<arrows>",), {"frames": []})._repr_html_()
        self.assertIn("3/4 checks passed, 1 not checked", shown)
        self.assertIn("&lt;arrows&gt;", shown)

    def test_notebook_display_is_xml_on_a_light_ground(self):
        svg = ocr.analyze("c1ccccc1O")._repr_svg_()
        root = ElementTree.fromstring(svg)
        self.assertEqual(root.tag, "{http://www.w3.org/2000/svg}svg")
        self.assertTrue(root.get("style").startswith("background:#fff;"))
        self.assertNotIn("<?xml", svg)
        ElementTree.fromstring(ocr.verify(FISCHER)._repr_html_())
        self.assertTrue(ocr.render("CCO", standalone=True).startswith("<?xml"))

    def test_wrong_input(self):
        for call in (lambda: ocr.analyze("C("), lambda: ocr.analyze(""), lambda: ocr.analyze(None), lambda: ocr.check("CCO"),
                     lambda: ocr.verify({}).raise_if_failed(), lambda: ocr.render("Xx"),
                     lambda: ocr.render("CCO", highlight={1: "teal"}), lambda: ocr.render("[CH3:1]O", highlight={1: "pink"})):
            with self.assertRaises(ocr.ChemInputError):
                call()
        self.assertTrue(issubclass(ocr.ChemInputError, ValueError))
        with self.assertRaises(ValueError):
            ocr.verify({"title": float("nan")})
        with self.assertRaises(ValueError):
            ocr.to_cdxml("CCO", frames=[1])
        with self.assertRaises(ValueError):
            ocr.to_cdxml(FISCHER, frames=[])  # not all of them
        with self.assertRaises(FileNotFoundError):
            ocr.verify("no-such-file.json")
        self.assertEqual(ocr.analyze("CCO").formula, "C2H6O")

    def test_analyze_many(self):
        numbers = iter(["CCO", "C(", "O"])
        results = ocr.analyze_many(numbers, errors="return")
        self.assertEqual(next(results).formula, "C2H6O")
        self.assertEqual(next(numbers), "C(")  # lazy: nothing was read ahead
        self.assertEqual([m.formula for m in results], ["H2O"])
        good, bad, water = ocr.analyze_many(["CCO", "C(", "O"], errors="return")
        self.assertIsInstance(bad, ocr.ChemInputError)
        self.assertEqual((good.formula, water.formula), ("C2H6O", "H2O"))
        with self.assertRaisesRegex(ocr.ChemInputError, r"item 2, 'C\('"):
            list(ocr.analyze_many(["CCO", "C("]))
        with self.assertRaises(ValueError):
            ocr.analyze_many([], errors="ignore")
        with self.assertRaises(TypeError):
            ocr.analyze_many("CCO")  # not C, C and O
        cells = ["CCO", float("nan"), None, object(), b"C", "O"]  # a table column with gaps
        kinds = [getattr(m, "formula", None) or type(m) for m in ocr.analyze_many(cells, errors="return")]
        self.assertEqual(kinds, ["C2H6O", *[ocr.ChemInputError] * 4, "H2O"])

    def test_results_and_errors_survive_pickling(self):
        for result in (ocr.analyze("CCO"), ocr.verify(FISCHER), ocr.check(ESTER), ocr.map_reaction(ESTER), ocr.draft(SN2)):
            copy = pickle.loads(pickle.dumps(result))
            self.assertEqual((copy, copy.raw, hash(copy)), (result, result.raw, hash(result)))
        for error in (ocr.ChemInputError("a", "k"), ocr.VerificationError("a", ("b",)), ocr.OchemError("a", 1, "o", "e")):
            copy = pickle.loads(pickle.dumps(error))
            self.assertEqual((type(copy), str(copy), vars(copy)), (type(error), str(error), vars(error)))


class Processes(unittest.TestCase):
    def setUp(self):
        self.engine = ocr.Engine()
        self.addCleanup(self.engine.close)

    def fake(self):
        tmp = TemporaryDirectory(prefix="ocg 化学 ")
        self.addCleanup(tmp.cleanup)
        self.addCleanup(self.engine.close)  # before the folder goes
        folder = Path(tmp.name)
        (folder / "batch.mjs").write_text(FAKE_ENGINE, "utf-8")
        patch = mock.patch.object(api, "ochem_script", lambda: folder / "ochem.mjs")
        patch.start()
        self.addCleanup(patch.stop)
        return str(folder / "log")

    def test_a_bad_input_does_not_cost_the_process(self):
        ocr.analyze("CCO", engine=self.engine)
        pid = node_pid(self.engine)
        with self.assertRaises(ocr.ChemInputError) as caught:
            ocr.analyze("C(", engine=self.engine)
        self.assertEqual(caught.exception.kind, "ChemError")
        self.assertEqual(ocr.analyze("C", engine=self.engine).formula, "CH4")
        self.assertEqual(node_pid(self.engine), pid)

    def test_killed_between_calls(self):
        for _ in range(5):
            self.engine.call("analyze", smiles="CCO")
            pid = node_pid(self.engine)
            self.engine._process.popen.kill()  # not waited for: the next call races with its death
            self.assertEqual(self.engine.call("analyze", smiles="C")["formula"], "CH4")
            self.assertNotEqual(node_pid(self.engine), pid)

    def test_death_during_a_call(self):
        log = self.fake()
        self.assertEqual(self.engine.call("die_once", log=log), "die_once")
        os.remove(log)
        with self.assertRaisesRegex(ocr.EngineError, "exit code 3.*out of luck 倒霉"):
            self.engine.call("die", log=log)
        self.assertEqual(Path(log).read_text(), "xx")  # tried twice, not for ever
        self.assertEqual(self.engine.call("hello"), "hello")

    def test_timeout(self):
        self.fake()
        self.engine.call("hello")
        pid = node_pid(self.engine)
        for limits in ({"timeout": 0.3}, {}):
            self.engine.timeout = 120 if limits else 0.3
            start = time.monotonic()
            with self.assertRaises(ocr.EngineTimeoutError) as caught:
                self.engine.call("sleep", seconds=0.8, **limits)
            self.assertLess(time.monotonic() - start, 5)
            self.assertIsInstance(caught.exception, TimeoutError)
            self.engine.timeout = 120
            self.assertTrue(wait_until(lambda: not alive(pid)))
            self.assertEqual(self.engine.call("hello"), "hello")  # not the late answer
            pid = node_pid(self.engine)
        self.assertEqual(self.engine.call("sleep", seconds=0.05), "late")

    def test_timeout_while_the_request_is_still_being_written(self):
        self.fake()
        self.assertEqual(self.engine.call("deaf"), "deaf")
        start = time.monotonic()
        with self.assertRaises(ocr.EngineTimeoutError):
            self.engine.call("length", text="x" * 3_000_000, timeout=0.5)
        self.assertLess(time.monotonic() - start, 5)
        self.assertEqual(self.engine.call("length", text="x" * 3_000_000), 3_000_000)

    @unittest.skipIf(WINDOWS, "Ctrl-C there reaches the whole console")
    def test_interrupted_call(self):
        self.fake()
        self.engine.call("hello")
        # A shell starts background jobs ("... &") with SIGINT ignored, and Python then leaves it so.
        self.addCleanup(signal.signal, signal.SIGINT, signal.signal(signal.SIGINT, signal.default_int_handler))
        start = time.monotonic()
        threading.Timer(0.3, signal.pthread_kill, (threading.main_thread().ident, signal.SIGINT)).start()
        with self.assertRaises(KeyboardInterrupt):
            self.engine.call("sleep", seconds=3)
        self.assertLess(time.monotonic() - start, 2.5)
        self.assertEqual(self.engine.call("hello"), "hello")  # not the answer that was still to come

    def test_threads(self):
        smiles = ["C" * n for n in range(1, 41)]
        wrong = []

        def work(shift):
            for n in range(200):
                carbons = (n * 7 + shift) % 40 + 1
                atoms = ocr.analyze(smiles[carbons - 1], engine=self.engine).raw["elements"]
                if atoms != {"C": carbons, "H": 2 * carbons + 2}:
                    wrong.append((carbons, atoms))

        threads = [threading.Thread(target=work, args=(i,)) for i in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(60)
        self.assertFalse(any(thread.is_alive() for thread in threads))
        self.assertEqual(wrong, [])

    def test_close_and_garbage_collection(self):
        with ocr.Engine() as engine:
            engine.call("analyze", smiles="C")
            first = node_pid(engine)
        self.assertFalse(alive(first))
        engine.call("analyze", smiles="C")  # usable again
        second = node_pid(engine)
        engine.close()
        engine.close()
        self.assertFalse(alive(second))
        engine.call("analyze", smiles="C")
        third = node_pid(engine)
        del engine
        self.assertTrue(wait_until(lambda: not alive(third)))

    @unittest.skipUnless(hasattr(os, "fork"), "needs os.fork")
    def test_fork_while_another_thread_is_calling(self):
        self.fake()
        self.engine.call("hello")
        pid = node_pid(self.engine)
        busy = threading.Thread(target=self.engine.call, args=("sleep",), kwargs={"seconds": 1})
        busy.start()
        time.sleep(0.2)  # the lock is held now
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            child = os.fork()
        if child == 0:
            code = 1
            try:
                signal.alarm(20)
                code = 0 if self.engine.call("hello") == "hello" and node_pid(self.engine) != pid else 2
                self.engine.close()
            finally:
                os._exit(code)
        self.assertEqual(os.waitstatus_to_exitcode(os.waitpid(child, 0)[1]), 0)
        busy.join(10)
        self.assertEqual(self.engine.call("hello"), "hello")
        self.assertEqual(node_pid(self.engine), pid)  # the parent kept its own process

    def test_multiprocessing(self):
        pid = formula("C")[1]
        for method in multiprocessing.get_all_start_methods():
            with self.subTest(method), warnings.catch_warnings():
                warnings.simplefilter("ignore", DeprecationWarning)
                with multiprocessing.get_context(method).Pool(2) as pool:
                    answers = pool.map(formula, ["CCO", "O"] * 10)
                    self.assertEqual([a[0] for a in answers], ["C2H6O", "H2O"] * 10)
                    self.assertNotIn(pid, {a[1] for a in answers})
                    with self.assertRaises(ocr.ChemInputError):
                        pool.map(bad_smiles, [0])
        self.assertEqual(formula("C"), ("CH4", pid))

    def test_nothing_is_left_when_python_ends(self):
        start = (
            "import organic_chemistry_reaction as o, os, sys, threading\n"
            "o.analyze('CCO'); print(o.api._shared._process.popen.pid, flush=True)\n"
        )
        done = python(start, "-X", "dev", "-W", "error")
        self.assertEqual((done.returncode, done.stderr), (0, ""))
        self.assertTrue(wait_until(lambda: not alive(int(done.stdout))))
        killed = python(start + "os.kill(os.getpid(), 9)")
        self.assertTrue(wait_until(lambda: not alive(int(killed.stdout))))
        # A daemon thread that is still waiting for its answer must not hold up the exit.
        self.fake()
        begin = time.monotonic()
        late = python(
            f"import organic_chemistry_reaction as o, pathlib, threading, time\n"
            f"o.api.ochem_script = lambda: pathlib.Path({str(api.ochem_script())!r})\n"
            f"e = o.Engine(); threading.Thread(target=e.call, args=('sleep',), kwargs={{'seconds': 50}}, daemon=True).start(); time.sleep(1)"
        )
        self.assertEqual((late.returncode, late.stderr), (0, ""))
        self.assertLess(time.monotonic() - begin, 20)

    def test_daemon_threads_end_quietly_with_python(self):
        # They used to start Node again and to print a traceback, which now and then aborted Python.
        self.fake()
        code = (
            "import organic_chemistry_reaction as o, pathlib, threading, time\n"
            f"o.api.ochem_script = lambda: pathlib.Path({str(api.ochem_script())!r})\n"
            "e = o.Engine(); e.call('hello')\n"
            "for _ in range(3): threading.Thread(target=e.call, args=('sleep',), kwargs={'seconds': 30}, daemon=True).start()\n"
            "time.sleep(0.2); print(e._process.popen.pid)"
        )
        for _ in range(8):
            done = python(code)
            self.assertEqual((done.returncode, done.stderr), (0, ""))
            self.assertTrue(wait_until(lambda: not alive(int(done.stdout)), 3))  # although Node was busy

    def test_text_does_not_depend_on_the_locale(self):
        code = (
            "import organic_chemistry_reaction as o\n"
            "try: o.analyze('C(')\nexcept ValueError as e: print(ascii(str(e)))\n"
            "print(ascii(o.draft('[CH3:1][Br:2]>>[CH3+:1].[Br-:2]', title='\\u2028\\u53d6\\u4ee3\\ud83d').spec['title']))"
        )
        done = python(code, "-X", "utf8=0", env={**os.environ, "LC_ALL": "C", "PYTHONCOERCECLOCALE": "0", "PYTHONIOENCODING": "cp1252"})
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.split("\n")[:2], [ascii("括号没有闭合"), ascii("\u2028取代\ud83d")])

    def test_working_directory_is_not_held(self):
        with TemporaryDirectory() as tmp:
            # chdir inside: on Windows python.exe of a venv is a launcher that holds the folder it was started in
            done = python(
                "import organic_chemistry_reaction as o, os\n"
                "d = os.environ['HELD']; os.chdir(d); o.analyze('C'); os.chdir(os.sep); os.rmdir(d); print(o.analyze('C').formula)",
                env={**os.environ, "HELD": tmp if WINDOWS else os.path.realpath(tmp)},
            )
            os.makedirs(tmp, exist_ok=True)
        self.assertEqual(done.stdout.strip(), "CH4", done.stderr)


class Commands(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory(prefix="ocg 化学 ")
        self.addCleanup(tmp.cleanup)
        self.work = Path(tmp.name)

    def test_node_given_as_a_command_name(self):
        env = {**os.environ, "OCG_NODE": "node"}
        for entry, argument, answer in (("ochem_main", "analyze', 'CCO", "C2H6O"), ("mcp_main", "--version", ocr.__version__)):
            code = f"import sys; from organic_chemistry_reaction import cli; sys.exit(cli.{entry}(['{argument}']))"
            done = python(code, env=env)
            self.assertEqual(done.returncode, 0, done.stderr)
            self.assertIn(answer, done.stdout + done.stderr)
        with mock.patch.dict(os.environ, OCG_NODE="node"), mock.patch.object(_node, "_cache", None):
            self.assertTrue(os.path.isabs(_node.find_node()))
        with mock.patch.dict(os.environ, OCG_NODE="no-such-node"), mock.patch.object(_node, "_cache", None):
            with self.assertRaisesRegex(ocr.NodeNotFoundError, "OCG_NODE='no-such-node'"):
                _node.find_node()

    def test_ochem_text_and_errors(self):
        self.assertEqual(ochem("--version"), ocr.__version__)
        self.assertIn("ochem analyze", ochem("--help"))
        self.assertIn("ochem analyze", ochem())
        self.assertTrue(ochem("cdxml", "CCO").startswith("<?xml"))
        self.assertIs(ochem("check", "C>>O")["balanced"], False)
        ends = lambda code, out, err: mock.patch.object(
            ocr, "run_ochem", lambda *a, **k: subprocess.CompletedProcess([], code, out, err))
        with ends(2, "", "usage: cdx.py\n"), self.assertRaisesRegex(ocr.OchemError, "usage: cdx.py") as caught:
            ochem("chemdraw")
        self.assertEqual((caught.exception.returncode, caught.exception.stderr), (2, "usage: cdx.py\n"))
        with ends(2, "half a report", ""), self.assertRaisesRegex(ocr.OchemError, "half a report"):
            ochem("chemdraw")
        replies = '{"id":1,"ok":true}\n{"id":2,"ok":false}'
        for code, out in ((0, replies), (2, replies), (0, '{"id":1,"ok":true}')):  # one line is still text
            with ends(code, out + "\n", ""):
                self.assertEqual(ochem("batch", "--op", "analyze", "--input", "a.csv"), out)
        with ends(2, '{"total": 2, "failed": 1}', ""):
            self.assertEqual(ochem("batch", "--op", "analyze", "--input", "a.csv", "-o", "b.jsonl")["failed"], 1)
        with ends(0, "", ""):
            self.assertEqual(ochem("chemdraw"), "")
        with self.assertRaises(subprocess.TimeoutExpired):
            ochem("analyze", "CCO", timeout=0.001)

    def install(self, *args, encoding="utf-8"):
        return subprocess.run(
            [sys.executable, "-m", "organic_chemistry_reaction", "--install-skill", *map(str, args)],
            capture_output=True, encoding=encoding, cwd=self.work,
            env={**os.environ, "HOME": str(self.work), "USERPROFILE": str(self.work), "PYTHONIOENCODING": encoding},
        )

    def test_install_skill(self):
        target = self.work.resolve() / ".claude" / "skills" / "organic-chemistry-graph"
        done = self.install()
        self.assertEqual((done.returncode, done.stdout.strip()), (0, str(target)), done.stderr)
        fresh = (target / "SKILL.md").read_bytes()
        self.assertEqual(fresh, (ocr.skill_dir() / "SKILL.md").read_bytes())
        # An update replaces the whole folder and leaves nothing else behind.
        (target / "SKILL.md").write_text("---\nname: organic-chemistry-graph\n---\nOLD\n")
        (target / "skill").mkdir()
        self.assertEqual(self.install().returncode, 0)
        self.assertEqual((target / "SKILL.md").read_bytes(), fresh)
        self.assertFalse((target / "skill").exists())
        self.assertEqual([p.name for p in target.parent.iterdir()], [target.name])
        ran = subprocess.run([_node.find_node(), str(target / "scripts" / "ochem.mjs"), "analyze", "C"], capture_output=True)
        self.assertEqual(ran.returncode, 0, ran.stderr)
        self.assertEqual(self.install("a folder/中文").returncode, 0)
        self.assertTrue((self.work / "a folder" / "中文" / "organic-chemistry-graph" / "SKILL.md").is_file())
        # An English Windows gives a pipe cp1252: the path cannot be written there, but the skill is installed.
        western = self.install("a folder/中文", encoding="cp1252")
        self.assertEqual((western.returncode, western.stderr), (0, ""))
        self.assertIn(r"\u4e2d\u6587", western.stdout)

    def test_install_skill_spares_everything_else(self):
        other = self.work / "organic-chemistry-graph"
        other.mkdir()
        (other / "notes.txt").write_text("mine")
        done = self.install(self.work)
        self.assertEqual((done.returncode, (other / "notes.txt").read_text()), (1, "mine"))
        self.assertIn("not a copy of this skill", done.stderr)
        for folder in (ocr.skill_dir().parent, ocr.skill_dir(), ocr.skill_dir() / "scripts", "--help"):
            before = sorted(p.name for p in ocr.skill_dir().rglob("*"))
            if folder == ocr.skill_dir().parent and ocr.skill_dir().name != "organic-chemistry-graph":
                continue  # in a wheel the folder is called "skill", so there is nothing to collide with
            self.assertEqual(self.install(folder).returncode, 1, folder)
            self.assertEqual(sorted(p.name for p in ocr.skill_dir().rglob("*")), before)
        # A copy that fails half-way, or a folder that cannot be swapped in, keeps the old skill.
        skills = self.work / "skills"
        cli.install_skill(skills)
        (skills / "organic-chemistry-graph" / "mark").touch()
        rename = Path.rename

        def refuse(self, target):
            if self.name == "new":
                raise PermissionError("in use")
            return rename(self, target)

        for patch in (mock.patch.object(shutil, "copytree", side_effect=OSError("disk full")), mock.patch.object(Path, "rename", refuse)):
            with patch, self.assertRaises(OSError):
                cli.install_skill(skills)
            self.assertTrue((skills / "organic-chemistry-graph" / "mark").exists())
            self.assertEqual(len(list(skills.iterdir())), 1)


SAMPLE = '''
from pathlib import Path
from typing import Iterator, Optional, Tuple, Union
import organic_chemistry_reaction as ocr

molecule: ocr.Molecule = ocr.analyze("CCO")
center: ocr.ReactionCenter = ocr.reaction_center("[Br:1][Br:2]>>[Br:1].[Br:2]")
bonds: Tuple[ocr.BondChange, ...] = ocr.check("CC>>CC").center.bonds
mapping: ocr.AtomMapping = ocr.map_reaction("CBr.[OH-]>>CO.[Br-]")
collapsed: bool = mapping.symmetry_collapsed
detail: Optional[ocr.MappingAnalysis] = ocr.map_reaction("CC>>CC", explain_mapping=True).analysis
if detail is not None:
    score: ocr.MappingCost = detail.candidates[0].cost
    targets: Tuple[ocr.AtomDestination, ...] = detail.destinations
pairs: Tuple[ocr.AtomPair, ...] = mapping.pairs
mapped: Optional[str] = ocr.reaction_center("CC>>CC", auto_map=False).mapped_reaction
alternatives: Tuple[str, ...] = ocr.check("CC>>CC", auto_map=True).center.mapping.alternatives
weight: float = molecule.molecular_weight
label: Optional[str] = ocr.classify("CCBr.[OH-]>>CCO.[Br-]").label
errors: Tuple[str, ...] = ocr.verify(Path("spec.json")).raise_if_failed().errors
strict: Iterator[ocr.Molecule] = ocr.analyze_many(["C"])
tolerant: Iterator[Union[ocr.Molecule, ocr.ChemInputError]] = ocr.analyze_many(["C"], errors="return")
html: str = ocr.page({"title": "x", "frames": []}, engine=ocr.Engine(timeout=5))
equations: Tuple[str, ...] = ocr.balance("C>>C", medium="acid").equations
'''
MISTAKES = (
    "ocr.analyze(1)", "ocr.analyze('C').formla", "ocr.balance('C>>C', medium='water')",
    "ocr.check('CC>>CC', auto_map='no')", "ocr.reaction_center('C>>C', auto_map=None)", "pairs[0].left = 1",
    "ocr.analyze_many(['C'], errors='ignore')", "ocr.anlyze('C')", "x: int = ocr.render('C')",
)


@unittest.skipUnless(importlib.util.find_spec("mypy"), "needs mypy")
class Types(unittest.TestCase):
    def mypy(self, *args):
        with TemporaryDirectory() as cache:
            return subprocess.run(
                [sys.executable, "-m", "mypy", "--strict", "--cache-dir", cache, "--python-version", "3.10", *args],
                capture_output=True, text=True, cwd=cache,
                env={**os.environ, "MYPYPATH": str(Path(ocr.__file__).parents[1])} if "site-packages" not in ocr.__file__ else None,
            )

    def test_package_and_sample(self):
        for platform in ("linux", "win32", "darwin"):
            done = self.mypy("--platform", platform, "-p", "organic_chemistry_reaction")
            self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        with TemporaryDirectory() as tmp:
            sample = Path(tmp) / "sample.py"
            sample.write_text(SAMPLE)
            done = self.mypy(str(sample))
            self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
            sample.write_text(SAMPLE + "\n".join(MISTAKES) + "\n")
            done = self.mypy(str(sample))
            # A Windows drive letter adds a colon before the path.
            lines = {int(line.partition(": error:")[0].rsplit(":", 1)[-1])
                     for line in done.stdout.splitlines() if ": error:" in line}
            first = SAMPLE.count("\n") + 1
            self.assertEqual(lines, set(range(first, first + len(MISTAKES))), done.stdout)


if __name__ == "__main__":
    unittest.main()
