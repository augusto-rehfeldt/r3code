import { reportedScheduledRunStatus, type ScheduledTask } from "@t3tools/contracts/scheduledTask";
import { type M, msg, mSource } from "gt-i18n";

/**
 * A RAM wait and, once it let a run through, what that run did: queued, resumed, finished or
 * failed. Null for a task without a condition. `formatTime` renders an ISO time in the app's style.
 */
export function scheduledTaskConditionLabel(
  task: Pick<
    ScheduledTask,
    | "condition"
    | "conditionMetAt"
    | "enabled"
    | "lastRunAt"
    | "lastRunStatus"
    | "lastRunQueued"
    | "lastRunInProgress"
  >,
  formatTime: (iso: string) => string,
  resolve: M = mSource,
): string | null {
  if (task.condition === undefined) return null;
  const percent = task.condition.percent;
  if (task.enabled || task.conditionMetAt === undefined) {
    return resolve(msg`Waits for RAM below ${{ percent }}%`);
  }
  const met = resolve(
    msg`RAM fell below ${{ percent }}% at ${{ time: formatTime(task.conditionMetAt) }}`,
  );
  // A later Run now replaces the run the condition started.
  if (task.lastRunAt !== task.conditionMetAt) return met;
  const outcome = {
    never: null,
    queued: resolve(msg("resume queued")),
    running: resolve(msg("agent resumed")),
    succeeded: resolve(msg("agent finished")),
    failed: resolve(msg("resume failed")),
  }[reportedScheduledRunStatus(task)];
  return outcome === null ? met : `${met} · ${outcome}`;
}

/** A wait that ended because its condition was met, not one someone paused. */
export function isSpentScheduledTaskCondition(
  task: Pick<ScheduledTask, "condition" | "conditionMetAt" | "enabled">,
): boolean {
  return task.condition !== undefined && !task.enabled && task.conditionMetAt !== undefined;
}
