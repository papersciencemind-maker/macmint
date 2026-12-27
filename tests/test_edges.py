"""The edge recognizer of macmint-edges, fed with made-up touchpad events."""
import os, unittest
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader

PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "bin", "macmint-edges")
loader = SourceFileLoader("macmint_edges", PATH)
e = module_from_spec(spec_from_loader("macmint_edges", loader))
loader.exec_module(e)


class Listener:
    def __init__(self):
        self.calls = []

    def __getattr__(self, name):
        return lambda *a: self.calls.append((name,) + a)


class Edges(unittest.TestCase):
    def setUp(self):
        self.listener, self.held, self.now = Listener(), True, 0.0
        self.config = dict(e.DEFAULTS, corners={"br": {"label": "x", "command": "x"}})
        self.r = e.Recognizer((0, 1000), (0, 600), self.config, lambda key=None: self.held, self.listener, lambda: self.now)

    def frame(self, *events):
        for kind, code, value in events:
            self.r.feed(kind, code, value)
        self.r.feed(e.EV_SYN, e.SYN_REPORT, 0)

    def at(self, x, y, *more):
        self.frame((e.EV_ABS, e.ABS_X, x), (e.EV_ABS, e.ABS_Y, y), *more)

    def down(self, x, y):
        self.at(x, y, (e.EV_KEY, e.BTN_TOUCH, 1), (e.EV_KEY, e.BTN_TOOL_FINGER, 1))

    def up(self):
        self.frame((e.EV_KEY, e.BTN_TOUCH, 0))

    def names(self):
        return [c[0] for c in self.listener.calls]

    def test_right_edge_upwards(self):
        self.down(980, 450)
        self.at(980, 150)
        self.up()
        self.assertEqual(self.names(), ["begin", "move", "end"])
        self.assertEqual(self.listener.calls[1][1], "right")
        self.assertAlmostEqual(self.listener.calls[1][2], 0.5 - e.Recognizer.SLOP, 2)

    def test_corner_goes_by_the_direction(self):
        self.down(980, 590)
        self.at(600, 590)
        self.assertEqual(self.listener.calls[-1][1], "bottom")

    def test_nothing_without_the_key(self):
        self.held = False
        self.down(980, 300)
        self.at(980, 100)
        self.up()
        self.assertEqual(self.names(), [])

    def test_nothing_from_the_middle_even_if_it_reaches_an_edge(self):
        self.down(500, 300)
        self.at(990, 300)
        self.up()
        self.assertEqual(self.names(), [])

    def test_across_the_edge_is_left_alone(self):
        self.down(980, 300)
        self.at(700, 300)
        self.assertEqual(self.names(), ["begin", "cancel"])

    def test_second_finger_cancels(self):
        self.down(980, 300)
        self.at(980, 200)
        self.frame((e.EV_KEY, e.BTN_TOOL_FINGER, 0), (e.EV_KEY, e.BTN_MORE[0], 1))
        self.up()
        self.assertEqual(self.names(), ["begin", "move", "cancel"])

    def test_tap(self):
        self.down(500, 590)
        self.now = 0.1
        self.up()
        self.assertEqual(self.listener.calls[-1], ("end", "bottom", 0.0, False, True))

    def test_row_of_actions_is_put_away_by_pulling_down(self):
        self.down(500, 5)
        self.at(700, 10)
        self.assertEqual(self.listener.calls[-1], ("move", "top", 0.7, False))
        self.at(700, 400)
        self.assertEqual(self.listener.calls[-1], ("move", "top", 0.7, True))

    def test_settings_that_make_no_sense(self):
        import json, tempfile
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "edges.json")
            with open(p, "w") as f:
                json.dump({"left": "rm -rf", "width": 90, "key": "x", "enabled": 1}, f)
            c = e.load(p)
        self.assertEqual((c["left"], c["width"], c["key"], c["enabled"]), ("brightness", 25, "ctrl", False))

    def test_only_the_newest_value_waits(self):
        sent, arrived = [], []
        latest = e.Latest(lambda value, done: (sent.append(value), arrived.append(done)))
        for value in (1, 2, 3, 4):
            latest.push(value)
        self.assertEqual(sent, [1])
        arrived.pop()()
        self.assertEqual(sent, [1, 4])

    def test_own_row_of_actions(self):
        import json, tempfile
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "edges.json")
            with open(p, "w") as f:
                json.dump({"actions": [{"label": "Files", "command": "nemo"}, {"label": "x", "command": " "}, 5]}, f)
            self.assertEqual(e.load(p)["actions"], [{"label": "Files", "command": "nemo", "icon": ""}])
            self.assertNotIn("actions", e.load(os.path.join(d, "none")))

    def test_lights(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            for path, highest, kind in (("backlight/raw0", "19393", "raw"), ("leds/tpacpi::kbd_backlight", "2", ""),
                                        ("leds/capslock", "1", "")):
                os.makedirs(os.path.join(d, path))
                for name, text in (("max_brightness", highest), ("brightness", "1"), ("type", kind)):
                    with open(os.path.join(d, path, name), "w") as f:
                        f.write(text)
            self.assertEqual(e.find_light("backlight", d), ("backlight", "raw0", 19393))
            self.assertEqual(e.find_light("leds", d), ("leds", "tpacpi::kbd_backlight", 2))
            self.assertEqual(e.light_value(e.find_light("leds", d), d), 1)
            self.assertIsNone(e.find_light("backlight", os.path.join(d, "none")))
        self.assertEqual(e.screen_raw(0, 19393), 193)
        self.assertEqual(e.screen_raw(1, 19393), 19393)

    def tap(self, x, y, when):
        self.now = when
        self.down(x, y)
        self.now = when + 0.08
        self.up()

    def test_double_tap_in_a_corner(self):
        self.tap(990, 595, 1.0)
        self.assertNotIn("corner", self.names())
        self.assertFalse(self.listener.calls[-1][-1])       # not also a tap on the bottom edge
        self.tap(990, 595, 1.2)
        self.assertEqual(self.listener.calls[-1], ("corner", "br"))

    def test_two_slow_taps_are_not_double(self):
        self.tap(990, 595, 1.0)
        self.tap(990, 595, 2.0)
        self.assertNotIn("corner", self.names())

    def test_corner_without_the_key_takes_nothing_over(self):
        self.held = False
        self.config["corner_key"] = ""
        self.tap(990, 595, 1.0)
        self.tap(990, 595, 1.2)
        self.assertEqual(self.names(), ["corner"])

    def test_pinch(self):
        pinch = e.Pinch(lambda: "both", self.listener)

        def frame(*events):
            for code, value in events:
                pinch.feed(e.EV_ABS, code, value)
            pinch.feed(e.EV_SYN, e.SYN_REPORT, 0)

        def finger(slot, x):
            return ((e.ABS_MT_SLOT, slot), (e.ABS_MT_TRACKING_ID, slot + 1), (e.ABS_MT_X, x), (e.ABS_MT_Y, 100))
        frame(*finger(0, 100), *finger(1, 300))
        frame((e.ABS_MT_SLOT, 1), (e.ABS_MT_X, 305))       # too little to count
        frame((e.ABS_MT_X, 340))
        frame((e.ABS_MT_X, 580))
        frame((e.ABS_MT_TRACKING_ID, -1))
        self.assertEqual(self.names(), ["pinch_begin", "pinch_move", "pinch_move", "pinch_end"])
        self.assertEqual(self.listener.calls[-2], ("pinch_move", 2.0))

    def test_corners_as_stored(self):
        import json, tempfile
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "edges.json")
            with open(p, "w") as f:
                json.dump({"corners": {"tl": None, "br": {"label": "Files", "command": "nemo"}}, "magnify": "x"}, f)
            c = e.load(p)
        self.assertIsNone(c["corners"]["tl"])
        self.assertEqual(c["corners"]["br"]["command"], "nemo")
        self.assertEqual((c["corners"]["bl"]["command"], c["magnify"]), ("@playpause", "alt"))

    def test_without_the_key_only_closing_counts(self):
        pinch = e.Pinch(lambda: "in", self.listener)

        def frame(a, b):
            for code, value in ((e.ABS_MT_SLOT, 0), (e.ABS_MT_X, a), (e.ABS_MT_SLOT, 1), (e.ABS_MT_X, b)):
                pinch.feed(e.EV_ABS, code, value)
            pinch.feed(e.EV_SYN, e.SYN_REPORT, 0)
        for slot in (0, 1):
            for code, value in ((e.ABS_MT_SLOT, slot), (e.ABS_MT_TRACKING_ID, slot + 1), (e.ABS_MT_Y, 100)):
                pinch.feed(e.EV_ABS, code, value)
        frame(100, 500)
        frame(50, 600)      # spreading: not ours
        self.assertEqual(self.names(), ["pinch_begin"])
        frame(250, 350)
        self.assertEqual(self.names(), ["pinch_begin", "pinch_move"])

    def test_the_first_way_the_corner_key_was_stored(self):
        import json, tempfile
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "edges.json")
            for stored, meant in ((True, "same"), (False, ""), ("alt", "alt"), ("zz", "same")):
                with open(p, "w") as f:
                    json.dump({"corner_key": stored}, f)
                self.assertEqual(e.load(p)["corner_key"], meant)


if __name__ == "__main__":
    unittest.main()
