"""Interactive launcher only: no exit watcher, logon task, or automatic installation."""
from pathlib import Path
import contextlib, ctypes, hashlib, json, msvcrt, os, psutil, re, subprocess, time, traceback, winreg

stage=Path(__file__).resolve().parent
app=stage.parent/'Programs/r3code'
binary=app/'R3 Code (Nightly).exe'
pending=stage/'pending.json'
key=r'Software\Microsoft\Windows\CurrentVersion\Uninstall\c6c13a63-0d7f-526b-88a4-5646e01f33f2'
ps=stage.parent/'Microsoft/WindowsApps/Microsoft.PowerShell_8wekyb3d8bbwe/pwsh.exe'
state=stage/f'launch-{os.getpid()}.txt'
ready=state.with_suffix('.txt.ready')

def log(msg):
    with (stage/'launch.log').open('a',encoding='utf8') as f:print(time.strftime('%Y-%m-%d %H:%M:%S'),msg,file=f)

def installed():
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER,key) as k:return winreg.QueryValueEx(k,'DisplayVersion')[0]

def order(v):
    m=re.fullmatch(r'(\d+)\.(\d+)\.(\d+)-nightly\.(\d{8})\.(\d+)',v)
    if not m:raise ValueError('Invalid Nightly version')
    return tuple(map(int,m.groups()))

def sha(file):
    with file.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def busy():
    return any((p.info['exe'] or '').lower().startswith(str(app).lower()+os.sep) for p in psutil.process_iter(['name','exe']))

def open_app(*, update_failed=False):
    env={k:v for k,v in os.environ.items() if not k.startswith(('ELECTRON_RUN_AS_NODE','T3CODE_DESKTOP_CLI_LAUNCHER'))}
    env['T3CODE_DISABLE_AUTO_UPDATE']='true'
    if update_failed:env["R3_LAUNCH_FAILED"]="true"
    else:env.pop("R3_LAUNCH_FAILED", None)
    subprocess.Popen([binary],cwd=app,env=env,close_fds=True)

def dialog(v,progress=False):
    return subprocess.Popen([ps,'-NoProfile','-STA','-NonInteractive','-File',stage/'BeforeLaunch.ps1','-Version',v.split('nightly.')[-1],'-State',state,'-Launcher',str(os.getpid()),*(['-Progress'] if progress else [])],creationflags=subprocess.CREATE_NO_WINDOW)

def note(msg):
    ctypes.windll.user32.MessageBoxW(None,msg,'R3 Code Nightly',0x40)

def status(text):
    if ready.exists():
        state.write_text(text,encoding="utf8")
    log(text)

@contextlib.contextmanager
def progress_window(v):
    ready.unlink(missing_ok=True);state.write_text('Checking the installer…',encoding='utf8');window=dialog(v,True)
    try:
        for _ in range(200):
            if window.poll() is not None:break
            if ready.exists():
                yield window
                return
            time.sleep(.05)
        raise RuntimeError('Progress window could not open; no update started')
    finally:
        state.unlink(missing_ok=True);ready.unlink(missing_ok=True)
        try:window.wait(timeout=3)
        except subprocess.TimeoutExpired:pass

@contextlib.contextmanager
def slot(*, immediate=False):
    # This only installs a verified local package. Builds still reserve the shared heavy slot.
    if not immediate and psutil.virtual_memory().percent > 60:
        yield False
        return
    with (stage / 'install.lock').open('a+b') as handle:
        handle.seek(0)
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            yield False
            return
        yield True

def install(job,window):
    old,v,digest,desktop,server=job
    exe=stage/v/f'R3-Code-{v}-x64.exe'
    if sha(exe)!=digest:raise ValueError('Installer checksum mismatch')
    if (busy() or installed()!=old or not binary.is_file() or json.loads(pending.read_text())!=job
        or (window is not None and window.poll() is not None)):return False
    status('Installing the update. R3 will open when it’s ready.')
    with (stage/v/'installer-output.log').open('ab') as output:
        subprocess.run([exe,'/S','/currentuser'],stdout=output,stderr=subprocess.STDOUT,check=True,creationflags=subprocess.CREATE_NO_WINDOW)
    status('Verifying application files…')
    for _ in range(30):
        try:
            if installed()==v and binary.is_file():break
        except OSError:pass
        time.sleep(1)
    else:raise RuntimeError('The installation was not registered')
    if sha(app/'resources/app.asar')!=desktop or sha(app/'resources/server.asar')!=server:
        raise RuntimeError('Installed files failed verification')
    if json.loads(pending.read_text())==job:pending.unlink()
    log('Verified installation '+v)
    return True

def repair_links():
    subprocess.run([ps,'-NoProfile','-NonInteractive','-File',stage/'RepairLinks.ps1'],check=True,creationflags=subprocess.CREATE_NO_WINDOW)

def launch():
    # Electron's single-instance lock focuses the existing window. The app owns approval.
    open_app()


if __name__ == "__main__":
    with (stage / "launch.lock").open("a+b") as handle:
        handle.seek(0)
        try:
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise SystemExit(0)
        launch()
