import { describe, expect, it } from "vite-plus/test";
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";

import {
  getDesktopUpdateButtonTooltip,
  getDesktopUpdateActionError,
  installDesktopUpdate,
  resolveDesktopUpdateButtonAction,
} from "./desktopUpdate.logic";

const baseState: DesktopUpdateState = {
  enabled: true,
  status: "idle",
  channel: "latest",
  currentVersion: "1.0.0",
  hostArch: "x64",
  appArch: "x64",
  runningUnderArm64Translation: false,
  availableVersion: null,
  downloadedVersion: null,
  releaseNotes: [],
  omittedReleaseCount: 0,
  downloadPercent: null,
  checkedAt: null,
  message: null,
  errorContext: null,
  canRetry: false,
};

describe("desktop update button state", () => {
  it("explains a restart refused because the downloaded version changed", () => {
    const result = {
      accepted: false,
      completed: false,
      state: { ...baseState, status: "downloaded" as const, downloadedVersion: "1.2.0" },
    };
    expect(getDesktopUpdateActionError(result, "1.1.0")).toContain("1.2.0");
    expect(getDesktopUpdateActionError(result, "1.2.0")).toBeNull();
    expect(getDesktopUpdateActionError(result)).toBeNull();
  });

  it("keeps retry action available after a download error", () => {
    const state: DesktopUpdateState = {
      ...baseState,
      status: "error",
      availableVersion: "1.1.0",
      message: "network timeout",
      errorContext: "download",
      canRetry: true,
    };
    expect(resolveDesktopUpdateButtonAction(state)).toBe("download");
    expect(getDesktopUpdateButtonTooltip(state)).toContain("Click to retry");
  });

  it("reports an install the desktop refuses after accepting it", async () => {
    const downloaded: DesktopUpdateState = {
      ...baseState,
      status: "downloaded",
      availableVersion: "1.1.0",
      downloadedVersion: "1.1.0",
    };
    const failed: DesktopUpdateState = {
      ...downloaded,
      message: "OSStatus error -60006.",
      errorContext: "install",
      canRetry: true,
    };
    const listeners = new Set<(state: DesktopUpdateState) => void>();
    const emit = (state: DesktopUpdateState) => listeners.forEach((listener) => listener(state));
    const install = installDesktopUpdate({
      onUpdateState: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      installUpdate: async () => {
        // A retry's pre-install check can restore the previous failure before the restart starts.
        emit(failed);
        return { accepted: true, completed: false, state: downloaded };
      },
    });
    let settled = false;
    void install.then(() => {
      settled = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);
    emit(failed);
    const result = await install;
    expect(getDesktopUpdateActionError(result)).toBe("OSStatus error -60006.");
    expect(listeners.size).toBe(0);
  });

  it("returns at once when the install waits for running tasks, and forces it on request", async () => {
    const deferred: DesktopUpdateState = {
      ...baseState,
      status: "downloaded",
      availableVersion: "1.1.0",
      downloadedVersion: "1.1.0",
      installDeferred: true,
    };
    const calls: unknown[][] = [];
    const bridge = {
      onUpdateState: () => () => undefined,
      installUpdate: async (...args: unknown[]) => {
        calls.push(args);
        return { accepted: true, completed: false, state: deferred };
      },
    };
    const result = await installDesktopUpdate(bridge, "1.1.0");
    expect(result.state.installDeferred).toBe(true);
    expect(getDesktopUpdateActionError(result)).toBeNull();
    expect(getDesktopUpdateButtonTooltip(deferred)).toBe(
      "Update 1.1.0 will install when tasks finish. Click to install now anyway.",
    );
    expect(resolveDesktopUpdateButtonAction(deferred)).toBe("install");
    await installDesktopUpdate(bridge, "1.1.0", { force: true });
    expect(calls).toEqual([["1.1.0"], ["1.1.0", { force: true }]]);
  });

  it("prefers a newly available release over a stale downloaded version", () => {
    const state: DesktopUpdateState = {
      ...baseState,
      status: "available",
      availableVersion: "1.2.0",
      downloadedVersion: "1.1.0",
    };
    expect(resolveDesktopUpdateButtonAction(state)).toBe("download");
  });
});

it("follows the installed desktop only after a version change, not a staged download", async () => {
  const { followInstalledDesktop } = await import("../state/desktopUpdate");
  let restores = 0;
  let currentVersion = "0.1.19-nightly.20261229.77";
  const build = currentVersion;
  const bridge = {
    isCustomFrontend: () => true,
    getUpdateState: async () => ({
      ...baseState,
      currentVersion,
      downloadedVersion: "0.1.19-nightly.20261229.78",
    }),
    restoreBundledFrontend: async () => {
      restores++;
    },
  };
  await followInstalledDesktop(bridge, build);
  expect(restores).toBe(0);
  currentVersion = "0.1.19-nightly.20261229.78";
  await followInstalledDesktop(bridge, build);
  expect(restores).toBe(1);
  await followInstalledDesktop({ ...bridge, isCustomFrontend: () => false }, build);
  expect(restores).toBe(1);
});
