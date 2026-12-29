import importlib.machinery, importlib.util, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ["XDG_CACHE_HOME"] = tempfile.mkdtemp()
loader = importlib.machinery.SourceFileLoader("album", os.path.join(HERE, "..", "bin", "macmint-album"))
album = importlib.util.module_from_spec(importlib.util.spec_from_loader("album", loader))
loader.exec_module(album)

LINK = "https://photos.app.goo.gl/AbC123"
A, B = ("https://lh3.googleusercontent.com/pw/" + c * 60 for c in "ab")


def page(*urls):
    return "".join('x,["%s",4000,3000,null],"%s"' % (u, u) for u in urls) + '["https://evil.example/pw/' + "c" * 60 + '",1,1'


class Album(unittest.TestCase):
    def serve(self, urls):
        album.fetch = lambda url, most: page(*urls).encode() if url == LINK else b"\xff\xd8 picture"

    def names(self):
        return sorted(n for n in os.listdir(album.folder(LINK)) if n.endswith(".jpg"))

    def test_fetches_follows_and_keeps(self):
        self.assertEqual(album.photos(page(A, B, A)), [A, B])
        self.serve([A, B])
        self.assertEqual(album.sync(LINK, True), 0)
        self.assertEqual(len(self.names()), 2)
        self.serve([B])                             # one taken out of the album
        self.assertEqual(album.sync(LINK, True), 0)
        self.assertEqual(len(self.names()), 1)
        self.serve([])                              # a page that names nothing: what is here stays
        self.assertEqual(album.sync(LINK, True), 1)
        self.assertEqual(len(self.names()), 1)

    def test_holds_only_a_few(self):
        many = ["https://lh3.googleusercontent.com/pw/" + "p%02d" % i + "x" * 50 for i in range(50)]
        self.serve(many)
        self.assertEqual(album.sync(LINK, True), 0)
        self.assertEqual(len(self.names()), album.HELD)
        self.assertEqual(album.status(LINK)["of"], 50)

    def test_only_share_links(self):
        for bad in ("https://example.com/x", "http://photos.app.goo.gl/a", "file:///etc/passwd",
                    "https://photos.app.goo.gl/a b", "https://photos.google.com.evil.example/share/a"):
            self.assertEqual(album.sync(bad), 2, bad)


if __name__ == "__main__":
    unittest.main()
