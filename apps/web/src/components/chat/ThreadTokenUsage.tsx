import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentId,
  OrchestrationV2Subagent,
  ProviderDriverKind,
  ScopedThreadRef,
  ThreadId,
  UsageModelRate,
} from "@t3tools/contracts";
import { formatModelSlugName } from "@t3tools/shared/model";
import { formatPercent, formatUsd } from "@t3tools/shared/usageFormat";
import { T, useGT } from "gt-react";
import * as Schema from "effect/Schema";
import {
  BotIcon,
  ChevronDownIcon,
  CoinsIcon,
  EllipsisIcon,
  ShrinkIcon,
  WorkflowIcon,
} from "lucide-react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import {
  useLiveOutputTokens,
  useQuietThreadProjection,
  useQuietThreadProjections,
} from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { providerClients } from "../settings/providerDriverMeta";
import { PROVIDER_PRESENTATION } from "../usage/usageProviders";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ProviderInstanceIcon, providerLogoColor } from "./ProviderInstanceIcon";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  cacheHitShare,
  estimateCostUsd,
  nonCachedTokens,
  orderTokenRows,
  rateModel,
  rowNonCached,
  summarizeThreadTokenUsage,
  threadNonCachedTokens,
  threadTokenModels,
  tokenRowValue,
  tokenTotal,
  type ThreadTokenUsage,
  type TokenRowMetric,
  type TokenTotals,
} from "./threadTokenUsage.logic";

const TokenOptions = Schema.Struct({
  /** Orders the rows and sizes the bars. */
  metric: Schema.Literals(["tokens", "nonCached", "cost"]),
  cachedTotal: Schema.Boolean,
  cost: Schema.Boolean,
  rowBars: Schema.Boolean,
  groupSubagents: Schema.Boolean,
});
type TokenOptions = typeof TokenOptions.Type;

const DEFAULT_TOKEN_OPTIONS: TokenOptions = {
  metric: "tokens",
  cachedTotal: true,
  cost: true,
  rowBars: true,
  groupSubagents: true,
};

function useTokenOptions() {
  return useLocalStorage(
    "t3code:thread-details:token-options",
    DEFAULT_TOKEN_OPTIONS,
    TokenOptions,
  );
}

function useThreadTokenUsage(threadRef: ScopedThreadRef): ThreadTokenUsage | null {
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const liveOutput = useLiveOutputTokens([threadRef]);
  return projection === null ? null : summarizeThreadTokenUsage(projection, liveOutput);
}

/**
 * Non-cached tokens of one subagent row: what the agent reported at its end, else its own thread's
 * turns, else its provider-native turns on the parent. Null for workflows, which report no cache split, and before any usage.
 */
export function useSubagentNonCachedTokens(
  environmentId: EnvironmentId,
  childThreadId: ThreadId | null,
  subagent: Pick<
    OrchestrationV2Subagent,
    "threadId" | "providerThreadId" | "workflow" | "usage"
  > | null,
): number | null {
  const reported = subagent?.usage;
  const native = childThreadId === null ? (subagent?.providerThreadId ?? null) : null;
  const sourceThreadId =
    subagent?.workflow || reported
      ? null
      : (childThreadId ?? (native !== null ? (subagent?.threadId ?? null) : null));
  const sourceRef = sourceThreadId === null ? null : scopeThreadRef(environmentId, sourceThreadId);
  const projection = useQuietThreadProjection(sourceRef)?.projection ?? null;
  const liveOutput = useLiveOutputTokens(sourceRef === null ? [] : [sourceRef]);
  if (reported) {
    const tokens = nonCachedTokens({
      input: reported.inputTokens,
      cachedInput: reported.cachedInputTokens,
      output: reported.outputTokens,
    });
    return tokens > 0 ? tokens : null;
  }
  if (projection === null) return null;
  const usage = summarizeThreadTokenUsage(projection, liveOutput);
  const row = native === null ? null : usage.nativeSubagents.find((entry) => entry.key === native);
  const tokens =
    native === null ? threadNonCachedTokens(usage) : row ? nonCachedTokens(row.tokens) : 0;
  return tokens > 0 ? tokens : null;
}

/** A subagent row's non-cached token count, for its meta line. */
export function SubagentTokensLabel({ tokens }: { readonly tokens: number }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 tabular-nums">
      <CoinsIcon aria-hidden className="size-2.5" />
      {formatContextWindowTokens(tokens, locale)}
      <span className="sr-only">{gt`non-cached tokens`}</span>
    </span>
  );
}

