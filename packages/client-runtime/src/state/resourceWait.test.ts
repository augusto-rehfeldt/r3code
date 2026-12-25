import { CALM_HOST_PRESSURE } from "@t3tools/contracts/resourceTelemetry";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ServerConfig } from "@t3tools/contracts/server";
import * as Option from "effect/Option";
import { expect, it } from "vite-plus/test";
import { applyServerConfigProjection } from "./serverConfigProjection.ts";

it("delivers and clears a guard wait even when host pressure is calm", () => {
  const clear = { version: 1, type: "hostPressureUpdated", payload: CALM_HOST_PRESSURE } as const;
  const current = Option.some({
    config: {} as ServerConfig,
    latestEvent: clear,
    source: "live" as const,
  });
  const resourceWaits = [
    { threadId: ThreadId.make("test"), reason: "lock", limit: 0, since: 1 },
  ] as const;
  const waiting = applyServerConfigProjection(current, {
    ...clear,
    payload: { ...clear.payload, resourceWaits },
  });
  expect(Option.getOrThrow(waiting).config.hostPressure?.resourceWaits).toEqual(resourceWaits);
  expect(
    Option.getOrThrow(applyServerConfigProjection(waiting, clear)).config.hostPressure,
  ).toBeUndefined();
});
