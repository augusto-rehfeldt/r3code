import { useEffect, useEffectEvent, useState } from "react";
import { create } from "zustand";

/**
 * A hidden desktop browser tab costs a whole renderer process. Like a discarded Chrome tab, an
 * idle one sleeps: its webview unmounts and the guest exits, while the tab keeps its identity,
 * URL, zoom and profile, and loads its last URL again when it wakes.
 */
interface PreviewTabSleepState {
  /** Counted per runtime tab id, so each request wakes a sleeping tab once. */
  readonly wakeRequests: Record<string, number>;
  /** Work that needs the live page, such as an element pick, by runtime tab id. */
  readonly awakeHolds: Record<string, number>;
}

export const usePreviewTabSleepStore = create<PreviewTabSleepState>()(() => ({
  wakeRequests: {},
  awakeHolds: {},
}));

export function requestPreviewTabWake(runtimeTabId: string): void {
  usePreviewTabSleepStore.setState((state) => ({
    wakeRequests: {
      ...state.wakeRequests,
      [runtimeTabId]: (state.wakeRequests[runtimeTabId] ?? 0) + 1,
    },
  }));
}

export function holdPreviewTabAwake(runtimeTabId: string): () => void {
  let released = false;
  const change = (delta: number) =>
    usePreviewTabSleepStore.setState((state) => {
      const count = (state.awakeHolds[runtimeTabId] ?? 0) + delta;
      const awakeHolds = { ...state.awakeHolds };
      if (count > 0) awakeHolds[runtimeTabId] = count;
      else delete awakeHolds[runtimeTabId];
      return { awakeHolds };
    });
  change(1);
  return () => {
    if (released) return;
    released = true;
    change(-1);
  };
}

/** What keeps a tab's page live; any one of them holds it awake. */
export interface PreviewTabLiveSignals {
  readonly shown: boolean;
  /** Chromium keeps reporting playback on a muted tab, so `audioMuted` tells the two apart. */
  readonly audible: boolean;
  readonly audioMuted: boolean;
  /** A recording, screenshot, screencast or viewer stream draws from the page. */
  readonly capturing: boolean;
  /** Someone drives the page now, or an element pick or annotation is open on it. */
  readonly controlled: boolean;
  /** An alert, confirm, prompt or beforeunload dialog waits for an answer the page would lose. */
  readonly dialogOpen: boolean;
  /** The agent's turn on the tab's thread runs, so its next command may need the page as it is. */
  readonly agentActive: boolean;
}

export function previewTabNeedsLivePage(signals: PreviewTabLiveSignals): boolean {
  return (
    signals.shown ||
    (signals.audible && !signals.audioMuted) ||
    signals.capturing ||
    signals.controlled ||
    signals.dialogOpen ||
    signals.agentActive
  );
}

/**
 * Whether the tab sleeps: once nothing has needed its page for `sleepAfterMinutes` (0 never),
 * until it is needed again or something asks to wake it.
 */
export function usePreviewTabAsleep(input: {
  readonly runtimeTabId: string;
  readonly needsLivePage: boolean;
  readonly sleepAfterMinutes: number;
  /** Runs before the tab sleeps, while its page is still live; a failure does not stop the sleep. */
  readonly beforeSleep?: () => Promise<unknown>;
}): boolean {
  const { runtimeTabId, needsLivePage, sleepAfterMinutes, beforeSleep } = input;
  const wakeRequests = usePreviewTabSleepStore((state) => state.wakeRequests[runtimeTabId] ?? 0);
  const held = usePreviewTabSleepStore((state) => (state.awakeHolds[runtimeTabId] ?? 0) > 0);
  const keepLive = needsLivePage || held || sleepAfterMinutes <= 0;
  // The wake count when the tab fell asleep; any later request wakes it.
  const [sleptAtRequest, setSleptAtRequest] = useState<number | null>(null);
  if (sleptAtRequest !== null && (keepLive || wakeRequests !== sleptAtRequest)) {
    setSleptAtRequest(null);
  }
  const asleep = sleptAtRequest !== null && !keepLive && wakeRequests === sleptAtRequest;

  const fallAsleep = useEffectEvent((stillIdle: () => boolean) => {
    const sleptAt = wakeRequests;
    void (beforeSleep?.() ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => {
        if (stillIdle()) setSleptAtRequest(sleptAt);
      });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- times how long nothing has needed the page; a wake restarts the timer
  useEffect(() => {
    if (keepLive || asleep) return;
    let idle = true;
    const timer = window.setTimeout(() => fallAsleep(() => idle), sleepAfterMinutes * 60_000);
    return () => {
      idle = false;
      window.clearTimeout(timer);
    };
  }, [
    asleep,
    keepLive,
    sleepAfterMinutes,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Server activity on an awake tab restarts its idle time.
    wakeRequests,
  ]);

  return asleep;
}
