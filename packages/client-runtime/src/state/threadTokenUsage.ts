import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { UsageModelRate } from "@t3tools/contracts/usage";
import { formatModelSlugName } from "@t3tools/shared/model";

import { keptProviderTurns } from "./contextWindow.ts";
import type { LiveOutputTokens, ThreadStructure } from "./models.ts";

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
  /** Provider-native subagents that report their own turns, by subagent and model. */
  readonly nativeNonCachedByThread: ReadonlyMap<string, number>;
  readonly nativeSubagents: ReadonlyArray<ThreadTokenUsageRow & { readonly title: string }>;
  /** Native subagents' tokens the provider reported by model, without a row of their own. */
  readonly subagentModels: ReadonlyArray<{ readonly model: string; readonly tokens: TokenTotals }>;
  /**
   * What the lump sum holds beyond subagents, by the model of the turn it ran in: compaction, which
   * runs on the thread's own model. Older turns did not split the lump; theirs counts here once the
   * subagents that reported their own usage are taken out.
   */
  readonly compaction: ReadonlyArray<{
    readonly key: string;
    readonly driver: ProviderDriverKind | null;
    readonly model: string | null;
    readonly tokens: TokenTotals;
  }>;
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

export type TokenRowMetric = "tokens" | "nonCached" | "cost";

interface MeasuredTokenRow {
  /** Null for workflows, which report a total only. */
  readonly tokens: TokenTotals | null;
  readonly total: number;
  readonly costUsd: number | null;
}

/** Tokens outside the prompt cache; workflows report a total only. */
export function rowNonCached(row: Pick<MeasuredTokenRow, "tokens" | "total">): number {
  return row.tokens === null ? row.total : nonCachedTokens(row.tokens);
}

/** What a row counts for under a metric; a row without a known price costs nothing. */
export function tokenRowValue(row: MeasuredTokenRow, metric: TokenRowMetric): number {
  if (metric === "cost") return row.costUsd ?? 0;
  return metric === "nonCached" ? rowNonCached(row) : row.total;
}

/** Largest first; rows that tie, such as unpriced ones, go by their tokens. */
export function orderTokenRows<Row extends MeasuredTokenRow>(
  rows: readonly Row[],
  metric: TokenRowMetric,
): Row[] {
  return [...rows].sort(
    (left, right) =>
      tokenRowValue(right, metric) - tokenRowValue(left, metric) || right.total - left.total,
  );
}

