// oxlint-disable effecttsgo/node-builtin-import -- v8.writeHeapSnapshot has no Effect equivalent.
import * as NodePath from "node:path";
import * as NodeV8 from "node:v8";

import { ServerHeapSnapshotError, type ServerHeapSnapshotResult } from "@t3tools/contracts/server";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";

import * as ServerConfig from "../config.ts";

export class HeapSnapshot extends Context.Service<
  HeapSnapshot,
  {
    /** Writes `server-<pid>-<time>.heapsnapshot` to the logs folder; one at a time. */
    readonly write: Effect.Effect<ServerHeapSnapshotResult, ServerHeapSnapshotError>;
  }
>()("t3/observability/HeapSnapshot") {}

export const make = Effect.fn("makeHeapSnapshot")(function* (
  writeSnapshot: (path: string) => void = (path) => void NodeV8.writeHeapSnapshot(path),
) {
  const fs = yield* FileSystem.FileSystem;
  const { logsDir } = yield* ServerConfig.ServerConfig;
  // A snapshot can need as much memory as the heap, so two at once could exhaust it.
  const lock = yield* Semaphore.make(1);

  const writeOnce = Effect.fn("server.heapSnapshot", { root: true })(function* () {
    const timestamp = DateTime.formatIso(yield* DateTime.now).replaceAll(":", "-");
    const path = NodePath.join(logsDir, `server-${process.pid}-${timestamp}.heapsnapshot`);
    yield* Effect.annotateCurrentSpan({ path });
    yield* fs.makeDirectory(logsDir, { recursive: true }).pipe(Effect.ignore);
    yield* Effect.try({
      try: () => writeSnapshot(path),
      catch: (cause) => (cause instanceof Error ? cause.message : String(cause)),
    }).pipe(
      Effect.catch((detail) =>
        fs.remove(path, { force: true }).pipe(
          Effect.as(true),
          Effect.orElseSucceed(() => false),
          Effect.flatMap(
            (partialFileRemoved) =>
              new ServerHeapSnapshotError({ path, detail, partialFileRemoved }),
          ),
        ),
      ),
    );
    yield* Effect.logInfo("Wrote heap snapshot.", { path });
    return { path };
  });

  return HeapSnapshot.of({
    write: lock.withPermits(1)(
      writeOnce().pipe(
        Effect.tapError((cause) => Effect.logWarning("Failed to write heap snapshot.", { cause })),
      ),
    ),
  });
});

export const layer = Layer.effect(
  HeapSnapshot,
  Effect.gen(function* () {
    const heapSnapshot = yield* make();
    // Windows has no SIGUSR2; there the Diagnostics settings page asks for a snapshot instead.
    if ((yield* HostProcess.Platform) !== "win32") {
      const runFork = Effect.runForkWith(yield* Effect.context<never>());
      const onSignal = () => void runFork(heapSnapshot.write.pipe(Effect.ignore));
      yield* Effect.acquireRelease(
        Effect.sync(() => process.on("SIGUSR2", onSignal)),
        () => Effect.sync(() => process.off("SIGUSR2", onSignal)),
      );
    }
    return heapSnapshot;
  }),
);
