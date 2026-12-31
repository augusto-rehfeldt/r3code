import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { useChatTabsStore } from "./chatTabsStore";

it("keeps subagent and command expansion on the displayed thread, not its tab family", () => {
  const parent = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("parent"));
  const child = scopeThreadRef(parent.environmentId, ThreadId.make("child"));
  const remote = scopeThreadRef(EnvironmentId.make("remote"), parent.threadId);
  const { openTab, setSubagentStripExpanded } = useChatTabsStore.getState();
  const expanded = (ref: typeof parent) =>
    useChatTabsStore.getState().expandedStrips[scopedThreadKey(ref)] === true;
  openTab(parent, child.threadId);
  setSubagentStripExpanded(scopedThreadKey(parent), true);
  expect(expanded(parent)).toBe(true);
  expect(expanded(child)).toBe(false);
  expect(expanded(remote)).toBe(false);
  setSubagentStripExpanded(scopedThreadKey(child), true);
  setSubagentStripExpanded(scopedThreadKey(parent), false);
  expect(expanded(parent)).toBe(false);
  expect(expanded(child)).toBe(true);
});
