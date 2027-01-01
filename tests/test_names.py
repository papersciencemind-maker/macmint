"""Two functions of one name in one class: the later one silently replaces the first. None may do that."""
import ast
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def sources():
    for folder in ("bin", "payload/lib", "payload/i18n", "framedeck"):
        for where, _dirs, names in os.walk(os.path.join(ROOT, folder)):
            for name in names:
                path = os.path.join(where, name)
                with open(path, "rb") as f:
                    head = f.readline()
                if name.endswith(".py") or (head.startswith(b"#!") and b"python" in head):
                    yield path


class Names(unittest.TestCase):
    def test_no_function_replaces_another(self):
        found, read = [], 0
        for path in sources():
            with open(path, encoding="utf-8") as f:
                tree = ast.parse(f.read())
            read += 1
            for block in [n for n in ast.walk(tree) if isinstance(n, (ast.ClassDef, ast.Module))]:
                seen = set()
                for n in block.body:
                    if isinstance(n, ast.FunctionDef):
                        if n.name in seen and not any(isinstance(d, ast.Attribute) for d in n.decorator_list):
                            found.append("%s:%d %s" % (os.path.relpath(path, ROOT), n.lineno, n.name))
                        seen.add(n.name)
        self.assertGreater(read, 20)
        self.assertEqual(found, [])


if __name__ == "__main__":
    unittest.main()
