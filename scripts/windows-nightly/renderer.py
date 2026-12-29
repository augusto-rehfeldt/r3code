"""Publish only the verified renderer, never executable desktop or backend files."""

import hashlib
import json
import os
import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path("E:/wsl-build-logs")
LOCAL = Path(os.environ["LOCALAPPDATA"])
CLIENT = "apps/server/dist/client"


def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def extract(archive, expected, output):
    if digest(archive) != expected:
        raise ValueError("Unexpected server archive")
    with archive.open("rb") as f:
        _, offset, _, length = struct.unpack("<IIII", f.read(16))
        if length > 32 * 1024 * 1024:
            raise ValueError("Invalid ASAR header")
        item = json.loads(f.read(length))
        for key in CLIENT.split("/"):
            item = item["files"][key]

        def visit(tree, path):
            for name, entry in tree["files"].items():
                if (
                    not name
                    or name in (".", "..")
                    or any(c in name for c in "/\\:")
                    or "link" in entry
                ):
                    raise ValueError("Unsafe entry")
                dest = path / name
                if "files" in entry:
                    dest.mkdir()
                    visit(entry, dest)
                    continue
                if entry.get("unpacked"):
                    source = (
                        LOCAL
                        / "Programs/r3code/resources/server.asar.unpacked"
                        / CLIENT
                        / dest.relative_to(output)
                    )
                    data = source.read_bytes()
                else:
                    f.seek(8 + offset + int(entry["offset"]))
                    data = f.read(entry["size"])
                integrity = entry["integrity"]
                if (
                    len(data) != entry["size"]
                    or integrity["algorithm"] != "SHA256"
                    or hashlib.sha256(data).hexdigest() != integrity["hash"]
                ):
                    raise ValueError("Invalid asset: " + name)
                dest.write_bytes(data)

        visit(item, output)


def publish():
    ticket = LOCAL / "R3NightlyStage/pending.json"
    original = ticket.read_bytes()
    current, v, _, _, expected = json.loads(original)
    if not re.fullmatch(r"\d+\.\d+\.\d+-nightly\.\d{8}\.\d+", v):
        raise ValueError("Invalid version")
    # This pair has been reviewed for compatibility. Never auto-load an arbitrary newer protocol.
    if (current, v) != ("0.1.19-nightly.20261229.74", "0.1.19-nightly.20261229.76"):
        raise ValueError("No compatibility review for this version pair")
    if (
        digest(LOCAL / "Programs/r3code/resources/server.asar")
        != "53b3f2b086ab1ca250f5e59d3a467b216c0ab5f764a302007f20a3e8ddbc6a0e"
    ):
        raise ValueError("Installed server changed")
    with tempfile.TemporaryDirectory(dir=ROOT, prefix="renderer-") as tmp:
        output = Path(tmp)
        extract(ROOT / ("review-" + v) / "resources/server.asar", expected, output)
        print(
            "Verified",
            sum(p.is_file() for p in output.rglob("*")),
            "assets for",
            v,
            flush=True,
        )
        if original != ticket.read_bytes():
            raise ValueError("Staging changed")
        if "--check" not in sys.argv:
            subprocess.run(
                ["node", Path.home() / ".t3/bin/r3-live.mjs", "frontend", output],
                check=True,
            )


if __name__ == "__main__":
    publish()
