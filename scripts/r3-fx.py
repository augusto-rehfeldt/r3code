"""Windows bootstrap for Vercel fx over WSL. See docs/user/providers-fx.md."""

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import threading
from pathlib import Path, PureWindowsPath

# https://github.com/vercel-labs/fx/releases/tag/v0.0.21, fx-linux-x86_64.tar.gz
SHA256 = "60aed37d851e524c262187e4b7a3403ed6a85581f0dbf735a1f71b01467a22b1"
DEFAULT_MODEL = "zai/glm-5.4"
BASE = Path(__file__).resolve().parent


def install(home, distro, archive):
    with archive.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != SHA256:
            raise ValueError("Unexpected fx archive checksum")
        source.seek(0)
        folder = home / ".local/lib/r3-fx"
        launcher = home / ".local/bin/fx.cmd"
        if folder.exists() or launcher.exists():
            raise FileExistsError("Refusing to overwrite an existing fx installation")
        if not distro or distro.startswith("-"):
            raise ValueError("Specify a trusted WSL distribution")
        # Reuse the Pi roster without requiring a checkout or Node at launch.
        catalog = (BASE.parent / "packages/shared/src/vercelTokenPass.ts").as_uri()
        models = json.loads(
            subprocess.check_output(
                [
                    "node",
                    "--input-type=module",
                    "-e",
                    "const {tokenPassConfig} = await import(process.argv[1]); console.log(JSON.stringify(tokenPassConfig.models.map(m=>m.id)))",
                    catalog,
                ],
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
        )
        if DEFAULT_MODEL not in models:
            raise ValueError("Default model is not in the Token Pass roster")
        launcher.parent.mkdir(parents=True, exist_ok=True)
        folder.mkdir(parents=True)
        try:
            with tarfile.open(fileobj=source, mode="r:gz") as bundle:
                for name in ("fx", "LICENSE", "THIRD_PARTY_NOTICES.md"):
                    bundle.extract(name, folder, filter="data")
            shutil.copyfile(__file__, folder / "r3-fx.py")
            (folder / "config.json").write_text(
                json.dumps({"distro": distro, "models": models}), encoding="utf8"
            )
            with launcher.open("x", encoding="utf8") as output:
                output.write(
                    f'@echo off\n"{sys.executable}" -I -B "%~dp0..\\lib\\r3-fx\\r3-fx.py" %*\n'
                )
        except Exception:
            shutil.rmtree(folder)
            raise
        print("R3 fx command:", launcher)


def linux(path):
    path = PureWindowsPath(path)
    if not path.is_absolute() or len(path.drive) != 2:
        raise ValueError("fx needs a local drive path")
    return "/mnt/" + path.drive[0].lower() + path.as_posix()[2:]


def fx_env(home, profile, backend, args):
    env = {
        "HOME": profile,
        "FX_HOME": profile + "/profile",
        "FX_AUTO_UPGRADE": "0",
        "FX_PROVIDER": backend,
        "FX_MODEL": DEFAULT_MODEL,
        "FX_PROVIDER_ORDER": "token-pass",
        "FX_PROVIDER_STRICT": "1",
        "FX_ULTRAFAST": "0",
        "FX_SOUND": "off",
    }
    if backend == "gateway" and args in (["acp"], ["status", "--json"]):
        try:
            auth = json.loads(
                (home / ".pi/agent/auth.json").read_text(encoding="utf-8-sig")
            )["vercel-ai-gateway"]
            key = auth["key"].strip()
            if auth["type"] == "api_key" and key and not key.startswith(("!", "$")):
                env["AI_GATEWAY_API_KEY"] = key
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            pass
    return env


def filter_models(result, allowed):
    ids = [i for i in result["ids"] if i in allowed]
    models = [m for m in result["models"] if m["id"] in ids]
    return dict(
        result,
        ids=ids,
        models=models,
        count=len(ids),
        shown_count=len(ids),
        more_count=0,
    )


def run(args):
    if args not in (["--version"], ["acp"], ["models", "--json"], ["status", "--json"]):
        sys.exit("Use this launcher with the R3 fx provider.")
    config = json.loads((BASE / "config.json").read_text(encoding="utf8"))
    profile = Path.home() / ".local/share/r3-fx"
    profile.mkdir(parents=True, exist_ok=True)
    keep = {
        "SYSTEMROOT",
        "COMSPEC",
        "PATH",
        "PATHEXT",
        "TEMP",
        "TMP",
        "USERPROFILE",
        "LOCALAPPDATA",
        "APPDATA",
        "WINDIR",
        "SYSTEMDRIVE",
    }
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    backend = os.environ.get("FX_PROVIDER") or "gateway"
    extra = fx_env(Path.home(), linux(profile), backend, args)
    env.update(extra, WSLENV=":".join(extra))
    cmd = [
        str(Path(os.environ["SystemRoot"]) / "System32/wsl.exe"),
        "-d",
        config["distro"],
        "-u",
        "nobody",
        "--cd",
        str(Path.cwd()),
        "--exec",
        linux(BASE / "fx"),
        *args,
    ]
    if args != ["acp"]:
        probe = subprocess.run(
            cmd,
            env=env,
            stdout=subprocess.PIPE,
            check=False,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        if not probe.returncode and args[0] == "models" and backend == "gateway":
            print(json.dumps(filter_models(json.loads(probe.stdout), config["models"])))
        else:
            sys.stdout.buffer.write(probe.stdout)
        return probe.returncode
    return relay(cmd, env)


def relay(cmd, env):
    # R3 keeps stdin open awaiting a reply even if fx crashes. Wait on the child,
    # not the pipe, and give the daemon its own input buffer for interpreter shutdown.
    agent = subprocess.Popen(
        cmd,
        env=env,
        stdin=subprocess.PIPE,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )

    def forward():
        try:
            with open(os.dup(sys.stdin.fileno()), "rb") as source, agent.stdin as sink:
                for line in source:
                    message = json.loads(line)
                    params = message.get("params")
                    if isinstance(params, dict) and isinstance(params.get("cwd"), str):
                        params["cwd"] = linux(params["cwd"])
                    sink.write(
                        (json.dumps(message, separators=(",", ":")) + "\n").encode()
                    )
                    sink.flush()
        except (BrokenPipeError, ValueError):
            pass
        finally:
            try:
                agent.wait(timeout=4)
            except subprocess.TimeoutExpired:
                agent.terminate()

    threading.Thread(target=forward, daemon=True).start()
    return agent.wait()


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--install":
        install(Path.home(), sys.argv[2], Path(sys.argv[3]))
    else:
        sys.exit(run(sys.argv[1:]))
