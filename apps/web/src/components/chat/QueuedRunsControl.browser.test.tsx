import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentThreadState } from "@t3tools/client-runtime/state/threads";
import { RunId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { createRef, Profiler, type ComponentProps } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  threadState: null as unknown as Atom.Writable<AsyncResult.AsyncResult<EnvironmentThreadState>>,
  workflow: null as unknown,
  commandResult: undefined as unknown,
  commandCalls: 0,
  lastInput: undefined as unknown,
}));

vi.mock(import("@t3tools/client-runtime/state/thread-workflows"), async (importOriginal) => ({
  ...(await importOriginal()),
  deriveThreadQueueWorkflowState: (() => state.workflow) as never,
}));

vi.mock(import("../../state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  // The linked environment is connected, but its thread is not in the loaded shell.
  useQuietThreadShell: ((target: { readonly environmentId: string } | null) =>
    target === null || target.environmentId === "environment:linked"
      ? null
      : { title: "Release lead" }) as never,
}));

vi.mock(import("../../state/environments"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentLabel: ((environmentId: string | null) =>
    environmentId === "environment:linked" ? "Linked" : null) as never,
}));

vi.mock(import("../../state/query"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentQuery: (() => ({
    data: { tasks: [{ id: "task:webhook", title: "PR dispatcher" }] },
  })) as never,
}));

// Model mention chips read the environment's provider models from its server config.
vi.mock(import("../../state/server"), async (importOriginal) => {
  const actual = await importOriginal();
  const { Atom } = await import("effect/reactivity");
  const config = Atom.make({
    environment: { platform: { os: "linux" }, capabilities: {} },
    availableEditors: [],
    settings: { providerInstances: {} },
    providers: [
      {
        instanceId: "codex",
        driver: "codex",
        displayName: "Codex",
        models: [{ slug: "gpt-6.1", name: "GPT-6.1", isCustom: false, capabilities: {} }],
      },
    ],
  });
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      configValueAtom: (() => config) as never,
    },
  };
});

// The thread detail atoms are real, fed by one state atom the test writes.
vi.mock(import("../../state/threads"), async (importOriginal) => {
  const { createEnvironmentThreadDetailAtoms, EMPTY_ENVIRONMENT_THREAD_STATE } =
    await import("@t3tools/client-runtime/state/threads");
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const Option = await import("effect/Option");
  const { makeThreadProjectionFixture } = await import("../../test-fixtures");
  state.threadState = Atom.make<AsyncResult.AsyncResult<EnvironmentThreadState>>(
    AsyncResult.success({
      ...EMPTY_ENVIRONMENT_THREAD_STATE,
      data: Option.some(makeThreadProjectionFixture()),
    }),
  ).pipe(Atom.keepAlive);
  return {
    ...(await importOriginal()),
    environmentThreadDetails: createEnvironmentThreadDetailAtoms(() => state.threadState),
  };
});

vi.mock(import("../../state/use-atom-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAtomCommand: (() => async (value: unknown) => {
    state.lastInput = value;
    state.commandCalls += 1;
    return state.commandResult;
  }) as never,
}));

vi.mock(import("../../assets/assetUrls"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAssetUrls: ((_environmentId: never, resources: ReadonlyArray<{ attachmentId: string }>) =>
    resources.map((resource) => `https://assets.test/${resource.attachmentId}`)) as never,
}));

import "~/index.css";
import { EMPTY_ENVIRONMENT_THREAD_STATE } from "@t3tools/client-runtime/state/threads";

import { act, render as renderUi } from "../../../test/render";
import { makeStreamingTimelineFixture, makeThreadProjectionFixture } from "../../test-fixtures";
import { QueuedRunsControl, type QueuedRunsControlHandle } from "./QueuedRunsControl";

function setup() {
  state.workflow = null;
  state.commandResult = undefined;
  state.commandCalls = 0;
}

const baseProps = {
  canOperateThread: true,
  environmentId: "environment:test" as never,
  optimisticMessages: [],
  threadId: "thread:test" as never,
  editingRunId: null,
  editBlockedReason: null,
  onEditQueuedRun: () => undefined,
  onCancelEdit: () => undefined,
  timestampFormat: "locale",
  onOpenThread: () => undefined,
  onImageExpand: () => undefined,
} satisfies ComponentProps<typeof QueuedRunsControl>;

async function renderQueue(props: Partial<ComponentProps<typeof QueuedRunsControl>> = {}) {
  return renderUi(<QueuedRunsControl {...baseProps} {...props} />);
}

