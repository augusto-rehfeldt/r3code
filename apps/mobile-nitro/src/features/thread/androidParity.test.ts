import { describe, expect, it } from "vite-plus/test";

import type { MessageResolver } from "../../i18n/messages.ts";
import { queuedTextClipped, touchHeight } from "./androidParity.ts";
import { followUpMenuActions } from "./sendPresentation.ts";
import { pairingButtonLabel, pairingHeaderItem } from "../settings/pairingAction.ts";

describe("touchHeight", () => {
  it("raises Android targets to 48dp and leaves iOS alone", () => {
    expect(touchHeight("android", 32)).toBe(48);
    expect(touchHeight("android", 56)).toBe(56);
    expect(touchHeight("ios", 32)).toBe(32);
  });
});

describe("queuedTextClipped", () => {
  it("is unknown before layout and true only past one line", () => {
    expect(queuedTextClipped(0)).toBeNull();
    expect(queuedTextClipped(1)).toBe(false);
    expect(queuedTextClipped(2)).toBe(true);
  });
});

describe("followUpMenuActions", () => {
  const presentation = { action: "queue", alternate: "steer" } as const;
  it("offers both ways to send while a turn can be steered", () => {
    expect(followUpMenuActions(presentation, true, false)).toEqual(["queue", "steer"]);
  });
  it("offers nothing when Send has no other choice or cannot send", () => {
    expect(followUpMenuActions({ action: "queue", alternate: null }, true, false)).toEqual([]);
    expect(followUpMenuActions(presentation, false, false)).toEqual([]);
    expect(followUpMenuActions(presentation, true, true)).toEqual([]);
  });
});

describe("pairing action", () => {
  const resolve = ((value: unknown) =>
    typeof value === "string" ? value : "translated") as MessageResolver;
  const idle = { connecting: false, addsRoute: false };
  it("is a labeled button under the form on Android, not a header checkmark", () => {
    expect(pairingHeaderItem("android", idle, resolve)).toBeNull();
    expect(pairingButtonLabel(idle, resolve)).toBeTruthy();
  });
  it("keeps the header checkmark on iOS", () => {
    expect(pairingHeaderItem("ios", idle, resolve)?.systemImage).toBe("checkmark");
  });
});
