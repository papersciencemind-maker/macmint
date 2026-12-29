import importlib.machinery, importlib.util, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
loader = importlib.machinery.SourceFileLoader("framedeck", os.path.join(HERE, "..", "framedeck", "bin", "framedeck"))
f = importlib.util.module_from_spec(importlib.util.spec_from_loader("framedeck", loader))
loader.exec_module(f)


def rgb(h):
    return tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))


def picture(*parts):
    """parts: (colour, share) -> a 64x64 picture in horizontal bands."""
    dots = []
    for colour, share in parts:
        dots += [colour] * int(4096 * share)
    return (dots + [parts[-1][0]] * 4096)[:4096]


SAND, RED, ORANGE = (0.86, 0.79, 0.62), (0.80, 0.20, 0.10), (0.93, 0.47, 0.06)


class Palette(unittest.TestCase):
    def test_sand_gives_a_beige_frame_and_a_warm_accent(self):
        p = f.build(picture((RED, 0.35), (ORANGE, 0.15), (SAND, 0.5)), "auto")
        self.assertEqual(p["mode"], "light")
        r, g, b = rgb(p["surface"])
        self.assertTrue(r > g > b and r > 0.8, p["surface"])
        r, g, b = rgb(p["accent"])
        self.assertTrue(r > g > b, p["accent"])

    def test_dark_frame_is_nearly_black_with_the_pictures_tint(self):
        p = f.build(picture(((0.06, 0.04, 0.14), 0.8), ((0.7, 0.1, 0.8), 0.2)), "auto")
        r, g, b = rgb(p["surface"])
        self.assertEqual(p["mode"], "dark")
        self.assertNotEqual(p["surface"], "#000000")
        self.assertTrue(b > r and f.luma((r, g, b)) < 0.1, p["surface"])

    def test_pure_black_needs_a_fifth_of_the_picture(self):
        dim = (0.08, 0.08, 0.12)
        self.assertNotEqual(f.build(picture(((0, 0, 0), 0.15), (dim, 0.85)), "dark")["surface"], "#000000")
        self.assertEqual(f.build(picture(((0, 0, 0), 0.3), (dim, 0.7)), "dark")["surface"], "#000000")

    def test_frame_is_a_tenth_lighter_or_darker_than_the_background(self):
        for grey, mode, want in ((0.70, "light", 0.80), (0.30, "dark", 0.20)):
            p = f.build(picture(((grey, grey, grey), 1.0)), "auto")
            self.assertEqual(p["mode"], mode)
            self.assertAlmostEqual(rgb(p["surface"])[0], want, delta=0.01)

    def test_text_stands_out_from_the_surface(self):
        for colour in (SAND, RED, (0.5, 0.5, 0.5), (0.0, 0.3, 0.2), (1, 1, 1), (0, 0, 0)):
            for mode in ("light", "dark"):
                p = f.build(picture((colour, 1.0)), mode)
                self.assertGreater(abs(f.luma(rgb(p["text"])) - f.luma(rgb(p["surface"]))), 0.45, (colour, mode))

    def test_no_picture(self):
        self.assertEqual(f.build([], "auto")["mode"], "dark")

    def test_macmint_on_auto_is_noticed(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "macmint"))
            with open(os.path.join(d, "macmint", "config.json"), "w") as out:
                out.write('{"mode": "auto"}')
            before, f.CONF = f.CONF, os.path.join(d, "framedeck")
            try:
                self.assertTrue(f.macmint_auto())
            finally:
                f.CONF = before

    def test_a_colour_of_ones_own_is_the_frame_and_the_text_follows(self):
        dots = picture((SAND, 1.0))
        dark = f.build_custom(dots, "#6d2e46", "#ffb703")
        self.assertEqual((dark["surface"], dark["accent"], dark["mode"]), ("#6d2e46", "#ffb703", "dark"))
        self.assertGreater(f.luma(rgb(dark["text"])), 0.8)
        light = f.build_custom(dots, "#f4e3c1", "")
        self.assertEqual(light["mode"], "light")
        self.assertLess(f.luma(rgb(light["text"])), 0.3)


if __name__ == "__main__":
    unittest.main()
