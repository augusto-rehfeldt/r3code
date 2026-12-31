import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  UsageDay,
  USAGE_CONTRACT_VERSION,
  type UsageModelFilter,
  type UsageSummary,
  type UsageSummaryInput,
} from "@t3tools/contracts/usage";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { EnvironmentPresentation } from "../connection/presentation.ts";
import { createTokenPassUsage, tokenPassWindows } from "./tokenPassUsage.ts";
import { refreshUsage, refreshUsageLimits } from "./usage.ts";

const input = {
  sinceDay: UsageDay.make("2026-09-05"),
  untilDay: UsageDay.make("2026-09-05"),
  timeZone: "UTC",
};
const pricing = { status: "fresh" as const, source: "test", fetchedAt: null, knownModels: 1 };
const summary: UsageSummary = {
  ...input,
  contractVersion: USAGE_CONTRACT_VERSION,
  readAt: "2026-09-05T12:00:00Z",
  buckets: [],
  sources: [],
  pricing,
  scanDurationMs: 1,
};
const registries: AtomRegistry.AtomRegistry[] = [];
afterEach(() => {
  for (const registry of registries.splice(0)) registry.dispose();
});

function harness(ids = ["a"], modelFilters: Record<string, UsageModelFilter> = {}) {
  const registry = AtomRegistry.make();
  registries.push(registry);
  const environments = ids.map((id) => {
    const environmentId = EnvironmentId.make(id);
    const rates = Promise.withResolvers<
      AsyncResult.Success<typeof pricing> | AsyncResult.Failure<never, Error>
    >();
    const scan = Promise.withResolvers<UsageSummary>();
    const scanStarted = Promise.withResolvers<void>();
    const presentation = Atom.make({
      connection: { phase: "connected" },
    } as EnvironmentPresentation | null);
    const query = Atom.make(
      Effect.promise(() => {
        scanStarted.resolve();
        return scan.promise;
      }),
    );
    return { environmentId, rates, scan, scanStarted, presentation, query };
  });
  function get(environmentId: EnvironmentId) {
    const environment = environments.find((entry) => entry.environmentId === environmentId);
    if (!environment) throw new Error(`Unknown environment: ${environmentId}`);
    return environment;
  }
  const requested: { environmentId: EnvironmentId; input: UsageSummaryInput }[] = [];
  const options = {
    registry,
    environmentIds: environments.map((entry) => entry.environmentId),
    input,
    server: {
      usageSummary: (target: { environmentId: EnvironmentId; input: UsageSummaryInput }) => {
        requested.push(target);
        return get(target.environmentId).query;
      },
      holdUsageSummary: (_registry, _target, run) => run(() => {}),
      usageModelFilterAtom: (environmentId: EnvironmentId) =>
        Atom.make<UsageModelFilter | undefined>(modelFilters[environmentId]),
      refreshUsageRates: {
        label: "test:rates",
        requiredScopes: () => [],
        permissionAtom: () => Atom.make(true),
        run: (
          _registry: AtomRegistry.AtomRegistry,
          { environmentId }: { environmentId: EnvironmentId },
        ) =>
          Effect.promise(() => get(environmentId).rates.promise).pipe(
            Effect.flatMap((result) =>
              AsyncResult.isSuccess(result)
                ? Effect.succeed(result.value)
                : Effect.failCause(result.cause),
            ),
          ),
      },
    },
    presentations: {
      presentationAtom: (environmentId: EnvironmentId) => get(environmentId).presentation,
    },
  } satisfies Parameters<typeof refreshUsage>[0];
  return { registry, environments, requested, refresh: () => refreshUsage(options) };
}

