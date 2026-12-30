import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { getMessages } from "gt-react";
import type { CSSProperties } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render, stubGlobal } from "../../../test/render";
import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { Sidebar, SidebarProvider } from "../ui/sidebar";
import { SidebarChromeFooter } from "./SidebarChrome";
import { LaunchUpdateNotice } from "./LaunchUpdateNotice";
import { SidebarUpdatePill } from "./SidebarUpdatePill";
import type { UpdateEverythingRow } from "./updateEverything.logic";

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    version: 0,
    isElectron: true,
    update: null as DesktopUpdateState | null,
    hasUpdates: false,
    providerOffers: [] as string[],
    rows: [] as ReadonlyArray<UpdateEverythingRow>,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => {
      mocks.version += 1;
      for (const listener of listeners) listener();
    },
  };
});
vi.mock("../../state/desktopUpdate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/desktopUpdate")>()),
  useDesktopUpdateState: (await import("react")).useSyncExternalStore.bind(
    null,
    mocks.subscribe,
    () => mocks.update,
  ),
}));
vi.mock("../../env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../env")>()),
  get isElectron() {
    return mocks.isElectron;
  },
}));
vi.mock("../../state/environments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/environments")>()),
  usePullRequestsSupported: () => true,
  useIssuesSupported: () => true,
}));
vi.mock("./useUpdateEverything", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useUpdateEverything: () => {
      useSyncExternalStore(mocks.subscribe, () => mocks.version);
      return {
        hasUpdates: mocks.hasUpdates,
        summary: "Update everything",
        version: null,
        providerCount: mocks.providerOffers.length,
        providerOffers: mocks.providerOffers,
        rows: mocks.rows,
        machines: [],
        restarts: [],
        uncheckedProvidersNote: null,
      };
    },
  };
});

function nightlyUpdate(releaseNotes: DesktopUpdateState["releaseNotes"]): DesktopUpdateState {
  return {
    enabled: true,
    status: "available",
    channel: "nightly",
    currentVersion: "0.0.50-nightly.1",
    hostArch: "arm64",
    appArch: "arm64",
    runningUnderArm64Translation: false,
    availableVersion: "0.0.50-nightly.2",
    downloadedVersion: null,
    releaseNotes,
    omittedReleaseCount: 0,
    downloadPercent: null,
    checkedAt: null,
    message: null,
    errorContext: null,
    canRetry: false,
  };
}

function setup(
  update: DesktopUpdateState | null,
  {
    isElectron = true,
    hasUpdates = false,
    rows = [],
  }: {
    isElectron?: boolean;
    hasUpdates?: boolean;
    rows?: ReadonlyArray<UpdateEverythingRow>;
  } = {},
) {
  mocks.isElectron = isElectron;
  mocks.update = update;
  mocks.hasUpdates = hasUpdates;
  mocks.rows = rows;
  mocks.providerOffers = [];
}

describe("SidebarUpdatePill update everything", () => {
  it("prompts once per new provider release and keeps cancellation effective", async () => {
    const current: DesktopUpdateState = {
      ...nightlyUpdate([]),
      status: "up-to-date",
      availableVersion: null,
    };
    const checkForUpdate = vi.fn(async () => ({ checked: true, state: current }));
    using _bridge = stubGlobal("desktopBridge", { checkForUpdate });
    setup(current, {
      hasUpdates: true,
      rows: [
        {
          environmentId: null,
          label: "Local",
          app: null,
          skipped: null,
          providers: ["Codex 1 → 2"],
        },
      ],
    });
    const key = "provider-offer-initial";
    mocks.providerOffers = [key];
    await using screen = await render(<SidebarUpdatePill />);
    const cancel = page.getByRole("button", { name: "Cancel" });
    await expect.element(page.getByText("Codex 1 → 2")).toBeVisible();
    expect(checkForUpdate).toHaveBeenCalledOnce();
    expect(
      document.querySelector(
        '[data-slot="alert-dialog-title"] [aria-hidden="true"] svg.lucide-circle-arrow-up',
      ),
    ).not.toBeNull();
    await expect.element(cancel).toBeVisible();
    await userEvent.click(cancel);
    mocks.notify();
    await expect.element(cancel).not.toBeInTheDocument();
    await expect.element(screen.getByRole("button", { name: "Update everything" })).toBeVisible();
    mocks.providerOffers = [key, "provider-offer-next"];
    mocks.notify();
    await expect.element(cancel).toBeVisible();
  });

  it("checks this app too when it has no update on offer", async () => {
    const upToDate: DesktopUpdateState = {
      ...nightlyUpdate([]),
      status: "up-to-date",
      availableVersion: null,
    };
    const checkForUpdate = vi.fn(async () => ({ checked: true, state: upToDate }));
    using _bridge = stubGlobal("desktopBridge", { checkForUpdate });
    setup(upToDate, { hasUpdates: true });
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));

    await expect.element(page.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(checkForUpdate).toHaveBeenCalledOnce();
  });

  it("avoids an empty 0-machine table and disables Update when only skipped machines remain", async () => {
    setup(null, {
      hasUpdates: true,
      rows: [
        {
          environmentId: null,
          label: "Remote box",
          app: null,
          skipped: "not connected",
          providers: [],
        },
      ],
    });
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Update everything" }));

    await expect.element(page.getByText("Nothing to update")).toBeVisible();
    await expect.element(page.getByText("1 skipped")).toBeVisible();
    await expect.element(page.getByText("Update 0 machines?")).not.toBeInTheDocument();
    await expect.element(page.getByRole("table")).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Update", exact: true })).toBeDisabled();
  });

  it("still surfaces the update button for remote or provider updates when desktop updates are disabled", async () => {
    const disabled: DesktopUpdateState = {
      ...nightlyUpdate([]),
      enabled: false,
      status: "disabled",
      availableVersion: null,
      message: "Automatic updates on Linux require the AppImage or the .deb package.",
    };
    const checkForUpdate = vi.fn(async () => ({ checked: false, state: disabled }));
    using _bridge = stubGlobal("desktopBridge", { checkForUpdate });
    setup(disabled, { isElectron: true, hasUpdates: true });
    await using screen = await render(<SidebarUpdatePill />);

    const button = screen.getByRole("button", { name: "Update everything" });
    await expect.element(button).toBeVisible();
    await userEvent.click(button);

    await expect.element(page.getByRole("button", { name: "Cancel" })).toBeVisible();
    expect(checkForUpdate).not.toHaveBeenCalled();
  });
});

