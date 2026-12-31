"""Offline checks for the Windows fx bridge. Run with python -B scripts/test_r3_fx.py."""

import json
import runpy
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory


class FxBridgeTest(unittest.TestCase):
    def setUp(self):
        launcher = Path(__file__).with_name("r3-fx.py")
        self.assertTrue(launcher.is_file(), "Windows fx bridge is missing")
        self.fx = runpy.run_path(str(launcher))

    def test_only_pass_models_and_matching_metadata(self):
        result = self.fx["filter_models"](
            {
                "ids": ["other", "zai/glm-5.4"],
                "models": [{"id": "other"}, {"id": "zai/glm-5.4", "efforts": ["low"]}],
                "count": 2,
                "shown_count": 2,
                "more_count": 3,
            },
            {"zai/glm-5.4"},
        )
        self.assertEqual(result["ids"], ["zai/glm-5.4"])
        self.assertEqual(result["models"], [{"id": "zai/glm-5.4", "efforts": ["low"]}])
        self.assertEqual(
            [result[k] for k in ["count", "shown_count", "more_count"]], [1, 1, 0]
        )

    def test_local_drive_only(self):
        self.assertEqual(
            self.fx["linux"](r"D:\My Project\src"), "/mnt/d/My Project/src"
        )
        for path in (r"\\share\root", "relative", "C:relative"):
            with self.assertRaises(ValueError):
                self.fx["linux"](path)

    def test_key_is_scoped_to_gateway_and_never_interpreted(self):
        with TemporaryDirectory() as root:
            auth = Path(root) / ".pi/agent/auth.json"
            auth.parent.mkdir(parents=True)
            env = self.fx["fx_env"]
            for key in ("!cmd", "$KEY", "", "fixture-key"):
                auth.write_text(
                    json.dumps({"vercel-ai-gateway": {"type": "api_key", "key": key}})
                )
                opts = env(Path(root), "/tmp/profile", "gateway", ["acp"])
                self.assertEqual(
                    opts.get("AI_GATEWAY_API_KEY"),
                    key if key == "fixture-key" else None,
                )
                self.assertEqual(opts["FX_PROVIDER_ORDER"], "token-pass")
                self.assertEqual(opts["FX_PROVIDER_STRICT"], "1")
                self.assertNotIn(
                    "AI_GATEWAY_API_KEY",
                    env(Path(root), "/tmp/profile", "codex", ["acp"]),
                )
                self.assertNotIn(
                    "AI_GATEWAY_API_KEY",
                    env(Path(root), "/tmp/profile", "gateway", ["models", "--json"]),
                )

    def test_agent_exit_while_server_input_stays_open(self):
        launcher = Path(__file__).with_name("r3-fx.py")
        # Hold the bridge stdin pipe open as R3 does while waiting for a reply.
        code = """
import os, runpy, sys
fx = runpy.run_path(sys.argv[1])
sys.exit(fx['relay']([sys.executable, '-c', 'raise SystemExit(17)'], os.environ))
"""
        with subprocess.Popen(
            [sys.executable, "-I", "-B", "-c", code, str(launcher)],
            stdin=subprocess.PIPE,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        ) as proc:
            try:
                self.assertEqual(proc.wait(timeout=4), 17)
            except subprocess.TimeoutExpired:
                proc.kill()
                self.fail("bridge blocked on stdin after fx exited")

    def test_unverified_binary_never_installed(self):
        with TemporaryDirectory() as root:
            archive = Path(root) / "fx.tar.gz"
            archive.write_bytes(b"wrong archive")
            with self.assertRaisesRegex(ValueError, "checksum"):
                self.fx["install"](Path(root), "Ubuntu", archive)
            self.assertFalse((Path(root) / ".local").exists())


if __name__ == "__main__":
    unittest.main()
