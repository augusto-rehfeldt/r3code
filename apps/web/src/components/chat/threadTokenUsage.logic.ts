import { keptProviderTurns } from "@t3tools/client-runtime/state/context-window";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { ProviderDriverKind, ThreadId, UsageModelRate } from "@t3tools/contracts";

export interface TokenTotals {
  readonly input: number;
  readonly cachedInput: number;
  readonly output: number;
}

export interface ThreadTokenUsageRow {
  readonly key: string;
  readonly driver: ProviderDriverKind | null;
  readonly model: string | null;
  readonly tokens: TokenTotals;
  /** Provider turns this row's tokens came from; zero for usage an agent reported at its end. */
  readonly turns: number;
}

export interface ThreadTokenUsage {
  /** The thread's own agent, by provider and model. */
  readonly main: ReadonlyArray<ThreadTokenUsageRow>;
  /** Provider-native subagents that report their own turns, by subagent. */
  readonly nativeSubagents: ReadonlyArray<ThreadTokenUsageRow & { readonly title: string }>;
  /** Native subagents' tokens the provider reported by model, without a row of their own. */
  readonly subagentModels: ReadonlyArray<{ readonly model: string; readonly tokens: TokenTotals }>;
  /** What the lump sum holds beyond those subagents: compaction and other side calls. */
  readonly compaction: TokenTotals | null;
  /** Lump sums from turns recorded before the provider split them: subagents and compaction. */
  readonly other: TokenTotals | null;
  /** Older turns report no cache split for the lump sum; theirs follows the main agent's ratio. */
  readonly otherCacheEstimated: boolean;
  /** Workflow runs, which report a total only. */
  readonly workflows: ReadonlyArray<{
    readonly key: string;
    readonly title: string;
    readonly totalTokens: number;
  }>;
  /** App-owned subagents, whose tokens live in their own threads. */
  readonly children: ReadonlyArray<{ readonly threadId: ThreadId; readonly title: string }>;
  readonly total: number;
}

const EMPTY: TokenTotals = { input: 0, cachedInput: 0, output: 0 };

function add(left: TokenTotals, right: TokenTotals): TokenTotals {
  return {
    input: left.input + right.input,
    cachedInput: left.cachedInput + right.cachedInput,
    output: left.output + right.output,
  };
}

/** `left` less `right`, never below zero, with cached input kept within input. */
function subtract(left: TokenTotals, right: TokenTotals): TokenTotals {
  const input = Math.max(0, left.input - right.input);
  return {
    input,
    cachedInput: Math.max(0, Math.min(left.cachedInput - right.cachedInput, input)),
    output: Math.max(0, left.output - right.output),
  };
}

/** A subagent may name its model by alias ("haiku") where the provider reports the full id. */
function sameModel(reported: string, requested: string | null): boolean {
  if (requested === null) return false;
  const a = reported.toLowerCase();
  const b = requested.toLowerCase();
  return a === b || a.includes(b) || b.includes(a);
}

export function tokenTotal(tokens: TokenTotals): number {
  return tokens.input + tokens.output;
}

export function nonCachedTokens(tokens: TokenTotals): number {
  return tokens.input - tokens.cachedInput + tokens.output;
}

/** Every token the thread's own turns sent or received outside the prompt cache; workflows report no split. */
export function threadNonCachedTokens(usage: ThreadTokenUsage): number {
  return (
    [...usage.main, ...usage.nativeSubagents].reduce(
      (sum, row) => sum + nonCachedTokens(row.tokens),
      0,
    ) +
    [...usage.subagentModels.map((row) => row.tokens), usage.compaction, usage.other].reduce(
      (sum, tokens) => sum + (tokens ? nonCachedTokens(tokens) : 0),
      0,
    )
  );
}

/** Cached input tokens over all input tokens, or null before any input. */
export function cacheHitShare(tokens: TokenTotals): number | null {
  return tokens.input > 0 ? tokens.cachedInput / tokens.input : null;
}

/** List-price estimate in USD, or null when the model has no rate. */
export function estimateCostUsd(
  tokens: TokenTotals,
  rate: UsageModelRate | undefined,
): number | null {
  if (rate === undefined) return null;
  return (
    (tokens.input - tokens.cachedInput) * rate.inputUsdPerToken +
    tokens.cachedInput * rate.cachedInputUsdPerToken +
    tokens.output * rate.outputUsdPerToken
  );
}

/** Every model the thread's own rows name, sorted so the rates query keeps one key per set. */
export function threadTokenModels(usage: ThreadTokenUsage): readonly string[] {
  return [
    ...new Set(
      [...usage.main, ...usage.nativeSubagents, ...usage.subagentModels].flatMap((row) =>
        row.model === null ? [] : [row.model],
      ),
    ),
  ].toSorted();
}

