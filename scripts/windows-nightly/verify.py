import base64
import gzip
import hashlib
import json
import mmap
import os
import re
import shutil
import struct
import subprocess as sp
import sys
import tempfile
from pathlib import Path

import yaml

if not __debug__:
    raise RuntimeError("Verification requires assertions")
v = sys.argv[1]
night = "nightly" in v

assert re.fullmatch(r"0\.1\.\d+-nightly\.\d{8}\.\d+", v)
ch = "nightly" if night else "latest"
base = Path("E:/wsl-build-logs")
out = base / f"out-{v}"
exe = out / f"R3-Code-{v}-x64.exe"
tar = out / f"t3-{v}-linux-x64.tar.gz"
win = out / f"t3-{v}-win32-x64.zip"


def digest(p, alg="sha256"):
    with p.open("rb") as f:
        return hashlib.file_digest(f, alg)


files = {p.name: digest(p).hexdigest() for p in out.iterdir()}
assert len(files) == 6
for p in (tar, win):
    assert (
        files[p.name] + "  " + p.name in (out / "SHA256SUMS").read_text().splitlines()
    )
y = yaml.safe_load((out / (ch + ".yml")).read_text())
assert (
    y["version"] == v
    and y["path"] == exe.name
    and y["sha512"] == base64.b64encode(digest(exe, "sha512").digest()).decode()
)
assert y["files"] == [
    {"url": exe.name, "sha512": y["sha512"], "size": exe.stat().st_size}
]
block = json.loads(gzip.decompress((out / (exe.name + ".blockmap")).read_bytes()))
assert sum(sum(i["sizes"]) for i in block["files"]) == exe.stat().st_size
print("Passed: checksums, manifest and block map", flush=True)
with tempfile.TemporaryDirectory(dir=base, prefix="verify-picker-") as tmp:
    dest = Path(tmp)

    def run(*args):
        sp.run(
            ["7z", "x", "-mmt=1", "-aoa", "-o" + str(dest), *args],
            check=True,
            stdout=sp.DEVNULL,
        )

    run(str(exe), r"$PLUGINSDIR\app-64.7z")
    run(
        str(dest / "$PLUGINSDIR" / "app-64.7z"),
        r"resources\app.asar",
        r"resources\server.asar",
        r"resources\app-update.yml",
        r"resources\wsl-runtime.tar.gz",
        r"resources\wsl-runtime.tar.gz.sha256",
    )
    r = dest / "resources"
    cfg = yaml.safe_load((r / "app-update.yml").read_text())
    assert (
        cfg["owner"] == "augusto-rehfeldt"
        and cfg["repo"] == "r3code"
        and cfg.get("channel", "latest") == ch
    ), cfg
    assert (
        digest(r / "wsl-runtime.tar.gz").hexdigest()
        == (r / "wsl-runtime.tar.gz.sha256").read_text().split()[0]
        == files[tar.name]
    )
    for a in ["app", "server"]:
        with (r / (a + ".asar")).open("rb") as f:
            n = struct.unpack("<IIII", f.read(16))
            d = json.loads(f.read(n[-1]))["files"]
            entry = d["package.json"]
            f.seek(8 + n[1] + int(entry["offset"]))
            assert json.loads(f.read(entry["size"]))["version"] == v
            with mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
                assert data.find(b"launchUpdateVersion") >= 0
                if a == "app":
                    assert data.find(b"Restart.py") >= 0
            if a == "server":
                with mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as b:
                    for m in [
                        b"#54d6ac",
                        b"#ff758f",
                        b"Claude Max",
                        b"data-composer-effort-word",
                        b"openai-codex",
                        b"commandCode",
                        b"delegationMode",
                    ]:
                        assert b.find(m) >= 0, m
    print(
        "Passed: packaged client, provider captions, five-dot renderer, updater and WSL archive",
        flush=True,
    )
    run(str(win))
    cli = dest / f"t3-{v}-win32-x64/t3.exe"
    res = sp.run(
        [str(cli), "--version"],
        check=True,
        env={**os.environ, "T3CODE_HOME": str(dest / "cli-home")},
        capture_output=True,
        timeout=60,
    )
    print(res.returncode, res.stdout[:160], res.stderr[:220])
    assert res.returncode == 0 and v.encode() in res.stdout + res.stderr
    print("Passed: Windows CLI")
    if night:
        filesdir = base / f"review-{v}" / "resources"
        filesdir.mkdir(parents=True, exist_ok=True)
        for name in ["app.asar", "server.asar"]:
            if not (filesdir / name).exists():
                shutil.copy2(r / name, filesdir / name)
            assert digest(filesdir / name).hexdigest() == digest(r / name).hexdigest()
review = base / f"review-{v}"
review.mkdir(exist_ok=True)
(review / "digests.json").write_text(json.dumps(files, indent=2))
print("VERIFIED", v)
