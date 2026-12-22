#!/usr/bin/env node
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import * as NodeModule from "node:module";

const __dirname = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
const repoRoot = NodePath.resolve(__dirname, "..");
const requireFromScripts = NodeModule.createRequire(NodePath.join(__dirname, "package.json"));
const asar = requireFromScripts("@electron/asar");

const applyOnExit = process.argv.includes("--apply-on-exit");
const installDir =
  process.env.R3CODE_INSTALL_DIR ??
  NodePath.join(process.env.LOCALAPPDATA ?? "", "Programs", "r3code");
const resourcesDir = NodePath.join(installDir, "resources");
const pendingDir = NodePath.join(resourcesDir, ".local-update-pending");

const desktopDist = NodePath.join(repoRoot, "apps", "desktop", "dist-electron");
const serverDist = NodePath.join(repoRoot, "apps", "server", "dist");

for (const required of [
  NodePath.join(resourcesDir, "app.asar"),
  NodePath.join(resourcesDir, "server.asar"),
  NodePath.join(desktopDist, "main.cjs"),
  NodePath.join(serverDist, "client", "index.html"),
]) {
  if (!NodeFS.existsSync(required)) {
    console.error(`Missing required path: ${required}`);
    process.exit(1);
  }
}

// A build whose newest migration is older than the database's cannot start (IncompatibleDatabaseError).
// Refuse to stage one: rebase the worktree onto the upstream base of the installed build first.
const stateDb = NodePath.join(
  process.env.T3CODE_HOME ?? NodePath.join(NodeOS.homedir(), ".t3"),
  "userdata",
  "statev2.sqlite",
);
if (NodeFS.existsSync(stateDb)) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(stateDb, { readOnly: true });
  const dbHead =
    db.prepare("select max(migration_id) as id from effect_sql_migrations").get().id ?? 0;
  db.close();
  const sourceHead = Math.max(
    0,
    ...NodeFS.readdirSync(
      NodePath.join(repoRoot, "apps", "server", "src", "persistence", "Migrations"),
    ).map((name) => Number(/^(\d+)_/.exec(name)?.[1] ?? 0)),
  );
  if (sourceHead < dbHead) {
    console.error(
      `Refusing to stage: this worktree's newest migration is ${sourceHead}, the database is at ${dbHead}. Rebase onto the installed build's upstream base.`,
    );
    process.exit(1);
  }
}

const tempRoot = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "r3code-local-stage-"));
try {
  const appStage = NodePath.join(tempRoot, "app");
  const serverStage = NodePath.join(tempRoot, "server");

  const skipMaps = (src) => !src.endsWith(".map");

  console.log("Extracting installed app.asar...");
  asar.extractAll(NodePath.join(resourcesDir, "app.asar"), appStage);
  const stagedDesktopDist = NodePath.join(appStage, "apps", "desktop", "dist-electron");
  NodeFS.rmSync(stagedDesktopDist, { recursive: true, force: true });
  NodeFS.cpSync(desktopDist, stagedDesktopDist, { recursive: true, filter: skipMaps });

  const maxMigration = (dir) => {
    let max = 0;
    for (const entry of NodeFS.readdirSync(dir)) {
      const match = /^(\d+)_/.exec(entry);
      if (match) max = Math.max(max, Number(match[1]));
    }
    return max;
  };

  console.log("Extracting installed server.asar...");
  asar.extractAll(NodePath.join(resourcesDir, "server.asar"), serverStage);
  const stagedServerDist = NodePath.join(serverStage, "apps", "server", "dist");
  const installedMax = maxMigration(stagedServerDist);
  const localMax = maxMigration(serverDist);
  if (localMax < installedMax) {
    throw new Error(
      `Refusing to stage older server build (local max migration ${localMax} < installed ${installedMax}). Build from a newer upstream base.`,
    );
  }
  NodeFS.rmSync(stagedServerDist, { recursive: true, force: true });
  NodeFS.cpSync(serverDist, stagedServerDist, { recursive: true, filter: skipMaps });

  NodeFS.rmSync(pendingDir, { recursive: true, force: true });
  NodeFS.mkdirSync(pendingDir, { recursive: true });

  console.log("Packing staged app.asar...");
  await asar.createPackage(appStage, NodePath.join(pendingDir, "app.asar"));

  console.log("Packing staged server.asar...");
  await asar.createPackage(serverStage, NodePath.join(pendingDir, "server.asar"));

  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const version = `local-${stamp}`;
  NodeFS.writeFileSync(
    NodePath.join(pendingDir, "local-update.json"),
    JSON.stringify({ version, stagedAt: now.toISOString() }, null, 2) + "\n",
    "utf8",
  );
  console.log(`Staged local update ${version} in ${pendingDir}`);

  // oxlint-disable-next-line t3code/no-global-process-runtime -- Standalone Node tooling has no Effect runtime.
  if (applyOnExit && process.platform === "win32") {
    const psQuote = (v) => `'${v.replaceAll("'", "''")}'`;
    const exePath = NodePath.join(installDir, "R3 Code (Nightly).exe");
    const script = [
      `$ErrorActionPreference = 'SilentlyContinue'`,
      `$exe = ${psQuote(exePath)}`,
      `while (@(Get-Process | Where-Object { $_.Path -eq $exe }).Count -gt 0) { Start-Sleep -Milliseconds 500 }`,
      `Start-Sleep -Milliseconds 400`,
      `$pending = ${psQuote(pendingDir)}`,
      `$res = ${psQuote(resourcesDir)}`,
      `if (!(Test-Path $pending)) { exit 0 }`,
      `foreach ($name in @('app.asar', 'server.asar')) {`,
      `  $src = Join-Path $pending $name`,
      `  $dst = Join-Path $res $name`,
      `  if (Test-Path $src) {`,
      `    for ($i = 0; $i -lt 20; $i++) {`,
      `      try { Move-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop; break } catch { Start-Sleep -Milliseconds 250 }`,
      `    }`,
      `  }`,
      `}`,
      // A file that stayed locked keeps its staged copy, so the next run finishes the swap.
      `if (-not (Get-ChildItem -LiteralPath $pending -Filter '*.asar')) { Remove-Item -LiteralPath $pending -Recurse -Force }`,
    ].join("\n");
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    const workerCmd = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${encoded}`;
    const launchScript = `Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${psQuote(workerCmd)} } | Out-Null`;
    const launchEncoded = Buffer.from(launchScript, "utf16le").toString("base64");
    const result = NodeChildProcess.spawnSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", launchEncoded],
      { stdio: "inherit", windowsHide: true },
    );
    if (result.status !== 0) {
      throw new Error(`Failed to arm WMI swap helper (exit ${result.status})`);
    }
    console.log("Armed detached WMI swap helper: close R3 Code (Nightly) to apply immediately.");
  }
} finally {
  NodeFS.rmSync(tempRoot, { recursive: true, force: true });
}
