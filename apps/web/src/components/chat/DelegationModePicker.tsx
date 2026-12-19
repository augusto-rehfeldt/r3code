import { ModelLimit } from "./ModelLimitWarning";
import { routeDelegation, workerPins, type WorkerPreset } from "@t3tools/shared/delegationRouter";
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
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";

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
  const { delegationMode: defaultMode, threadDelegationModes: overrides } =
    useEnvironmentSettings(environmentId);
  const labels = { off: gt`Off`, fast: gt`Fast`, economy: gt`Economy`, quality: gt`Quality` };
  const mode = threadKey ? (overrides[threadKey] ?? "inherit") : defaultMode;
  return { labels, mode, defaultMode, effective: mode === "inherit" ? defaultMode : mode } as const;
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

const presets = ["fast", "economy", "quality"] as const;

function PresetOptions({
  environmentId,
  labels,
  entries,
  preferred,
}: {
  environmentId: EnvironmentId;
  labels: Record<WorkerPreset, string>;
  entries: readonly ProviderInstanceEntry[];
  preferred: string | undefined;
}) {
  const gt = useGT();
  const settings = useEnvironmentSettings(environmentId);
  const available = availableWorkers(entries, settings);
  return presets.map((preset) => {
    const pins = workerPins(settings.delegationModels, preset);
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
            { mode: preset, difficulty: tier === "review" ? (reviewDifficulty ?? "medium") : tier },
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
    return (
      <SelectItem key={preset} value={preset} aria-label={labels[preset]}>
        <span className="flex flex-col gap-1 py-1">
          <span className="font-medium">{labels[preset]}</span>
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
  });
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
  const { labels, mode, defaultMode, effective } = useDelegationDisplay(environmentId, threadKey);
  const setMode = useSetDelegationMode(environmentId, threadKey);
  const inherited = gt`Default (${{ mode: labels[defaultMode] }})`;
  const current = mode === "inherit" ? inherited : labels[mode];
  const enabled = effective !== "off";
  const resume =
    previous && (previous !== "inherit" || defaultMode !== "off")
      ? previous
      : defaultMode === "off"
        ? "economy"
        : "inherit";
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
          (["off", ...presets] as const).map((value) => (
            <SelectItem key={value} value={value}>
              {labels[value]}
            </SelectItem>
          ))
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
