import * as NodeV8 from "node:v8";

import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Electron from "electron";

import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as ElectronShell from "../../electron/ElectronShell.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

const HeapSnapshotOutcome = Schema.Union([
  Schema.Struct({ status: Schema.Literal("written"), path: Schema.String }),
  Schema.Struct({
    status: Schema.Literal("failed"),
    path: Schema.String,
    message: Schema.String,
    partialFileRemoved: Schema.Boolean,
  }),
]);

const HEAP_SNAPSHOT_FILE = /^(main|renderer|server)-\d+-[\dT:.Z-]+\.heapsnapshot$/;

/** Runs one snapshot writer; on failure removes what it left and says whether that worked. */
export const writeSnapshotFile = Effect.fn("desktop.heapSnapshot.writeFile")(function* (
  path: string,
  take: () => Promise<void>,
) {
  const fs = yield* FileSystem.FileSystem;
  return yield* Effect.tryPromise({
    try: take,
    catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
  }).pipe(
    Effect.as({ status: "written" as const, path }),
    Effect.catch((message) =>
      fs.remove(path, { force: true }).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
        Effect.map((partialFileRemoved) => ({
          status: "failed" as const,
          path,
          message,
          partialFileRemoved,
        })),
      ),
    ),
  );
});

/** Only snapshots directly in the logs folder, so the window cannot reveal arbitrary paths. */
export const isRevealableHeapSnapshot = (path: Path.Path, logDir: string, file: string) => {
  const resolved = path.resolve(file);
  return (
    path.dirname(resolved) === path.resolve(logDir) &&
    HEAP_SNAPSHOT_FILE.test(path.basename(resolved))
  );
};

export const writeHeapSnapshots = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.WRITE_HEAP_SNAPSHOTS_CHANNEL,
  payload: Schema.Undefined,
  result: Schema.Struct({ main: HeapSnapshotOutcome, renderer: HeapSnapshotOutcome }),
  handler: Effect.fn("desktop.ipc.writeHeapSnapshots")(function* (_input, event) {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const fs = yield* FileSystem.FileSystem;
    const timestamp = DateTime.formatIso(yield* DateTime.now).replaceAll(":", "-");
    const pathFor = (kind: "main" | "renderer", pid: number) =>
      environment.path.join(environment.logDir, `${kind}-${pid}-${timestamp}.heapsnapshot`);
    yield* fs.makeDirectory(environment.logDir, { recursive: true }).pipe(Effect.ignore);

    const mainPath = pathFor("main", process.pid);
    const main = yield* writeSnapshotFile(mainPath, async () => {
      NodeV8.writeHeapSnapshot(mainPath);
    });
    const sender = event === undefined ? undefined : Electron.webContents.fromId(event.sender.id);
    const rendererPath = pathFor("renderer", sender?.getOSProcessId() ?? 0);
    const renderer = yield* writeSnapshotFile(rendererPath, async () => {
      if (sender === undefined || sender.isDestroyed()) throw new Error("The window is closed.");
      await sender.takeHeapSnapshot(rendererPath);
    });
    yield* Effect.logInfo("Wrote desktop heap snapshots.", { main, renderer });
    return { main, renderer };
  }),
});

export const revealHeapSnapshot = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.REVEAL_HEAP_SNAPSHOT_CHANNEL,
  payload: Schema.String,
  result: Schema.Boolean,
  handler: Effect.fn("desktop.ipc.revealHeapSnapshot")(function* (file) {
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    if (!isRevealableHeapSnapshot(environment.path, environment.logDir, file)) return false;
    yield* (yield* ElectronShell.ElectronShell).showItemInFolder(environment.path.resolve(file));
    return true;
  }),
});
