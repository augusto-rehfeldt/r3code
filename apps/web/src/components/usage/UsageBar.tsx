import { tokenPassProvider } from "@t3tools/shared/vercelTokenPass";
import { TokenPassConnection, useTokenPassPools } from "./TokenPassUsage";
import { Popover, PopoverTrigger, PopoverPopup } from "../ui/popover";
import { useAtomValue } from "@effect/atom-react";
import {
  type LimitPool,
  type LimitPoolWindow,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  usageLimitDisplayPercent,
  providersWithLimits,
} from "@t3tools/shared/usageLimits";
import type { ServerProviderUsageLimits } from "@t3tools/contracts/providerUsageLimits";
import { formatResetsIn, limitsNotice, planDashboards } from "@t3tools/shared/usageLimitsCopy";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { useGT, useMessages } from "gt-react";
import {
  CalendarDaysIcon,
  CalendarRangeIcon,
  CheckIcon,
  Clock3Icon,
  ExternalLinkIcon,
  GaugeIcon,
  KeyRoundIcon,
  type LucideIcon,
  PercentIcon,
} from "lucide-react";
import { useState, type WheelEvent } from "react";
import { ensureLocalApi } from "../../localApi";
import { Button } from "../ui/button";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import { environmentPresentations } from "../../state/presentation";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../ui/select";
import { Toggle as ToggleButton } from "../ui/toggle";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  selectUsageWindows,
  USAGE_WINDOW_KINDS,
  type UsageWindowKind,
  usageWindowLabel,
} from "./selectUsageWindows";
import { usageLevelColor } from "./usageProviders";

const MAX_PROVIDERS = 5;
const Period = Schema.Literals(["both", "session", "weekly"]);
// Older saves may still list "other", which the bar no longer offers.
const WindowKinds = Schema.Array(Schema.Literals([...USAGE_WINDOW_KINDS, "other"]));
const Drivers = Schema.Array(Schema.String);

type Notices = ReadonlyMap<LimitPool["driver"], ServerProviderUsageLimits>;
const NO_NOTICES: Notices = new Map();

/** Providers that report limits; one without any windows stays listed, with its limits as the reason. */
const barAtom = Atom.make((get) => {
  const presentations = get(environmentPresentations.presentationsWithProvidersAtom);
  const pools = collectLimitPools(collectLimitAccounts(presentations), Date.now());
  const shown = new Set(pools.map((pool) => pool.driver));
  const notices = new Map<LimitPool["driver"], ServerProviderUsageLimits>();
  for (const presentation of presentations.values()) {
    for (const provider of providersWithLimits(presentation.serverConfig?.providers ?? [])) {
      if (provider.usageLimits && !shown.has(provider.driver)) {
        notices.set(provider.driver, provider.usageLimits);
      }
    }
  }
  const empty = [...notices.keys()].map((driver): LimitPool => ({
    driver,
    accounts: [],
    windows: [],
  }));
  return { pools: [...pools, ...empty], notices };
});
const WINDOW_ICONS: Record<LimitPoolWindow["kind"], LucideIcon> = {
  session: Clock3Icon,
  weekly: CalendarDaysIcon,
  monthly: CalendarRangeIcon,
  other: GaugeIcon,
};

function providerLabel(driver: LimitPool["driver"]): string {
  return (
    providerClients.get(driver)?.label ??
    planDashboards.find((entry) => entry.driver === driver)?.label ??
    String(driver)
  );
}

function poolPlans(pool: LimitPool): string {
  return [...new Set(pool.accounts.flatMap((account) => account.plan ?? []))].join(", ");
}

/** The provider logo, naming the provider and its plan on hover. */
function PoolIcon({ pool, size }: { readonly pool: LimitPool; readonly size: string }) {
  const label = providerLabel(pool.driver);
  const plan = poolPlans(pool);
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex shrink-0" />}>
        <ProviderInstanceIcon
          driverKind={pool.driver}
          displayName={label}
          className={size}
          iconClassName={size}
        />
      </TooltipTrigger>
      <TooltipPopup side="top">{plan ? `${label} · ${plan}` : label}</TooltipPopup>
    </Tooltip>
  );
}

