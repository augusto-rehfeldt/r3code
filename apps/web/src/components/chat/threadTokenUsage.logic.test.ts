import { describe, expect, it } from "vite-plus/test";

import {
  estimateCostUsd,
  orderTokenRows,
  rateModel,
  summarizeThreadTokenUsage,
  threadNonCachedTokens,
  threadTokenModels,
} from "./threadTokenUsage.logic";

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
  it("counts each native model separately without adding the final report twice", () => {
    const usage = summarizeThreadTokenUsage({
      runs: [],
      attempts: [],
      providerThreads: [{ id: "worker", driver: "codex" }],
      providerTurns: [
        { ...turn("a", "worker", 8, 2, { cachedInputTokens: 3 }), model: "first" },
        { ...turn("b", "worker", 16, 4), model: "second" },
      ],
      subagents: [
        {
          id: "task",
          origin: "provider_native",
          providerThreadId: "worker",
          title: "Review",
          usage: { inputTokens: 24, cachedInputTokens: 3, outputTokens: 6 },
        },
      ],
    } as unknown as Projection);
    expect(usage.total).toBe(30);
    expect(usage.nativeNonCachedByThread.get("worker")).toBe(27);
    expect(
      usage.nativeSubagents.map((row) => [row.model, row.tokens.input, row.tokens.output]),
    ).toEqual([
      ["second", 16, 4],
      ["first", 8, 2],
    ]);
  });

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
        turn("t2", "main", 3000, 100, { cachedInputTokens: 2500 }),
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
          id: "s4",
          origin: "provider_native",
          providerThreadId: null,
          childThreadId: "mirror",
          runId: null,
          driver: "claudeAgent",
          model: "claude-haiku-5-5",
          title: "Search",
          prompt: "",
          usage: { inputTokens: 30, cachedInputTokens: 20, outputTokens: 2 },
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
        tokens: { input: 4000, cachedInput: 2500, output: 300 },
        turns: 2,
      }),
    ]);
    expect(usage.nativeSubagents).toEqual([
      expect.objectContaining({ title: "Explore", driver: "codex" }),
      expect.objectContaining({
        title: "Search",
        tokens: { input: 30, cachedInput: 20, output: 2 },
      }),
    ]);
    // The unsplit lump of older turns, less the reported agent, is compaction on the turn's model.
    expect(usage.compaction).toEqual([
      {
        key: "claudeAgent:claude-opus-5-5",
        driver: "claudeAgent",
        model: "claude-opus-5-5",
        tokens: { input: 20, cachedInput: 0, output: 3 },
      },
    ]);
    expect(usage.workflows).toEqual([{ key: "s3", title: "Audit", totalTokens: 700 }]);
    expect(usage.children).toEqual([{ threadId: "child", title: "Review" }]);
    expect(usage.total).toBe(4300 + 440 + 32 + 23 + 700);
    expect(threadNonCachedTokens(usage)).toBe(1800 + 440 + 12 + 23);
    expect(threadTokenModels(usage)).toEqual(["claude-haiku-5-5", "claude-opus-5-5"]);
    // Uncached input, cache reads and output each at their own rate.
    expect(
      estimateCostUsd(usage.main[0]!.tokens, {
        model: "claude-opus-5-5",
        inputUsdPerToken: 0.01,
        cachedInputUsdPerToken: 0.001,
        outputUsdPerToken: 0.1,
      }),
    ).toBeCloseTo(1500 * 0.01 + 2500 * 0.001 + 300 * 0.1);
  });

  it("splits a lump sum into subagent models and compaction", () => {
    const projection = {
      runs: [],
      attempts: [],
      providerThreads: [{ id: "main", driver: "claudeAgent" }],
      providerTurns: [
        turn("t1", "main", 1000, 100, {
          otherUsage: {
            inputTokens: 900,
            cachedInputTokens: 0,
            outputTokens: 90,
            subagents: [
              {
                model: "claude-haiku-4-5",
                inputTokens: 300,
                cachedInputTokens: 0,
                outputTokens: 30,
              },
              {
                model: "claude-opus-5-5",
                inputTokens: 200,
                cachedInputTokens: 0,
                outputTokens: 20,
              },
            ],
          },
        }),
      ],
      subagents: [
        {
          id: "bg",
          origin: "provider_native",
          providerThreadId: null,
          childThreadId: null,
          runId: null,
          driver: "claudeAgent",
          model: "haiku",
          title: "Background search",
          prompt: "",
          usage: { inputTokens: 100, cachedInputTokens: 0, outputTokens: 10 },
        },
      ],
    } as unknown as Projection;

    const usage = summarizeThreadTokenUsage(projection);

    // The reported agent leaves its model's share, which still counts it once.
    expect(usage.subagentModels).toEqual([
      { model: "claude-haiku-4-5", tokens: { input: 200, cachedInput: 0, output: 20 } },
      { model: "claude-opus-5-5", tokens: { input: 200, cachedInput: 0, output: 20 } },
    ]);
    expect(usage.compaction).toEqual([
      expect.objectContaining({ tokens: { input: 400, cachedInput: 0, output: 40 } }),
    ]);
    expect(usage.total).toBe(1100 + 990);
  });

  it("names turns of providers that report no model by the run's model", () => {
    const projection = {
      runs: [{ id: "r1", status: "completed", modelSelection: { model: "composer-2" } }],
      attempts: [{ id: "a1", runId: "r1" }],
      providerThreads: [
        { id: "main", driver: "cursor" },
        { id: "native", driver: "cursor" },
      ],
      providerTurns: [
        { ...turn("t1", "main", 500, 50), runAttemptId: "a1", model: undefined },
        { ...turn("t2", "native", 80, 8), runAttemptId: "a1", model: undefined },
      ],
      subagents: [
        {
          id: "s1",
          origin: "provider_native",
          providerThreadId: "native",
          childThreadId: null,
          runId: "r1",
          driver: "cursor",
          model: "composer-2-fast",
          title: "Explore",
          prompt: "",
        },
      ],
    } as unknown as Projection;

    const usage = summarizeThreadTokenUsage(projection);

    expect(usage.main).toEqual([
      expect.objectContaining({ driver: "cursor", model: "composer-2" }),
    ]);
    // A native subagent keeps its own model rather than the run's.
    expect(usage.nativeSubagents).toEqual([
      expect.objectContaining({ title: "Explore", model: "composer-2-fast" }),
    ]);
  });
});

