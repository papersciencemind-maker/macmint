"""Shortcut logic, run against a throw-away settings file (never the user's real settings).
   python3 -B -m unittest tests.test_shortcuts"""
import os, sys, tempfile, unittest

_tmp = tempfile.mkdtemp(prefix="mm-shortcuts-")
os.environ["GSETTINGS_BACKEND"] = "keyfile"
os.environ["XDG_CONFIG_HOME"] = _tmp
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "payload", "lib"))
import mmshortcuts as S   # noqa: E402


class ShortcutTest(unittest.TestCase):
    def test_load_groups_and_defaults(self):
        es = S.load()
        self.assertGreater(len(es), 100)
        self.assertTrue(all(e.group in S.GROUPS for e in es))
        self.assertFalse(any(e.name.lower().startswith("obsolete") for e in es))
        self.assertFalse(any(e.key == "custom-list" for e in es))
        close = next(e for e in es if e.key == "close" and e.schema.endswith(".wm"))
        self.assertEqual(close.group, "Windows")

    def test_change_reset_and_duplicates(self):
        es = S.load()
        a = next(e for e in es if e.key == "close" and e.schema.endswith(".wm"))
        b = next(e for e in es if e.key == "minimize" and e.schema.endswith(".wm"))
        S.set_accels(b, ["<Alt>F4"] + [x for x in a.accels if x != "<Alt>F4"])      # steal Close's own combination
        es = S.load()
        d = S.duplicates(es)
        self.assertIn("<Alt>F4", d)
        names = {e.key for e in d["<Alt>F4"]}
        self.assertTrue({"close", "minimize"} <= names)
        b2 = next(e for e in es if e.key == "minimize" and e.schema.endswith(".wm"))
        self.assertTrue(b2.changed)
        S.reset(b2)
        self.assertFalse(S.duplicates(S.load()).get("<Alt>F4"))
        self.assertFalse(b2.changed)

    def test_conflicts_lookup(self):
        es = S.load()
        a = next(e for e in es if e.key == "close" and e.schema.endswith(".wm"))
        if a.accels:
            hit = S.conflicts(a.accels[0], es, ignore=a)
            self.assertNotIn(a, hit)
            self.assertEqual(S.conflicts(a.accels[0], es), [x for x in es if a.accels[0] in x.accels])

    def test_custom_lifecycle(self):
        before = S.custom_ids()
        e = S.add_custom("Say hi", "echo hi", ["<Primary><Alt>h"])
        self.assertIn(e.key, S.custom_ids())
        self.assertNotIn(e.key, before)
        back = [x for x in S.load() if x.kind == "custom" and x.key == e.key][0]
        self.assertEqual((back.name, back.command, back.accels), ("Say hi", "echo hi", ["<Primary><Alt>h"]))
        S.update_custom(back, "Say hello", "echo hello", ["<Primary><Alt>j"])
        again = [x for x in S.load() if x.key == e.key][0]
        self.assertEqual((again.name, again.command, again.accels), ("Say hello", "echo hello", ["<Primary><Alt>j"]))
        S.set_accels(again, [])
        self.assertEqual([x for x in S.load() if x.key == e.key][0].accels, [])
        S.delete_custom(again)
        self.assertNotIn(e.key, S.custom_ids())
        self.assertEqual(S.new_custom_id(), S.new_custom_id())

    def test_labels(self):
        self.assertEqual(S.label("<Primary><Shift>Escape"), "Ctrl+Shift+Esc")
        self.assertEqual(S.label("<Super>q"), "Super+Q")
        self.assertIn("Super", S.label("<Alt>Super_L"))


if __name__ == "__main__":
    unittest.main()