export function summarizeThreadTokenUsage(
  projection: Pick<
    ThreadStructure,
    "providerTurns" | "runs" | "attempts" | "providerThreads" | "subagents"
  >,
): ThreadTokenUsage {
  const threads = new Map(projection.providerThreads.map((thread) => [thread.id, thread]));
  const nativeTitles = new Map<string, string>();
  for (const subagent of projection.subagents) {
    if (subagent.origin === "provider_native" && subagent.providerThreadId !== null) {
      nativeTitles.set(subagent.providerThreadId, subagent.title ?? subagent.prompt.slice(0, 80));
    }
  }

  const main = new Map<string, ThreadTokenUsageRow & { title: string }>();
  const native = new Map<string, ThreadTokenUsageRow & { title: string }>();
  let other = EMPTY;
  let compaction = EMPTY;
  const subagentModels = new Map<string, TokenTotals>();
  let otherCacheEstimated = false;
  for (const turn of keptProviderTurns(projection)) {
    const usage = turn.turnTokenUsage;
    if (usage === undefined || usage.localCommand === true) continue;
    const tokens = {
      input: usage.inputTokens ?? 0,
      cachedInput: usage.cachedInputTokens ?? 0,
      output: usage.outputTokens ?? 0,
    };
    if (usage.otherUsage) {
      const reportedCache = usage.otherUsage.cachedInputTokens;
      if (reportedCache === undefined) otherCacheEstimated = true;
      const lump = {
        input: usage.otherUsage.inputTokens,
        cachedInput:
          reportedCache ??
          (tokens.input > 0
            ? Math.round((usage.otherUsage.inputTokens * tokens.cachedInput) / tokens.input)
            : 0),
        output: usage.otherUsage.outputTokens,
      };
      const split = usage.otherUsage.subagents;
      if (split === undefined) {
        other = add(other, lump);
      } else {
        let rest = lump;
        for (const entry of split) {
          const part = {
            input: entry.inputTokens,
            cachedInput: entry.cachedInputTokens,
            output: entry.outputTokens,
          };
          subagentModels.set(entry.model, add(subagentModels.get(entry.model) ?? EMPTY, part));
          rest = subtract(rest, part);
        }
        compaction = add(compaction, rest);
      }
    }
    if (tokenTotal(tokens) === 0) continue;
    const driver = threads.get(turn.providerThreadId)?.driver ?? null;
    const model = turn.model ?? usage.models?.[0] ?? null;
    const nativeTitle = nativeTitles.get(turn.providerThreadId);
    const key = nativeTitle === undefined ? `${driver}:${model}` : turn.providerThreadId;
    const target = nativeTitle === undefined ? main : native;
    const previous = target.get(key);
    target.set(key, {
      key,
      driver,
      model,
      tokens: add(previous?.tokens ?? EMPTY, tokens),
      turns: (previous?.turns ?? 0) + 1,
      title: nativeTitle ?? "",
    });
  }

  // Agents that reported their own usage at the end; a provider's lump sum already counts them.
  const rolledBack = new Set(
    projection.runs.filter((run) => run.status === "rolled_back").map((run) => run.id),
  );
  for (const subagent of projection.subagents) {
    const usage = subagent.usage;
    if (usage === undefined || subagent.workflow) continue;
    if (subagent.runId !== null && rolledBack.has(subagent.runId)) continue;
    if (subagent.providerThreadId !== null && native.has(subagent.providerThreadId)) continue;
    const tokens = {
      input: usage.inputTokens,
      cachedInput: usage.cachedInputTokens,
      output: usage.outputTokens,
    };
    native.set(subagent.id, {
      key: subagent.id,
      driver: subagent.driver,
      model: subagent.model,
      tokens,
      turns: 0,
      title: subagent.title ?? subagent.prompt.slice(0, 80),
    });
  }
  // A reported agent is already inside a lump: its model's subagent share, else the unsplit
  // lump, else the rest.
  for (const subagent of projection.subagents) {
    const reportedRow = native.get(subagent.id);
    if (reportedRow === undefined || reportedRow.turns > 0) continue;
    const model = [...subagentModels.keys()].find((key) => sameModel(key, subagent.model ?? null));
    if (model !== undefined) {
      subagentModels.set(model, subtract(subagentModels.get(model)!, reportedRow.tokens));
    } else if (tokenTotal(other) > 0) {
      other = subtract(other, reportedRow.tokens);
    } else {
      compaction = subtract(compaction, reportedRow.tokens);
    }
  }

  const workflows = projection.subagents.flatMap((subagent) =>
    subagent.workflow?.totalTokens
      ? [
          {
            key: subagent.id,
            title: subagent.workflow.name ?? subagent.title ?? subagent.prompt.slice(0, 80),
            totalTokens: subagent.workflow.totalTokens,
          },
        ]
      : [],
  );
  const children = new Map<ThreadId, string>();
  for (const subagent of projection.subagents) {
    if (subagent.origin === "app_owned" && subagent.childThreadId !== null && !subagent.workflow) {
      children.set(subagent.childThreadId, subagent.title ?? subagent.prompt.slice(0, 80));
    }
  }
  const mainRows = [...main.values()]
    .map(({ title: _title, ...row }) => row)
    .toSorted((left, right) => tokenTotal(right.tokens) - tokenTotal(left.tokens));
  const nativeRows = [...native.values()].toSorted(
    (left, right) => tokenTotal(right.tokens) - tokenTotal(left.tokens),
  );
  const otherTokens = tokenTotal(other) > 0 ? other : null;
  const compactionTokens = tokenTotal(compaction) > 0 ? compaction : null;
  const subagentModelRows = [...subagentModels]
    .filter(([, tokens]) => tokenTotal(tokens) > 0)
    .map(([model, tokens]) => ({ model, tokens }))
    .toSorted((left, right) => tokenTotal(right.tokens) - tokenTotal(left.tokens));
  return {
    main: mainRows,
    nativeSubagents: nativeRows,
    subagentModels: subagentModelRows,
    compaction: compactionTokens,
    other: otherTokens,
    otherCacheEstimated: otherTokens !== null && otherCacheEstimated,
    workflows,
    children: [...children].map(([threadId, title]) => ({ threadId, title })),
    total:
      [...mainRows, ...nativeRows].reduce((sum, row) => sum + tokenTotal(row.tokens), 0) +
      [...subagentModelRows.map((row) => row.tokens), compactionTokens, otherTokens].reduce(
        (sum, tokens) => sum + (tokens ? tokenTotal(tokens) : 0),
        0,
      ) +
      workflows.reduce((sum, workflow) => sum + workflow.totalTokens, 0),
  };
}