describe("staged Nightly restart", () => {
  const version = "0.1.19-nightly.20261230.81";
  it("asks inside R3 before invoking the legacy staged installer", async () => {
    const installUpdate = vi.fn(async () => ({ accepted: false }));
    using _bridge = stubGlobal("desktopBridge", {
      installUpdate,
      getLocalEnvironmentEnabled: () => false,
      getLocalEnvironmentBootstraps: () => [],
    });
    setup({ ...nightlyUpdate([]), launchUpdateVersion: version });
    await using screen = await render(<LaunchUpdateNotice />);
    const row = screen.getByRole("button", { name: /Update ready/ });
    const modal = page.getByRole("alertdialog");
    const trigger = row.element();
    await row.hover();
    expect(getComputedStyle(row.element()).cursor).toBe("pointer");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    await row.click();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(installUpdate).not.toHaveBeenCalled();
    expect(modal.element().textContent).toContain("interrupt");
    await modal.getByRole("button", { name: "Cancel" }).click();
    expect(installUpdate).not.toHaveBeenCalled();
    await row.click();
    await modal.getByRole("button", { name: "Restart now" }).click();
    expect(installUpdate).toHaveBeenCalledExactlyOnceWith(version);
    await expect.element(screen.getByRole("alert")).toBeVisible();
  });
  it("opens a startup offer once and dismisses it without scheduling an install", async () => {
    const restartAfterAgents = vi.fn();
    using _bridge = stubGlobal("desktopBridge", {
      restartAfterAgents,
      getLocalEnvironmentEnabled: () => false,
      getLocalEnvironmentBootstraps: () => [],
    });
    setup({ ...nightlyUpdate([]), launchUpdateVersion: version, launchUpdateAtStartup: true });
    await using screen = await render(<LaunchUpdateNotice />);
    const modal = page.getByRole("alertdialog");
    await expect.element(modal).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(modal).not.toBeInTheDocument();
    mocks.notify();
    await expect.element(screen.getByRole("button", { name: /Update ready/ })).toBeEnabled();
    expect(restartAfterAgents).not.toHaveBeenCalled();
  });
  it("offers an immediate restart even with active agents and never schedules a wait", async () => {
    const restartStagedNow = vi.fn(async () => ({ accepted: false }));
    const restartAfterAgents = vi.fn();
    using _bridge = stubGlobal("desktopBridge", {
      restartStagedNow,
      restartAfterAgents,
      getLocalEnvironmentEnabled: () => false,
      getLocalEnvironmentBootstraps: () => [],
    });
    setup({ ...nightlyUpdate([]), launchUpdateVersion: version, launchWaitingForWork: true });
    await using screen = await render(<LaunchUpdateNotice />);
    await screen.getByRole("button", { name: /Update ready/ }).click();
    const modal = page.getByRole("alertdialog");
    await expect.element(modal).toBeVisible();
    expect(modal.element().textContent).toContain("interrupt");
    await modal.getByRole("button", { name: "Restart now" }).click();
    expect(restartStagedNow).toHaveBeenCalledExactlyOnceWith(version);
    expect(restartAfterAgents).not.toHaveBeenCalled();
    await expect.element(screen.getByRole("alert")).toBeVisible();
  });
  it("confirms in R3, then waits inline without a second prompt", async () => {
    const job = Promise.withResolvers<{ accepted: boolean }>();
    const restartAfterAgents = vi.fn(() => job.promise);
    const installUpdate = vi.fn();
    using _bridge = stubGlobal("desktopBridge", {
      restartAfterAgents,
      installUpdate,
      getLocalEnvironmentEnabled: () => false,
      getLocalEnvironmentBootstraps: () => [],
    });
    setup({ ...nightlyUpdate([]), launchUpdateVersion: version });
    await using screen = await render(<LaunchUpdateNotice />);
    const row = screen.getByRole("button", { name: /Update ready to install/ });
    await row.click();
    const modal = page.getByRole("alertdialog");
    await expect.element(modal).toBeVisible();
    expect(modal.element().textContent).toContain(version);
    expect(modal.element().textContent).toContain("24 hours");
    expect(modal.element().textContent).toContain("1–2 minutes");
    await modal.getByRole("button", { name: "Cancel" }).click();
    await expect.element(modal).not.toBeInTheDocument();
    expect(restartAfterAgents).not.toHaveBeenCalled();
    await row.click();
    await modal.getByRole("button", { name: "Restart to update" }).click();
    await expect.element(modal).not.toBeInTheDocument();
    await expect.element(screen.getByRole("status")).toBeVisible();
    await expect.element(screen.getByRole("button")).toBeDisabled();
    expect(restartAfterAgents).toHaveBeenCalledExactlyOnceWith(version);
    expect(installUpdate).not.toHaveBeenCalled();
    job.resolve({ accepted: false });
    await expect.element(screen.getByRole("alert")).toBeVisible();
    await expect.element(row).toBeEnabled();
  });
});