describe("manual usage refresh", () => {
  it("waits for the rescan after a pricing success", async () => {
    const {
      environments: [environment],
      refresh,
    } = harness();
    const entry = environment!;
    let finished = false;
    const refreshing = refresh().then(() => {
      finished = true;
    });
    entry.rates.resolve(AsyncResult.success(pricing));
    await entry.scanStarted.promise;
    expect(finished).toBe(false);
    entry.scan.resolve(summary);
    await refreshing;
    expect(finished).toBe(true);
  });

  it("rescans each environment with its own configured model filter", async () => {
    const modelFilter = { include: [{ provider: "claude" as const, model: "orbit-1" }] };
    const { environments, requested, refresh } = harness(["filtered", "plain"], {
      filtered: modelFilter,
    });
    const refreshing = refresh();
    for (const entry of environments) {
      entry.rates.resolve(AsyncResult.success(pricing));
      entry.scan.resolve(summary);
    }
    await refreshing;
    expect(requested).toEqual([
      { environmentId: "filtered", input: { ...input, modelFilter } },
      { environmentId: "plain", input },
    ]);
  });
});

describe("limits refresh cooldown", () => {
  it("runs a manual refresh after an automatic one and shares it with later refreshes", async () => {
    const id = EnvironmentId.make("limits-in-flight");
    const oldCheck = Promise.withResolvers<string>();
    const first = refreshUsageLimits(id, () => oldCheck.promise, true);
    const newCheck = vi.fn(async () => "new limits");
    const manual = refreshUsageLimits(id, newCheck);
    const otherManual = vi.fn(async () => "other limits");
    const joined = refreshUsageLimits(id, otherManual);
    expect(await refreshUsageLimits(id, newCheck, true)).toBeUndefined();
    expect(newCheck).not.toHaveBeenCalled();
    oldCheck.resolve("old limits");
    expect(await first).toBe("old limits");
    expect(await manual).toBe("new limits");
    expect(await joined).toBe("new limits");
    expect(newCheck).toHaveBeenCalledTimes(1);
    expect(otherManual).not.toHaveBeenCalled();
  });
});

it("does not invent a monthly grant, five-hour limit, or use Gateway balance", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  expect(tokenPassWindows({ balance: "12", total_used: "5" }, now)).toEqual([]);
  expect(
    tokenPassWindows({ token_pass: { remaining: "1", window: { limit: "1", used: "" } } }, now),
  ).toEqual([]);
  expect(
    tokenPassWindows(
      {
        token_pass: {
          granted: "5",
          remaining: "0",
          resets_at: "2027-01-01T00:00:00Z",
          window: { limit: "1", used: 1, resets_at: "2026-12-30T00:00:00Z" },
        },
      },
      now,
    ),
  ).toMatchObject([{ kind: "monthly", usedPercent: 100, resetsAt: "2027-01-01T00:00:00.000Z" }]);
});

it("refreshes the pass once a minute, then stops on key removal even with a late response", async () => {
  vi.useFakeTimers();
  const session = createTokenPassUsage();
  const late = Promise.withResolvers<Response>();
  const payload = { token_pass: { granted: 10, remaining: 3 } };
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json(payload))
    .mockResolvedValueOnce(Response.json({ token_pass: { granted: 10, remaining: 1 } }))
    .mockReturnValueOnce(late.promise);
  try {
    await session.connect("fixture");
    expect(session.getSnapshot().pool?.windows[0]?.remainingPercent).toBe(30);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(session.getSnapshot().pool?.windows[0]?.remainingPercent).toBe(10);
    const refreshing = session.refresh();
    session.clear();
    late.resolve(Response.json(payload));
    await refreshing;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(session.getSnapshot()).toEqual({ status: "idle" });
  } finally {
    session.clear();
    fetcher.mockRestore();
    vi.useRealTimers();
  }
});

it("loads local Pi quotas without sending a key and stops on disconnect", async () => {
  const session = createTokenPassUsage();
  const request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ token_pass: { granted: "10", remaining: "7" } }));
  try {
    expect(session).toHaveProperty("connectLocal");
    await session.connectLocal();
    expect(request.mock.calls[0]?.[0]).toBe("http://127.0.0.1:49732/token-pass");
    expect(request.mock.calls[0]?.[1]?.headers).toEqual({ "X-R3-Quota": "token-pass" });
    expect(session.getSnapshot().pool?.windows[0]?.remainingPercent).toBe(70);
    session.clear();
    await session.refresh();
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    session.clear();
    request.mockRestore();
  }
});
