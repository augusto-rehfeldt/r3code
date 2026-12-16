import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentId,
  OrchestrationV2Subagent,
  ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CoinsIcon } from "lucide-react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { useQuietThreadProjection } from "../../state/entities";
import { providerClients } from "../settings/providerDriverMeta";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import { UsageRow } from "./ThreadDetailsUsage";
import {
  nonCachedTokens,
  summarizeThreadTokenUsage,
  threadNonCachedTokens,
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

function TokenBreakdown({ tokens }: { readonly tokens: TokenTotals }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  return (
    <>
      <span className="text-muted-foreground">
        {tokens.cachedInput > 0
          ? gt`Input: ${{ tokens: tokens.input.toLocaleString(locale) }}, ${{ cached: tokens.cachedInput.toLocaleString(locale) }} cached`
          : gt`Input: ${{ tokens: tokens.input.toLocaleString(locale) }}`}
      </span>
      <span className="text-muted-foreground">
        {gt`Output: ${{ tokens: tokens.output.toLocaleString(locale) }}`}
      </span>
    </>
  );
}

/** The thread's token total beside its title; the breadcrumb hides it until the thread used any. */
export function ThreadTokenChip({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const usage = useThreadTokenUsage(threadRef);
  if (usage === null || usage.total === 0) return null;
  const total = formatContextWindowTokens(usage.total, locale);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-label={gt`Tokens this thread used: ${{ tokens: usage.total.toLocaleString(locale) }}`}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-foreground/[0.045] px-1.5 py-0.5 text-2xs font-medium text-muted-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
      >
        <CoinsIcon aria-hidden className="size-3" />
        {total}
      </TooltipTrigger>
      <TooltipPopup side="bottom">
        <div className="flex flex-col gap-0.5 text-xs">
          <span className="text-foreground">
            {gt`Tokens this thread used: ${{ tokens: usage.total.toLocaleString(locale) }}`}
          </span>
          {usage.main.map((row) => (
            <span key={row.key} className="text-muted-foreground tabular-nums">
              {`${row.model ?? (row.driver ? (providerClients.get(row.driver)?.label ?? row.driver) : "?")}: ${formatContextWindowTokens(tokenTotal(row.tokens), locale)}`}
            </span>
          ))}
          {usage.nativeSubagents.length + usage.workflows.length + usage.children.length > 0 ||
          usage.other ? (
            <span className="text-muted-foreground">
              {gt`Subagent details are in the thread details panel.`}
            </span>
          ) : null}
        </div>
      </TooltipPopup>
    </Tooltip>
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
  const locale = useFormattingLocale();
  const usage = useThreadTokenUsage(scopeThreadRef(environmentId, threadId));
  if (usage === null || usage.total === 0) return null;
  const value = formatContextWindowTokens(usage.total, locale);
  return (
    <UsageRow
      label={title}
      fill={null}
      tone={null}
      value={value}
      tooltip={
        <span className="text-foreground">
          {gt`${{ title }}: ${{ tokens: usage.total.toLocaleString(locale) }} tokens`}
        </span>
      }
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
  if (usage === null) return null;
  const share = (tokens: number) => (usage.total > 0 ? (tokens / usage.total) * 100 : 0);
  const rows = [
    ...usage.main.map((row) => ({
      key: row.key,
      label:
        row.model ??
        (row.driver ? (providerClients.get(row.driver)?.label ?? row.driver) : gt`Main agent`),
      tokens: row.tokens,
    })),
    ...usage.nativeSubagents.map((row) => ({ key: row.key, label: row.title, tokens: row.tokens })),
    ...(usage.other
      ? [
          {
            key: "other",
            label: gt`Native subagents and compaction`,
            tokens: usage.other,
          },
        ]
      : []),
  ];
  if (rows.length === 0 && usage.workflows.length === 0 && usage.children.length === 0) {
    return null;
  }
  return (
    <ThreadDetailsSection
      headingId="thread-details-tokens-heading"
      title={gt`Thread tokens`}
      data-thread-details-compact-rows
    >
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
        {rows.map((row) => (
          <UsageRow
            key={row.key}
            label={row.label}
            fill={share(tokenTotal(row.tokens))}
            tone={null}
            muted
            value={formatContextWindowTokens(tokenTotal(row.tokens), locale)}
            tooltip={
              <>
                <span className="text-foreground">{row.label}</span>
                <TokenBreakdown tokens={row.tokens} />
              </>
            }
          />
        ))}
        {usage.workflows.map((workflow) => (
          <UsageRow
            key={workflow.key}
            label={workflow.title}
            fill={share(workflow.totalTokens)}
            tone={null}
            muted
            value={formatContextWindowTokens(workflow.totalTokens, locale)}
            tooltip={
              <span className="text-foreground">
                {gt`${{ title: workflow.title }}: ${{ tokens: workflow.totalTokens.toLocaleString(locale) }} tokens`}
              </span>
            }
          />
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
    </ThreadDetailsSection>
  );
}
