import { keptProviderTurns } from "@t3tools/client-runtime/state/context-window";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { ProviderDriverKind, ThreadId } from "@t3tools/contracts";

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
}

export interface ThreadTokenUsage {
  /** The thread's own agent, by provider and model. */
  readonly main: ReadonlyArray<ThreadTokenUsageRow>;
  /** Provider-native subagents that report their own turns, by subagent. */
  readonly nativeSubagents: ReadonlyArray<ThreadTokenUsageRow & { readonly title: string }>;
  /** Native subagent and compaction tokens a provider only reports as a lump sum on its turns. */
  readonly other: TokenTotals | null;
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

export function tokenTotal(tokens: TokenTotals): number {
  return tokens.input + tokens.output;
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
  for (const turn of keptProviderTurns(projection)) {
    const usage = turn.turnTokenUsage;
    if (usage === undefined || usage.localCommand === true) continue;
    const tokens = {
      input: usage.inputTokens ?? 0,
      cachedInput: usage.cachedInputTokens ?? 0,
      output: usage.outputTokens ?? 0,
    };
    if (usage.otherUsage) {
      other = add(other, {
        input: usage.otherUsage.inputTokens,
        cachedInput: 0,
        output: usage.otherUsage.outputTokens,
      });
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
      title: nativeTitle ?? "",
    });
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
  return {
    main: mainRows,
    nativeSubagents: nativeRows,
    other: otherTokens,
    workflows,
    children: [...children].map(([threadId, title]) => ({ threadId, title })),
    total:
      [...mainRows, ...nativeRows].reduce((sum, row) => sum + tokenTotal(row.tokens), 0) +
      (otherTokens ? tokenTotal(otherTokens) : 0) +
      workflows.reduce((sum, workflow) => sum + workflow.totalTokens, 0),
  };
}
