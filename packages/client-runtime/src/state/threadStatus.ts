import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";

import { resolveThreadConnectionStatus, type EnvironmentThreadShell } from "./models.ts";
import { hasUnseenPermissionDenial, hasUnseenRunFailure } from "./threadSettled.ts";

export type ThreadListStatus =
  | "connecting"
  | "reconnecting"
  | "offline"
  | "approval"
  | "input"
  | "action"
  | "request"
  | "preparing"
  | "working"
  | "waiting"
  | "failed"
  | "limited"
  | "ready";

export type ThreadListStatusInput = Pick<
  EnvironmentThreadShell,
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingSubagentRequest"
  | "pendingGuestMessageCount"
  | "runtime"
  | "blockedOnThreadWait"
  | "connectionPhase"
  | "remoteWorking"
> & {
  readonly pendingBackgroundTasks?: EnvironmentThreadShell["pendingBackgroundTasks"] | undefined;
  readonly source?: Pick<EnvironmentThreadShell["source"], "pendingRuntimeRequest"> | undefined;
};

export type ThreadUnseenCompletionInput = Pick<EnvironmentThreadShell, "latestRun"> & {
  readonly lastVisitedAt?: string | null | undefined;
  readonly source?:
    | Pick<EnvironmentThreadShell["source"], "latestRunQuiet" | "lastResultAt">
    | undefined;
};

export type ThreadListRowStatusInput = ThreadListStatusInput &
  ThreadUnseenCompletionInput &
  Parameters<typeof hasUnseenPermissionDenial>[0];

export function hasUnseenCompletion(thread: ThreadUnseenCompletionInput): boolean {
  // A scheduled check that said nothing has no result to mark Done, but the one before it may.
  const completedAtMs =
    thread.source?.latestRunQuiet === true
      ? (thread.source.lastResultAt?.epochMilliseconds ?? NaN)
      : Date.parse(thread.latestRun?.completedAt ?? "");
  if (Number.isNaN(completedAtMs)) return false;
  if (thread.latestRun?.status === "interrupted" || thread.latestRun?.status === "cancelled") {
    return false;
  }
  if (!thread.lastVisitedAt) return false;
  const lastVisitedAtMs = Date.parse(thread.lastVisitedAt);
  if (Number.isNaN(lastVisitedAtMs)) return true;
  return completedAtMs > lastVisitedAtMs;
}

/** Input with no question to answer: the agent waits on work only the user can finish. */
export function waitsOnlyOnUserAction(
  thread: Pick<
    ThreadListStatusInput,
    "pendingSubagentRequest" | "source" | "pendingBackgroundTasks"
  >,
): boolean {
  return (
    thread.pendingSubagentRequest !== "user_input" &&
    thread.source?.pendingRuntimeRequest?.kind !== "user_input" &&
    (thread.pendingBackgroundTasks ?? []).some((task) => task.needsUserAction === true)
  );
}

export function resolveThreadRequest(thread: ThreadListStatusInput) {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return "approval";
  }
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return waitsOnlyOnUserAction(thread) ? "action" : "input";
  }
  // A guest is waiting on the owner; the agent's own requests come first.
  if ((thread.pendingGuestMessageCount ?? 0) > 0) {
    return "request";
  }
  return null;
}

export function resolveThreadListStatus(thread: ThreadListStatusInput): ThreadListStatus {
  const request = resolveThreadRequest(thread);
  if (request) return request;
  const connectionStatus = resolveThreadConnectionStatus(thread);
  if (connectionStatus !== null) return connectionStatus;
  if (thread.runtime?.status === "running" && thread.blockedOnThreadWait === true) {
    return "waiting";
  }
  if (thread.runtime?.status === "preparing") {
    return "preparing";
  }
  if (
    thread.runtime !== null &&
    ["queued", "starting", "running", "waiting"].includes(thread.runtime.status)
  ) {
    return "working";
  }
  if (thread.runtime?.status === "idle") {
    return "waiting";
  }
  if (thread.remoteWorking) return "working";
  if (thread.runtime?.status === "failed") {
    return thread.runtime.lastErrorClass === "usage_limit" ? "limited" : "failed";
  }
  return "ready";
}

export type ThreadWaitingInput = ThreadListStatusInput &
  Pick<EnvironmentThreadShell, "latestRun"> & {
    readonly limitRecovery?: EnvironmentThreadShell["limitRecovery"];
    readonly interactionMode?: EnvironmentThreadShell["interactionMode"];
    readonly hasActionableProposedPlan?: boolean;
    readonly runningSubagentCount?: number | undefined;
    readonly lastVisitedAt?: string | null | undefined;
    /** An enabled scheduled task continues this thread, or its last run has not finished. */
    readonly hasScheduledRun?: boolean | undefined;
    readonly source?:
      | Pick<EnvironmentThreadShell["source"], "pendingRuntimeRequest" | "latestRunQuiet">
      | undefined;
  };

