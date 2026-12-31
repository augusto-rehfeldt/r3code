import { selectMessageImageResources } from "../../session-logic";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  deriveThreadQueueWorkflowState,
  queuedRunMoves,
  runStopRequested,
} from "@t3tools/client-runtime/state/thread-workflows";
import {
  assistantCitationsToPlainText,
  collectAssistantCitations,
} from "@t3tools/shared/assistantCitations";
import { collectModelMentionsOutsideCodeBlocks } from "@t3tools/client-runtime/composer-model-mentions";
import { isSlashCommand } from "@t3tools/shared/composerTrigger";
import {
  isAttachmentOnlyBootstrapPrompt,
  replaceComposerContextReferences,
} from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import type { EnvironmentId, MessageId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ChatAttachment as ContractChatAttachment } from "@t3tools/contracts/chatAttachment";
import type { KeybindingShortcut } from "@t3tools/contracts/keybindings";
import { parseGoalCommand } from "@t3tools/contracts/orchestrationV2";
import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpIcon,
  CalendarClockIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  Clock3Icon,
  MessagesSquareIcon,
  PencilIcon,
  XIcon,
} from "lucide-react";
import * as DateTime from "effect/DateTime";
import { msg, T, useGT, useMessages, plural, part } from "gt-react";
import { errorDisplayMessage, thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  useImperativeHandle,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from "react";

import { useAssetUrls } from "../../assets/assetUrls";
import { threadEnvironment } from "../../state/threads";
import { useQuietThreadProjection } from "../../state/entities";
import { useThreadTitle } from "../../state/threadTitles";
import { messageSenderReference, threadReferenceRef } from "@t3tools/client-runtime/thread-origin";
import { useAtomCommand } from "../../state/use-atom-command";
import { isImageAttachment, type ChatImageAttachment, type ChatMessage } from "../../types";
import { cn, newMessageId } from "~/lib/utils";
import { markdownProseDirection } from "~/textDirection";
import { trimMessageText } from "@t3tools/shared/model";
import { formatShortcutKeyParts, formatShortcutLabel } from "../../keybindings";
import { Button, InlineButton } from "../ui/button";
import { Kbd, KbdGroup } from "../ui/kbd";
import { toastManager } from "../ui/toast";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { AssistantCitationChip } from "./AssistantCitationChip";
import { GuestMessageName } from "./guestMessageStyle";
import { ModelMentionChip } from "./ModelMentionChip";
import { TimelineRowTimestamp } from "./TimelineRowParts";
import { FoldedMessageHeader, useScheduledTaskTitle } from "./TimelineUserMessageRow";
import { observeResize } from "~/lib/observeResize";
import { buildExpandedImagePreview, type ExpandedImagePreview } from "./ExpandedImagePreview";

export interface EditQueuedRunRequest {
  readonly runId: RunId;
  readonly messageId: MessageId;
  readonly text: string;
  readonly attachments: ReadonlyArray<ContractChatAttachment>;
}

// The tray never scrolls: waiting messages and long texts are read a page at a time.
const TRAY_PAGE_ROWS = 3;
const TEXT_PAGE_CHARS = 500;
const TEXT_PAGE_LINES = 6;
export interface QueuedRunsControlHandle {
  steerNext: (repeat: boolean) => boolean;
  editLatest: (repeat: boolean) => boolean;
}

type ThreadQueueProjection = Parameters<typeof deriveThreadQueueWorkflowState>[0];

// Commands in flight by thread. They outlive the control, which is remounted for each thread.
const pendingRuns = new Map<string, RunId>();
const pendingRunListeners = new Set<() => void>();
const subscribePendingRuns = (listener: () => void) => {
  pendingRunListeners.add(listener);
  return () => void pendingRunListeners.delete(listener);
};

/** Runs one queue command per thread at a time; does nothing while another is in flight. */
async function runPending<A>(threadKey: string, runId: RunId, command: () => Promise<A>) {
  if (pendingRuns.has(threadKey)) return undefined;
  pendingRuns.set(threadKey, runId);
  for (const listener of pendingRunListeners) listener();
  try {
    return await command();
  } finally {
    pendingRuns.delete(threadKey);
    for (const listener of pendingRunListeners) listener();
  }
}

export function QueuedRunsControl({
  ref,
  ...props
}: {
  readonly ref?: Ref<QueuedRunsControlHandle>;
  readonly canOperateThread: boolean;
  readonly canPickSteer?: boolean;
  readonly steerShortcut?: KeybindingShortcut | null;
  readonly editShortcutLabel?: string | null;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly pendingSteers?: ReadonlyArray<ChatMessage>;
  readonly optimisticMessages: ReadonlyArray<
    Pick<ChatMessage, "id" | "inputIntent" | "text" | "attachments">
  >;
  readonly editingRunId: RunId | null;
  readonly isSavingEdit?: boolean;
  /** Set while something else holds the composer, such as an open question. */
  readonly workspaceMissing?: boolean;
  readonly editBlockedReason: string | null;
  readonly onEditQueuedRun: (request: EditQueuedRunRequest) => void;
  readonly onCancelEdit: () => void;
  readonly timestampFormat: TimestampFormat;
  readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
  readonly onImageExpand: (preview: ExpandedImagePreview) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const steerShortcutLabel = props.steerShortcut ? formatShortcutLabel(props.steerShortcut) : null;
  const steerShortcutKeyParts = props.steerShortcut
    ? formatShortcutKeyParts(props.steerShortcut)
    : null;
  const projection = useQuietThreadProjection(
    scopeThreadRef(props.environmentId, props.threadId),
  )?.projection;
  const restart = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [restartedIds, setRestartedIds] = useState<ReadonlyArray<MessageId>>([]);
  const promote = useAtomCommand(threadEnvironment.promoteQueuedRun);
  const resume = useAtomCommand(threadEnvironment.resumeThreadQueue);
  const cancel = useAtomCommand(threadEnvironment.cancelQueuedRun);
  const reorder = useAtomCommand(threadEnvironment.reorderQueuedRun);
  const [page, setPage] = useState(0);
  const threadKey = scopedThreadKey(props);
  const busyRunId = useSyncExternalStore(
    subscribePendingRuns,
    () => pendingRuns.get(threadKey) ?? null,
  );
  // Run-only acknowledgements can resurrect pending rows after cancellation or startup.
  const acknowledgedMessageIds = new Set((projection?.messages ?? []).map((message) => message.id));
  const workflow = projection ? deriveThreadQueueWorkflowState(projection, messages) : null;
  const queued = workflow?.queuedRuns ?? [];
  const activeRun = workflow?.activeRun ?? null;
  const steers = props.pendingSteers ?? [];
  const resources = [
    ...steers.flatMap((message) => selectMessageImageResources(message.attachments)),
    ...queued.flatMap((item) => selectMessageImageResources(item.attachments)),
  ];
  const urls = useAssetUrls(props.environmentId, resources);
  const canSendRun = (startsOwnTurn: boolean, stopBlocksPromotion = false) =>
    !props.workspaceMissing &&
    (workflow?.canSendNow === true ||
      (workflow?.canPromoteToSteer === true &&
        !stopBlocksPromotion &&
        (!startsOwnTurn || workflow.promoteSkipsCompaction === true)));
  const queuedImageUrlById = new Map(
    urls.flatMap((url, index) => {
      const resource = resources[index];
      return url && resource ? [[resource.attachmentId, url] as const] : [];
    }),
  );
  const thumbnails = (attachments: ChatMessage["attachments"]) =>
    (attachments ?? []).filter(isImageAttachment).map<ChatImageAttachment>((attachment) => {
      const previewUrl = attachment.previewUrl ?? queuedImageUrlById.get(attachment.id);
      return { ...attachment, type: "image", ...(previewUrl ? { previewUrl } : {}) };
    });
  const optimisticQueued = props.optimisticMessages.filter(
    (message) => message.inputIntent === "queued_turn" && !acknowledgedMessageIds.has(message.id),
  );
  const items = [
    ...queued.map(({ run, text, attachments, context, message }, serverIndex) => ({
      key: run.id,
      message,
      runId: run.id,
      messageId: run.userMessageId,
      startsOwnTurn: queued[serverIndex]!.startsOwnTurn,
      stopBlocksPromotion: queued[serverIndex]!.stopBlocksPromotion,
      serverIndex,
      text,
      // A guest's message keeps the guest's words; the owner can cancel it, not rewrite it.
      editable: context?.guest === undefined,
      attachments,
      thumbnails: thumbnails(attachments),
      pending: false,
    })),
    ...optimisticQueued.map((message) => ({
      key: message.id,
      message: undefined,
      runId: null,
      messageId: null,
      startsOwnTurn: false,
      stopBlocksPromotion: false,
      serverIndex: null,
      text: message.text,
      editable: true,
      attachments: [] as ReadonlyArray<ContractChatAttachment>,
      thumbnails: (message.attachments ?? []).filter(isImageAttachment),
      pending: true,
    })),
  ];

  // Interrupting drops unread steers, including those on other tray pages.
  const restartable =
    props.canOperateThread &&
    !props.workspaceMissing &&
    projection &&
    activeRun?.status === "running" &&
    steers.length > 0 &&
    !runStopRequested(projection, activeRun.id) &&
    steers.every(
      (message) =>
        message.runId === activeRun.id &&
        !message.context?.guest &&
        !message.senderThreadId &&
        !message.scheduledTaskId,
    );
  const alreadySent = steers.some((message) => restartedIds.includes(message.id));

  const restartWithSteers = async (selected?: ChatMessage) => {
    if (!restartable || !projection || !activeRun || alreadySent) return;
    const messageIds = steers.map((message) => message.id);
    const batch = selected ? [selected] : steers;
    const contexts = batch.flatMap((message) => message.context ?? []);
    const context = contexts.at(-1);
    const records = contexts.flatMap((value) => value.records);
    const attachments = batch.flatMap((message) => message.attachments ?? []);
    const text = batch
      .map((message) => message.text)
      .filter((value) => !isAttachmentOnlyBootstrapPrompt(value))
      .join("\n\n");
    const result = await runPending(threadKey, activeRun.id, () =>
      restart({
        environmentId: props.environmentId,
        input: {
          threadId: props.threadId,
          runtimeMode: projection.thread.runtimeMode,
          interactionMode: projection.thread.interactionMode,
          dispatchMode: "restart",
          restartSteer: {
            runId: activeRun.id,
            messageIds,
            ...(selected ? { selectedSteerId: selected.id } : {}),
          },
          message: {
            messageId: newMessageId(),
            role: "user",
            text: text || batch[0]!.text,
            attachments: [...new Map(attachments.map((file) => [file.id, file])).values()],
            ...(context
              ? {
                  context: {
                    ...context,
                    records: [
                      ...new Map(records.map((record) => [record.contextId, record])).values(),
                    ],
                  },
                }
              : {}),
          },
        },
      }),
    );
    if (!result) return;
    if (result._tag === "Success") {
      if (result.value.sequence !== 0) setRestartedIds(messageIds);
    } else if (!isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title: messages(msg("Could not send queued message")),
        description:
          errorDisplayMessage(squashAtomCommandFailure(result), messages) ??
          messages(msg("An error occurred.")),
      });
    }
  };

  const sendQueuedMessage = async (queuedRunId: RunId) => {
    const startsOwnTurn = queued.some(
      (entry) => entry.run.id === queuedRunId && entry.startsOwnTurn,
    );
    if (!canSendRun(startsOwnTurn)) return;
    const result = await runPending(threadKey, queuedRunId, async () =>
      workflow?.canSendNow
        ? await resume({
            environmentId: props.environmentId,
            input: { threadId: props.threadId, runId: queuedRunId },
          })
        : activeRun !== null
          ? await promote({
              environmentId: props.environmentId,
              input: { threadId: props.threadId, queuedRunId, targetRunId: activeRun.id },
            })
          : null,
    );
    if (result?._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: messages(msg("Could not send queued message")),
        description:
          error instanceof Error
            ? (thrownErrorMessage(error, messages) ?? error.message)
            : messages(msg("An error occurred.")),
      });
    }
  };

  useImperativeHandle(ref, () => ({
    steerNext(repeat) {
      const next = queued[0];
      if (!next) return optimisticQueued.length > 0;
      // Keep the chord whenever a queued head exists, even if blocked or being edited,
      // so it cannot fall through to submit the composer draft or insert a line break.
      if (
        next.run.id === props.editingRunId ||
        !canSendRun(next.startsOwnTurn, next.stopBlocksPromotion)
      ) {
        return true;
      }
      if (!repeat && busyRunId === null) void sendQueuedMessage(next.run.id);
      return true;
    },
    // Leave the key to caret navigation while editing.
    editLatest(repeat) {
      const latest = queued.at(-1);
      if (
        !latest ||
        latest.context?.guest !== undefined ||
        props.editingRunId !== null ||
        props.isSavingEdit === true ||
        props.editBlockedReason !== null ||
        busyRunId !== null
      ) {
        return false;
      }
      if (!repeat) {
        setPage(Math.floor((steers.length + items.length - 1) / TRAY_PAGE_ROWS));
        props.onEditQueuedRun({
          runId: latest.run.id,
          messageId: latest.run.userMessageId,
          text: latest.text,
          attachments: latest.attachments,
        });
      }
      return true;
    },
  }));

  if (items.length === 0 && steers.length === 0) return null;

  const remove = async (runId: RunId) => {
    await runPending(threadKey, runId, () =>
      cancel({
        environmentId: props.environmentId,
        input: { threadId: props.threadId, runId },
      }),
    );
  };

  const pageCount = Math.ceil((steers.length + items.length) / TRAY_PAGE_ROWS);
  const currentPage = Math.min(page, pageCount - 1);
  const pageStart = currentPage * TRAY_PAGE_ROWS;
  const pageEnd = pageStart + TRAY_PAGE_ROWS;
  const visibleSteers = steers.slice(pageStart, pageEnd);
  const queueStart = Math.max(0, pageStart - steers.length);
  const visibleItems = items.slice(queueStart, Math.max(0, pageEnd - steers.length));

  const move = async (runId: RunId, beforeRunId: RunId | null, toIndex: number) => {
    // Follow the moved message onto its new page.
    setPage(Math.floor((steers.length + toIndex) / TRAY_PAGE_ROWS));
    const result = await runPending(threadKey, runId, () =>
      reorder({
        environmentId: props.environmentId,
        input: { threadId: props.threadId, runId, beforeRunId },
      }),
    );
    if (result?._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({
        type: "error",
        title:
          errorDisplayMessage(squashAtomCommandFailure(result), messages) ??
          messages(msg("An error occurred.")),
      });
    }
  };

  const queue = (
    <section
      aria-label={gt`${plural(
        { count: items.length },
        {
          one: part`${{ count: items.length }} queued message`,
          other: part`${{ count: items.length }} queued messages`,
        },
      )}`}
      data-thread-queue="true"
      className="relative mx-auto flex w-full max-w-(--chat-content-max-width) flex-col"
    >
      <ol className="flex flex-col gap-1">
        {visibleItems.map((item, pageIndex) => {
          const position = queueStart + pageIndex;
          const previewText = isAttachmentOnlyBootstrapPrompt(item.text)
            ? ""
            : trimMessageText(
                composerFileLinksToPlainText(
                  replaceComposerContextReferences(item.text, (reference) => reference.label),
                ),
              );
          const isEditing = item.runId !== null && item.runId === props.editingRunId;
          // The server decides on the agent's text, and a goal command can stop the turn.
          const sentText = {
            text: item.message?.text ?? item.text,
            attachments: item.attachments,
          };
          const movesCommandFirst = isSlashCommand(sentText) && parseGoalCommand(sentText) === null;
          return (
            <li
              key={item.key}
              aria-label={gt`Queued message ${{ position: position + 1 }} of ${{ total: items.length }}, not sent`}
              aria-posinset={position + 1}
              aria-setsize={items.length}
              aria-current={isEditing ? "true" : undefined}
              className="group/queued relative flex w-full flex-col rounded-lg bg-muted/40 py-1 pe-1 ps-7"
            >
              <span className="absolute start-1.5 top-1.5 flex size-5 items-center justify-center rounded-full bg-muted text-2xs tabular-nums text-muted-foreground">
                {position + 1}
              </span>
              <QueuedMessage
                environmentId={props.environmentId}
                message={item.message}
                previewText={previewText}
                thumbnails={item.thumbnails}
                isEditing={isEditing}
                timestampFormat={props.timestampFormat}
                onOpenThread={props.onOpenThread}
                onImageExpand={props.onImageExpand}
              >
                {props.canOperateThread &&
                item.serverIndex !== null &&
                queued.length > 1 &&
                !isEditing ? (
                  <span className="flex opacity-0 transition-opacity duration-200 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/queued:opacity-100">
                    {queuedRunMoves(queued, item.serverIndex, messages).map(
                      ({ id, title, beforeRunId }) => (
                        <SharedTooltipTrigger
                          key={id}
                          render={
                            <Button
                              size="icon-xs"
                              variant="ghost-muted"
                              aria-label={title}
                              disabled={busyRunId !== null || beforeRunId === undefined}
                              onClick={() => {
                                if (item.runId === null || beforeRunId === undefined) return;
                                void move(
                                  item.runId,
                                  beforeRunId,
                                  position + (id === "moveUp" ? -1 : 1),
                                );
                              }}
                            />
                          }
                          label={title}
                        >
                          {id === "moveUp" ? <ChevronUpIcon /> : <ChevronDownIcon />}
                        </SharedTooltipTrigger>
                      ),
                    )}
                  </span>
                ) : null}
                {canSendRun(item.startsOwnTurn, item.stopBlocksPromotion) && !isEditing ? (
                  <>
                    <SharedTooltipTrigger
                      render={<span className="flex shrink-0" />}
                      label={
                        item.serverIndex === 0 && steerShortcutLabel
                          ? workflow?.canSendNow
                            ? gt`Start a turn with this message (${{ shortcut: steerShortcutLabel }})`
                            : workflow?.promoteSkipsCompaction
                              ? gt`Skip compaction and send this message (${{ shortcut: steerShortcutLabel }})`
                              : movesCommandFirst
                                ? gt`Move this command to the front of the queue (${{ shortcut: steerShortcutLabel }})`
                                : gt`Send into the current turn (${{ shortcut: steerShortcutLabel }})`
                          : workflow?.canSendNow
                            ? gt`Start a turn with this message`
                            : workflow?.promoteSkipsCompaction
                              ? gt`Skip compaction and send this message`
                              : movesCommandFirst
                                ? gt`Move this command to the front of the queue`
                                : gt`Send into the current turn`
                      }
                    >
                      <Button
                        size="xs"
                        variant="ghost-muted"
                        disabled={item.runId === null || busyRunId !== null}
                        onClick={() => {
                          if (item.runId !== null) {
                            void sendQueuedMessage(item.runId);
                          }
                        }}
                      >
                        <ArrowUpIcon />
                        <T>Send now</T>
                        {item.serverIndex === 0 && steerShortcutKeyParts ? (
                          <span aria-hidden className="inline-flex pointer-coarse:hidden">
                            <KbdGroup>
                              {steerShortcutKeyParts.map((part, index) => (
                                <Kbd
                                  key={index === steerShortcutKeyParts.length - 1 ? "key" : part}
                                >
                                  {part === "Enter" ? "\u21b5" : part}
                                </Kbd>
                              ))}
                            </KbdGroup>
                          </span>
                        ) : null}
                      </Button>
                    </SharedTooltipTrigger>
                  </>
                ) : null}
                {item.pending ? (
                  <span className="flex items-center gap-1 px-1">
                    <Clock3Icon aria-hidden className="size-3" />
                    <T>Saving</T>
                  </span>
                ) : null}
                {isEditing ? (
                  <>
                    <span className="px-1 text-foreground">
                      <T>Editing in the composer</T>
                    </span>
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label={gt`Cancel editing queued message`}
                      disabled={props.isSavingEdit === true}
                      onClick={props.onCancelEdit}
                    >
                      <T>Cancel</T>
                    </Button>
                  </>
                ) : (
                  <>
                    {/* The span keeps the tooltip, and its reason, on a disabled button. */}
                    <SharedTooltipTrigger
                      render={<span className="flex shrink-0" />}
                      label={
                        props.editBlockedReason ??
                        (item.serverIndex === queued.length - 1 && props.editShortcutLabel
                          ? gt`Edit in the composer (${{ shortcut: props.editShortcutLabel }})`
                          : gt`Edit in the composer`)
                      }
                    >
                      <Button
                        size="icon-xs"
                        variant="ghost-muted"
                        aria-label={gt`Edit queued message`}
                        disabled={
                          item.runId === null ||
                          !item.editable ||
                          busyRunId !== null ||
                          props.isSavingEdit === true ||
                          props.editBlockedReason !== null
                        }
                        onClick={() => {
                          if (item.runId !== null && item.messageId !== null) {
                            props.onEditQueuedRun({
                              runId: item.runId,
                              messageId: item.messageId,
                              text: item.text,
                              attachments: item.attachments,
                            });
                          }
                        }}
                      >
                        <PencilIcon />
                      </Button>
                    </SharedTooltipTrigger>
                    <SharedTooltipTrigger
                      render={
                        <Button
                          size="icon-xs"
                          variant="ghost-muted"
                          aria-label={gt`Remove queued message`}
                          disabled={item.runId === null || busyRunId !== null}
                          onClick={() => {
                            if (item.runId !== null) void remove(item.runId);
                          }}
                        />
                      }
                      label={
                        <>
                          <T>Remove from queue</T>
                        </>
                      }
                    >
                      <XIcon />
                    </SharedTooltipTrigger>
                  </>
                )}
              </QueuedMessage>
            </li>
          );
        })}
      </ol>
    </section>
  );

  return (
    <div
      data-pending-tray
      className="mb-1.5 space-y-1.5 rounded-xl border border-border/70 bg-background p-1.5"
    >
      {items.length > 0 || pageCount > 1 ? (
        <div className="flex items-center justify-between gap-2 px-1.5">
          <span className="text-xs font-medium text-muted-foreground" aria-live="polite">
            {items.length > 0
              ? gt`${plural(
                  { count: items.length },
                  {
                    one: part`${{ count: items.length }} queued`,
                    other: part`${{ count: items.length }} queued`,
                  },
                )}`
              : null}
          </span>
          {pageCount > 1 ? (
            <Pager page={currentPage} pageCount={pageCount} onPageChange={setPage} />
          ) : null}
        </div>
      ) : null}
      {visibleSteers.length > 0 ? (
        <section className="rounded-lg border-s-2 border-info/55 bg-info/5 px-2 py-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2 ps-1 text-xs font-medium text-info-foreground">
            <span>{gt`Steer · waiting to be read`}</span>
            {restartable && steers.length > 1 ? (
              <Button
                size="xs"
                variant="ghost"
                disabled={busyRunId !== null || alreadySent}
                onClick={() => void restartWithSteers()}
                aria-label={`${gt`Interrupt`} · ${gt`Send all`} (${steers.length})`}
              >
                {gt`Interrupt`} · <T>Send all</T> ({steers.length})
              </Button>
            ) : null}
          </div>
          <div className="divide-y divide-border/60">
            {visibleSteers.map((message, index) => (
              <div
                key={message.id}
                data-user-message-intent={message.inputIntent}
                className="group/queued flex min-w-0 flex-col py-0.5"
              >
                <QueuedMessage
                  environmentId={props.environmentId}
                  message={message}
                  compact={steers.length > 1}
                  previewText={
                    isAttachmentOnlyBootstrapPrompt(message.text)
                      ? ""
                      : composerFileLinksToPlainText(
                          replaceComposerContextReferences(
                            message.text,
                            (reference) => reference.label,
                          ),
                        )
                  }
                  thumbnails={thumbnails(message.attachments)}
                  isEditing={false}
                  timestampFormat={props.timestampFormat}
                  onOpenThread={props.onOpenThread}
                  onImageExpand={props.onImageExpand}
                >
                  {(message.attachments ?? [])
                    .filter((attachment) => !isImageAttachment(attachment))
                    .map((attachment) => (
                      <span key={attachment.id} className="truncate">
                        {attachment.name}
                      </span>
                    ))}
                  {restartable && (steers.length === 1 || props.canPickSteer) ? (
                    <Button
                      size="xs"
                      variant="outline"
                      aria-label={`${gt`Interrupt`} · ${gt`Send now`} (${pageStart + index + 1})`}
                      disabled={busyRunId !== null || alreadySent}
                      onClick={() =>
                        void restartWithSteers(steers.length > 1 ? message : undefined)
                      }
                    >
                      {gt`Send now`}
                    </Button>
                  ) : null}
                </QueuedMessage>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {items.length > 0 ? queue : null}
    </div>
  );
}

type QueuedRunMessage = NonNullable<ThreadQueueProjection["messages"][number]>;

function textPageBounds(text: string, chips: ReadonlyArray<{ start: number; end: number }>) {
  const bounds = [0];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + TEXT_PAGE_CHARS, text.length);
    let lines = 0;
    for (let i = text.indexOf("\n", start); i !== -1 && i < end; i = text.indexOf("\n", i + 1)) {
      if (++lines === TEXT_PAGE_LINES) end = i + 1;
    }
    if (end < text.length && lines < TEXT_PAGE_LINES) {
      const wordEnd = text.lastIndexOf(" ", end - 1) + 1;
      if (wordEnd > start) end = wordEnd;
    }
    const split = chips.find((chip) => chip.start < end && chip.end > end);
    if (split) end = split.start > start ? split.start : split.end;
    bounds.push(end);
    start = end;
  }
  return bounds.length > 1 ? bounds : [0, 0];
}

function Pager(props: {
  readonly page: number;
  readonly pageCount: number;
  readonly onPageChange: (page: number) => void;
}) {
  const gt = useGT();
  return (
    <span className="flex items-center justify-end gap-1 text-xs tabular-nums text-muted-foreground">
      {([-1, 1] as const).map((step) => (
        <Button
          key={step}
          size="icon-xs"
          variant="ghost-muted"
          className={step === -1 ? "-order-1" : "order-1"}
          aria-label={step === -1 ? gt`Previous page` : gt`Next page`}
          disabled={props.page + step < 0 || props.page + step >= props.pageCount}
          // Keep the composer focused; keyboard activation still works.
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => props.onPageChange(props.page + step)}
        >
          {step === -1 ? <ChevronLeftIcon /> : <ChevronRightIcon />}
        </Button>
      ))}
      {props.page + 1} / {props.pageCount}
    </span>
  );
}

function QueuedMessageText(props: {
  readonly text: string;
  readonly environmentId: EnvironmentId;
  readonly collapsible: boolean;
}) {
  const { text } = props;
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);
  const expanded = !props.collapsible || open;
  const chips: Array<{ start: number; end: number; node: ReactNode }> = [];
  for (const { citation, start, end } of collectAssistantCitations(text)) {
    chips.push({ start, end, node: <AssistantCitationChip key={start} citation={citation} /> });
  }
  for (const mention of collectModelMentionsOutsideCodeBlocks(text)) {
    chips.push({
      start: mention.start,
      end: mention.end,
      node: (
        <ModelMentionChip
          key={mention.start}
          environmentId={props.environmentId}
          instanceId={mention.instanceId}
          model={mention.model}
          source={mention.source}
        />
      ),
    });
  }
  const [page, setPage] = useState(0);
  const sorted = chips.toSorted((left, right) => left.start - right.start);
  const bounds = expanded ? textPageBounds(text, sorted) : [0, text.length];
  const pageCount = bounds.length - 1;
  const currentPage = Math.min(page, pageCount - 1);
  const pageEnd = bounds[currentPage + 1]!;
  const parts: ReactNode[] = [];
  let cursor = bounds[currentPage]!;
  for (const chip of sorted) {
    if (chip.start < cursor || chip.start >= pageEnd) continue;
    parts.push(text.slice(cursor, chip.start), chip.node);
    cursor = chip.end;
  }
  parts.push(text.slice(cursor, pageEnd));
  const prose = parts.filter((part) => typeof part === "string").join(" ");
  return (
    <div className="min-w-0 flex-1">
      <p
        key={text}
        ref={(node) => {
          if (!node || expanded) return;
          const measure = () => setClipped(node.scrollHeight > node.clientHeight);
          measure();
          return observeResize(node, measure);
        }}
        className={cn("whitespace-pre-wrap wrap-anywhere", !expanded && "line-clamp-4")}
        dir={markdownProseDirection(prose)}
      >
        {parts}
      </p>
      {props.collapsible && (open || clipped) ? (
        <Button
          size="xs"
          variant="ghost-muted"
          aria-expanded={open}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => setOpen(!open)}
        >
          {open ? gt`Show less` : gt`Show more`}
        </Button>
      ) : null}
      {pageCount > 1 ? (
        <Pager page={currentPage} pageCount={pageCount} onPageChange={setPage} />
      ) : null}
    </div>
  );
}

