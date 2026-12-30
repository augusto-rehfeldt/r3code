import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import * as DesktopUpdates from "./DesktopUpdates.ts";
import { makeHarness } from "./updatesTestHarness.ts";

it.effect("publishes late launcher offers without invoking the disabled updater", () => {
  const current = "0.1.19-nightly.20261229.74";
  const next = "0.1.19-nightly.20261229.75";
  const harness = makeHarness({
    platform: "win32",
    appVersion: current,
    env: { T3CODE_DISABLE_AUTO_UPDATE: "true" },
  });
  return Effect.gen(function* () {
    const updates = yield* DesktopUpdates.DesktopUpdates;
    yield* updates.configure;
    yield* TestClock.adjust("1 second");
    assert.equal((yield* updates.getState).status, "disabled");
    const key = "/R3NightlyStage/pending.json";
    const exe = `/R3NightlyStage/${next}/R3-Code-${next}-x64.exe`;
    const sha = "a".repeat(64);
    harness.files.set(key, JSON.stringify([current, next, sha, sha, sha]));
    harness.deletedFiles.add(exe);
    yield* TestClock.adjust("15 seconds");
    assert.isUndefined((yield* updates.getState).launchUpdateVersion);
    harness.deletedFiles.delete(exe);
    yield* TestClock.adjust("15 seconds");
    assert.equal((yield* updates.getState).launchUpdateVersion, next);
    harness.files.delete(key);
    yield* TestClock.adjust("15 seconds");
    assert.isUndefined((yield* updates.getState).launchUpdateVersion);
    assert.equal(harness.quitAndInstalls(), 0);
    assert.equal(harness.downloadCount(), 0);
  }).pipe(Effect.provide(harness.layer));
});

it.effect("distinguishes a startup offer from a subsequent replacement", () => {
  const current = "0.1.19-nightly.20261229.74";
  const harness = makeHarness({
    platform: "win32",
    appVersion: current,
    env: { T3CODE_DISABLE_AUTO_UPDATE: "true" },
  });
  return Effect.gen(function* () {
    const updates = yield* DesktopUpdates.DesktopUpdates;
    const key = "/R3NightlyStage/pending.json";
    const sha = "a".repeat(64);
    const stage = (version: string) =>
      harness.files.set(key, JSON.stringify([current, version, sha, sha, sha]));
    stage("0.1.19-nightly.20261229.75");
    yield* updates.configure;
    yield* TestClock.adjust("1 second");
    assert.isTrue((yield* updates.getState).launchUpdateAtStartup);
    stage("0.1.19-nightly.20261229.76");
    yield* TestClock.adjust("15 seconds");
    assert.isNotTrue((yield* updates.getState).launchUpdateAtStartup);
  }).pipe(Effect.provide(harness.layer));
});
