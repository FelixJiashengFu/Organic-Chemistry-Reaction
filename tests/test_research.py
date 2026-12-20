"""Integration tests against the installed wheel. Run with the mapping and reshiki extras."""

import json
import os
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from organic_chemistry_reaction import mcp_server_script, ochem, run_ochem, skill_dir
from organic_chemistry_reaction._node import find_node, node_env

ESTER = "CC(=O)O.CCO>>CC(=O)OCC.O"
SN2 = "CCBr.[OH-]>>CCO.[Br-]"
STEREO = "[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@@H:2]([OH:6])[CH2:4][CH3:5].[Br-:3]"


class TestResearch(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory(prefix="ocg 化学 ")
        self.addCleanup(tmp.cleanup)
        self.work = Path(tmp.name)

    def test_model_mapping_and_reshiki(self):
        archive = self.work / "反应.zip"
        request = self.work / "input.json"
        request.write_text(
            json.dumps([SN2, ESTER, {"reaction": STEREO, "expect": "inversion"}]), encoding="utf-8"
        )
        result = ochem("research", "--input", str(request), "--map", "--reshiki", "--nmr", "-o", str(archive))
        self.assertTrue(result["ok"], [(x.get("error"), x.get("problems")) for x in result["records"]])
        self.assertEqual(result["summary"]["mappedByModel"], 2)
        sub, ester, stereo = result["records"]
        self.assertEqual(sub["mapping"]["source"], "chython")
        self.assertTrue(sub["mapping"]["complete"])
        self.assertEqual(sorted(x["kind"] for x in sub["mapping"]["bonds"]), ["broken", "formed"])
        self.assertEqual(stereo["mapping"]["reaction"], STEREO)
        self.assertEqual(stereo["stereo"]["summary"]["passed"], 1)
        self.assertEqual(ester["prediction"]["label"], "esterification")
        spectra = ester["nmr"][0]["predictions"]
        self.assertEqual([s["nucleus"] for s in spectra], ["1H", "13C"])
        self.assertEqual(len(spectra[1]["rows"]), 4)
        self.assertEqual(spectra[1]["coverage"], {"matched": 4, "sites": 4})
        self.assertTrue(spectra[1]["credit"])
        self.assertTrue(ochem("research", "--verify", str(archive))["ok"])
        drawing = self.work / "图.rsk"
        with ZipFile(archive) as z:
            self.assertIn("4/4 个位点有参考值", z.read("report.html").decode())
            self.assertNotRegex(z.read("report.html").decode(), r"ReShiki|ChemDraw|RDKit|Chython")
            self.assertIn("nmrshiftdb2", z.read("ATTRIBUTION.txt").decode())
            for name in (
                "schemes/1.rsk",
                "schemes/1.cdxml",
                "schemes/1.rxn",
                "schemes/1.svg",
                "nmr/2-p1-13C.rsk",
                "nmr/2-p1-1H.svg",
                "predicted-nmr.csv",
                "figures/1.svg",
            ):
                self.assertGreater(len(z.read(name)), 40)
            drawing.write_bytes(z.read("schemes/1.rsk"))
        restored = ochem("research", "--input", str(drawing))["records"][0]
        self.assertEqual(restored["canonical"], sub["canonical"])
        self.assertEqual(restored["mapping"]["bonds"], sub["mapping"]["bonds"])
        self.assertTrue(restored["ok"])

    def test_batch_isolation_and_archive_integrity(self):
        source = self.work / "bad.jsonl"
        source.write_text(
            "\n".join(
                json.dumps(row)
                for row in [ESTER, {"id": "=1+1", "reaction": "<script>"}, "CCO>>CC", "CCO>>CCO"]
            ),
            encoding="utf-8",
        )
        dest = self.work / "mixed.zip"
        args = ["research", "--input", str(source), "-o", str(dest)]
        proc = run_ochem(args)
        self.assertEqual(proc.returncode, 2, proc.stderr)
        self.assertEqual(json.loads(proc.stdout)["summary"]["passed"], 2)
        original = dest.read_bytes()
        self.assertEqual(run_ochem(args).returncode, 1)
        self.assertEqual(dest.read_bytes(), original)
        self.assertTrue(ochem("research", "--verify", str(dest))["ok"])
        corrupt = self.work / "modified.zip"
        saved = self.work / "workflow.json"
        with ZipFile(dest) as z, ZipFile(corrupt, "w") as changed:
            self.assertNotIn(b"<script>", z.read("report.html"))
            self.assertIn(b"'=1+1", z.read("summary.csv"))
            saved.write_bytes(z.read("workflow.json"))
            for name in z.namelist():
                changed.writestr(name, b"modified" if name == "report.json" else z.read(name))
        self.assertEqual(ochem("research", "--verify", str(corrupt))["failed"], ["report.json"])
        replay = self.work / "rerun.zip"
        ochem("research", "--input", str(saved), "-o", str(replay))
        self.assertEqual(replay.read_bytes(), original)
        with ZipFile(corrupt, "a") as z:
            z.writestr("../escape.txt", "x")
        self.assertFalse(ochem("research", "--verify", str(corrupt))["ok"])
        self.assertFalse((self.work / "escape.txt").exists())

    def test_spec_and_readback(self):
        spec = skill_dir() / "assets/fischer-esterification.json"
        dest = self.work / "spec.zip"
        report = ochem("research", "--spec", str(spec), "--reshiki", "-o", str(dest))
        self.assertTrue(report["verification"]["ok"])
        self.assertTrue(report["records"][0]["reshiki"]["verified"])
        self.assertIn("[H:9]", report["records"][0]["mapping"]["reaction"])
        with ZipFile(dest) as z:
            self.assertIn(b"<CDXML", z.read("mechanism.cdxml"))
            self.assertGreater(len(z.read("mechanism.html")), 10000)
        invalid = self.work / "invalid.json"
        data = json.loads(spec.read_text(encoding="utf-8"))
        data["frames"][0]["species"][0]["smiles"] = "C1CC"
        invalid.write_text(json.dumps(data), encoding="utf-8")
        blocked = self.work / "blocked.zip"
        self.assertFalse(ochem("research", "--spec", str(invalid), "-o", str(blocked))["ok"])
        self.assertFalse(blocked.exists())

    def test_mcp_with_wheel(self):
        payload = json.dumps(
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "tools/call",
                "params": {"name": "research_reaction", "arguments": {"reaction": SN2, "map": True}},
            }
        )
        p = subprocess.run(
            [find_node(), str(mcp_server_script())],
            input=payload + "\n",
            encoding="utf-8",
            capture_output=True,
            timeout=90,
            cwd=self.work,
            env={
                **node_env(),
                "OCG_OFFLINE": "1",
                "OCG_TOOL_TIMEOUT_MS": "60000",
                "OCG_RDKIT_PYTHON": sys.executable,
                "OCG_OUTPUT_DIR": os.fspath(self.work),
            },
            check=True,
        )
        response = json.loads(p.stdout)["result"]
        self.assertFalse(response.get("isError"), response)
        self.assertEqual(response["structuredContent"]["summary"]["mappedByModel"], 1)
        self.assertEqual(list(self.work.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
