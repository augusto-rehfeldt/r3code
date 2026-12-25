import { useAtomValue } from "@effect/atom-react";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import {
  delegatedTokenRows,
  mergeSubagentsByModel,
  orderTokenRows,
  rateQueryModels,
  rowNonCached,
  sumCosts,
  summarizeThreadTokenUsage,
  sumTokens,
  tokenRows,
  tokenTotal,
} from "@t3tools/client-runtime/state/thread-token-usage";
import { createThreadUsageSourceAtoms } from "@t3tools/client-runtime/state/thread-usage-sources";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import { type EnvironmentId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { formatTokens, formatUsd } from "@t3tools/shared/usageFormat";
import { T, useGT } from "gt-react-native";
import { View } from "react-native";

import { ProviderIcon } from "../../components/ProviderIcon";
import { AppText as Text } from "../../components/ui/AppText";
import { FitSheet } from "../../components/ui/FitSheet";
import { ListRowLayout } from "../../components/ui/ListRowLayout";
import { ListSection } from "../../components/ui/ListSection";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { environmentThreadDetails } from "../../state/threads";
import { useQuietThreadStructure } from "../../state/use-thread-detail";
import { usageProviderKind, useProviderColors, useUsageMixColors } from "../usage/usageProviders";

const usageSources = createThreadUsageSourceAtoms(environmentThreadDetails);
/** Tells apart rows of the same provider. */
const SHADES = [1, 0.68, 0.46, 0.3];

function formatCost(value: number, locale: string) {
  return value > 0 && value < 0.01 ? `<${formatUsd(0.01, locale)}` : formatUsd(value, locale);
}

function useThreadTokenSummary(environmentId: EnvironmentId, threadId: ThreadId) {
  const gt = useGT();
  const root = { environmentId, threadId };
  const projection = useQuietThreadStructure(root)?.projection ?? null;
  const children = useAtomValue(usageSources.delegatedThreadProjectionsAtom(root));
  const liveOutput = useAtomValue(
    usageSources.liveOutputTokensAtom([root, ...children.map((child) => child.ref)]),
  );
  const usage = projection === null ? null : summarizeThreadTokenUsage(projection, liveOutput);
  const childUsages = children.map((child) => ({
    threadId: child.ref.threadId,
    title: child.title,
    usage: summarizeThreadTokenUsage(child.structure.projection, liveOutput),
  }));
  const models = rateQueryModels([usage, ...childUsages.map((child) => child.usage)]);
  const rateList = useEnvironmentQuery(
    models.length === 0
      ? null
      : serverEnvironment.usageModelRates({ environmentId, input: { models } }),
  ).data;
  if (usage === null) return null;
  const rates =
    rateList === null ? null : new Map(rateList.rates.map((rate) => [rate.model, rate]));
  const labels = {
    mainAgent: gt`Main agent`,
    driver: (driver: ProviderDriverKind) => PROVIDER_DISPLAY_NAMES[driver] ?? driver,
    compaction: gt({ context: "token row: tokens spent compacting the conversation" })`Compaction`,
    compactionOf: (model: string) =>
      gt({
        context: "token row: tokens this model spent compacting the conversation",
      })`${{ model }} compaction`,
    subagentsOf: (model: string) =>
      gt({ context: "token row: subagents that ran on this model" })`${{ model }} subagents`,
  };
  const rows = orderTokenRows(
    mergeSubagentsByModel(
      [
        ...tokenRows(usage, rates, labels),
        ...childUsages.flatMap((child) => delegatedTokenRows(child, rates, labels)),
      ],
      labels.subagentsOf,
      gt`Subagents`,
    ),
    "tokens",
  );
  return {
    rows,
    total: rows.reduce((sum, row) => sum + row.total, 0),
    nonCached: rows.reduce((sum, row) => sum + rowNonCached(row), 0),
    cost: sumCosts(rows),
    tokens: sumTokens(rows),
  };
}

type Row = NonNullable<ReturnType<typeof useThreadTokenSummary>>["rows"][number];

function useRowColors(rows: readonly Row[]) {
  const colors = useProviderColors();
  const other = useUsageMixColors().other;
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const kind = usageProviderKind(row.colorDriver ?? row.driver ?? "");
    const index = seen.get(kind ?? "") ?? 0;
    seen.set(kind ?? "", index + 1);
    return {
      backgroundColor: kind === null ? other : colors[kind],
      opacity: SHADES[index % SHADES.length]!,
    };
  });
}

export function ThreadTokensSheet({
  route,
}: StaticScreenProps<{ readonly environmentId: EnvironmentId; readonly threadId: ThreadId }>) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const navigation = useNavigation();
  const summary = useThreadTokenSummary(route.params.environmentId, route.params.threadId);
  const rows = summary?.rows ?? [];
  const colors = useRowColors(rows);
  /** Tokens outside the cache, then the full count when the cache made it larger. */
  const count = (nonCached: number, total: number) =>
    total > nonCached
      ? `${formatTokens(nonCached, locale)} / ${formatTokens(total, locale)}`
      : formatTokens(total, locale);
  return (
    <FitSheet
      header={<SheetHeader title={gt`Thread tokens`} onClose={() => navigation.goBack()} />}
    >
      {summary === null || summary.total === 0 ? (
        <Text className="py-6 text-center text-foreground-muted">
          <T>No tokens used yet.</T>
        </Text>
      ) : (
        <>
          <View className="gap-3 px-1">
            <View className="flex-row items-baseline justify-between gap-3">
              <Text className="shrink text-2xl font-t3-medium text-foreground">
                {count(summary.nonCached, summary.total)}
              </Text>
              {summary.cost !== null ? (
                <Text className="text-lg text-foreground-muted">
                  {formatCost(summary.cost, locale)}
                </Text>
              ) : null}
            </View>
            <Text textRole="footnote" className="text-foreground-muted">
              <T>Non-cached tokens / all tokens</T>
            </Text>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              className="h-2 flex-row gap-px overflow-hidden rounded-full"
            >
              {rows.map((row, index) =>
                row.total > 0 ? (
                  <View key={row.key} style={[{ flex: row.total, minWidth: 2 }, colors[index]]} />
                ) : null,
              )}
            </View>
          </View>
          <ListSection>
            {rows.map((row, index) => (
              <ListRowLayout
                key={row.key}
                leading={
                  row.driver !== null && row.kind !== "compaction" ? (
                    <ProviderIcon provider={row.driver} size={18} />
                  ) : (
                    <View className="size-2.5 rounded-full" style={colors[index]} />
                  )
                }
                label={row.label}
                description={count(rowNonCached(row), row.total)}
                detail={row.costUsd === null ? undefined : formatCost(row.costUsd, locale)}
              />
            ))}
          </ListSection>
          {tokenTotal(summary.tokens) > 0 ? (
            <ListSection
              footer={summary.cost === null ? undefined : gt`Costs are estimates at list prices.`}
            >
              <ListRowLayout
                label={gt`Uncached input`}
                detail={formatTokens(summary.tokens.input - summary.tokens.cachedInput, locale)}
              />
              <ListRowLayout
                label={gt`Cached input`}
                detail={formatTokens(summary.tokens.cachedInput, locale)}
              />
              <ListRowLayout
                label={gt({ context: "output tokens" })`Output`}
                detail={formatTokens(summary.tokens.output, locale)}
              />
            </ListSection>
          ) : null}
        </>
      )}
    </FitSheet>
  );
}
