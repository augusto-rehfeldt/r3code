import contextlib
import json
import msvcrt
import os
import sqlite3
import subprocess
import sys
import time
import traceback
from pathlib import Path

import psutil

stage = Path(os.environ["LOCALAPPDATA"]) / "R3NightlyStage"
sys.path.insert(0, str(stage))
import Launch as l

version = sys.argv[1]
l.order(version)
pid = int(sys.argv[2])
uri = (Path.home() / ".t3/userdata/statev2.sqlite").as_uri() + "?mode=ro"
logfile = stage / version / "install-once.log"


def log(msg):
    with logfile.open("a", encoding="utf8") as f:
        print(time.ctime(), os.getpid(), msg, file=f)


def active():
    with contextlib.closing(sqlite3.connect(uri, uri=True, timeout=2)) as c:
        return c.execute(
            "SELECT count(*) FROM orchestration_v2_projection_runs WHERE status='running'"
        ).fetchone()[0]


def check():
    job = json.loads(l.pending.read_text())
    if job[:2] != [l.installed(), version] or l.order(job[0]) >= l.order(version):
        raise ValueError("Stale update")
    review = Path("E:/wsl-build-logs") / ("review-" + version)
    name = f"R3-Code-{version}-x64.exe"
    if json.loads((review / "digests.json").read_text())[name] != job[2]:
        raise ValueError("Unexpected installer")
    if l.sha(stage / version / name) != job[2]:
        raise ValueError("Installer checksum mismatch")
    if job[3:] != [
        l.sha(review / "resources" / file) for file in ("app.asar", "server.asar")
    ]:
        raise ValueError("Unexpected app files")
    return job


def run():
    job = check()
    proc = psutil.Process(pid)
    if Path(proc.exe()) != l.binary:
        raise ValueError("Unexpected process")
    if sys.argv[3:] != ["--approved"]:
        import ctypes

        answer = ctypes.windll.user32.MessageBoxW(
            None,
            f"Install Nightly {version} and restart R3 once all active agents finish?\n\nSave your work first. This request expires after 24 hours.",
            "Restart to update R3 Code",
            0x124,
        )
        if answer != 6:
            return log("Canceled")
    log("Verified staged installer and expected files. Waiting for idle.")
    until = time.monotonic() + 86400
    quiet = 0
    last = None
    while time.monotonic() < until:
        if (
            not l.pending.exists()
            or json.loads(l.pending.read_text()) != job
            or l.installed() != job[0]
        ):
            return log("Update changed; stopped")
        try:
            n = active()
        except sqlite3.Error:
            n = -1
        state = (n, l.lock.exists(), psutil.virtual_memory().percent >= 59)
        if last != state:
            log(f"active runs, slot busy, memory busy: {state}")
            last = state
        quiet = quiet + 1 if not any(state) else 0
        time.sleep(2)
        if quiet < 3:
            continue
        with (stage / "launch.lock").open("a+b") as handle:
            handle.seek(0)
            try:
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError:
                continue
            with l.slot() as acquired:
                if (
                    not acquired
                    or psutil.virtual_memory().percent >= 59
                    or active() != 0
                ):
                    continue
                if check() != job or active() != 0:
                    continue
                if proc.is_running():
                    assert Path(proc.exe()) == l.binary
                    command = (
                        "$p=Get-Process -Id "
                        + str(pid)
                        + "; if ($p.MainWindowHandle -ne 0 -and $p.CloseMainWindow()){exit 0};exit 1"
                    )
                    log("Requesting normal window close")
                    if subprocess.run(
                        [
                            "powershell.exe",
                            "-NoProfile",
                            "-NonInteractive",
                            "-Command",
                            command,
                        ],
                        check=False,
                        creationflags=subprocess.CREATE_NO_WINDOW,
                    ).returncode:
                        return log("Could not request close. No processes killed.")
                    proc.wait(timeout=90)
                for _ in range(60):
                    if not l.busy():
                        break
                    time.sleep(0.5)
                if l.busy():
                    return log("R3 still running. No processes killed.")
                with l.progress_window(version) as window:
                    try:
                        for _ in range(90):
                            if l.busy() or window.poll() is not None:
                                return log("App reopened or progress closed; stopped")
                            if psutil.virtual_memory().percent < 60 and l.install(
                                job, window
                            ):
                                break
                            time.sleep(2)
                        else:
                            raise RuntimeError("No free installation slot")
                    finally:
                        l.repair_links()
                log("Installed and verified " + l.installed())
                if not l.busy():
                    l.open_app()
                for _ in range(60):
                    if l.busy():
                        return log("R3 reopened successfully")
                    time.sleep(1)
                return log("Could not verify relaunch")
    log("Idle deadline reached; staged update retained")


if __name__ == "__main__":
    if "--check" in sys.argv:
        print(check()[:2], active())
        sys.exit()
    with (stage / "restart.lock").open("a+b") as handle:
        handle.seek(0)
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            sys.exit(1)
        try:
            run()
        except Exception:  # noqa: BLE001 - report failures outside the desktop process
            log(traceback.format_exc())
            l.note("R3 update could not finish. See " + str(logfile))
            sys.exit(1)