/**
 * Stalled rather than at work: blocked on another thread, held by background work it waits on,
 * out of usage until a reset it will resume at by itself, or done for now but still owning
 * background shells, monitors, queued subagents or a scheduled run. A result the user has not
 * seen yet stays in Active first.
 */
export function isThreadWaiting(thread: ThreadWaitingInput, now: string): boolean {
  // The shelf follows what the thread waits on, not whether its connection is up right now.
  const status = resolveThreadListStatus({ ...thread, connectionPhase: undefined });
  // A settled plan waits on the user, not on its background work, as in isThreadWorking.
  const run = thread.latestRun;
  if (
    thread.interactionMode === "plan" &&
    thread.hasActionableProposedPlan === true &&
    run !== null &&
    !["preparing", "queued", "starting", "running", "waiting"].includes(run.status) &&
    thread.runtime?.activeRunId !== run.runId
  ) {
    return false;
  }
  if (status === "waiting") return true;
  if (status === "ready") {
    // Background work that does not hold the run (dev servers, monitors, unawaited shells) and
    // work outside the shell's roster still keep the thread busy.
    return (
      ((thread.pendingBackgroundTasks?.length ?? 0) > 0 ||
        (thread.runningSubagentCount ?? 0) > 0 ||
        thread.hasScheduledRun === true) &&
      !hasUnseenCompletion(thread)
    );
  }
  if (status !== "limited") return false;
  const recovery = thread.limitRecovery;
  return (
    recovery?.autoResume === true &&
    recovery.runId === thread.latestRun?.runId &&
    Date.parse(recovery.resetAt) > Date.parse(now)
  );
}

/** Row status: a failure the user has already opened settles to ready, like Done. */
export function resolveThreadListRowStatus(thread: ThreadListRowStatusInput): ThreadListStatus {
  const status = resolveThreadListStatus(thread);
  // To everything but the row, a run that ended on blocked tool calls is a finished one.
  if (status === "ready" && hasUnseenPermissionDenial(thread)) return "action";
  // A runtime failure without a failed run has nothing to date it, so it stays.
  if (status !== "failed" || thread.latestRun?.status !== "failed") return status;
  return hasUnseenRunFailure(thread) ? status : "ready";
}

/** Whether a row steps back visually: it is busy, or it is read and has nothing new. */
export function shouldRecedeThreadListRow(input: {
  readonly status: ThreadListStatus;
  readonly isUnread: boolean;
  readonly isWoke: boolean;
  readonly isActive: boolean;
  readonly isSelected: boolean;
}): boolean {
  if (
    input.isActive ||
    input.isSelected ||
    input.status === "input" ||
    input.status === "action" ||
    input.status === "request"
  ) {
    return false;
  }
  if (input.status === "preparing" || input.status === "working" || input.status === "waiting") {
    return true;
  }
  if (input.status === "ready" || input.status === "approval") {
    return !input.isUnread && !input.isWoke;
  }
  return false;
}

/**
 * Each thread's earliest upcoming scheduled run, from the tasks that post into it.
 * Paused and policy-blocked tasks, and tasks with no next run (webhooks), are left out.
 */
export function nextScheduledRunByThread(
  tasks: ReadonlyArray<
    Pick<ScheduledTask, "threadId" | "enabled" | "nextRunAt" | "blockedByPolicy">
  >,
): ReadonlyMap<ThreadId, string> {
  const next = new Map<ThreadId, string>();
  for (const task of tasks) {
    if (task.threadId === null || task.nextRunAt === null) continue;
    if (!task.enabled || task.blockedByPolicy !== undefined) continue;
    const current = next.get(task.threadId);
    if (current === undefined || Date.parse(task.nextRunAt) < Date.parse(current)) {
      next.set(task.threadId, task.nextRunAt);
    }
  }
  return next;
}

/**
 * How a thread row shows its next scheduled run. An idle thread waits on nothing else, so the
 * run replaces its status (`label`). A result the user has not seen yet, or a wake from snooze,
 * keeps its own badge, and the run's time follows it. Rows show nothing while the thread works,
 * asks for something, or waits on another thread.
 */
export function scheduledRunDisplay(input: {
  readonly status: ThreadListStatus;
  readonly blockedOnThreadWait: boolean | undefined;
  readonly isUnread: boolean;
  readonly isWoke: boolean;
  readonly nextRunAt: string | null;
}): { readonly at: string; readonly label: boolean } | null {
  const { status, nextRunAt } = input;
  if (nextRunAt === null) return null;
  if (status === "waiting")
    return input.blockedOnThreadWait === true ? null : { at: nextRunAt, label: true };
  if (status !== "ready") return null;
  return { at: nextRunAt, label: !input.isUnread && !input.isWoke };
}
