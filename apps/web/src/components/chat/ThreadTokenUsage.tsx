import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentId,
  OrchestrationV2Subagent,
  ProviderDriverKind,
  ScopedThreadRef,
  ThreadId,
  UsageModelRate,
} from "@t3tools/contracts";
import { formatPercent, formatUsd } from "@t3tools/shared/usageFormat";
import { useGT } from "gt-react";
import { BotIcon, CoinsIcon, LayersIcon, WorkflowIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { useQuietThreadProjection } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { providerClients } from "../settings/providerDriverMeta";
import { PROVIDER_PRESENTATION } from "../usage/usageProviders";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ProviderInstanceIcon, providerLogoColor } from "./ProviderInstanceIcon";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  cacheHitShare,
  estimateCostUsd,
  nonCachedTokens,
  summarizeThreadTokenUsage,
  threadNonCachedTokens,
  threadTokenModels,
  tokenTotal,
  type ThreadTokenUsage,
  type TokenTotals,
} from "./threadTokenUsage.logic";

function useThreadTokenUsage(threadRef: ScopedThreadRef): ThreadTokenUsage | null {
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  return projection === null ? null : summarizeThreadTokenUsage(projection);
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
  const projection =
    useQuietThreadProjection(
      sourceThreadId === null ? null : scopeThreadRef(environmentId, sourceThreadId),
    )?.projection ?? null;
  if (reported) {
    const tokens = nonCachedTokens({
      input: reported.inputTokens,
      cachedInput: reported.cachedInputTokens,
      output: reported.outputTokens,
    });
    return tokens > 0 ? tokens : null;
  }
  if (projection === null) return null;
  const usage = summarizeThreadTokenUsage(projection);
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

/** One color per row: the provider's own, lighter for each further row of the same provider. */
function rowColors(drivers: ReadonlyArray<ProviderDriverKind | null>): string[] {
  const seen = new Map<string, number>();
  return drivers.map((driver) => {
    const key = driver ?? "";
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    const base = driverColor(driver);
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

function formatCost(value: number, locale: string | undefined) {
  return value > 0 && value < 0.01 ? `<${formatUsd(0.01, locale)}` : formatUsd(value, locale);
}

function RowIcon({ driver, kind }: { driver: ProviderDriverKind | null; kind: TokenRowKind }) {
  if (driver !== null) {
    return (
      <ProviderInstanceIcon
        driverKind={driver}
        displayName={driverLabel(driver) ?? driver}
        size="compact"
        iconClassName="size-3"
      />
    );
  }
  const Icon = kind === "workflow" ? WorkflowIcon : kind === "other" ? LayersIcon : BotIcon;
  return <Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" />;
}

type TokenRowKind = "main" | "subagent" | "other" | "workflow" | "child";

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
  /** The model whose rate priced a row that names none, such as a lump sum. */
  readonly pricedAs?: string | null;
  readonly cacheEstimated?: boolean;
  /** Whose color a row without a provider of its own takes. */
  readonly colorDriver?: ProviderDriverKind | null;
}

function TokenDetails({
  row,
  color,
  share,
}: {
  readonly row: TokenRowData;
  readonly color: string;
  readonly share: number | null;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const hit = row.tokens ? cacheHitShare(row.tokens) : null;
  const provider = driverLabel(row.driver);
  return (
    <div className="flex min-w-44 flex-col gap-0.5 text-xs">
      <span className="flex items-center gap-1.5 text-foreground">
        <span aria-hidden className="size-2 shrink-0 rounded-xs" style={{ background: color }} />
        <span className="truncate">{row.label}</span>
      </span>
      {row.model !== null && row.model !== row.label ? (
        <span className="text-muted-foreground">
          {provider ? `${provider} · ${row.model}` : row.model}
        </span>
      ) : provider && row.kind === "main" ? (
        <span className="text-muted-foreground">{provider}</span>
      ) : null}
      {row.tokens ? (
        <>
          <DetailLine label={gt`Input`} value={row.tokens.input.toLocaleString(locale)} />
          {row.tokens.cachedInput > 0 ? (
            <DetailLine
              label={gt`Cached input`}
              value={`${row.tokens.cachedInput.toLocaleString(locale)}${hit === null ? "" : ` · ${formatPercent(hit, 0, locale)}`}`}
            />
          ) : null}
          <DetailLine label={gt`Output`} value={row.tokens.output.toLocaleString(locale)} />
        </>
      ) : (
        <DetailLine label={gt`Tokens`} value={row.total.toLocaleString(locale)} />
      )}
      {row.turns > 0 ? (
        <DetailLine label={gt`Turns`} value={row.turns.toLocaleString(locale)} />
      ) : null}
      {share !== null ? (
        <DetailLine label={gt`Share of thread`} value={formatPercent(share, 0, locale)} />
      ) : null}
      {row.costUsd !== null ? (
        <DetailLine label={gt`Estimated cost`} value={formatCost(row.costUsd, locale)} strong />
      ) : row.tokens && row.kind !== "child" ? (
        <span className="text-muted-foreground">{gt`No list price for this model.`}</span>
      ) : null}
      {row.cacheEstimated ? (
        <span className="text-muted-foreground">
          {gt`Cached share estimated from the main agent.`}
        </span>
      ) : null}
      {row.pricedAs && row.costUsd !== null ? (
        <span className="text-muted-foreground">
          {gt`Priced at ${{ model: row.pricedAs }} rates.`}
        </span>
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
  icon,
}: {
  readonly row: TokenRowData;
  readonly color: string;
  readonly share: number | null;
  readonly icon?: ReactNode;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const tokens = formatContextWindowTokens(row.total, locale);
  const cost = row.costUsd === null ? null : formatCost(row.costUsd, locale);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            tabIndex={0}
            aria-label={[
              gt`${{ label: row.label }}: ${{ tokens: row.total.toLocaleString(locale) }} tokens`,
              ...(cost === null ? [] : [gt`Estimated cost ${{ cost }}`]),
            ].join(". ")}
            className="flex cursor-default flex-col gap-1 rounded-lg px-2.5 py-1.5 outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]"
          />
        }
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {icon ?? <RowIcon driver={row.driver} kind={row.kind} />}
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{row.label}</span>
          <span className="shrink-0 whitespace-nowrap tabular-nums">
            <span className="font-medium text-foreground/80">{tokens}</span>
            {cost !== null ? <span className="text-muted-foreground"> · {cost}</span> : null}
          </span>
        </span>
        {share !== null ? (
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
      <TooltipPopup side="left" sideOffset={16}>
        <TokenDetails row={row} color={color} share={share} />
      </TooltipPopup>
    </Tooltip>
  );
}

/** Rows for a thread's own agents, priced where a rate is known. */
function tokenRows(
  usage: ThreadTokenUsage,
  rates: ReadonlyMap<string, UsageModelRate> | null,
  labels: { readonly mainAgent: string; readonly other: string },
): TokenRowData[] {
  const price = (model: string | null, tokens: TokenTotals) =>
    rates === null || model === null ? null : estimateCostUsd(tokens, rates.get(model));
  // Lump sums name no model; the thread's main model is the best guess at their rate.
  const lumpModel = usage.main[0]?.model ?? null;
  return [
    ...usage.main.map((row) => ({
      key: row.key,
      kind: "main" as const,
      label: row.model ?? driverLabel(row.driver) ?? labels.mainAgent,
      driver: row.driver,
      model: row.model,
      tokens: row.tokens,
      total: tokenTotal(row.tokens),
      turns: row.turns,
      costUsd: price(row.model, row.tokens),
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
      costUsd: price(row.model, row.tokens),
    })),
    ...(usage.other
      ? [
          {
            key: "other",
            kind: "other" as const,
            label: labels.other,
            driver: null,
            model: null,
            tokens: usage.other,
            total: tokenTotal(usage.other),
            turns: 0,
            costUsd: price(lumpModel, usage.other),
            pricedAs: lumpModel,
            cacheEstimated: usage.otherCacheEstimated,
            colorDriver: usage.main[0]?.driver ?? null,
          },
        ]
      : []),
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

/** The thread's token total beside its title; the breadcrumb hides it until the thread used any. */
export function ThreadTokenChip({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const usage = useThreadTokenUsage(threadRef);
  const rates = useModelRates(threadRef.environmentId, usage ? threadTokenModels(usage) : []);
  if (usage === null || usage.total === 0) return null;
  const rows = tokenRows(usage, rates, {
    mainAgent: gt`Main agent`,
    other: gt`Native subagents and compaction`,
  });
  const colors = rowColors(rows.map((row) => row.colorDriver ?? row.driver));
  const cost = sumCosts(rows);
  const total = formatContextWindowTokens(usage.total, locale);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-label={[
              gt`Tokens this thread used: ${{ tokens: usage.total.toLocaleString(locale) }}`,
              ...(cost === null ? [] : [gt`Estimated cost ${{ cost: formatCost(cost, locale) }}`]),
            ].join(". ")}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-foreground/[0.045] px-1.5 py-0.5 text-2xs font-medium text-muted-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
      >
        <CoinsIcon aria-hidden className="size-3" />
        {total}
        {cost !== null ? (
          <span className="text-muted-foreground/80">· {formatCost(cost, locale)}</span>
        ) : null}
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        <div className="flex min-w-48 flex-col gap-1 text-xs">
          <span className="text-foreground">
            {gt`Tokens this thread used: ${{ tokens: usage.total.toLocaleString(locale) }}`}
          </span>
          <ShareBar rows={rows} colors={colors} total={usage.total} />
          {rows
            .filter((row) => row.kind === "main")
            .map((row, index) => (
              <span key={row.key} className="flex items-center gap-1.5 tabular-nums">
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-xs"
                  style={{ background: colors[index] }}
                />
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{row.label}</span>
                <span className="text-foreground/80">
                  {formatContextWindowTokens(row.total, locale)}
                  {row.costUsd !== null ? ` · ${formatCost(row.costUsd, locale)}` : ""}
                </span>
              </span>
            ))}
          {rows.some((row) => row.kind !== "main") || usage.children.length > 0 ? (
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

function ShareBar({
  rows,
  colors,
  total,
}: {
  readonly rows: readonly TokenRowData[];
  readonly colors: readonly string[];
  readonly total: number;
}) {
  if (total <= 0) return null;
  return (
    <div aria-hidden className="flex h-1.5 gap-px overflow-hidden rounded-full">
      {rows.map((row, index) =>
        row.total > 0 ? (
          <span
            key={row.key}
            className="h-full min-w-0.5 forced-colors:bg-[Highlight]"
            style={{ flex: `${row.total / total} 1 0`, background: colors[index] }}
          />
        ) : null,
      )}
    </div>
  );
}

function ChildThreadTokensRow({
  environmentId,
  threadId,
  title,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly title: string;
}) {
  const gt = useGT();
  const usage = useThreadTokenUsage(scopeThreadRef(environmentId, threadId));
  const rates = useModelRates(environmentId, usage ? threadTokenModels(usage) : []);
  if (usage === null || usage.total === 0) return null;
  const rows = tokenRows(usage, rates, {
    mainAgent: gt`Main agent`,
    other: gt`Native subagents and compaction`,
  });
  const main = usage.main[0] ?? null;
  const row: TokenRowData = {
    key: threadId,
    kind: "child",
    label: title,
    driver: main?.driver ?? null,
    model: main?.model ?? null,
    tokens: sumTokens(rows),
    total: usage.total,
    turns: rows.reduce((sum, entry) => sum + entry.turns, 0),
    costUsd: sumCosts(rows),
  };
  return (
    <TokenRow
      row={row}
      color={rowColors([row.driver])[0]!}
      share={null}
      icon={<RowIcon driver={row.driver} kind="child" />}
    />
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
  const usage = useThreadTokenUsage(scopeThreadRef(environmentId, threadId));
  const rates = useModelRates(environmentId, usage ? threadTokenModels(usage) : []);
  if (usage === null) return null;
  const rows = tokenRows(usage, rates, {
    mainAgent: gt`Main agent`,
    other: gt`Native subagents and compaction`,
  });
  if (rows.length === 0 && usage.children.length === 0) return null;
  const colors = rowColors(rows.map((row) => row.colorDriver ?? row.driver));
  const cost = sumCosts(rows);
  const totals = sumTokens(rows);
  const hit = cacheHitShare(totals);
  const turns = rows.reduce((sum, row) => sum + row.turns, 0);
  const share = (tokens: number) => (usage.total > 0 ? tokens / usage.total : 0);
  const summary = [
    ...(hit === null ? [] : [gt`${{ share: formatPercent(hit, 0, locale) }} cached`]),
    ...(turns > 0 ? [gt`Turns: ${{ turns: turns.toLocaleString(locale) }}`] : []),
    ...(cost === null ? [] : [gt`list-price estimate`]),
  ];
  return (
    <ThreadDetailsSection
      headingId="thread-details-tokens-heading"
      title={gt`Thread tokens`}
      data-thread-details-compact-rows
      actions={
        usage.total > 0 ? (
          <span className="text-2xs font-medium text-foreground/80 tabular-nums">
            {formatContextWindowTokens(usage.total, locale)}
            {cost !== null ? (
              <span className="text-muted-foreground"> · {formatCost(cost, locale)}</span>
            ) : null}
          </span>
        ) : undefined
      }
    >
      {usage.total > 0 ? (
        <div className="mb-1.5 px-2.5">
          <ShareBar rows={rows} colors={colors} total={usage.total} />
        </div>
      ) : null}
      <div className="flex flex-col text-xs">
        {rows.map((row, index) => (
          <TokenRow key={row.key} row={row} color={colors[index]!} share={share(row.total)} />
        ))}
        {usage.children.map((child) => (
          <ChildThreadTokensRow
            key={child.threadId}
            environmentId={environmentId}
            threadId={child.threadId}
            title={child.title}
          />
        ))}
      </div>
      {summary.length > 0 ? (
        <p className="mt-1 px-2.5 text-2xs text-muted-foreground tabular-nums">
          {summary.join(" · ")}
        </p>
      ) : null}
    </ThreadDetailsSection>
  );
}
