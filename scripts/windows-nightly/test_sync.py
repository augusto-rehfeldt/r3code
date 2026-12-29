import unittest
from unittest.mock import patch

import sync


class NightlyTest(unittest.TestCase):
    def test_numeric_tag_order(self):
        tags = "\n".join(
            "abc\trefs/tags/v0.1.19-nightly." + t
            for t in ("20261229.9", "20261228.999", "20261229.10", "20261229.12-rc")
        )
        self.assertEqual(sync.latest(tags), "0.1.19-nightly.20261229.10")

    def test_never_reuse_existing_build(self):
        prefix = "0.1.19-nightly.20991231."
        self.assertEqual(
            sync.next_version(prefix + "74", prefix + "6992", [prefix + "76"]),
            prefix + "77",
        )

    def test_conflicts_do_not_create_commit(self):
        with (
            patch.object(sync, "contains", return_value=False),
            patch.object(sync, "git", side_effect=RuntimeError("conflict")) as git,
        ):
            with self.assertRaises(RuntimeError):
                sync.merge("a", "b", "subject")
            git.assert_called_once_with("merge-tree", "--write-tree", "a", "b")

    def test_no_duplicate_merge(self):
        with (
            patch.object(sync, "contains", return_value=True),
            patch.object(sync, "git") as git,
        ):
            self.assertEqual(sync.merge("a", "b", "subject"), "a")
            git.assert_not_called()


if __name__ == "__main__":
    unittest.main()
