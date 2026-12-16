import { describe, expect, it } from "vite-plus/test";

import { summarizeThreadTokenUsage } from "./threadTokenUsage.logic";

type Projection = Parameters<typeof summarizeThreadTokenUsage>[0];

const turn = (id: string, providerThreadId: string, input: number, output: number, extra = {}) => ({
  id,
  providerThreadId,
  runAttemptId: null,
  model: "claude-opus-5-5",
  turnTokenUsage: {
    usageScope: "main_agent",
    usageStatus: "complete",
    hasSubagents: false,
    inputTokens: input,
    outputTokens: output,
    ...extra,
  },
});

describe("summarizeThreadTokenUsage", () => {
  it("splits the main agent, native subagents, lump sums, workflows and child threads", () => {
    const projection = {
      runs: [],
      attempts: [],
      providerThreads: [
        { id: "main", driver: "claudeAgent" },
        { id: "native", driver: "codex" },
      ],
      providerTurns: [
        turn("t1", "main", 1000, 200, { otherUsage: { inputTokens: 50, outputTokens: 5 } }),
        turn("t2", "main", 3000, 100),
        turn("t3", "native", 400, 40),
        turn("t4", "main", 9, 9, { localCommand: true }),
      ],
      subagents: [
        {
          id: "s1",
          origin: "provider_native",
          providerThreadId: "native",
          childThreadId: null,
          title: "Explore",
          prompt: "",
        },
        {
          id: "s2",
          origin: "app_owned",
          providerThreadId: null,
          childThreadId: "child",
          title: "Review",
          prompt: "",
        },
        {
          id: "s3",
          origin: "app_owned",
          providerThreadId: null,
          childThreadId: "wf",
          title: null,
          prompt: "run",
          workflow: { name: "Audit", phases: [], agents: [], totalTokens: 700 },
        },
      ],
    } as unknown as Projection;

    const usage = summarizeThreadTokenUsage(projection);

    expect(usage.main).toEqual([
      expect.objectContaining({
        driver: "claudeAgent",
        model: "claude-opus-5-5",
        tokens: { input: 4000, cachedInput: 0, output: 300 },
      }),
    ]);
    expect(usage.nativeSubagents).toEqual([
      expect.objectContaining({ title: "Explore", driver: "codex" }),
    ]);
    expect(usage.other).toEqual({ input: 50, cachedInput: 0, output: 5 });
    expect(usage.workflows).toEqual([{ key: "s3", title: "Audit", totalTokens: 700 }]);
    expect(usage.children).toEqual([{ threadId: "child", title: "Review" }]);
    expect(usage.total).toBe(4300 + 440 + 55 + 700);
  });
});
