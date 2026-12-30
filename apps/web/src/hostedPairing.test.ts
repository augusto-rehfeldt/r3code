import { describe, expect, it, vi } from "vite-plus/test";

import {
  hasHostedPairingRequest,
  isHostedStaticApp,
  readHostedPairingRequest,
} from "./hostedPairing";

describe("hostedPairing", () => {
  it("reads hosted pairing host and query token parameters", () => {
    const url = new URL("https://app.t3.codes/pair?host=100.64.1.2:3773&token=ABCD1234");

    expect(readHostedPairingRequest(url)).toEqual({
      host: "100.64.1.2:3773",
      token: "ABCD1234",
      label: "",
    });
    expect(hasHostedPairingRequest(url)).toBe(true);
  });
});

it("keeps desktop primary discovery enabled even with a hosted Nightly build", async () => {
  vi.stubEnv("VITE_HOSTED_APP_CHANNEL", "nightly");
  vi.stubGlobal("window", { desktopBridge: {}, location: { href: "t3://app/" } });
  try {
    vi.resetModules();
    const desktop = await import("./hostedPairing");
    expect(desktop.isHostedStaticApp()).toBe(false);
    expect(desktop.isHostedStaticApp(new URL("t3://app/"))).toBe(false);
    expect(desktop.isHostedStaticApp(new URL("https://app.t3.codes/"))).toBe(false);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});

it("still recognizes the hosted web origin", () => {
  expect(isHostedStaticApp(new URL("https://app.t3.codes/"))).toBe(true);
});
