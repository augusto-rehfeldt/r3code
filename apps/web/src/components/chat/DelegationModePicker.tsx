import { ModelLimit } from "./ModelLimitWarning";
import {
  BUILTIN_WORKER_PRESETS,
  customWorkerPresets,
  isKnownWorkerPreset,
  resolveDelegationMode,
  routeDelegation,
  workerFallbackMode,
  workerPins,
  type WorkerPreset,
} from "@t3tools/shared/delegationRouter";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { Switch } from "../ui/switch";
import { Link } from "@tanstack/react-router";
import { Button } from "../ui/button";
import type { DelegationMode, EnvironmentId, ServerSettings } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  getClientSettings,
  useEnvironmentSettings,
  useUpdateEnvironmentSettings,
} from "../../hooks/useSettings";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../ui/select";

export function useSetDelegationMode(environmentId: EnvironmentId, threadKey?: string) {
  const update = useUpdateEnvironmentSettings(environmentId);
  return (next: DelegationMode | "inherit" | null) => {
    if (!next) return;
    if (!threadKey) {
      if (next !== "inherit") update({ delegationMode: next });
      return;
    }
    const threadDelegationModes = { ...getClientSettings().threadDelegationModes };
    if (next === "inherit") delete threadDelegationModes[threadKey];
    else threadDelegationModes[threadKey] = next;
    update({ threadDelegationModes });
  };
}

export function useDelegationDisplay(environmentId: EnvironmentId, threadKey?: string) {
  const gt = useGT();
  const {
    delegationMode: rawDefaultMode,
    delegationModels,
    threadDelegationModes: overrides,
  } = useEnvironmentSettings(environmentId);
  const customPresets = customWorkerPresets(delegationModels);
  const labels: Record<string, string> = {
    off: gt`Off`,
    fast: gt`Fast`,
    economy: gt`Economy`,
    quality: gt`Quality`,
    ...Object.fromEntries(customPresets.map((preset) => [preset.id, preset.name])),
  };
  const defaultMode = resolveDelegationMode({ delegationMode: rawDefaultMode, delegationModels });
  const rawOverride = threadKey ? overrides[threadKey] : undefined;
  const validOverride =
    rawOverride && (rawOverride === "off" || isKnownWorkerPreset(delegationModels, rawOverride))
      ? rawOverride
      : undefined;
  const mode = threadKey ? (validOverride ?? "inherit") : defaultMode;
  return {
    labels,
    customPresets,
    delegationModels,
    mode,
    defaultMode,
    effective: mode === "inherit" ? defaultMode : mode,
  } as const;
}

export function availableWorkers(
  entries: readonly ProviderInstanceEntry[],
  settings: Pick<ServerSettings, "providerModelPreferences">,
) {
  return entries
    .filter((entry) => entry.enabled && entry.isAvailable)
    .map((entry) => entry.snapshot)
    .filter(
      (provider) =>
        provider.enabled &&
        provider.installed &&
        provider.status !== "error" &&
        provider.status !== "disabled" &&
        provider.auth.status !== "unauthenticated",
    )
    .map((provider) => {
      const hidden = settings.providerModelPreferences?.[provider.instanceId]?.hiddenModels;
      return hidden?.length
        ? {
            ...provider,
            models: provider.models.filter(
              (model) => model.isCustom || !hidden.includes(model.slug),
            ),
          }
        : provider;
    });
}

