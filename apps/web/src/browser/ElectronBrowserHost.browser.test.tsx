import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { DesktopPreviewBridge } from "@t3tools/contracts/ipc";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import { PREVIEW_RESTORE_HISTORY_SRC } from "@t3tools/contracts/preview";
import { describe, expect, it, vi } from "vite-plus/test";

import { act, fakeTimers, render } from "../../test/render";

const mocks = vi.hoisted(() => ({
  getClientSettings: vi.fn<() => Promise<ClientSettings | null>>(),
  setClientSettings: vi.fn<(settings: ClientSettings) => Promise<void>>(),
  createTab: vi.fn<DesktopPreviewBridge["createTab"]>(),
  closeTab: vi.fn<DesktopPreviewBridge["closeTab"]>(),
  registerWebview: vi.fn<DesktopPreviewBridge["registerWebview"]>(),
  suspendTab: vi.fn<DesktopPreviewBridge["suspendTab"]>(),
  getPreviewConfig: vi.fn<DesktopPreviewBridge["getPreviewConfig"]>(),
}));

vi.mock(import("~/env"), async (original) => ({ ...(await original()), isElectron: true }));

vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));

vi.mock(import("~/localApi"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    ensureLocalApi: () => ({ ...actual.ensureLocalApi(), persistence: mocks as never }),
  };
});

// The Electron desktop bridge; a browser has none.
vi.mock(import("~/components/preview/previewBridge"), async (original) => ({
  ...(await original()),
  previewBridge: {
    createTab: mocks.createTab,
    closeTab: mocks.closeTab,
    registerWebview: mocks.registerWebview,
    suspendTab: mocks.suspendTab,
    getPreviewConfig: mocks.getPreviewConfig,
    onStateChange: () => () => {},
  } as never,
}));

vi.mock(import("~/components/preview/usePreviewBridge"), async (original) => ({
  ...(await original()),
  usePreviewBridge: () => undefined,
}));

import {
  __resetClientSettingsPersistenceForTests,
  ensureClientSettingsHydrated,
} from "~/hooks/useSettings";
import {
  applyPreviewServerEvent,
  reconcilePreviewServerSessions,
  resetPreviewStateForTests,
} from "~/previewStateStore";
import { AppAtomRegistryProvider } from "~/rpc/atomRegistry";
import { useBrowserSurfaceStore } from "./browserSurfaceStore";
import { ElectronBrowserHost } from "./ElectronBrowserHost";
import { previewRuntimeTabId } from "./previewRuntimeTabId";

const threadRef = scopeThreadRef(
  EnvironmentId.make("host-webview-order"),
  ThreadId.make("thread-webview-order"),
);

const snapshot = (tabId: string, updatedAt: string): PreviewSessionSnapshot => ({
  threadId: threadRef.threadId,
  tabId,
  navStatus: { _tag: "Success", url: `https://example.com/${tabId}`, title: tabId },
  canGoBack: false,
  canGoForward: false,
  updatedAt,
});

function setup(settings: Partial<ClientSettings> = {}): Disposable {
  __resetClientSettingsPersistenceForTests();
  mocks.getClientSettings
    .mockReset()
    .mockResolvedValue({ ...DEFAULT_CLIENT_SETTINGS, ...settings });
  mocks.setClientSettings.mockReset().mockResolvedValue(undefined);
  mocks.createTab.mockReset().mockResolvedValue(undefined);
  mocks.closeTab.mockReset().mockResolvedValue(undefined);
  mocks.registerWebview.mockReset().mockResolvedValue(undefined);
  mocks.suspendTab.mockReset().mockResolvedValue(false);
  mocks.getPreviewConfig.mockReset().mockResolvedValue({
    partition: "persist:t3-preview-default",
    webPreferences: "contextIsolation=yes",
    preloadUrl: null,
  });
  return {
    [Symbol.dispose]() {
      resetPreviewStateForTests();
      __resetClientSettingsPersistenceForTests();
    },
  };
}

async function renderHost() {
  await using stack = new AsyncDisposableStack();
  const screen = stack.use(
    await render(
      <AppAtomRegistryProvider>
        <ElectronBrowserHost />
      </AppAtomRegistryProvider>,
    ),
  );
  // Unmounting releases each tab on a close timer; run it now so it never fires in a later test.
  stack.defer(async () => {
    using _timers = fakeTimers();
    await screen.unmount();
    await vi.advanceTimersByTimeAsync(0);
  });
  await act(() => ensureClientSettingsHydrated());
  const environment = stack.move();
  return { container: screen.container, [Symbol.asyncDispose]: () => environment.disposeAsync() };
}