export function UsageBar() {
  return <UsageBarControls {...useAtomValue(barAtom)} />;
}

function UsageWindowStat({
  window,
  showUsed,
  compact,
  numbersOnly,
}: {
  readonly window: LimitPoolWindow;
  readonly showUsed: boolean;
  readonly compact: boolean;
  readonly numbersOnly: boolean;
}) {
  const gt = useGT();
  const percent = usageLimitDisplayPercent(window.remainingPercent, showUsed);
  const level = usageLevelColor(100 - window.remainingPercent);
  const label = usageWindowLabel(window);
  const Icon = WINDOW_ICONS[window.kind];
  const stat = (
    <span
      className={
        compact
          ? "inline-flex items-center gap-1"
          : "inline-flex items-center gap-2 rounded-md bg-foreground/[0.045] px-2.5 py-1"
      }
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground/80" aria-hidden />
      <span className={compact || numbersOnly ? "sr-only" : "text-muted-foreground"}>{label}</span>
      <span
        aria-hidden
        className={`relative h-1.5 ${numbersOnly ? "hidden" : "hidden sm:block"} overflow-hidden rounded-full bg-foreground/10 ${compact ? "w-10" : "w-16"}`}
      >
        <span
          className="absolute inset-y-0 left-0 rounded-full"
          style={{
            width: `${percent}%`,
            backgroundImage: `linear-gradient(90deg, ${usageLevelColor(0)}, ${level})`,
          }}
        />
      </span>
      <strong
        className="font-semibold"
        style={{ color: `color-mix(in oklab, ${level} 70%, var(--foreground))` }}
      >
        {percent}%
      </strong>
      <span className="sr-only">
        {showUsed
          ? gt({ context: "after a usage percentage: share of the quota consumed" })`used`
          : gt({ context: "after a usage percentage: share of the quota remaining" })`left`}
      </span>
    </span>
  );
  return (
    <Tooltip>
      <TooltipTrigger render={stat} />
      <TooltipPopup side="top">
        <UsageWindowTooltip window={window} label={label} />
      </TooltipPopup>
    </Tooltip>
  );
}

function UsageWindowTooltip({
  window,
  label,
}: {
  readonly window: LimitPoolWindow;
  readonly label: string;
}) {
  const m = useMessages();
  // Read the clock when the tooltip opens so the countdown is current on every hover.
  const [now] = useState(() => Date.now());
  const next = window.resets[0];
  const resetsIn = next ? formatResetsIn(next.member.window, now, m) : null;
  return resetsIn ? `${label} · ${resetsIn}` : label;
}

function PoolWindows({
  pool,
  limits,
  kinds,
  showUsed,
  compact,
  numbersOnly,
}: {
  readonly pool: LimitPool;
  readonly limits: ServerProviderUsageLimits | undefined;
  readonly kinds: readonly UsageWindowKind[];
  readonly showUsed: boolean;
  readonly compact: boolean;
  readonly numbersOnly: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const available = displayLimitWindows(pool);
  const windows = selectUsageWindows(available, kinds);
  if (available.length === 0) {
    const dashboard = planDashboards.find((entry) => entry.driver === pool.driver);
    const unavailable = dashboard ? (
      <Button
        variant="ghost-muted"
        size="xs"
        onClick={() => void ensureLocalApi().shell.openExternal(dashboard.url)}
      >
        {gt`Manage usage`}
        <ExternalLinkIcon className="size-3.5" aria-hidden />
      </Button>
    ) : (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-foreground/[0.045] px-2 py-1">
        <GaugeIcon className="size-3.5" aria-hidden />
        {gt`Unavailable`}
      </span>
    );
    const notice = limits ? limitsNotice(limits, m) : null;
    if (pool.driver === tokenPassProvider) {
      return (
        <>
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label={`${providerLabel(pool.driver)} · ${gt`API key`}`}
                />
              }
            >
              <KeyRoundIcon className="size-3.5" aria-hidden />
            </PopoverTrigger>
            <PopoverPopup side="top" align="end">
              <div className="flex flex-col gap-2 p-2 text-xs">
                <strong>{providerLabel(pool.driver)}</strong>
                <TokenPassConnection />
              </div>
            </PopoverPopup>
          </Popover>
          {unavailable}
        </>
      );
    }
    return notice ? (
      <Tooltip>
        <TooltipTrigger render={unavailable} />
        <TooltipPopup side="top">{notice}</TooltipPopup>
      </Tooltip>
    ) : (
      unavailable
    );
  }
  return windows.map((window) => (
    <UsageWindowStat
      key={JSON.stringify([window.kind, window.id])}
      window={window}
      showUsed={showUsed}
      compact={compact}
      numbersOnly={numbersOnly}
    />
  ));
}