it("does not re-render while assistant text streams into the thread", async () => {
  setup();
  state.workflow = {
    activeRun: { id: "run:active" },
    canPromoteToSteer: true,
    queuedRuns: [
      {
        run: { id: "run:queued", userMessageId: "message:queued" },
        text: "Run the tests next",
        attachments: [],
      },
    ],
  };
  const base = makeThreadProjectionFixture();
  // Each delta replaces only the streaming reply; every other item keeps its identity.
  const timeline = makeStreamingTimelineFixture().visibleTurnItems;
  const thread = (text: string, done = false) => {
    const items = timeline.map((entry) =>
      entry.item.type === "assistant_message" && entry.item.streaming
        ? {
            ...entry,
            item: done
              ? { ...entry.item, text, streaming: false, status: "completed" as const }
              : { ...entry.item, text },
          }
        : entry,
    );
    return AsyncResult.success<EnvironmentThreadState>({
      ...EMPTY_ENVIRONMENT_THREAD_STATE,
      data: Option.some({
        ...base,
        turnItems: items.map(({ item }) => item),
        visibleTurnItems: items,
      }),
    });
  };
  const registry = AtomRegistry.make();
  await using stack = new AsyncDisposableStack();
  stack.defer(() => registry.dispose());
  registry.set(state.threadState, thread("Hel"));
  let renders = 0;
  await using _screen = await renderUi(
    <RegistryContext.Provider value={registry}>
      <Profiler id="queue" onRender={() => (renders += 1)}>
        <QueuedRunsControl {...baseProps} />
      </Profiler>
    </RegistryContext.Provider>,
  );
  await expect.element(page.getByText("Run the tests next", { exact: true })).toBeVisible();
  const settled = renders;

  await act(() => registry.set(state.threadState, thread("Hello")));
  await act(() => registry.set(state.threadState, thread("Hello there")));
  expect(renders).toBe(settled);

  await act(() => registry.set(state.threadState, thread("Hello there", true)));
  expect(renders).toBeGreaterThan(settled);
});