describe("ElectronBrowserHost", () => {
  it("never moves a tab's webview when the server reorders tabs by last update", async () => {
    using _state = setup();
    reconcilePreviewServerSessions(threadRef, {
      sessions: [
        snapshot("tab_7", "2026-01-01T00:00:01.000Z"),
        snapshot("tab_8", "2026-01-01T00:00:02.000Z"),
      ],
      serverEpoch: "server-a",
      revision: 1,
    });
    await using screen = await renderHost();

    const host = screen.container.querySelector("[data-electron-browser-host]")!;
    const webviews = () => [...host.querySelectorAll("webview")];
    const before = webviews();
    expect(before.map((node) => node.getAttribute("data-preview-server-tab")).toSorted()).toEqual([
      "tab_7",
      "tab_8",
    ]);

    // Electron destroys a webview's guest when its element leaves the DOM, so a reorder that
    // detaches and re-inserts the element blanks the tab.
    const detached: Node[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) detached.push(...record.removedNodes);
    });
    observer.observe(host, { childList: true, subtree: true });

    await act(async () => {
      reconcilePreviewServerSessions(threadRef, {
        sessions: [
          snapshot("tab_8", "2026-01-01T00:00:02.000Z"),
          snapshot("tab_7", "2026-01-01T00:00:03.000Z"),
        ],
        serverEpoch: "server-a",
        revision: 2,
      });
    });
    observer.takeRecords().forEach((record) => detached.push(...record.removedNodes));
    observer.disconnect();

    expect(detached).toEqual([]);
    const after = webviews();
    expect(after).toHaveLength(2);
    expect(after.every((node, index) => node.isSameNode(before[index]!))).toBe(true);
  });

  it("puts hidden idle tabs to sleep in place and wakes them for the server or when shown", async () => {
    using _state = setup({ browserSleepAfterMinutes: 5 });
    using _timers = fakeTimers();
    // The desktop keeps tab_7's back/forward history; tab_8 has none to keep.
    const historyTabId = previewRuntimeTabId(threadRef, "server-a", "tab_7");
    mocks.suspendTab.mockImplementation(async (tabId) => tabId === historyTabId);
    reconcilePreviewServerSessions(threadRef, {
      sessions: [
        snapshot("tab_7", "2026-01-01T00:00:01.000Z"),
        snapshot("tab_8", "2026-01-01T00:00:02.000Z"),
      ],
      serverEpoch: "server-a",
      revision: 1,
    });
    await using screen = await renderHost();
    const host = screen.container.querySelector("[data-electron-browser-host]")!;
    const wrappers = [...host.children];
    const webviewTabs = () =>
      [...host.querySelectorAll("webview")].map((node) =>
        node.getAttribute("data-preview-server-tab"),
      );
    expect(webviewTabs()).toEqual(["tab_7", "tab_8"]);

    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000 - 1));
    expect(webviewTabs()).toEqual(["tab_7", "tab_8"]);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(webviewTabs()).toEqual([]);
    expect(mocks.suspendTab.mock.calls.map(([tabId]) => tabId).toSorted()).toEqual([
      historyTabId,
      previewRuntimeTabId(threadRef, "server-a", "tab_8"),
    ]);
    // Sleeping is not closing: the desktop tab and every wrapper stay where they were.
    expect(mocks.closeTab).not.toHaveBeenCalled();
    expect([...host.children].every((node, index) => node.isSameNode(wrappers[index]!))).toBe(true);

    // The server announces a tab it needs, as before an agent command.
    await act(async () => {
      applyPreviewServerEvent(threadRef, {
        type: "resized",
        threadId: threadRef.threadId,
        tabId: "tab_7",
        createdAt: "2026-01-01T00:00:04.000Z",
        serverEpoch: "server-a",
        revision: 2,
        snapshot: snapshot("tab_7", "2026-01-01T00:00:01.000Z"),
      });
    });
    expect(webviewTabs()).toEqual(["tab_7"]);
    // Its guest mounts blank so the desktop can restore the kept history in it.
    expect(host.querySelector("webview")!.getAttribute("src")).toBe(PREVIEW_RESTORE_HISTORY_SRC);

    // Showing a tab wakes it, and a shown tab never sleeps.
    const owner = Symbol("panel");
    const shownTabId = previewRuntimeTabId(threadRef, "server-a", "tab_8");
    await act(async () => {
      useBrowserSurfaceStore.getState().claim(shownTabId, owner, false);
      useBrowserSurfaceStore
        .getState()
        .present(shownTabId, owner, { x: 0, y: 0, width: 400, height: 300 }, true, 0, 30);
    });
    expect(webviewTabs()).toEqual(["tab_7", "tab_8"]);
    // Without kept history, a tab wakes on its last URL.
    expect(
      host.querySelector('webview[data-preview-server-tab="tab_8"]')!.getAttribute("src"),
    ).toBe("https://example.com/tab_8");
    await act(() => vi.advanceTimersByTimeAsync(60 * 60_000));
    expect(webviewTabs()).toEqual(["tab_8"]);
    expect([...host.children].every((node, index) => node.isSameNode(wrappers[index]!))).toBe(true);
    await act(async () => useBrowserSurfaceStore.getState().release(shownTabId, owner));
  });
});
