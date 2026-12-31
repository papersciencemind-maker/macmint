"""A video for the picture desklet: macmint-livewall --film. Needs ffmpeg and GStreamer; left out where they are missing."""
import os, shutil, struct, subprocess, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
PLAYER = os.path.join(HERE, "..", "bin", "macmint-livewall")
FOLDER = tempfile.mkdtemp()
VIDEO = os.path.join(FOLDER, "two seconds.mp4")


def ready():
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        return False
    made = subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=1280x720:r=30:d=2",
                           "-pix_fmt", "yuv420p", VIDEO])
    return made.returncode == 0 and subprocess.run([sys.executable, "-c", "import gi; gi.require_version('Gst', '1.0')"],
                                                   stderr=subprocess.DEVNULL).returncode == 0


@unittest.skipUnless(ready(), "no ffmpeg or GStreamer here")
class Film(unittest.TestCase):
    def play(self, mode, seconds, video=VIDEO, start=0, orders=()):
        """-> lines told with their moments, exit code (None: it had to be stopped), the first picture's middle"""
        file, began = os.path.join(FOLDER, "f%d" % time.monotonic_ns()), time.monotonic()
        env = dict(os.environ, XDG_CONFIG_HOME=FOLDER)
        p = subprocess.Popen([sys.executable, PLAYER, "--film", video, file, "100000", mode, str(start)], env=env,
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        os.set_blocking(p.stdout.fileno(), False)
        told, rest, middle, orders = [], b"", None, list(orders)
        while time.monotonic() - began < seconds and p.poll() is None:
            rest += p.stdout.read() or b""
            *lines, rest = rest.split(b"\n")
            told += [(time.monotonic(), line.decode()) for line in lines]
            if orders and time.monotonic() - began > orders[0][0]:
                p.stdin.write(orders.pop(0)[1])
                p.stdin.flush()
            if middle is None and len(told) > 5:
                with open(file, "rb") as f:
                    data = f.read()
                self.assertEqual(data[:4], b"MMF1")
                w, h = struct.unpack("<II", data[4:12])
                at = 16 + int(told[-1][1].split()[0]) % 2 * w * h * 4 + (h // 2 * w + w // 2) * 4
                middle = data[at:at + 3]
            time.sleep(0.01)
        code = p.poll()
        told += [(time.monotonic(), line.decode()) for line in (rest + (p.stdout.read() or b"")).split(b"\n") if line]
        p.stdin.close()                     # whoever asked has gone
        p.wait(5)
        p.stdout.close()
        self.assertFalse(os.path.exists(file), "its file is left behind")
        return told, code, middle

    def test_once_at_its_own_speed(self):
        told, code, middle = self.play("once", 12)
        self.assertEqual(told[0][1], "size 422 238")
        self.assertEqual((told[-1][1], code), ("end", 0))
        self.assertTrue(1.5 < told[-1][0] - told[1][0] < 3.5, told[-1][0] - told[1][0])
        self.assertTrue(middle[2] > 200 and middle[0] < 60 and middle[1] < 60, middle)       # red

    def test_over_and_over(self):
        told, code, _ = self.play("loop", 6)
        times = [int(line.split()[1]) for _, line in told[1:]]
        self.assertIsNone(code)
        self.assertGreaterEqual(sum(b < a for a, b in zip(times, times[1:])), 1)

    def test_rests_and_goes_on(self):
        told, code, _ = self.play("once", 14, start=500, orders=[(1.5, b"pause\n"), (3.5, b"play\n")])
        self.assertEqual((told[-1][1], code), ("end", 0))
        self.assertGreaterEqual(int(told[1][1].split()[1]), 400)
        self.assertGreater(max(b[0] - a[0] for a, b in zip(told, told[1:])), 1.2)

    def test_not_a_video(self):
        bad = os.path.join(FOLDER, "bad.mp4")
        with open(bad, "w") as f:
            f.write("no video")
        told, code, _ = self.play("once", 8, bad)
        self.assertEqual((told, code), ([], 1))


if __name__ == "__main__":
    unittest.main()
