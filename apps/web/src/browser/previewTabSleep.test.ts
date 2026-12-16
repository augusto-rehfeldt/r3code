import { describe, expect, it } from "vite-plus/test";

import { previewTabNeedsLivePage, type PreviewTabLiveSignals } from "./previewTabSleep";

const idle: PreviewTabLiveSignals = {
  shown: false,
  audible: false,
  audioMuted: false,
  capturing: false,
  controlled: false,
  dialogOpen: false,
  agentActive: false,
};

describe("previewTabNeedsLivePage", () => {
  it("lets an idle hidden tab sleep", () => {
    expect(previewTabNeedsLivePage(idle)).toBe(false);
  });

  it("keeps a tab that plays sound awake, but not one that plays muted", () => {
    expect(previewTabNeedsLivePage({ ...idle, audible: true })).toBe(true);
    // Chromium keeps reporting a muted tab as audible; nobody hears it, so it may sleep.
    expect(previewTabNeedsLivePage({ ...idle, audible: true, audioMuted: true })).toBe(false);
  });

  it("keeps a tab with a pending JavaScript dialog awake", () => {
    expect(previewTabNeedsLivePage({ ...idle, dialogOpen: true })).toBe(true);
  });
});
