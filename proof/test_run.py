"""Check that a corpus cannot pass on counts alone."""
import unittest
from run import compare, expected


class ComparisonTest(unittest.TestCase):
    def setUp(self):
        self.gold = ("\n".join(expected()) + "\n").encode()

    def test_domain(self):
        rows = [s for s in expected() if s.startswith("D ")]
        self.assertEqual([int(s.split()[1]) for s in rows], list(range(10000)))
        self.assertEqual(rows[100], "D 100 1 0")
        self.assertEqual(rows[-1], "D 9999 99 99")
        self.assertEqual(compare(self.gold, self.gold)["rows"], 15380)

    def test_bad_outputs(self):
        for bad in (self.gold[:-1], self.gold + b"extra\n", self.gold[10:],
                    self.gold.replace(b"D 100 1 0", b"D 100 0 100"),
                    self.gold.replace(b"D 100 1 0", b"D 101 1 1")):
            with self.assertRaises(RuntimeError):
                compare(self.gold, bad)
            with self.assertRaises(RuntimeError):
                compare(bad, bad)


if __name__ == "__main__":
    unittest.main()