const ink = (percent: number) =>
  `color-mix(in oklab, var(--foreground) ${percent}%, var(--background))`;
const SHADES = [100, 68, 46, 30];

function driverColor(driver: ProviderDriverKind | null): string {
  if (driver === null) return ink(40);
  return (
    Object.values(PROVIDER_PRESENTATION).find((entry) => entry.driverKind === driver)?.color ??
    providerLogoColor(driver) ??
    ink(70)
  );
}

/** The brand color at 80% of its chroma: these fill bars, where full strength shouts. */
const soften = (color: string) => `oklch(from ${color} l calc(c * 0.8) h)`;

/** One color per row: the provider's own softened, lighter for each further row of the same provider. */
function rowColors(drivers: ReadonlyArray<ProviderDriverKind | null>): string[] {
  const seen = new Map<string, number>();
  return drivers.map((driver) => {
    const key = driver ?? "";
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    const base = soften(driverColor(driver));
    const percent = SHADES[index % SHADES.length]!;
    return percent === 100 ? base : `color-mix(in oklab, ${base} ${percent}%, var(--background))`;
  });
}

function driverLabel(driver: ProviderDriverKind | null) {
  return driver === null ? null : (providerClients.get(driver)?.label ?? driver);
}

function useModelRates(environmentId: EnvironmentId, models: readonly string[]) {
  const rates = useEnvironmentQuery(
    models.length === 0
      ? null
      : serverEnvironment.usageModelRates({ environmentId, input: { models: [...models] } }),
  ).data;
  return rates === null ? null : new Map(rates.rates.map((rate) => [rate.model, rate]));
}

/** "claude-opus-5-5" as "Opus 5.5": the row's icon already names the provider. */
/** The model's own name: routed ids such as OpenCode's "anthropic/claude-opus-5-5" drop their prefix. */
function shortModelName(model: string | null): string | null {
  if (model === null) return null;
  const name = model.slice(model.lastIndexOf("/") + 1);
  return formatModelSlugName(name.length > 0 ? name : model).replace(/^Claude /, "");
}

function formatCost(value: number, locale: string | undefined) {
  return value > 0 && value < 0.01 ? `<${formatUsd(0.01, locale)}` : formatUsd(value, locale);
}

function RowIcon({ driver, kind }: { driver: ProviderDriverKind | null; kind: TokenRowKind }) {
  if (driver !== null && kind !== "compaction") {
    return (
      <ProviderInstanceIcon
        driverKind={driver}
        displayName={driverLabel(driver) ?? driver}
        size="compact"
        iconClassName="size-3"
      />
    );
  }
  const Icon = kind === "workflow" ? WorkflowIcon : kind === "compaction" ? ShrinkIcon : BotIcon;
  return <Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" />;
}

type TokenRowKind = "main" | "subagent" | "compaction" | "workflow" | "child";