describe("rateModel", () => {
  it("asks Command Code's own price for its rows and leaves other drivers' models alone", () => {
    expect(rateModel("commandCode" as never, "claude-sonnet-5-5")).toBe(
      "commandcode/claude-sonnet-5-5",
    );
    expect(rateModel("claudeAgent" as never, "claude-sonnet-5-5")).toBe("claude-sonnet-5-5");
    expect(rateModel(null, "gpt-6.3-astra")).toBe("gpt-6.3-astra");
  });
});

describe("orderTokenRows", () => {
  const rows = [
    { key: "workflow", tokens: null, total: 500, costUsd: null },
    {
      key: "cached",
      tokens: { input: 900, cachedInput: 880, output: 10 },
      total: 910,
      costUsd: 0.1,
    },
    {
      key: "unpriced",
      tokens: { input: 590, cachedInput: 0, output: 10 },
      total: 600,
      costUsd: null,
    },
    { key: "costly", tokens: { input: 100, cachedInput: 0, output: 100 }, total: 200, costUsd: 2 },
  ];

  it.each([
    ["tokens", ["cached", "unpriced", "workflow", "costly"]],
    ["nonCached", ["unpriced", "workflow", "costly", "cached"]],
    ["cost", ["costly", "cached", "unpriced", "workflow"]],
  ] as const)("puts the largest first by %s", (metric, keys) => {
    expect(orderTokenRows(rows, metric).map((row) => row.key)).toEqual(keys);
  });
});
