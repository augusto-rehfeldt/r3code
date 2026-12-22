// oxlint-disable effecttsgo/node-builtin-import -- Runs during app exit/restart when the Effect runtime is shutting down.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

export const LOCAL_UPDATE_PENDING_DIR = ".local-update-pending";
export const LOCAL_UPDATE_META_FILE = "local-update.json";

export interface StagedLocalUpdate {
  readonly dir: string;
  readonly version: string;
  readonly hasAppAsar: boolean;
  readonly hasServerAsar: boolean;
}

export function readStagedLocalUpdate(resourcesPath: string): StagedLocalUpdate | null {
  try {
    const dir = NodePath.join(resourcesPath, LOCAL_UPDATE_PENDING_DIR);
    if (!NodeFS.existsSync(dir)) return null;
    const hasAppAsar = NodeFS.existsSync(NodePath.join(dir, "app.asar"));
    const hasServerAsar = NodeFS.existsSync(NodePath.join(dir, "server.asar"));
    if (!hasAppAsar && !hasServerAsar) return null;
    let version = "local";
    const metaPath = NodePath.join(dir, LOCAL_UPDATE_META_FILE);
    if (NodeFS.existsSync(metaPath)) {
      try {
        const parsed = JSON.parse(NodeFS.readFileSync(metaPath, "utf8")) as { version?: unknown };
        if (typeof parsed.version === "string" && parsed.version.trim().length > 0) {
          version = parsed.version.trim();
        }
      } catch {
        // Ignore malformed metadata and fall back to "local".
      }
    }
    return { dir, version, hasAppAsar, hasServerAsar };
  } catch {
    return null;
  }
}

function psQuote(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * Spawns a hidden detached helper that waits for `pid` to exit, swaps staged `.asar` files
 * into `resourcesPath`, removes `.local-update-pending`, and optionally relaunches `relaunchExe`.
 */
export function spawnApplyLocalUpdate(options: {
  readonly resourcesPath: string;
  readonly platform: NodeJS.Platform;
  readonly pid: number;
  readonly relaunchExe?: string | undefined;
}): boolean {
  const staged = readStagedLocalUpdate(options.resourcesPath);
  if (!staged) return false;

  if (options.platform === "win32") {
    const lines = [
      `$ErrorActionPreference = 'SilentlyContinue'`,
      `$deadline = (Get-Date).AddSeconds(30)`,
      `while ((Get-Process -Id ${options.pid} -ErrorAction SilentlyContinue) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 150 }`,
      `Start-Sleep -Milliseconds 250`,
      `$pending = ${psQuote(staged.dir)}`,
      `$res = ${psQuote(options.resourcesPath)}`,
      `foreach ($name in @('app.asar', 'server.asar')) {`,
      `  $src = Join-Path $pending $name`,
      `  $dst = Join-Path $res $name`,
      `  if (Test-Path $src) {`,
      `    for ($i = 0; $i -lt 20; $i++) {`,
      `      try { Move-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop; break } catch { Start-Sleep -Milliseconds 250 }`,
      `    }`,
      `  }`,
      `}`,
      // A file that stayed locked keeps its staged copy, so the next install finishes the swap.
      `if (-not (Get-ChildItem -LiteralPath $pending -Filter '*.asar')) { Remove-Item -LiteralPath $pending -Recurse -Force }`,
      ...(options.relaunchExe ? [`Start-Process -FilePath ${psQuote(options.relaunchExe)}`] : []),
    ];
    const encoded = Buffer.from(lines.join("\n"), "utf16le").toString("base64");
    const workerCmd = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${encoded}`;
    // Spawn via WMI Win32_Process.Create so the swapper lives outside Electron's Windows Job Object.
    const launchScript = `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${psQuote(workerCmd)} } | Out-Null`;
    const launchEncoded = Buffer.from(launchScript, "utf16le").toString("base64");
    const launcher = NodeChildProcess.spawnSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", launchEncoded],
      {
        stdio: "ignore",
        windowsHide: true,
        timeout: 5000,
      },
    );
    if (launcher.status === 0) return true;
    const child = NodeChildProcess.spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded],
      {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      },
    );
    child.unref();
    return true;
  }

  for (const name of ["app.asar", "server.asar"] as const) {
    const src = NodePath.join(staged.dir, name);
    const dst = NodePath.join(options.resourcesPath, name);
    if (NodeFS.existsSync(src)) {
      NodeFS.renameSync(src, dst);
    }
  }
  NodeFS.rmSync(staged.dir, { recursive: true, force: true });
  return true;
}
