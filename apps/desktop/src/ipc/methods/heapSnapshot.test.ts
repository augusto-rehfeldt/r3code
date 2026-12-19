// oxlint-disable-next-line effecttsgo/node-builtin-import -- the fake writers stand in for synchronous v8 and Electron writers.
import * as NodeFS from "node:fs";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { isRevealableHeapSnapshot, writeSnapshotFile } from "./heapSnapshot.ts";

describe("desktop heap snapshots", () => {
  it.effect("reports a written snapshot, and a failed one without its partial file", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const logDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-desktop-heap-" });
      const written = path.join(logDir, "main-1-2026-12-16T10-00-00.000Z.heapsnapshot");
      expect(
        yield* writeSnapshotFile(written, async () => NodeFS.writeFileSync(written, "{}")),
      ).toEqual({ status: "written", path: written });

      const partial = path.join(logDir, "renderer-2-2026-12-16T10-00-00.000Z.heapsnapshot");
      const failed = yield* writeSnapshotFile(partial, async () => {
        NodeFS.writeFileSync(partial, '{"snap');
        throw new Error("ENOSPC: no space left on device");
      });
      expect(failed).toEqual({
        status: "failed",
        path: partial,
        message: "ENOSPC: no space left on device",
        partialFileRemoved: true,
      });
      expect(yield* fs.exists(partial)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("reveals only snapshots directly in the logs folder", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const logDir = path.resolve("logs");
      const name = "server-42-2026-12-16T10-00-00.000Z.heapsnapshot";
      expect(isRevealableHeapSnapshot(path, logDir, path.join(logDir, name))).toBe(true);
      for (const file of [
        path.join(logDir, "server-child.log"),
        path.join(logDir, "nested", name),
        path.join(logDir, "..", name),
        path.join(logDir, `../evil/${name}`),
      ]) {
        expect(isRevealableHeapSnapshot(path, logDir, file)).toBe(false);
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