describe("SidebarUpdatePill install", () => {
  it("moves the release notes into the install dialog when a screen reader opens it", async () => {
    using _bridge = stubGlobal("desktopBridge", { getLocalEnvironmentBootstraps: () => [] });
    setup({
      ...nightlyUpdate([
        { version: "0.0.50-nightly.2", items: ["Faster sidebar scrolling."], totalItems: 1 },
      ]),
      status: "downloaded",
      downloadedVersion: "0.0.50-nightly.2",
    });
    await using screen = await render(
      <>
        <SidebarUpdatePill />
        <ConfirmDialogHost />
      </>,
    );
    // Already loaded in the running app, where the dialog takes focus right after the press.
    await getMessages();
    await userEvent.tab();
    await expect.element(page.getByText("Faster sidebar scrolling.")).toBeVisible();

    // Screen readers turn Enter into a whole pointer press. Base UI ignores focus moves until its
    // 0 ms pointerdown timer fires, and in the app the dialog takes focus before that.
    const setTimeout = window.setTimeout;
    using _timers = vi
      .spyOn(window, "setTimeout")
      .mockImplementation(((run: () => void, ms?: number) =>
        setTimeout(run, ms || 250)) as typeof window.setTimeout);
    const button = screen.getByRole("button", { name: /restart and install/ }).element();
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
    button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail: 1 }));
    button.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, detail: 1 }));
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));

    await expect.element(page.getByRole("button", { name: "Confirm" })).toHaveFocus();
    const notes = page.getByText("Faster sidebar scrolling.");
    await expect
      .element(
        page
          .getByRole("region", { name: "Update release notes" })
          .getByText("Faster sidebar scrolling."),
      )
      .toBeVisible();
    await expect.element(notes).toHaveLength(1);
  });
});

describe("SidebarChromeFooter at the narrowest sidebar", () => {
  it.each([
    ["one update button", "up-to-date", 6],
    ["the manual update notice and Update everything", "manual", 7],
  ] as const)("keeps every button inside with %s", async (_, status, count) => {
    await page.viewport(1280, 800);
    setup({ ...nightlyUpdate([]), status }, { hasUpdates: true });
    await using screen = await render(
      <SidebarProvider style={{ "--sidebar-width": "13rem" } as CSSProperties}>
        <Sidebar>
          <SidebarChromeFooter isElectron />
        </Sidebar>
      </SidebarProvider>,
    );
    const last = screen.getByRole("button", { name: "Update everything" });
    await expect.element(last).toBeVisible();
    const footer = last.element().closest('[data-sidebar="footer"]')!;
    expect(footer.querySelectorAll("button")).toHaveLength(count);
    expect(last.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      footer.getBoundingClientRect().right,
    );
  });
});
