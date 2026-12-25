import { CommandId, MessageId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2Command } from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as DateTime from "effect/DateTime";
import type * as ProjectionStore from "./ProjectionStore.ts";

export const MAX_OVERDUE_ARM_MS = 24 * 60 * 60 * 1000;

// A new Codex window spanning the original deadline proves a reset. A low percentage
// alone can be stale or belong to a shorter window that was never blocking the run.
export function hasNewQuotaWindow(
  provider: Pick<ServerProvider, "driver" | "usageLimits"> | undefined,
  failedAt: DateTime.Utc | null | undefined,
  resetAt: string,
  nowMs: number,
): boolean {
  const limits = provider?.usageLimits;
  if (provider?.driver !== "codex" || !failedAt || !limits || limits.unavailable) return false;
  const checked = Date.parse(limits.checkedAt);
  const failure = DateTime.toEpochMillis(failedAt);
  if (!(checked > failure && checked <= nowMs) || limits.windows.some((w) => w.usedPercent >= 100))
    return false;
  return limits.windows.some((window) => {
    if (
      window.kind !== "weekly" ||
      !window.resetsAt ||
      !window.windowDurationMins ||
      window.modelIds ||
      window.providerIds
    )
      return false;
    const end = Date.parse(window.resetsAt);
    const start = end - window.windowDurationMins * 60_000;
    return start > failure && start <= checked && end > Date.parse(resetAt);
  });
}

export function hasManualSnooze(
  thread: Pick<ProjectionStore.ProjectionLimitRecoveryCandidate, "snoozedUntil" | "limitRecovery">,
  nowMs: number,
): boolean {
  if (thread.snoozedUntil == null) return false;
  const until = DateTime.toEpochMillis(thread.snoozedUntil);
  return (
    until > nowMs &&
    !(thread.limitRecovery?.snooze && until === Date.parse(thread.limitRecovery.resetAt))
  );
}

export function limitRecoveryCommand(
  thread: ProjectionStore.ProjectionLimitRecoveryCandidate,
  autoResume: boolean,
  nowMs: number,
  snooze = false,
  provider?: Pick<ServerProvider, "driver" | "usageLimits">,
): OrchestrationV2Command | null {
  if (
    thread.status !== "failed" ||
    thread.lastErrorClass !== "usage_limit" ||
    !thread.latestRunId ||
    !thread.usageLimitResetAt ||
    thread.archivedAt !== null ||
    thread.settledOverride === "settled" ||
    thread.pendingRuntimeRequest !== null
  )
    return null;
  const resetMs = Date.parse(thread.usageLimitResetAt);
  // An already-expired window reported with a fresh failure cannot start a retry loop.
  if (
    !Number.isFinite(resetMs) ||
    resetMs <=
      DateTime.toEpochMillis(
        thread.latestRunCompletedAt ?? thread.latestRunRequestedAt ?? thread.updatedAt,
      )
  )
    return null;
  const identity = `${thread.id}:${thread.latestRunId}:${resetMs}`;
  const recovery = thread.limitRecovery;
  if (recovery?.runId !== thread.latestRunId || recovery.resetAt !== thread.usageLimitResetAt) {
    if (nowMs - resetMs > MAX_OVERDUE_ARM_MS) return null;
    // A per-thread resume of the run a refused continuation retries still applies.
    const resumes =
      autoResume ||
      (recovery?.autoResume === true && recovery.runId === thread.refusedContinuationOfRunId);
    if (!resumes && (!snooze || resetMs <= nowMs)) return null;
    return {
      type: "thread.metadata.update",
      commandId: CommandId.make(`limit-arm:${identity}`),
      threadId: thread.id,
      limitRecovery: {
        runId: thread.latestRunId,
        resetAt: thread.usageLimitResetAt,
        autoResume: resumes,
        snooze: snooze && resetMs > nowMs,
      },
    };
  }
  if (
    !recovery.autoResume ||
    (resetMs > nowMs &&
      !hasNewQuotaWindow(provider, thread.latestRunCompletedAt, recovery.resetAt, nowMs)) ||
    hasManualSnooze(thread, nowMs)
  )
    return null;
  const deliveryIdentity = `${resetMs > nowMs ? "early:" : ""}${identity}:${recovery.requestId ?? "legacy"}`;
  return {
    type: "message.dispatch",
    commandId: CommandId.make(`limit-resume:${deliveryIdentity}`),
    messageId: MessageId.make(`limit-resume:${deliveryIdentity}`),
    threadId: thread.id,
    usageLimitContinuationOfRunId: thread.latestRunId,
    ...(recovery.requestId === undefined
      ? {}
      : { usageLimitRecoveryRequestId: recovery.requestId }),
    text: "Continue where you left off.",
    attachments: [],
    dispatchMode: { type: "start_immediately" },
    createdBy: "agent",
    creationSource: "server",
  };
}
