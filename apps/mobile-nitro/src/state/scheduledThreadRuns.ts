import { useAtomValue } from "@effect/atom-react";
import { nextScheduledRunByThread } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { AsyncResult, Atom } from "effect/reactivity";

import { environmentPresentations } from "./environments.ts";
import { serverEnvironment } from "./server.ts";

const NO_RUNS: ReadonlyMap<ThreadId, string> = new Map();

/** Each thread's next scheduled run on one environment, from its live scheduled tasks. */
const nextScheduledRunsAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get): ReadonlyMap<ThreadId, string> => {
    const presentation = get(environmentPresentations.presentationAtom(environmentId));
    if (presentation?.connection.phase !== "connected") return NO_RUNS;
    const tasks = get(serverEnvironment.scheduledTasksLive({ environmentId, input: {} }));
    return AsyncResult.isSuccess(tasks) ? nextScheduledRunByThread(tasks.value.tasks) : NO_RUNS;
  }),
);

const noRunsAtom = Atom.make(NO_RUNS);

/** When the thread's next scheduled run is due, or null when no enabled task posts into it. */
export function useNextScheduledRunAt(
  environmentId: EnvironmentId | null,
  threadId: ThreadId | null,
): string | null {
  // Selects this thread's run, so a change to another thread's tasks does not re-render the row.
  return useAtomValue(
    environmentId === null ? noRunsAtom : nextScheduledRunsAtom(environmentId),
    (runs) => (threadId === null ? null : (runs.get(threadId) ?? null)),
  );
}
