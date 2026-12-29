"""Local scheduled merge -> isolated build -> verified ticket. Never publish or restart."""

import datetime
import msvcrt
import os
import re
import runpy
import subprocess
import sys
import time
import traceback
from pathlib import Path

stage = Path(os.environ["LOCALAPPDATA"]) / "R3NightlyStage"
base = Path("E:/wsl-build-logs")
work = base / "continuous"
repo = Path("E:/python/r3code")
python = Path("C:/Python314/python.exe")
guard = Path.home() / ".local/ramguard/ramguard.py"
upstream = "https://github.com/pingdotgg/t3code.git"
fork = "https://github.com/augusto-rehfeldt/r3code.git"
tracking = "refs/r3-sync/verified-nightly"
launcher = runpy.run_path(str(base / "local-nightly.py"))
order = launcher["order"]


def log(message):
    with (stage / "sync.log").open("a", encoding="utf8") as out:
        print(datetime.datetime.now().isoformat(timespec="seconds"), message, file=out)


def git(*args):
    return subprocess.check_output(
        ["C:/Program Files/Git/cmd/git.exe", *args],
        cwd=repo,
        env=dict(os.environ, GIT_TERMINAL_PROMPT="0"),
        stderr=subprocess.STDOUT,
        creationflags=subprocess.CREATE_NO_WINDOW,
        timeout=300,
        text=True,
        encoding="utf8",
    ).strip()


def latest(lines):
    tags = re.findall(
        r"refs/tags/v(\d+\.\d+\.\d+-nightly\.\d{8}\.\d+)$", lines, re.MULTILINE
    )
    return max(tags, key=lambda v: (order(v)[3:], order(v)[:3]))


def fetch(remote, ref, name):
    git(
        "fetch",
        "--no-tags",
        "--no-write-fetch-head",
        "--no-auto-maintenance",
        remote,
        "+" + ref + ":refs/r3-sync/" + name,
    )
    return git("rev-parse", "refs/r3-sync/" + name + "^{commit}")


def contains(head, other):
    return git("merge-base", head, other) == other


def merge(head, other, label):
    if contains(head, other):
        return head
    if contains(other, head):
        return other
    # A nonzero exit (including conflicts) stops before creating any integration ref.
    tree = git("merge-tree", "--write-tree", head, other).splitlines()[0]
    return git("commit-tree", tree, "-p", head, "-p", other, "-m", label)


def next_version(installed, tag, artifacts):
    today = int(datetime.date.today().strftime("%Y%m%d"))
    major, minor, patch = max(order(installed)[:3], order(tag)[:3])
    day = max(today, order(installed)[3], order(tag)[3])
    prefix = f"{major}.{minor}.{patch}-nightly.{day}."
    seq = max(
        [
            int(v[len(prefix) :])
            for v in [installed, *artifacts]
            if v.startswith(prefix) and v[len(prefix) :].isdigit()
        ],
        default=0,
    )
    return prefix + str(seq + 1)


def guarded(mode, v, *cmd):
    until = time.monotonic() + 10800
    with (work / (v + ".log")).open("ab") as out:
        while time.monotonic() < until:
            rc = subprocess.run(
                [python, "-B", guard, mode, *cmd],
                cwd=work,
                stdout=out,
                stderr=subprocess.STDOUT,
                creationflags=subprocess.CREATE_NO_WINDOW,
                check=False,
            ).returncode
            if rc == 0:
                return
            if rc != 75:
                raise RuntimeError(f"{v}: {mode} failed ({rc}); see {work}")
            time.sleep(30)
    raise TimeoutError("Resource wait expired; retry on next scheduled run")


def check(dry=False):
    tag = latest(git("ls-remote", "--tags", "--refs", upstream, "v*-nightly.*"))
    tip = fetch(upstream, "refs/tags/v" + tag, "candidate")
    branches = git("ls-remote", "--heads", fork, "integration/r3-20*")
    branch = max(
        re.findall(r"refs/heads/integration/r3-20\d{6}$", branches, re.MULTILINE)
    )
    source = fetch(fork, branch, "integration")
    previous = git("rev-parse", tracking)
    head = merge(previous, source, "Include " + branch)
    candidate = merge(head, tip, "Integrate T3 nightly v" + tag)
    log(f"{tag} {tip} + {branch} {source}: {candidate}")
    if candidate == previous:
        return log("Already integrated")
    if dry:
        return log("Clean merge (check only)")
    installed = launcher["installed"]()
    if launcher["ticket"]():
        return log("Waiting for pending update approval")
    artifacts = [p.name.removeprefix("out-") for p in base.glob("out-*")] + [
        p.stem for p in work.glob("*.tar")
    ]
    v = next_version(installed, tag, artifacts)
    ref = "refs/r3-sync/builds/" + v
    git("update-ref", ref, candidate, "0" * 40)
    log("Preparing " + v + " from " + candidate)
    git("archive", "--format=tar", "-o", str(work / (v + ".tar")), candidate)
    guarded(
        "heavy",
        v,
        "wsl.exe",
        "-d",
        "r3build",
        "--exec",
        "taskset",
        "-c",
        "0,1",
        "bash",
        "build.sh",
        v,
    )
    if (
        not (work / (v + ".steps.log"))
        .read_text(errors="replace")
        .rstrip()
        .endswith("BUILD_OK")
    ):
        raise RuntimeError("Missing build marker")
    guarded("worker", v, python, "-B", "verify.py", v)
    if (
        launcher["installed"]() != installed
        or launcher["ticket"]()
        or git("rev-parse", tracking) != previous
    ):
        return log("Installation changed; not replacing ticket")
    launcher["stage_build"](v)
    git("update-ref", tracking, candidate, previous)
    log("Verified and staged " + v + " from " + tag)
    (work / (v + ".tar")).unlink()


if __name__ == "__main__":
    with (stage / "sync.lock").open("a+b") as handle:
        handle.seek(0)
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            sys.exit(0)
        try:
            check("--check" in sys.argv)
        except Exception as e:
            log(traceback.format_exc() + " " + str(getattr(e, "output", ""))[:1500])
            raise
