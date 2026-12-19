import { describe, expect, it } from "vite-plus/test";

import { scheduledTaskConditionLabel } from "./scheduledTaskCondition.ts";

describe("RAM wait scheduled tasks", () => {
  const waiting = {
    condition: { kind: "memory_below", percent: 52 },
    enabled: true,
    lastRunAt: null,
    lastRunStatus: "never",
  } as const;
  const label = (task: Parameters<typeof scheduledTaskConditionLabel>[0]) =>
    scheduledTaskConditionLabel(task, (iso) => iso);

  it("says what the thread waits for, then what its one resume did", () => {
    expect(label(waiting)).toBe("Waits for RAM below 52%");
    const met = "2026-12-18T02:09:00.000Z";
    const fired = { ...waiting, enabled: false, conditionMetAt: met, lastRunAt: met } as const;
    expect(label({ ...fired, lastRunStatus: "succeeded", lastRunQueued: true })).toMatch(
      / · resume queued$/,
    );
    expect(label({ ...fired, lastRunStatus: "succeeded", lastRunInProgress: true })).toMatch(
      / · agent resumed$/,
    );
    expect(label({ ...fired, lastRunStatus: "succeeded" })).toMatch(
      /^RAM fell below 52% at .+ · agent finished$/,
    );
    // A later Run now is not the condition's resume.
    expect(
      label({ ...fired, lastRunStatus: "failed", lastRunAt: "2026-12-18T03:00:00.000Z" }),
    ).toMatch(/^RAM fell below 52% at [^·]+$/);
    expect(label({ ...waiting, condition: undefined })).toBeNull();
  });
});
