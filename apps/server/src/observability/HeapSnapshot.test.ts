// oxlint-disable effecttsgo/node-builtin-import -- the fake writer stands in for the synchronous v8.writeHeapSnapshot.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as HeapSnapshot from "./HeapSnapshot.ts";

const layerTest = ServerConfig.layerTest(process.cwd(), { prefix: "t3-heap-snapshot-" }).pipe(
  Layer.provideMerge(NodeServices.layer),
);

describe("HeapSnapshot", () => {
  it.effect("writes a named snapshot to the logs folder and removes a partial one on failure", () =>
    Effect.gen(function* () {
      const { logsDir } = yield* ServerConfig.ServerConfig;
      const fs = yield* FileSystem.FileSystem;
      const written: Array<string> = [];
      const heapSnapshot = yield* HeapSnapshot.make((path) => {
        written.push(path);
        NodeFS.writeFileSync(path, '{"snapshot":{}}');
      });

      const { path } = yield* heapSnapshot.write;
      expect(written).toEqual([path]);
      expect(NodePath.dirname(path)).toBe(logsDir);
      expect(NodePath.basename(path)).toMatch(
        new RegExp(
          `^server-${process.pid}-\\d{4}-\\d\\d-\\d\\dT[\\d-]+(\\.\\d+)?Z\\.heapsnapshot$`,
        ),
      );
      expect(yield* fs.readFileString(path)).toBe('{"snapshot":{}}');

      const failing = yield* HeapSnapshot.make((partialPath) => {
        NodeFS.writeFileSync(partialPath, '{"snap');
        throw new Error("ENOSPC: no space left on device");
      });
      const error = yield* failing.write.pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "ServerHeapSnapshotError",
        detail: "ENOSPC: no space left on device",
        partialFileRemoved: true,
      });
      expect(yield* fs.exists(error.path)).toBe(false);
    }).pipe(Effect.provide(layerTest)),
  );
});