function QueuedMessage(props: {
  readonly environmentId: EnvironmentId;
  readonly message: QueuedRunMessage | ChatMessage | undefined;
  readonly compact?: boolean;
  readonly previewText: string;
  readonly thumbnails: ReadonlyArray<ChatImageAttachment>;
  readonly isEditing: boolean;
  readonly timestampFormat: TimestampFormat;
  readonly onOpenThread: (threadId: ThreadId, environmentId?: EnvironmentId) => void;
  readonly children: ReactNode;
  readonly onImageExpand: (preview: ExpandedImagePreview) => void;
}) {
  const gt = useGT();
  const presentation = props.message ? resolveUserMessagePresentation(props.message) : null;
  const attribution = presentation?.attribution ?? null;
  const scheduledTaskId = presentation?.scheduledTaskId;
  const sender =
    attribution === "agent" && props.message ? messageSenderReference(props.message) : null;
  const senderRef = sender === null ? null : threadReferenceRef(sender, props.environmentId);
  const [expanded, setExpanded] = useState(false);
  const taskTitle = useScheduledTaskTitle(props.environmentId, scheduledTaskId);
  const senderTitle = useThreadTitle(senderRef, props.environmentId) || sender?.title?.trim();
  const summaryText =
    attribution === "automation" || attribution === "agent"
      ? assistantCitationsToPlainText(props.previewText).trim()
      : "";
  const fold =
    attribution === "automation"
      ? {
          icon: CalendarClockIcon,
          label: gt`Automation`,
          fitLabel: true,
          summary: taskTitle ?? summaryText.split(/\r?\n/, 1)[0] ?? "",
        }
      : attribution === "agent"
        ? {
            icon: MessagesSquareIcon,
            label:
              senderTitle ||
              gt({ context: "fallback name of the agent that sent a message" })`Agent`,
            fitLabel: !senderTitle,
            summary: summaryText.split(/\r?\n/).find((line) => line.trim()) ?? "",
          }
        : null;
  const bodyVisible = fold === null || expanded;
  // A folded header already has its own toggle.
  const collapsed = fold === null && !expanded;

  return (
    <>
      {attribution === "t3code" ? (
        <p className="me-1 text-2xs text-muted-foreground/70">
          <T>Sent by T3 Code</T>
        </p>
      ) : null}
      {presentation?.guestName === undefined ? null : (
        <GuestMessageName name={presentation.guestName} />
      )}
      <div className="flex w-full min-w-0 flex-wrap items-start gap-x-2 gap-y-1">
        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col rounded-lg text-sm",
            collapsed ? (props.compact ? "basis-40" : "basis-72") : "basis-full",
            props.isEditing
              ? "bg-muted text-foreground"
              : attribution === "guest"
                ? "border-s-2 border-guest/50 text-muted-foreground"
                : "text-foreground",
            fold === null && "px-1 py-0.5",
          )}
        >
          {fold ? (
            <FoldedMessageHeader
              icon={fold.icon}
              label={fold.label}
              fitLabel={fold.fitLabel}
              summary={fold.summary}
              expanded={expanded}
              onToggle={() => setExpanded((value) => !value)}
              onOpenLabel={
                senderRef === null
                  ? undefined
                  : () => props.onOpenThread(senderRef.threadId, senderRef.environmentId)
              }
            />
          ) : null}
          {bodyVisible ? (
            <div
              className={cn(
                "flex gap-2",
                collapsed ? "items-start" : "flex-col",
                fold !== null && "px-3 pb-2",
              )}
            >
              {props.thumbnails.length > 0 ? (
                <span className="flex flex-wrap items-center gap-1">
                  {props.thumbnails.map((thumbnail) => (
                    <button
                      key={thumbnail.id}
                      type="button"
                      aria-label={gt`Preview ${{ name: thumbnail.name }}`}
                      disabled={!thumbnail.previewUrl}
                      className="size-8 overflow-hidden rounded-md border border-border/70 bg-background enabled:cursor-zoom-in"
                      onPointerDown={(event) => event.preventDefault()}
                      onClick={() => {
                        const preview = buildExpandedImagePreview(props.thumbnails, thumbnail.id);
                        if (preview) props.onImageExpand(preview);
                      }}
                    >
                      {thumbnail.previewUrl ? (
                        <img
                          src={thumbnail.previewUrl}
                          alt={thumbnail.name}
                          className="size-full object-cover"
                        />
                      ) : (
                        <span aria-label={thumbnail.name} className="block size-full bg-muted/60" />
                      )}
                    </button>
                  ))}
                </span>
              ) : null}
              {/* Readable in full before it is sent. */}
              {props.previewText ? (
                <QueuedMessageText
                  text={props.previewText}
                  environmentId={props.environmentId}
                  collapsible={collapsed}
                />
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="ms-auto flex flex-wrap items-center justify-end gap-0.5 text-xs text-muted-foreground">
          {props.message && !props.compact ? (
            <span className="me-1 flex items-center gap-2 px-1">
              {scheduledTaskId ? (
                <InlineButton
                  tone="muted"
                  render={
                    <Link
                      to="/settings/scheduled-tasks"
                      search={{ environmentId: props.environmentId, taskId: scheduledTaskId }}
                    />
                  }
                >
                  <T>Open automation</T>
                </InlineButton>
              ) : null}
              <TimelineRowTimestamp
                createdAt={
                  typeof props.message.createdAt === "string"
                    ? props.message.createdAt
                    : DateTime.formatIso(props.message.createdAt)
                }
                timestampFormat={props.timestampFormat}
                alwaysVisible
              />
            </span>
          ) : null}
          {props.children}
        </div>
      </div>
    </>
  );
}