// The pills hide their scrollbar, so a plain mouse wheel must scroll them sideways.
function scrollPillsWithWheel(event: WheelEvent<HTMLDivElement>) {
  const pills = event.currentTarget;
  const vertical = Math.abs(event.deltaY) > Math.abs(event.deltaX);
  if (vertical && pills.scrollWidth > pills.clientWidth) pills.scrollLeft += event.deltaY;
}

export function UsageBarControls({
  pools: incoming,
  notices = NO_NOTICES,
}: {
  readonly pools: readonly LimitPool[];
  readonly notices?: Notices;
}) {
  const gt = useGT();
  const [legacyDriver] = useLocalStorage("usage-bar-provider", "", Schema.String);
  const [drivers, setDrivers] = useLocalStorage("usage-bar-providers", [], Drivers);
  const [legacyPeriod] = useLocalStorage("usage-bar-period", "both", Period);
  const [savedKinds, setKinds] = useLocalStorage(
    "usage-bar-windows",
    legacyPeriod === "both" ? USAGE_WINDOW_KINDS : [legacyPeriod],
    WindowKinds,
  );
  const kinds = USAGE_WINDOW_KINDS.filter((kind) => savedKinds.includes(kind));
  const [numbersOnly, setNumbersOnly] = useLocalStorage(
    "usage-bar-numbers-only",
    true,
    Schema.Boolean,
  );
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const reported = useTokenPassPools(incoming);
  const pools: readonly LimitPool[] = [
    ...reported,
    ...planDashboards
      .filter(({ driver }) => !reported.some((pool) => pool.driver === driver))
      .map(({ driver }) => ({ driver, accounts: [], windows: [] })),
  ];
  const chosen = drivers
    .flatMap((driver) => pools.filter((pool) => pool.driver === driver))
    .slice(0, MAX_PROVIDERS);
  const fallback = pools.find((pool) => pool.driver === legacyDriver) ?? pools[0];
  const selected = chosen.length > 0 ? chosen : fallback ? [fallback] : [];
  const selectedDrivers = selected.map((pool) => String(pool.driver));
  const compact = selected.length > 1;
  const single = selected.length === 1 ? selected[0] : undefined;

  return (
    <div className="flex shrink-0 justify-end border-t border-border/60 bg-background px-3 py-2 text-xs text-muted-foreground tabular-nums">
      <div className="flex max-w-full min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:overflow-visible">
        {selected.length > 0 ? (
          <>
            <Select
              multiple
              value={selectedDrivers}
              onValueChange={(values) => {
                if (values.length > 0 && values.length <= MAX_PROVIDERS) setDrivers(values);
              }}
            >
              <SelectTrigger
                aria-label={gt`Usage provider`}
                size="compact"
                variant="ghost"
                className="h-7 w-auto max-w-40 shrink-0"
              >
                {single ? (
                  <PoolIcon pool={single} size="size-4" />
                ) : (
                  <GaugeIcon aria-hidden className="size-4" />
                )}
                {single ? (
                  <span className="truncate font-medium text-foreground">
                    {providerLabel(single.driver)}
                  </span>
                ) : null}
              </SelectTrigger>
              <SelectPopup side="top" align="end" alignItemWithTrigger={false} className="min-w-48">
                {pools.map((entry) => {
                  const label = providerLabel(entry.driver);
                  const isSelected = selectedDrivers.includes(entry.driver);
                  return (
                    <SelectItem
                      key={entry.driver}
                      aria-label={label}
                      value={entry.driver}
                      disabled={!isSelected && selected.length >= MAX_PROVIDERS}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <ProviderInstanceIcon
                          driverKind={entry.driver}
                          displayName={label}
                          className="size-4"
                          iconClassName="size-4"
                        />
                        <span className="flex-1 truncate">{label}</span>
                        <CheckIcon
                          aria-hidden
                          className={isSelected ? "size-3.5" : "invisible size-3.5"}
                        />
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectPopup>
            </Select>
            <span aria-hidden className="h-4 w-px shrink-0 bg-border/70" />
            <div
              className="flex min-w-0 items-center gap-2 max-sm:shrink-0 sm:overflow-x-auto sm:[scrollbar-width:none] sm:[&::-webkit-scrollbar]:hidden"
              onWheel={scrollPillsWithWheel}
            >
              {compact ? (
                selected.map((pool) => {
                  const label = providerLabel(pool.driver);
                  return (
                    <span
                      key={pool.driver}
                      role="group"
                      aria-label={label}
                      className="inline-flex shrink-0 items-center gap-2 rounded-md bg-foreground/[0.045] px-2 py-1"
                    >
                      <PoolIcon pool={pool} size="size-3.5" />
                      <PoolWindows
                        pool={pool}
                        limits={notices.get(pool.driver)}
                        kinds={kinds}
                        showUsed={showUsed}
                        compact
                        numbersOnly={numbersOnly}
                      />
                    </span>
                  );
                })
              ) : single ? (
                <PoolWindows
                  pool={single}
                  limits={notices.get(single.driver)}
                  kinds={kinds}
                  showUsed={showUsed}
                  compact={false}
                  numbersOnly={numbersOnly}
                />
              ) : null}
            </div>
            <span aria-hidden className="h-4 w-px shrink-0 bg-border/70" />
            <ToggleGroup
              aria-label={gt`Usage windows`}
              size="compact"
              className="shrink-0"
              variant="segmented"
              multiple
              value={[...kinds]}
              onValueChange={(values) =>
                setKinds(USAGE_WINDOW_KINDS.filter((kind) => values.includes(kind)))
              }
            >
              <Toggle value="session">{gt({ context: "five-hour usage limit" })`5h`}</Toggle>
              <Toggle
                value="weekly"
                aria-label={gt({ context: "weekly usage limit" })`Weekly`}
                title={gt({ context: "weekly usage limit" })`Weekly`}
              >
                1w
              </Toggle>
              <Toggle
                value="monthly"
                aria-label={gt({ context: "monthly usage limit" })`Monthly`}
                title={gt({ context: "monthly usage limit" })`Monthly`}
              >
                1mo
              </Toggle>
            </ToggleGroup>
            <ToggleGroup
              aria-label={gt`Usage percentage`}
              size="compact"
              className="shrink-0"
              variant="segmented"
              value={[showUsed ? "used" : "left"]}
              onValueChange={(values) => {
                const value = values[0];
                if (value === "used" || value === "left") {
                  void updateClientSettings({ usageLimitsShowUsed: value === "used" });
                }
              }}
            >
              <Toggle value="left" aria-label={gt`Show remaining usage`}>
                {gt({ context: "toggle: show the share of the usage quota remaining" })`Left`}
              </Toggle>
              <Toggle value="used" aria-label={gt`Show usage consumed`}>
                {gt({ context: "toggle: show the share of the usage quota consumed" })`Used`}
              </Toggle>
            </ToggleGroup>
            <ToggleButton
              aria-label={gt`Show percentages only`}
              className="shrink-0"
              size="xs"
              variant="ghost"
              pressed={numbersOnly}
              onPressedChange={(pressed) => setNumbersOnly(pressed)}
            >
              <PercentIcon className="size-3.5" aria-hidden />
            </ToggleButton>
          </>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-1 py-1">
            <GaugeIcon className="size-3.5" aria-hidden />
            {gt`Usage limits unavailable`}
          </span>
        )}
      </div>
    </div>
  );
}
