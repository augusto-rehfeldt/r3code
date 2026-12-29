import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { launchOffer } from "./launchOffer.ts";

// Only local IPC can request the interactive launcher. Never run a command or
// path from a ticket, and never let a stale click accept a replacement build.
export async function requestLaunchRestart(current: string, expected: string): Promise<boolean> {
  if (process.platform !== "win32") return false;
  const stage = resolve(process.resourcesPath, "../../..", "R3NightlyStage");
  const raw = await readFile(resolve(stage, "pending.json"), "utf8");
  if (launchOffer(raw, current) !== expected) return false;
  const child = spawn(
    "C:\\Python314\\pythonw.exe",
    ["-E", resolve(stage, "Restart.py"), expected, String(process.pid)],
    { cwd: stage, detached: true, stdio: "ignore", windowsHide: true },
  );
  return new Promise((done) => {
    child.once("error", () => done(false));
    child.once("exit", (code) => done(code === 0));
    child.unref();
  });
}
