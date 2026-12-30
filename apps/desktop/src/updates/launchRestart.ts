// oxlint-disable effecttsgo/node-builtin-import -- The detached installer must outlive Electron and exchange a shutdown acknowledgement over stdio.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { launchOffer } from "./launchOffer.ts";

// Only local IPC can request the interactive launcher. Never run a command or
// path from a ticket, and never let a stale click accept a replacement build.
export function launchRestartArgs(
  raw: string,
  current: string,
  expected: string,
  confirmed: boolean,
  immediate = false,
) {
  if (launchOffer(raw, current) !== expected) return undefined;
  return confirmed ? ["--approved", "--desktop", ...(immediate ? ["--now"] : [])] : [];
}

export async function requestLaunchRestart(
  current: string,
  expected: string,
  confirmed: boolean,
  immediate = false,
) {
  const stage = NodePath.resolve(process.resourcesPath, "../../..", "R3NightlyStage");
  const raw = await NodeFSP.readFile(NodePath.resolve(stage, "pending.json"), "utf8");
  const args = launchRestartArgs(raw, current, expected, confirmed, immediate);
  if (!args) return undefined;
  const helper = NodePath.resolve(stage, "Restart.py");
  if (!confirmed) {
    const legacy = NodeChildProcess.spawn(
      "C:\\Python314\\pythonw.exe",
      ["-E", helper, expected, String(process.pid)],
      { cwd: stage, detached: true, stdio: "ignore", windowsHide: true },
    );
    return new Promise<boolean>((done) => {
      legacy.once("error", () => done(false));
      legacy.once("exit", (code) => done(code === 0));
      legacy.unref();
    });
  }
  // An old launcher would show a second confirmation and wait for its own shutdown.
  if (
    !(await NodeFSP.readFile(helper, "utf8")).includes(
      immediate ? "--now" : "def desktop_handoff(",
    ) ||
    !(await NodeFSP.readFile(NodePath.resolve(stage, "Launch.py"), "utf8")).includes(
      "R3_LAUNCH_FAILED",
    )
  )
    return undefined;
  const child = NodeChildProcess.spawn(
    "C:\\Python314\\python.exe",
    ["-E", "-B", helper, expected, String(process.pid), ...args],
    { cwd: stage, detached: true, stdio: ["pipe", "pipe", "ignore"], windowsHide: true },
  );
  return new Promise<((quit: boolean) => void) | undefined>((done) => {
    const deadline = AbortSignal.timeout(30000);
    deadline.addEventListener("abort", fail, { once: true });
    function fail() {
      deadline.removeEventListener("abort", fail);
      child.stdin.destroy();
      done(undefined);
    }
    child.once("error", fail);
    child.once("exit", fail);
    child.stdin.once("error", fail);
    child.stdout.once("error", fail);
    child.stdout.once("data", (chunk: Buffer) => {
      if (chunk.toString().trim() !== "ready") return fail();
      deadline.removeEventListener("abort", fail);
      done((quit) => {
        child.stdin.end(quit ? "quit\n" : "");
        child.stdout.destroy();
        child.unref();
      });
    });
  });
}
