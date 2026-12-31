import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "./lib/storage";

/**
 * Subagent threads opened as tabs beside the thread that started them, by that thread's key.
 * The chat shows them as browser-style tabs; the right panel no longer hosts subagents.
 */
interface ChatTabsState {
  readonly tabsByHostKey: Readonly<Record<string, ReadonlyArray<ThreadId>>>;
  readonly expandedStrips: Readonly<Record<string, true>>;
  readonly openTab: (host: ScopedThreadRef, threadId: ThreadId) => void;
  readonly closeTab: (host: ScopedThreadRef, threadId: ThreadId) => void;
  readonly setSubagentStripExpanded: (threadKey: string, expanded: boolean) => void;
}

export const useChatTabsStore = create<ChatTabsState>()(
  persist(
    (set) => ({
      tabsByHostKey: {},
      expandedStrips: {},
      openTab: (host, threadId) =>
        set((state) => {
          if (host.threadId === threadId) return state;
          const key = scopedThreadKey(host);
          const tabs = state.tabsByHostKey[key] ?? [];
          if (tabs.includes(threadId)) return state;
          return { tabsByHostKey: { ...state.tabsByHostKey, [key]: [...tabs, threadId] } };
        }),
      closeTab: (host, threadId) =>
        set((state) => {
          const key = scopedThreadKey(host);
          const tabs = state.tabsByHostKey[key];
          if (!tabs?.includes(threadId)) return state;
          const rest = tabs.filter((id) => id !== threadId);
          const { [key]: _closed, ...others } = state.tabsByHostKey;
          return { tabsByHostKey: rest.length > 0 ? { ...others, [key]: rest } : others };
        }),
      setSubagentStripExpanded: (threadKey, expanded) =>
        set((state) => {
          if ((state.expandedStrips[threadKey] === true) === expanded) return state;
          const expandedStrips = { ...state.expandedStrips };
          if (expanded) expandedStrips[threadKey] = true;
          else delete expandedStrips[threadKey];
          return { expandedStrips };
        }),
    }),
    {
      name: "t3code:chat-tabs",
      version: 1,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state) => ({
        tabsByHostKey: state.tabsByHostKey,
        expandedStrips: state.expandedStrips,
      }),
    },
  ),
);

/** The thread whose tab row lists `ref`: `ref` itself, or the host that opened it as a tab. */
export function resolveChatTabHost(
  tabsByHostKey: ChatTabsState["tabsByHostKey"],
  ref: ScopedThreadRef,
): ScopedThreadRef {
  if (tabsByHostKey[scopedThreadKey(ref)] !== undefined) return ref;
  for (const [hostKey, tabs] of Object.entries(tabsByHostKey)) {
    const host = parseScopedThreadKey(hostKey);
    if (host?.environmentId === ref.environmentId && tabs.includes(ref.threadId)) return host;
  }
  return ref;
}