interface TokenRowData {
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

// Below and starting at the trigger, never flipped above: the main bar stays in view.
const DETAILS_POPUP = {
  side: "bottom",
  align: "start",
  sideOffset: 4,
  collisionAvoidance: { side: "none", align: "shift" },
} as const;

/** A row's hover card: its name, then four figures. */
function TokenDetails({
  row,
  color,
  share,
  metric,
}: {
  readonly row: TokenRowData;
  readonly color: string;
  readonly share: number | null;
  readonly metric: TokenRowMetric;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const hit = row.tokens ? cacheHitShare(row.tokens) : null;
  return (
    <div className="flex min-w-40 flex-col gap-0.5 text-xs">
      <span className="flex items-center gap-1.5 text-foreground">
        <span aria-hidden className="size-2 shrink-0 rounded-xs" style={{ background: color }} />
        <span className="truncate">{row.label}</span>
      </span>
      <DetailLine label={gt`Tokens`} value={formatContextWindowTokens(row.total, locale)} />
      {hit !== null ? (
        <DetailLine label={gt`Cached input`} value={formatPercent(hit, 0, locale)} />
      ) : null}
      {share !== null ? (
        <DetailLine
          label={metric === "cost" ? gt`Share of cost` : gt`Share of thread`}
          value={formatPercent(share, 0, locale)}
        />
      ) : null}
      {row.costUsd !== null ? (
        <DetailLine label={gt`Estimated cost`} value={formatCost(row.costUsd, locale)} strong />
      ) : null}
    </div>
  );
}

function DetailLine({
  label,
  value,
  strong = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
}) {
  return (
    <span className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", strong ? "text-foreground" : "text-foreground/80")}>
        {value}
      </span>
    </span>
  );
}

function TokenRow({
  row,
  color,
  share,
  options,
}: {
  readonly row: TokenRowData;
  readonly color: string;
  readonly share: number;
  readonly options: TokenOptions;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const cost = row.costUsd === null ? null : formatCost(row.costUsd, locale);
  return (
    <Tooltip>
      <TooltipTrigger
        delay={150}
        render={
          <div
            tabIndex={0}
            aria-label={[
              gt`${{ label: row.label }}: ${{ tokens: row.total.toLocaleString(locale) }} tokens`,
              ...(cost === null ? [] : [gt`Estimated cost ${{ cost }}`]),
            ].join(". ")}
            className="flex cursor-default flex-col gap-1 rounded-md px-2 py-1 outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]"
          />
        }
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <RowIcon driver={row.driver} kind={row.kind} />
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{row.label}</span>
          <span className="shrink-0 font-medium whitespace-nowrap text-foreground/80 tabular-nums">
            <TokenCount
              nonCached={rowNonCached(row)}
              total={row.total}
              showTotal={options.cachedTotal}
            />
          </span>
          {options.cost && cost !== null ? (
            <span className="w-12 shrink-0 text-end text-muted-foreground tabular-nums">
              {cost}
            </span>
          ) : null}
        </span>
        {options.rowBars ? (
          <span className="relative ms-[1.125rem] h-[3px] rounded-full bg-muted-foreground/20 forced-colors:outline">
            {share > 0 ? (
              <span
                className="absolute inset-y-0 left-0 rounded-full forced-colors:bg-[Highlight]"
                style={{ width: `max(${share * 100}%, 6px)`, background: color }}
              />
            ) : null}
          </span>
        ) : null}
      </TooltipTrigger>
      <TooltipPopup {...DETAILS_POPUP}>
        <TokenDetails row={row} color={color} share={share} metric={options.metric} />
      </TooltipPopup>
    </Tooltip>
  );
}

/** What a lone row's tokens were, since its count only repeats the thread's total. */
function TokenKinds({ tokens }: { readonly tokens: TokenTotals }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  return (
    <div className="flex flex-col gap-0.5 py-1 ps-6.5 pe-2">
      <DetailLine
        label={gt`Uncached input`}
        value={formatContextWindowTokens(tokens.input - tokens.cachedInput, locale)}
      />
      <DetailLine
        label={gt`Cached input`}
        value={formatContextWindowTokens(tokens.cachedInput, locale)}
      />
      <DetailLine
        label={gt({ context: "output tokens" })`Output`}
        value={formatContextWindowTokens(tokens.output, locale)}
      />
    </div>
  );
}

/** Rows for a thread's own agents, priced where a rate is known. */
function tokenRows(
  usage: ThreadTokenUsage,
  rates: ReadonlyMap<string, UsageModelRate> | null,
  labels: {
    readonly mainAgent: string;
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
      label: shortModelName(row.model) ?? driverLabel(row.driver) ?? labels.mainAgent,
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

/** Non-cached tokens, then the full count dimmed when the cache made it larger. */
function TokenCount({
  nonCached,
  total,
  showTotal = true,
  precise = false,
}: {
  readonly nonCached: number;
  readonly total: number;
  readonly showTotal?: boolean;
  /** One more digit on the non-cached count, so a running turn visibly moves a large one. */
  readonly precise?: boolean;
}) {
  const locale = useFormattingLocale();
  return (
    <>
      {formatContextWindowTokens(nonCached, locale, precise)}
      {showTotal && total > nonCached ? (
        <span className="font-normal text-muted-foreground/60">
          {" / "}
          {formatContextWindowTokens(total, locale)}
        </span>
      ) : null}
    </>
  );
}

/**
 * One row per subagent model: provider-native subagents, delegated threads and lump shares on
 * the same model add up. A merged row takes the place of its first member.
 */
function mergeSubagentsByModel(
  rows: readonly TokenRowData[],
  labelFor: (model: string) => string,
  unknownModelLabel: string,
): TokenRowData[] {
  const groups = new Map<string, TokenRowData[]>();
  for (const row of rows) {
    if (row.kind !== "subagent" && row.kind !== "child") continue;
    const key = row.model ?? "";
    groups.set(key, [...(groups.get(key) ?? []), row]);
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

function sumCosts(rows: readonly TokenRowData[]): number | null {
  const priced = rows.filter((row) => row.costUsd !== null);
  return priced.length === 0 ? null : priced.reduce((sum, row) => sum + row.costUsd!, 0);
}

function sumTokens(rows: readonly TokenRowData[]): TokenTotals {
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

interface ThreadTokenSummary {
  readonly rows: readonly TokenRowData[];
  readonly colors: readonly string[];
  /** The chosen metric, or tokens while no row has a price. */
  readonly metric: TokenRowMetric;
  /** The thread's own tokens plus its app-owned subagent threads'. */
  readonly total: number;
  /** The part of `total` sent or received outside the prompt cache. */
  readonly nonCached: number;
  readonly cost: number | null;
  readonly tokens: TokenTotals;
  readonly turns: number;
}

/** A thread's token rows, its app-owned subagent threads included as one row each. */
function useThreadTokenSummary(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  options: TokenOptions,
): ThreadTokenSummary | null {
  const gt = useGT();
  const usage = useThreadTokenUsage(scopeThreadRef(environmentId, threadId));
  const children = usage?.children ?? [];
  const childRefs = children.map((child) => scopeThreadRef(environmentId, child.threadId));
  const childLiveOutput = useLiveOutputTokens(childRefs);
  const childUsages = useQuietThreadProjections(childRefs).map((structure) =>
    structure?.projection ? summarizeThreadTokenUsage(structure.projection, childLiveOutput) : null,
  );
  const models = [
    ...new Set([usage, ...childUsages].flatMap((entry) => (entry ? threadTokenModels(entry) : []))),
  ].toSorted();
  const rates = useModelRates(environmentId, models);
  if (usage === null) return null;
  // Short, so each row keeps its numbers in view.
  const labels = {
    mainAgent: gt`Main agent`,
    compaction: gt({ context: "token row: tokens spent compacting the conversation" })`Compaction`,
    compactionOf: (model: string) =>
      gt({
        context: "token row: tokens this model spent compacting the conversation",
      })`${{ model }} compaction`,
    subagentsOf: (model: string) =>
      gt({ context: "token row: subagents that ran on this model" })`${{ model }} subagents`,
  };
  const agentRows: TokenRowData[] = [
    ...tokenRows(usage, rates, labels),
    ...children.flatMap((child, index): TokenRowData[] => {
      const childUsage = childUsages[index];
      if (!childUsage || childUsage.total === 0) return [];
      const childRows = tokenRows(childUsage, rates, labels);
      const main = childUsage.main[0] ?? null;
      return [
        {
          key: child.threadId,
          kind: "child",
          label: child.title,
          driver: main?.driver ?? null,
          model: main?.model ?? null,
          tokens: sumTokens(childRows),
          total: childUsage.total,
          turns: childRows.reduce((sum, entry) => sum + entry.turns, 0),
          costUsd: sumCosts(childRows),
        },
      ];
    }),
  ];
  const grouped = options.groupSubagents
    ? mergeSubagentsByModel(agentRows, labels.subagentsOf, gt`Subagents`)
    : agentRows;
  const cost = sumCosts(grouped);
  const metric = options.metric === "cost" && !cost ? "tokens" : options.metric;
  // Colors are dealt before ordering, so a row keeps its own when the metric changes.
  const groupedColors = rowColors(grouped.map((row) => row.colorDriver ?? row.driver));
  const colorOf = new Map(grouped.map((row, index) => [row, groupedColors[index]!]));
  const rows = orderTokenRows(grouped, metric);
  return {
    rows,
    colors: rows.map((row) => colorOf.get(row)!),
    metric,
    total: rows.reduce((sum, row) => sum + row.total, 0),
    nonCached: rows.reduce((sum, row) => sum + rowNonCached(row), 0),
    cost,
    tokens: sumTokens(rows),
    turns: rows.reduce((sum, row) => sum + row.turns, 0),
  };
}

/** The thread's token total beside its title; the breadcrumb hides it until the thread used any. */
export function ThreadTokenChip({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const [options] = useTokenOptions();
  const summary = useThreadTokenSummary(threadRef.environmentId, threadRef.threadId, options);
  if (summary === null || summary.total === 0) return null;
  const { rows, colors, cost } = summary;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-label={[
              gt`Tokens this thread used: ${{ tokens: summary.total.toLocaleString(locale) }}`,
              ...(cost === null ? [] : [gt`Estimated cost ${{ cost: formatCost(cost, locale) }}`]),
            ].join(". ")}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-foreground/[0.045] px-1.5 py-0.5 text-2xs font-medium text-muted-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
      >
        <CoinsIcon aria-hidden className="size-3" />
        <span>
          <TokenCount nonCached={summary.nonCached} total={summary.total} />
        </span>
        {cost !== null ? (
          <span className="text-muted-foreground/80">· {formatCost(cost, locale)}</span>
        ) : null}
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        <div className="flex min-w-48 flex-col gap-1 text-xs">
          <span className="text-foreground">
            {gt`Tokens this thread used: ${{ tokens: summary.total.toLocaleString(locale) }}`}
          </span>
          <ShareBar rows={rows} colors={colors} metric={summary.metric} />
          <TokenLegend rows={rows} colors={colors} only="main" />
          {rows.some((row) => row.kind !== "main") ? (
            <span className="text-muted-foreground">
              {gt`Subagent details are in the thread details panel.`}
            </span>
          ) : null}
          {cost !== null ? (
            <span className="text-muted-foreground">{gt`Costs are estimates at list prices.`}</span>
          ) : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

/** One line per row: its color, label, tokens and cost. */
function TokenLegend({
  rows,
  colors,
  only,
}: {
  readonly rows: readonly TokenRowData[];
  readonly colors: readonly string[];
  readonly only?: TokenRowKind;
}) {
  const locale = useFormattingLocale();
  return rows.map((row, index) =>
    only !== undefined && row.kind !== only ? null : (
      <span key={row.key} className="flex items-center gap-1.5 tabular-nums">
        <span
          aria-hidden
          className="size-2 shrink-0 rounded-xs"
          style={{ background: colors[index] }}
        />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{row.label}</span>
        <span className="text-foreground/80">
          <TokenCount nonCached={rowNonCached(row)} total={row.total} />
          {row.costUsd !== null ? ` · ${formatCost(row.costUsd, locale)}` : ""}
        </span>
      </span>
    ),
  );
}

function ShareBar({
  rows,
  colors,
  metric,
  details = false,
}: {
  readonly rows: readonly TokenRowData[];
  readonly colors: readonly string[];
  /** Sizes the segments; a row it counts as nothing has none. */
  readonly metric: TokenRowMetric;
  /** Each segment shows its row's details on hover; off inside another tooltip. */
  readonly details?: boolean;
}) {
  const value = (row: TokenRowData) => tokenRowValue(row, metric);
  const total = rows.reduce((sum, row) => sum + value(row), 0);
  if (total <= 0) return null;
  if (!details) {
    return (
      <div aria-hidden className="flex h-1.5 gap-px overflow-hidden rounded-full">
        {rows.map((row, index) =>
          value(row) > 0 ? (
            <span
              key={row.key}
              className="h-full min-w-0.5 forced-colors:bg-[Highlight]"
              style={{ flex: `${value(row) / total} 1 0`, background: colors[index] }}
            />
          ) : null,
        )}
      </div>
    );
  }
  // A taller hit area than the 6px bar, so each segment is easy to hover.
  return (
    <div className="flex gap-px">
      {rows.map((row, index) =>
        value(row) > 0 ? (
          <Tooltip key={row.key}>
            <TooltipTrigger
              delay={150}
              render={
                <span
                  aria-label={row.label}
                  className="group/segment flex min-w-0.5 cursor-default items-center py-1 first:[&>span]:rounded-s-full last:[&>span]:rounded-e-full"
                  style={{ flex: `${value(row) / total} 1 0` }}
                />
              }
            >
              <span
                className="h-1.5 w-full transition-[filter] group-hover/segment:brightness-125 forced-colors:bg-[Highlight]"
                style={{ background: colors[index] }}
              />
            </TooltipTrigger>
            <TooltipPopup {...DETAILS_POPUP}>
              <TokenDetails
                row={row}
                color={colors[index]!}
                share={value(row) / total}
                metric={metric}
              />
            </TooltipPopup>
          </Tooltip>
        ) : null,
      )}
    </div>
  );
}

/** Orders the token rows and chooses what each one shows. */
function TokenOptionsMenu() {
  const gt = useGT();
  const [options, setOptions] = useTokenOptions();
  const toggle = (key: Exclude<keyof TokenOptions, "metric">) => ({
    checked: options[key],
    onCheckedChange: (checked: boolean) => setOptions({ ...options, [key]: checked }),
  });
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="ghost-muted" size="icon-micro" aria-label={gt`Token usage options`} />
        }
      >
        <EllipsisIcon aria-hidden className="size-3 shrink-0" />
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuGroup>
          <MenuGroupLabel>
            <T>Order and size by</T>
          </MenuGroupLabel>
          <MenuRadioGroup
            value={options.metric}
            onValueChange={(metric: TokenRowMetric) => setOptions({ ...options, metric })}
          >
            <MenuRadioItem value="tokens">
              <T>All tokens</T>
            </MenuRadioItem>
            <MenuRadioItem value="nonCached">
              <T>Non-cached tokens</T>
            </MenuRadioItem>
            <MenuRadioItem value="cost">
              <T>Estimated API cost</T>
            </MenuRadioItem>
          </MenuRadioGroup>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>
            <T context="menu heading: which token figures are visible">Show</T>
          </MenuGroupLabel>
          <MenuCheckboxItem {...toggle("cachedTotal")}>
            <T>Total with cached tokens</T>
          </MenuCheckboxItem>
          <MenuCheckboxItem {...toggle("cost")}>
            <T>Estimated cost</T>
          </MenuCheckboxItem>
          <MenuCheckboxItem {...toggle("rowBars")}>
            <T>Bar under each row</T>
          </MenuCheckboxItem>
        </MenuGroup>
        <MenuSeparator />
        <MenuCheckboxItem {...toggle("groupSubagents")}>
          <T>Group subagents by model</T>
        </MenuCheckboxItem>
      </MenuPopup>
    </Menu>
  );
}

export function ThreadDetailsTokens({
  environmentId,
  threadId,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const [options] = useTokenOptions();
  const summary = useThreadTokenSummary(environmentId, threadId, options);
  const [breakdown, setBreakdown] = useLocalStorage(
    "t3code:thread-details:token-breakdown",
    true,
    Schema.Boolean,
  );
  if (summary === null || summary.rows.length === 0) return null;
  const { rows, colors, cost, metric, total } = summary;
  const metricTotal = rows.reduce((sum, row) => sum + tokenRowValue(row, metric), 0);
  const drivers = [...new Set(rows.flatMap((row) => (row.driver === null ? [] : [row.driver])))];
  const totalLabel = (
    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-semibold text-foreground tabular-nums">
      {drivers.map((driver) => (
        <ProviderInstanceIcon
          key={driver}
          driverKind={driver}
          displayName={driverLabel(driver) ?? driver}
          size="compact"
          iconClassName="size-3.5"
        />
      ))}
      <span className="min-w-0 flex-1 truncate">
        <TokenCount
          nonCached={summary.nonCached}
          total={total}
          precise
          showTotal={options.cachedTotal}
        />
      </span>
      {options.cost && cost !== null ? (
        <span className="shrink-0 font-medium text-muted-foreground">
          {formatCost(cost, locale)}
        </span>
      ) : null}
    </span>
  );
  return (
    <ThreadDetailsSection
      headingId="thread-details-tokens-heading"
      title={gt`Thread tokens`}
      data-thread-details-compact-rows
      // The total speaks for itself; the title stays for screen readers only.
      showHeading={false}
    >
      {total > 0 ? (
        <div className="flex min-h-7 min-w-0 items-center gap-2 px-2">
          {totalLabel}
          <Button
            variant="ghost-muted"
            size="icon-micro"
            aria-expanded={breakdown}
            aria-label={breakdown ? gt`Show the total only` : gt`Show tokens by agent`}
            onClick={() => setBreakdown(!breakdown)}
          >
            <ChevronDownIcon
              aria-hidden
              className={cn("size-3 shrink-0 transition-transform", !breakdown && "-rotate-90")}
            />
          </Button>
          <TokenOptionsMenu />
        </div>
      ) : null}
      {total > 0 ? (
        <div className="px-2">
          <ShareBar rows={rows} colors={colors} metric={metric} details />
        </div>
      ) : null}
      {breakdown || total === 0 ? (
        <div className="flex flex-col text-xs">
          {rows.map((row, index) => (
            <TokenRow
              key={row.key}
              row={row}
              color={colors[index]!}
              share={metricTotal > 0 ? tokenRowValue(row, metric) / metricTotal : 0}
              options={{ ...options, metric }}
            />
          ))}
          {rows.length === 1 && rows[0]!.tokens !== null ? (
            <TokenKinds tokens={rows[0]!.tokens} />
          ) : null}
        </div>
      ) : null}
    </ThreadDetailsSection>
  );
}