function PresetOptions({
  environmentId,
  labels,
  entries,
  preferred,
}: {
  environmentId: EnvironmentId;
  labels: Record<string, string>;
  entries: readonly ProviderInstanceEntry[];
  preferred: string | undefined;
}) {
  const gt = useGT();
  const settings = useEnvironmentSettings(environmentId);
  const available = availableWorkers(entries, settings);
  const customPresets = customWorkerPresets(settings.delegationModels);
  const renderOption = (preset: WorkerPreset) => {
    const pins = workerPins(settings.delegationModels, preset);
    const fallback = workerFallbackMode(settings.delegationModels, preset);
    const models = new Map<
      string,
      { instance: (typeof entries)[number] | undefined; name: string; slug: string }
    >();
    const difficulties = ["trivial", "easy", "medium", "hard", "expert"] as const;
    const reviewDifficulty = difficulties.find((tier) => tier !== "expert" && !pins[tier]);
    for (const tier of [...difficulties, "review"] as const) {
      if (tier === "review" && !pins.review && !reviewDifficulty) continue;
      const pin = pins[tier];
      const target = pin
        ? undefined
        : routeDelegation(
            {
              mode: fallback,
              difficulty: tier === "review" ? (reviewDifficulty ?? "medium") : tier,
            },
            tier === "review" ? "review" : undefined,
            available,
            preferred,
          );
      const id = pin?.instanceId ?? target?.providerInstanceId;
      const slug = pin?.model ?? target?.model;
      const instance = entries.find((entry) => entry.instanceId === id);
      const model = available
        .find((provider) => provider.instanceId === id)
        ?.models.find((entry) => entry.slug === slug);
      models.set(model ? JSON.stringify([id, slug]) : "unavailable", {
        instance: model ? instance : undefined,
        slug: model?.slug ?? "",
        name: model?.name ?? gt`Unavailable`,
      });
    }
    const label = labels[preset] ?? preset;
    return (
      <SelectItem key={preset} value={preset} aria-label={label}>
        <span className="flex flex-col gap-1 py-1">
          <span className="font-medium">{label}</span>
          <span className="flex max-w-72 flex-wrap gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
            {[...models].map(([key, { instance, name, slug }]) => (
              <span key={key} className="inline-flex min-w-0 items-center gap-1">
                {instance && (
                  <ProviderInstanceIcon
                    driverKind={instance.driverKind}
                    displayName={instance.displayName}
                    accentColor={instance.accentColor}
                    acpRegistryAgentId={instance.acpRegistryAgentId}
                    acpRegistryIconUrl={instance.acpRegistryIconUrl}
                    size="compact"
                    showBadge={false}
                    iconClassName="size-3"
                  />
                )}
                <span className="truncate">{name}</span>
                {instance && <ModelLimit provider={instance.snapshot} model={slug} />}
              </span>
            ))}
          </span>
        </span>
      </SelectItem>
    );
  };
  return (
    <>
      {BUILTIN_WORKER_PRESETS.map(renderOption)}
      {customPresets.length > 0 ? <SelectSeparator /> : null}
      {customPresets.map((preset) => renderOption(preset.id))}
    </>
  );
}

export function DelegationModePicker({
  environmentId,
  threadKey,
  disabled,
  entries,
  preferred,
  previous,
  remember,
}: {
  environmentId: EnvironmentId;
  threadKey?: string;
  disabled?: boolean;
  entries?: readonly ProviderInstanceEntry[];
  preferred?: string | undefined;
  previous?: WorkerPreset | "inherit" | undefined;
  remember?: (mode: WorkerPreset | "inherit") => void;
}) {
  const gt = useGT();
  const { labels, customPresets, delegationModels, mode, defaultMode, effective } =
    useDelegationDisplay(environmentId, threadKey);
  const setMode = useSetDelegationMode(environmentId, threadKey);
  const inherited = gt`Default (${{ mode: labels[defaultMode] ?? defaultMode }})`;
  const current = mode === "inherit" ? inherited : (labels[mode] ?? mode);
  const enabled = effective !== "off";
  const validPrevious =
    previous &&
    (previous === "inherit"
      ? defaultMode !== "off"
      : isKnownWorkerPreset(delegationModels, previous))
      ? previous
      : undefined;
  const resume = validPrevious ?? (defaultMode === "off" ? "economy" : "inherit");
  const selection = (
    <Select<DelegationMode | "inherit"> value={mode} disabled={disabled} onValueChange={setMode}>
      <SelectTrigger size="sm" aria-label={gt`Worker routing`}>
        <SelectValue>{current}</SelectValue>
      </SelectTrigger>
      <SelectPopup align="end" alignItemWithTrigger={false} matchTriggerWidth={!threadKey}>
        {threadKey ? (
          <>
            <SelectItem value="inherit">{inherited}</SelectItem>
            <PresetOptions
              environmentId={environmentId}
              entries={entries ?? []}
              preferred={preferred}
              labels={labels}
            />
          </>
        ) : (
          <>
            {(["off", ...BUILTIN_WORKER_PRESETS] as const).map((value) => (
              <SelectItem key={value} value={value}>
                {labels[value]}
              </SelectItem>
            ))}
            {customPresets.length > 0 ? <SelectSeparator /> : null}
            {customPresets.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {preset.name}
              </SelectItem>
            ))}
          </>
        )}
      </SelectPopup>
    </Select>
  );
  if (!threadKey) return selection;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium">
        <Switch
          size="sm"
          checked={enabled}
          disabled={disabled}
          aria-label={gt`Worker routing`}
          onCheckedChange={(checked) => {
            if (!checked && mode !== "off") remember?.(mode);
            setMode(checked ? resume : "off");
          }}
        />
        {gt`Worker routing`}
      </label>
      <div className="w-36 max-w-full">{selection}</div>
      <Button
        size="xs"
        variant="ghost"
        render={
          <Link
            to="/settings/providers"
            search={{ environmentId }}
            hash="worker-routing"
            state={{
              settingsTargetHighlight: true,
              workerPreset: enabled ? effective : resume === "inherit" ? defaultMode : resume,
            }}
          />
        }
      >
        {gt`Edit presets`}
      </Button>
    </div>
  );
}
