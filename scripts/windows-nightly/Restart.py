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


def desktop_handoff(proc, job, *, immediate=False, approved_window=None):
    # Only the app can initiate shutdown. EOF (including an app crash) is not consent.
    if not immediate and active() != 0:
        return False
    files = (l.binary, l.app / "resources/app.asar", l.app / "resources/server.asar")
    before = tuple(map(l.sha, files))
    if approved_window is not None:
        request_window_close(proc, approved_window)
    else:
        print("ready", flush=True)
        if sys.stdin.readline() != "quit\n":
            return False
    installed = False
    try:
        try:
            proc.wait(timeout=90)
        except psutil.TimeoutExpired:
            log("Shutdown timed out. Not installing or terminating any process.")
            return False
        for _ in range(60):
            if not l.busy():
                break
            time.sleep(0.5)
        if l.busy() or check() != job or (not immediate and active() != 0):
            return False
        try:
            installed = l.install(job, None)
        finally:
            l.repair_links()
        return installed
    finally:
        if not installed:
            log("Update interrupted after shutdown. Retaining the staged ticket.")
        if not l.busy():
            try:
                safe = installed or (
                    l.installed() == job[0] and tuple(map(l.sha, files)) == before
                )
                if safe:
                    l.open_app(update_failed=not installed)
            except OSError:
                safe = False
                log(traceback.format_exc())
            if not safe and approved_window is None:
                l.note(
                    "R3 could not safely reopen after the update. See " + str(logfile)
                )


def desktop_window(proc):
    # Older shells have no quit IPC. Ask the originating Electron window to close;
    # never terminate a process, or act on another window with the same title.
    import ctypes
    from ctypes import wintypes

    user = ctypes.WinDLL("user32", use_last_error=True)
    callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user.GetWindowThreadProcessId.argtypes = [
        wintypes.HWND,
        ctypes.POINTER(wintypes.DWORD),
    ]
    user.IsWindowVisible.argtypes = [wintypes.HWND]
    user.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    windows = []

    @callback
    def collect(hwnd, _):
        owner = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == proc.pid and user.IsWindowVisible(hwnd):
            name = ctypes.create_unicode_buffer(128)
            user.GetClassNameW(hwnd, name, len(name))
            if name.value == "Chrome_WidgetWin_1":
                windows.append(hwnd)
        return True

    user.EnumWindows(collect, 0)
    if len(windows) != 1 or not proc.is_running() or Path(proc.exe()) != l.binary:
        return None
    return windows[0]


def confirmed_window(proc):
    import ctypes
    from ctypes import wintypes

    hwnd = desktop_window(proc)
    if not hwnd:
        return None
    user = ctypes.WinDLL("user32", use_last_error=True)
    user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    title = ctypes.create_unicode_buffer(256)
    user.GetWindowTextW(hwnd, title, len(title))
    return hwnd if title.value == f"R3 Code · Restart Nightly {version}" else None


def legacy_settings():
    path = Path.home() / ".t3/userdata/client-settings.json"
    return json.loads(path.read_text(encoding="utf8")) if path.exists() else {}


def quit_shortcut(proc, hwnd, mode):
    # Older shells have no quit IPC. Their Ctrl+Q handler, unlike WM_CLOSE,
    # exits the tray host. Never focus another window or type through a focus change.
    import win32api
    import win32gui
    import win32process

    def check_focus():
        if (win32gui.GetForegroundWindow() != hwnd or
                win32process.GetWindowThreadProcessId(hwnd)[1] != proc.pid or
                not proc.is_running()):
            raise RuntimeError("The approved R3 window lost focus")

    check_focus()
    if any(win32api.GetAsyncKeyState(key) & 0x8000 for key in (16, 17, 18, 81, 91, 92)):
        raise RuntimeError("Release keyboard modifiers before restarting R3")
    ctrl, q, up = 17, 81, 2
    try:
        win32api.keybd_event(ctrl, 29, 0, 0)
        check_focus()
        win32api.keybd_event(q, 16, 0, 0)
        if mode == "double-click":
            win32api.keybd_event(q, 16, up, 0)
            time.sleep(0.12)
            check_focus()
            win32api.keybd_event(q, 16, 0, 0)
        elif mode == "hold" or mode is True:
            # QuitHold.ts requires a repeat after its 1200 ms threshold.
            time.sleep(1.35)
            check_focus()
            win32api.keybd_event(q, 16, 0, 0)
    finally:
        win32api.keybd_event(q, 16, up, 0)
        win32api.keybd_event(ctrl, 29, up, 0)


def request_window_close(proc, hwnd):
    import ctypes
    from ctypes import wintypes

    # Thread activity can restore the normal title while the installer is hashed.
    # Revalidate the same window and process, not the transient confirmation title.
    if not hwnd or desktop_window(proc) != hwnd:
        raise RuntimeError("The approved desktop window changed during verification")
    settings = legacy_settings()
    if settings.get("keepRunningInTray"):
        return quit_shortcut(proc, hwnd, settings.get("confirmQuit", "hold"))
    post = ctypes.WinDLL("user32", use_last_error=True).PostMessageW
    post.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    if not post(hwnd, 0x0010, 0, 0):
        raise ctypes.WinError(ctypes.get_last_error())


def run():
    args = sys.argv[3:]
    legacy = not args
    if not legacy and args not in (
        ["--approved", "--desktop"],
        ["--approved", "--desktop", "--now"],
    ):
        raise ValueError("Unexpected restart request")
    proc = psutil.Process(pid)
    if Path(proc.exe()) != l.binary:
        raise ValueError("Unexpected process")
    # The old shell passes no confirmation bit. Reject direct launches and
    # old renderers that have not shown the embedded confirmation.
    approved_window = confirmed_window(proc) if legacy and os.getppid() == pid else None
    if legacy and not approved_window:
        raise ValueError("Missing in-app confirmation")
    immediate = legacy or "--now" in args
    with (stage / "launch.lock").open("a+b") as handle:
        handle.seek(0)
        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        with l.slot(immediate=immediate) as acquired:
            if not acquired:
                raise RuntimeError("Installation slot unavailable")
            job = check()
            if not desktop_handoff(
                proc, job, immediate=immediate, approved_window=approved_window
            ):
                raise RuntimeError(
                    "Restart not completed; close extra R3 windows and retry"
                )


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
        except Exception as error:  # noqa: BLE001 - report failures outside the desktop process
            log(traceback.format_exc())
            sys.exit(1)