it("keeps the send shortcut without sending while editing the first queued message", async () => {
  setup();
  const firstRunId = RunId.make("run:first");
  const secondRunId = RunId.make("run:second");
  state.workflow = {
    activeRun: { id: "run:active" },
    canPromoteToSteer: true,
    queuedRuns: [
      {
        run: { id: firstRunId, userMessageId: "message:first" },
        text: "First follow up",
        attachments: [],
        stopBlocksPromotion: false,
      },
      {
        run: { id: secondRunId, userMessageId: "message:second" },
        text: "Second follow up",
        attachments: [],
        stopBlocksPromotion: false,
      },
    ],
  };
  const ref = createRef<QueuedRunsControlHandle>();
  await using screen = await renderQueue({
    ref,
    editingRunId: firstRunId,
    pendingSteers: [
      {
        id: "pending" as never,
        role: "user",
        text: "Check this first",
        attachments: [
          { type: "image", id: "stored", name: "stored.png", mimeType: "image/png", sizeBytes: 42 },
        ],
        inputIntent: "steer",
        runId: null,
        createdAt: "2026-12-30T00:00:00Z",
        updatedAt: "2026-12-30T00:00:00Z",
        streaming: false,
      },
    ],
  });
  await expect.element(page.getByText("Steer · waiting to be read")).toBeVisible();
  await expect.element(page.getByText("Check this first")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Preview stored.png" })).toBeEnabled();

  await expect.element(page.getByText("First follow up", { exact: true })).toBeVisible();
  expect(ref.current?.steerNext(false)).toBe(true);
  expect(state.commandCalls).toBe(0);

  await screen.rerender(<QueuedRunsControl {...baseProps} ref={ref} editingRunId={secondRunId} />);
  await expect.element(page.getByText("Check this first")).not.toBeInTheDocument();
  await act(async () => {
    expect(ref.current?.steerNext(false)).toBe(true);
  });
  expect(state.commandCalls).toBe(1);
  const moveDown = page.getByRole("button", { name: "Move down" });
  await expect.element(moveDown).toBeEnabled();
  await screen.rerender(<QueuedRunsControl {...baseProps} canOperateThread={false} />);
  await expect.element(moveDown).not.toBeInTheDocument();
});

it("shows a queued code fragment with its first line's indentation", async () => {
  setup();
  const fragment = "  retries: 3\n  timeout: 30";
  state.workflow = {
    activeRun: { id: "run:active" },
    canPromoteToSteer: false,
    queuedRuns: [
      {
        run: { id: RunId.make("run:indented"), userMessageId: "message:indented" },
        text: fragment,
        attachments: [],
        stopBlocksPromotion: false,
      },
    ],
  };
  await using _screen = await renderQueue();

  const bubble = page.getByText("retries: 3", { exact: false });
  await expect.element(bubble).toBeVisible();
  expect(bubble.element().textContent).toBe(fragment);
});

it("shows model mentions in a queued message as chips", async () => {
  setup();
  state.workflow = {
    activeRun: { id: "run:active" },
    canPromoteToSteer: false,
    queuedRuns: [
      {
        run: { id: RunId.make("run:mention"), userMessageId: "message:mention" },
        text: "Compare with model:codex/gpt-6.1 next",
        attachments: [],
        stopBlocksPromotion: false,
      },
    ],
  };
  await using _screen = await renderQueue();

  await expect
    .element(page.getByRole("button", { name: "Model GPT-6.1. Show details" }))
    .toBeVisible();
  await expect
    .element(page.getByText("model:codex/gpt-6.1", { exact: false }))
    .not.toBeInTheDocument();
});

it("reaches every waiting message by page without a scrolling tray", async () => {
  setup();
  const long = `${"A long queued follow up. ".repeat(80)}The very end`;
  state.workflow = {
    activeRun: { id: "run:active" },
    canPromoteToSteer: true,
    queuedRuns: ["Alpha", "Bravo", "Charlie", long].map((text, index) => ({
      run: { id: RunId.make(`run:${index}`), userMessageId: `message:${index}` },
      text,
      attachments: [],
      stopBlocksPromotion: false,
    })),
  };
  const ref = createRef<QueuedRunsControlHandle>();
  await using screen = await renderQueue({ ref });
  const tray = screen.container.querySelector<HTMLElement>("[data-pending-tray]")!;
  expect(getComputedStyle(tray).overflowY).toBe("visible");
  expect(getComputedStyle(tray).maxHeight).toBe("none");

  await expect.element(page.getByText("Alpha", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Charlie", { exact: true })).toBeVisible();
  await expect.element(page.getByText("The very end")).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect.element(page.getByText("Alpha", { exact: true })).not.toBeInTheDocument();

  const preview = tray.querySelector("p")!;
  expect(preview.clientHeight / parseFloat(getComputedStyle(preview).lineHeight)).toBeCloseTo(4, 1);
  expect(preview.scrollHeight).toBeGreaterThan(preview.clientHeight);

  // A long message is read in full, a part at a time.
  await page.getByRole("button", { name: "Show more" }).click();
  const detail = () => tray.querySelector("p")!.textContent!;
  let read = detail();
  for (let part = 0; part < 10 && !read.endsWith("The very end"); part++) {
    await page.getByRole("button", { name: "Next page" }).last().click();
    read += detail();
  }
  expect(read).toBe(long);
  await page.getByRole("button", { name: "Show less" }).click();
  await expect.element(page.getByRole("button", { name: "Edit queued message" })).toBeVisible();
});

it("interrupts only the active turn for a confirmed pending steer and sends once", async () => {
  setup();
  const runId = RunId.make("run:active");
  state.workflow = { activeRun: { id: runId, status: "running" }, queuedRuns: [] };
  state.commandResult = { _tag: "Success", value: { sequence: 1 } };
  const steer = {
    id: "pending" as never,
    role: "user",
    text: "Please change direction",
    attachments: [
      { type: "image", id: "stored", name: "stored.png", mimeType: "image/png", sizeBytes: 42 },
    ],
    inputIntent: "steer",
    runId,
    createdAt: "2026-12-30T00:00:00Z",
    updatedAt: "2026-12-30T00:00:00Z",
    streaming: false,
  } as const;
  const action = page.getByRole("button", { name: /Interrupt.*Send now/ });
  await using screen = await renderQueue({ pendingSteers: [steer], canOperateThread: false });
  await expect.element(action).not.toBeInTheDocument();
  await screen.rerender(
    <QueuedRunsControl {...baseProps} pendingSteers={[{ ...steer, runId: null }]} />,
  );
  await expect.element(action).not.toBeInTheDocument();
  await screen.rerender(
    <QueuedRunsControl
      {...baseProps}
      pendingSteers={[steer, { ...steer, id: "other" as never, runId: null }]}
    />,
  );
  await expect.element(action).not.toBeInTheDocument();
  const batch = [
    steer,
    ...[2, 3, 4].map((n) => ({
      ...steer,
      id: `pending-${n}` as never,
      text: `More ${n}`,
      attachments: [],
    })),
  ];
  await screen.rerender(
    <QueuedRunsControl key="pick" {...baseProps} pendingSteers={batch} canPickSteer />,
  );
  const rows = screen.container.querySelectorAll("[data-user-message-intent]");
  expect(rows).toHaveLength(3);
  await expect.element(page.getByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  expect(action.first().element().textContent).toBe("Send now");
  await page
    .getByRole("button", { name: /Interrupt.*Send now/ })
    .nth(1)
    .click();
  expect(state.commandCalls).toBe(1);
  expect(state.lastInput).toMatchObject({
    input: {
      restartSteer: {
        runId,
        messageIds: batch.map((item) => item.id),
        selectedSteerId: "pending-2",
      },
      message: { text: "More 2", attachments: [] },
    },
  });
  state.commandCalls = 0;
  await screen.rerender(<QueuedRunsControl {...baseProps} pendingSteers={batch} />);
  await expect.element(action).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Next page" }).click();
  const sendAll = page.getByRole("button", { name: /Interrupt.*Send all.*4/ });
  await expect.element(sendAll).toBeVisible();
  await sendAll.click();
  await expect.element(sendAll).toBeDisabled();
  expect(state.commandCalls).toBe(1);
  expect(state.lastInput).toMatchObject({
    input: {
      dispatchMode: "restart",
      restartSteer: { runId, messageIds: batch.map((message) => message.id) },
      message: {
        text: "Please change direction\n\nMore 2\n\nMore 3\n\nMore 4",
        attachments: steer.attachments,
      },
    },
  });
  setup();
  state.workflow = { activeRun: { id: runId, status: "running" }, queuedRuns: [] };
  state.commandResult = { _tag: "Success", value: { sequence: 1 } };
  await screen.rerender(<QueuedRunsControl key="single" {...baseProps} pendingSteers={[steer]} />);
  await action.click();
  await expect.element(action).toBeDisabled();
  expect(state.commandCalls).toBe(1);
  expect(state.lastInput).toMatchObject({
    environmentId: baseProps.environmentId,
    input: {
      threadId: baseProps.threadId,
      dispatchMode: "restart",
      restartSteer: { runId, messageIds: [steer.id] },
      message: { role: "user", text: steer.text, attachments: steer.attachments },
    },
  });
});

// ChatView keys the control by thread, so leaving a thread and coming back mounts a new one.
it("keeps a thread's send in flight across thread switches without blocking the others", async () => {
  setup();
  const runId = RunId.make("run:active");
  state.workflow = { activeRun: { id: runId, status: "running" }, queuedRuns: [] };
  const steer = {
    id: "pending" as never,
    role: "user",
    text: "Please change direction",
    attachments: [],
    inputIntent: "steer",
    runId,
    createdAt: "2026-12-30T00:00:00Z",
    updatedAt: "2026-12-30T00:00:00Z",
    streaming: false,
  } as const;
  const control = (thread: string) => (
    <QueuedRunsControl
      {...baseProps}
      key={thread}
      threadId={thread as never}
      pendingSteers={[steer]}
    />
  );
  const action = page.getByRole("button", { name: /Interrupt.*Send now/ });
  const sendA = Promise.withResolvers<unknown>();
  const sendB = Promise.withResolvers<unknown>();
  const interrupted = { _tag: "Success", value: { sequence: 0 } };

  state.commandResult = sendA.promise;
  await using screen = await renderUi(control("thread:a"));
  await action.click();
  await expect.element(action).toBeDisabled();

  state.commandResult = sendB.promise;
  await screen.rerender(control("thread:b"));
  await expect.element(action).toBeEnabled();
  await action.click();
  await expect.element(action).toBeDisabled();
  expect(state.commandCalls).toBe(2);

  await screen.rerender(control("thread:a"));
  await expect.element(action).toBeDisabled();
  await act(async () => sendA.resolve(interrupted));
  await expect.element(action).toBeEnabled();

  await screen.rerender(control("thread:b"));
  await expect.element(action).toBeDisabled();
  await act(async () => sendB.resolve(interrupted));
  await expect.element(action).toBeEnabled();
  expect(state.commandCalls).toBe(2);
});
