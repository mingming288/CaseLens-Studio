"""Run with python3 -m unittest discover -s tests -p 'test_capture.py'."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from scripts import capture as c


def row(kind, data, rid="one", ticket=1):
    hdr = json.dumps({"type": kind, "id": rid, "ticket": ticket})
    return (hdr + "||" + ("" if data is None else json.dumps(data)) + "|\n").encode()


HEAD = row("DOCHEAD", {"docType": "PCB", "uuid": "board"})
RECT = {"layerId": 11, "path": ["R", 100, 200, 3800, 1950, 0, 130]}
RAW = HEAD + row("POLY", RECT)
J1 = dict(ref="J1", model="TYPE-C", x=2000, y=-1587, angle=-90, layer=1)


class CaptureTests(unittest.TestCase):
    def test_frame_skips_footprints_and_deleted_records(self):
        records = (row("DOCHEAD", {"docType": "FOOTPRINT"}) + row("POLY", RECT)
                   + RAW + row("POLY", RECT, "old") + row("POLY", None, "old", 2))
        uuid, frame = c.outline(records.removesuffix(b"|\n"))
        self.assertEqual(uuid, "board")
        self.assertEqual(list(map(c.mm, frame[2:])), [96.52, 49.53, 3.302])
        j = c.parts([J1], frame)["J1"]
        self.assertEqual((j["x"], j["y"], j["angle"], j["side"]), (48.26, 4.1402, -90, "top"))

    def test_reject_ambiguous_or_unsupported_frames(self):
        for case in [HEAD, RAW + HEAD, RAW + row("POLY", RECT, "extra"),
                     RAW + row("LINE", {"layerId": 11}),
                     RAW + row("CANVAS", {"originX": 1}),
                     HEAD + row("POLY", dict(RECT, path=["CIRCLE", 1, 1, 100])),
                     HEAD + row("POLY", dict(RECT, path=["R", 0, 0, 10, 10, 0, 6]))]:
            with self.subTest(case=case), self.assertRaises(ValueError):
                c.outline(case)

    def test_explicit_heights_only(self):
        for raw in [None, "0mm", 2, "1.2", "1mm max", "H1.5", "2±0.1mm"]:
            self.assertIsNone(c.height({"height": raw, "model": "C_H3.5"})[0])
        self.assertEqual(c.height({"switchHeight": "2mm"}), (2.0, "Switch Height = 2mm"))
        self.assertEqual(c.height({"height": "1 mm"}), (1.0, "Height = 1 mm"))

    def test_duplicate_or_missing_designators_and_invalid_numbers(self):
        for rows in [[], [J1, J1], [dict(J1, ref="")], [dict(J1, x=float("nan"))]]:
            with self.assertRaises(ValueError):
                c.parts(rows, (0, 0))

    def test_move_must_be_only_change(self):
        before = {"J1": {"x": 48.26, "y": 4.1402}, "U6": {"x": 10}}
        after = {**before, "J1": {"x": 49.46, "y": 4.1402}}
        trial = {"ref": "J1", "dx": 1.2}
        self.assertEqual(c.verify(before, after, trial)["delta"], 1.2)
        for bad in [before, {"J1": after["J1"]}, {**after, "U6": {"x": 9}},
                    {**after, "J1": {"x": 49.46, "y": 4}}]:
            with self.assertRaises(ValueError):
                c.verify(before, bad, trial)

    def test_closed_on_error_and_never_touches_user_session(self):
        project = Path("private.eprj3").resolve()
        owned = dict(sessionId="123", origin="cli", path=str(project), headless=True)
        with patch.object(c, "command", side_effect=[owned, [owned],
                          dict(sessionId="123", status="closed")]) as cmd:
            with self.assertRaisesRegex(RuntimeError, "readback"):
                with c.session("cli", project):
                    raise RuntimeError("readback")
            cmd.assert_called_with("cli", "session", "close", "--session", "123", "--destroy")
        for unowned in [dict(owned, origin="user"), dict(owned, path="other.eprj3"),
                        dict(owned, headless=False)]:
            with patch.object(c, "command", side_effect=[owned, [unowned]]) as cmd:
                with self.assertRaises(ValueError), c.session("cli", project):
                    self.fail("entered an unowned session")
                self.assertEqual(cmd.call_count, 2)

    def test_cli_envelope_failure(self):
        result = subprocess.CompletedProcess([], 0, '{"ok":false,"error":"bad session"}', "")
        with patch.object(subprocess, "run", return_value=result), self.assertRaisesRegex(ValueError, "bad session"):
            c.command("cli", "invoke")

    def test_capture_uses_copy_and_checks_readiness(self):
        with tempfile.TemporaryDirectory() as root:
            project = Path(root) / "测试 板.eprj3"
            project.write_text("{}")
            pcb = project.parent / "pcb" / "board.epcb2"
            pcb.parent.mkdir()
            pcb.write_bytes(RAW)
            opened = {}
            ready = iter([False, True])

            def editor(_cli, action, *args, code=None):
                if action == "doctor":
                    return {"connected": True, "versionMatch": True, "bridgeVersion": "4.1.128"}
                if action == "mode":
                    return {"mode": "HALF_OFFLINE"}
                if action == "open":
                    copy = Path(args[1])
                    self.assertNotEqual(copy.resolve(), project.resolve())
                    self.assertEqual(copy.name, project.name)
                    (copy.parent / "pcb" / pcb.name).write_bytes(b"editor rewrote copy")
                    opened.update(sessionId="abc", headless=True, path=str(copy), origin="cli")
                    return opened
                if action == "session":
                    return [opened] if args[0] == "list" else {"sessionId": "abc", "status": "closed"}
                if code != c.READ_BOARD:
                    return next(ready)
                self.assertEqual(json.loads(args[args.index("--args") + 1])["uuid"], "board")
                return {"parts": [J1], "pcb": "board", "version": "4.1.128"}

            with patch.object(c, "command", side_effect=editor):
                data = c.capture("cli", project)
            self.assertEqual(pcb.read_bytes(), RAW)
            self.assertEqual(data["source"]["sha256"], hashlib.sha256(RAW).hexdigest())
            self.assertFalse(Path(opened["path"]).exists())


if __name__ == "__main__":
    unittest.main()