/** Every token the thread's own turns sent or received outside the prompt cache; workflows report no split. */
export function threadNonCachedTokens(usage: ThreadTokenUsage): number {
  return (
    [...usage.main, ...usage.nativeSubagents].reduce(
      (sum, row) => sum + nonCachedTokens(row.tokens),
      0,
    ) +
    [...usage.subagentModels, ...usage.compaction].reduce(
      (sum, row) => sum + nonCachedTokens(row.tokens),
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

/** Command Code bills its own rates, so its rows ask for them under its own prefix. */
export function rateModel(driver: ProviderDriverKind | null, model: string): string {
  return driver === "commandCode" ? `commandcode/${model}` : model;
}

/** The most models one rates query accepts. */
const MAX_RATE_MODELS = 64;

/** The models to ask rates for across a thread and its delegated threads. */
export function rateQueryModels(usages: readonly (ThreadTokenUsage | null)[]): string[] {
  const models = usages.flatMap((usage) => (usage ? threadTokenModels(usage) : []));
  return [...new Set(models)].sort().slice(0, MAX_RATE_MODELS);
}

/** Every model the thread's own rows name, sorted so the rates query keeps one key per set. */
export function threadTokenModels(usage: ThreadTokenUsage): readonly string[] {
  return [
    ...new Set(
      [...usage.main, ...usage.nativeSubagents, ...usage.compaction]
        .flatMap((row) => (row.model === null ? [] : [rateModel(row.driver, row.model)]))
        .concat(usage.subagentModels.map((row) => row.model)),
    ),
  ].sort();
}

export function summarizeThreadTokenUsage(
  projection: Pick<
    ThreadStructure,
    "providerTurns" | "runs" | "attempts" | "providerThreads" | "subagents"
  >,
  /** Output still streaming by provider turn, which no usage report includes yet. */
  liveOutput: LiveOutputTokens = {},
): ThreadTokenUsage {
  const threads = new Map(projection.providerThreads.map((thread) => [thread.id, thread]));
  const nativeTitles = new Map<string, string>();
  const nativeModels = new Map<string, string>();
  for (const subagent of projection.subagents) {
    if (subagent.origin === "provider_native" && subagent.providerThreadId !== null) {
      nativeTitles.set(subagent.providerThreadId, subagent.title ?? subagent.prompt.slice(0, 80));
      const model = subagent.executedModel ?? subagent.model;
      if (model) nativeModels.set(subagent.providerThreadId, model);
    }
  }
  // Only some providers report the model that ran a turn (Claude, Codex, OpenCode, Pi); for the
  // rest, such as Cursor and ACP agents, the run's requested model names and prices the row.
  const runModels = new Map(projection.runs.map((run) => [run.id, run.modelSelection.model]));
  const attemptModels = new Map(
    projection.attempts.map((attempt) => [attempt.id, runModels.get(attempt.runId)]),
  );

  const main = new Map<string, ThreadTokenUsageRow & { title: string }>();
  const nativeNonCachedByThread = new Map<string, number>();
  const native = new Map<string, ThreadTokenUsageRow & { title: string }>();
  const compaction = new Map<
    string,
    { driver: ProviderDriverKind | null; model: string | null; tokens: TokenTotals }
  >();
  const subagentModels = new Map<string, TokenTotals>();
  for (const turn of keptProviderTurns(projection)) {
    const usage = turn.turnTokenUsage;
    const streamed = liveOutput[turn.id] ?? 0;
    if ((usage === undefined && streamed === 0) || usage?.localCommand === true) continue;
    const tokens = {
      input: usage?.inputTokens ?? 0,
      cachedInput: usage?.cachedInputTokens ?? 0,
      output: (usage?.outputTokens ?? 0) + streamed,
    };
    const driver = threads.get(turn.providerThreadId)?.driver ?? null;
    const nativeTitle = nativeTitles.get(turn.providerThreadId);
    const model =
      turn.model ??
      usage?.models?.[0] ??
      (nativeTitle === undefined
        ? turn.runAttemptId === null
          ? undefined
          : attemptModels.get(turn.runAttemptId)
        : nativeModels.get(turn.providerThreadId)) ??
      null;
    if (usage?.otherUsage) {
      // Older turns report no cache split for the lump sum; theirs follows the main agent's ratio.
      const reportedCache = usage.otherUsage.cachedInputTokens;
      const lump = {
        input: usage.otherUsage.inputTokens,
        cachedInput:
          reportedCache ??
          (tokens.input > 0
            ? Math.round((usage.otherUsage.inputTokens * tokens.cachedInput) / tokens.input)
            : 0),
        output: usage.otherUsage.outputTokens,
      };
      let rest = lump;
      for (const entry of usage.otherUsage.subagents ?? []) {
        const part = {
          input: entry.inputTokens,
          cachedInput: entry.cachedInputTokens,
          output: entry.outputTokens,
        };
        subagentModels.set(entry.model, add(subagentModels.get(entry.model) ?? EMPTY, part));
        rest = subtract(rest, part);
      }
      const compactionKey = `${driver}:${model}`;
      compaction.set(compactionKey, {
        driver,
        model,
        tokens: add(compaction.get(compactionKey)?.tokens ?? EMPTY, rest),
      });
    }
    if (tokenTotal(tokens) === 0) continue;
    if (nativeTitle !== undefined) {
      nativeNonCachedByThread.set(
        turn.providerThreadId,
        (nativeNonCachedByThread.get(turn.providerThreadId) ?? 0) + nonCachedTokens(tokens),
      );
    }
    const key =
      nativeTitle === undefined
        ? `${driver}:${model}`
        : JSON.stringify([turn.providerThreadId, model]);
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
    if (
      subagent.providerThreadId !== null &&
      nativeNonCachedByThread.has(subagent.providerThreadId)
    )
      continue;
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
  // A reported agent is already inside a lump: its model's subagent share, else the rest on its
  // model, else the largest rest.
  for (const subagent of projection.subagents) {
    const reportedRow = native.get(subagent.id);
    if (reportedRow === undefined || reportedRow.turns > 0) continue;
    const model = [...subagentModels.keys()].find((key) => sameModel(key, subagent.model ?? null));
    if (model !== undefined) {
      subagentModels.set(model, subtract(subagentModels.get(model)!, reportedRow.tokens));
      continue;
    }
    const rests = [...compaction.values()];
    const rest =
      rests.find(
        (entry) => entry.model !== null && sameModel(entry.model, subagent.model ?? null),
      ) ?? [...rests].sort((left, right) => tokenTotal(right.tokens) - tokenTotal(left.tokens))[0];
    if (rest !== undefined) rest.tokens = subtract(rest.tokens, reportedRow.tokens);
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
    .sort((left, right) => tokenTotal(right.tokens) - tokenTotal(left.tokens));
  const nativeRows = [...native.values()].sort(
    (left, right) => tokenTotal(right.tokens) - tokenTotal(left.tokens),
  );
  const compactionRows = [...compaction]
    .filter(([, entry]) => tokenTotal(entry.tokens) > 0)
    .map(([key, entry]) => ({ key, ...entry }))
    .sort((left, right) => tokenTotal(right.tokens) - tokenTotal(left.tokens));
  const subagentModelRows = [...subagentModels]
    .filter(([, tokens]) => tokenTotal(tokens) > 0)
    .map(([model, tokens]) => ({ model, tokens }))
    .sort((left, right) => tokenTotal(right.tokens) - tokenTotal(left.tokens));
  return {
    main: mainRows,
    nativeNonCachedByThread,
    nativeSubagents: nativeRows,
    subagentModels: subagentModelRows,
    compaction: compactionRows,
    workflows,
    children: [...children].map(([threadId, title]) => ({ threadId, title })),
    total:
      [...mainRows, ...nativeRows].reduce((sum, row) => sum + tokenTotal(row.tokens), 0) +
      [...subagentModelRows, ...compactionRows].reduce(
        (sum, row) => sum + tokenTotal(row.tokens),
        0,
      ) +
      workflows.reduce((sum, workflow) => sum + workflow.totalTokens, 0),
  };
}

/** "claude-opus-5-5" as "Opus 5.5"; routed ids such as "anthropic/claude-opus-5-5" drop their prefix. */
function shortModelName(model: string | null): string | null {
  if (model === null) return null;
  const name = model.slice(model.lastIndexOf("/") + 1);
  return formatModelSlugName(name.length > 0 ? name : model).replace(/^Claude /, "");
}

export type TokenRowKind = "main" | "subagent" | "compaction" | "workflow" | "child";

export interface TokenRowData {
  readonly key: string;
  readonly kind: TokenRowKind;
  readonly label: string;
  readonly driver: ProviderDriverKind | null;
  readonly model: string | null;
  /** Null for workflows, which report a total only. */
  readonly tokens: TokenTotals | null;
  readonly total: number;
  readonly turns: number;
  readonly costUsd: number | null;
  /** Whose color a row without a provider of its own takes. */
  readonly colorDriver?: ProviderDriverKind | null;
}

/** Rows for a thread's own agents, priced where a rate is known. */
export function tokenRows(
  usage: ThreadTokenUsage,
  rates: ReadonlyMap<string, UsageModelRate> | null,
  labels: {
    readonly mainAgent: string;
    readonly driver: (driver: ProviderDriverKind) => string;
    readonly compaction: string;
    readonly compactionOf: (model: string) => string;
    readonly subagentsOf: (model: string) => string;
  },
): TokenRowData[] {
  const price = (driver: ProviderDriverKind | null, model: string | null, tokens: TokenTotals) =>
    rates === null || model === null
      ? null
      : estimateCostUsd(tokens, rates.get(rateModel(driver, model)));
  return [
    ...usage.main.map((row) => ({
      key: row.key,
      kind: "main" as const,
      label:
        shortModelName(row.model) ??
        (row.driver === null ? labels.mainAgent : labels.driver(row.driver)),
      driver: row.driver,
      model: row.model,
      tokens: row.tokens,
      total: tokenTotal(row.tokens),
      turns: row.turns,
      costUsd: price(row.driver, row.model, row.tokens),
    })),
    ...usage.nativeSubagents.map((row) => ({
      key: row.key,
      kind: "subagent" as const,
      label: row.title,
      driver: row.driver,
      model: row.model,
      tokens: row.tokens,
      total: tokenTotal(row.tokens),
      turns: row.turns,
      costUsd: price(row.driver, row.model, row.tokens),
    })),
    // Subagents the provider reported only by model: one row per model, in the main agent's color.
    ...usage.subagentModels.map((row) => ({
      key: `subagents:${row.model}`,
      kind: "subagent" as const,
      label: labels.subagentsOf(shortModelName(row.model) ?? row.model),
      driver: null,
      model: row.model,
      tokens: row.tokens,
      total: tokenTotal(row.tokens),
      turns: 0,
      costUsd: price(null, row.model, row.tokens),
      colorDriver: usage.main[0]?.driver ?? null,
    })),
    // Compaction runs on the agent it shrinks, so it takes that agent's icon and rate.
    ...usage.compaction.map((row) => {
      const model = shortModelName(row.model);
      return {
        key: `compaction:${row.key}`,
        kind: "compaction" as const,
        label: model ? labels.compactionOf(model) : labels.compaction,
        driver: row.driver,
        model: row.model,
        tokens: row.tokens,
        total: tokenTotal(row.tokens),
        turns: 0,
        costUsd: price(row.driver, row.model, row.tokens),
      };
    }),
    ...usage.workflows.map((workflow) => ({
      key: workflow.key,
      kind: "workflow" as const,
      label: workflow.title,
      driver: null,
      model: null,
      tokens: null,
      total: workflow.totalTokens,
      turns: 0,
      costUsd: null,
    })),
  ];
}

/** A delegated thread's rows as its owner lists them: its title, then the model when it used several. */
export function delegatedTokenRows(
  child: { readonly threadId: ThreadId; readonly title: string; readonly usage: ThreadTokenUsage },
  rates: Parameters<typeof tokenRows>[1],
  labels: Parameters<typeof tokenRows>[2],
): TokenRowData[] {
  if (child.usage.total === 0) return [];
  const rows = tokenRows(child.usage, rates, labels);
  return rows.map((row) => ({
    ...row,
    key: JSON.stringify([child.threadId, row.kind, row.key]),
    kind: row.kind === "workflow" ? "workflow" : "child",
    label: rows.length === 1 ? child.title : `${child.title} · ${row.label}`,
  }));
}

/**
 * One row per subagent model: provider-native subagents, delegated threads and lump shares on
 * the same model add up. A merged row takes the place of its first member.
 */
export function mergeSubagentsByModel(
  rows: readonly TokenRowData[],
  labelFor: (model: string) => string,
  unknownModelLabel: string,
): TokenRowData[] {
  const groups = new Map<string, TokenRowData[]>();
  for (const row of rows) {
    if (row.kind !== "subagent" && row.kind !== "child") continue;
    const key = row.model ?? "";
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const merged: TokenRowData[] = [];
  const placed = new Set<string>();
  for (const row of rows) {
    if (row.kind !== "subagent" && row.kind !== "child") {
      merged.push(row);
      continue;
    }
    const key = row.model ?? "";
    if (placed.has(key)) continue;
    placed.add(key);
    const members = groups.get(key)!;
    const colored = members.find((member) => (member.colorDriver ?? member.driver) !== null);
    merged.push({
      key: `subagents:${key}`,
      kind: "subagent",
      label:
        row.model === null ? unknownModelLabel : labelFor(shortModelName(row.model) ?? row.model),
      // The bot icon tells it apart from the main agent's row; the color still follows the provider.
      driver: null,
      model: row.model,
      tokens: sumTokens(members),
      total: members.reduce((sum, member) => sum + member.total, 0),
      turns: members.reduce((sum, member) => sum + member.turns, 0),
      costUsd: sumCosts(members),
      colorDriver: colored ? (colored.colorDriver ?? colored.driver) : null,
    });
  }
  return merged;
}

export function sumCosts(rows: readonly TokenRowData[]): number | null {
  const priced = rows.filter((row) => row.costUsd !== null);
  return priced.length === 0 ? null : priced.reduce((sum, row) => sum + row.costUsd!, 0);
}

export function sumTokens(rows: readonly TokenRowData[]): TokenTotals {
  return rows.reduce(
    (sum, row) =>
      row.tokens === null
        ? sum
        : {
            input: sum.input + row.tokens.input,
            cachedInput: sum.cachedInput + row.tokens.cachedInput,
            output: sum.output + row.tokens.output,
          },
    { input: 0, cachedInput: 0, output: 0 },
  );
}
