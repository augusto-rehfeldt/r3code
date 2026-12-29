import { advertisedModel } from "@t3tools/shared/model";
import { useLocation } from "@tanstack/react-router";
import {
  CUSTOM_WORKER_PRESET_NAME_MAX_CHARS,
  MAX_CUSTOM_WORKER_PRESETS,
  type DelegationTiers,
} from "@t3tools/contracts/settings";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ServerProvider } from "@t3tools/contracts/server";
import {
  BUILTIN_WORKER_PRESETS,
  createCustomWorkerPresetId,
  customWorkerPresets,
  economyCandidates,
  findCustomWorkerPreset,
  isBuiltinWorkerPreset,
  isKnownWorkerPreset,
  routeDelegation,
  workerCandidates,
  workerFallbackMode,
  workerPins,
  workerReasoning,
  type BuiltinWorkerPreset,
  type WorkerPreset,
} from "@t3tools/shared/delegationRouter";
import { ChevronDownIcon, ChevronRightIcon, PinIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { useState } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { useGT } from "gt-react";
import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { DelegationModePicker, availableWorkers } from "../chat/DelegationModePicker";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { useSearchableSetting } from "./settingsSearch";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingResetButton,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";

export function DelegationSettings({
  environmentId,
  providers,
  disabled,
}: {
  environmentId: EnvironmentId;
  providers: readonly ServerProvider[];
  disabled: boolean;
}) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useEnvironmentSettings(environmentId);
  const update = useUpdateEnvironmentSettings(environmentId);
  const entries = providerInstanceEntriesFor(providers, settings, null);
  const available = availableWorkers(entries, settings);
  const options = getCustomModelOptionsByInstance(settings, providers);
  const first = entries[0];
  const requested = useLocation({ select: (location) => location.state.workerPreset });
  const [editing, setEditing] = useState<WorkerPreset | null>(
    requested && requested !== "off" ? requested : null,
  );
  const [creating, setCreating] = useState(false);
  const [newPresetName, setNewPresetName] = useState("");
  const customPresets = customWorkerPresets(settings.delegationModels);
  const mode: WorkerPreset =
    editing && isKnownWorkerPreset(settings.delegationModels, editing)
      ? editing
      : settings.delegationMode !== "off" &&
          isKnownWorkerPreset(settings.delegationModels, settings.delegationMode)
        ? settings.delegationMode
        : "fast";
  const activeCustom = findCustomWorkerPreset(settings.delegationModels, mode);
  const fallbackMode = workerFallbackMode(settings.delegationModels, mode);
  const builtinModes: Record<BuiltinWorkerPreset, string> = {
    fast: gt`Fast`,
    economy: gt`Economy`,
    quality: gt`Quality`,
  };
  const modeLabel = isBuiltinWorkerPreset(mode) ? builtinModes[mode] : (activeCustom?.name ?? mode);
  const pins = workerPins(settings.delegationModels, mode);
  const save = (next: DelegationTiers) => {
    if (isBuiltinWorkerPreset(mode)) {
      update({
        delegationModels: { ...settings.delegationModels, [mode]: next },
      });
      return;
    }
    update({
      delegationModels: {
        ...settings.delegationModels,
        custom: customPresets.map((preset) =>
          preset.id === mode ? { ...preset, models: next } : preset,
        ),
      },
    });
  };
  const createPreset = () => {
    const trimmed = newPresetName.trim();
    if (!trimmed || disabled || customPresets.length >= MAX_CUSTOM_WORKER_PRESETS) return;
    const id = createCustomWorkerPresetId(
      trimmed,
      customPresets.map((preset) => preset.id),
    );
    const nextCustom = [
      ...customPresets,
      { id, name: trimmed, fallback: fallbackMode, models: {} },
    ];
    update({
      delegationModels: { ...settings.delegationModels, custom: nextCustom },
    });
    setEditing(id);
    setCreating(false);
    setNewPresetName("");
  };
  const renameActiveCustom = (nextName: string) => {
    if (!activeCustom || disabled) return;
    const trimmed = nextName.trim();
    if (!trimmed || trimmed === activeCustom.name) return;
    update({
      delegationModels: {
        ...settings.delegationModels,
        custom: customPresets.map((preset) =>
          preset.id === activeCustom.id ? { ...preset, name: trimmed } : preset,
        ),
      },
    });
  };
  const changeActiveCustomFallback = (nextFallback: BuiltinWorkerPreset) => {
    if (!activeCustom || disabled || nextFallback === fallbackMode) return;
    update({
      delegationModels: {
        ...settings.delegationModels,
        custom: customPresets.map((preset) =>
          preset.id === activeCustom.id ? { ...preset, fallback: nextFallback } : preset,
        ),
      },
    });
  };
  const deleteActiveCustom = () => {
    if (!activeCustom || disabled) return;
    const remaining = customPresets.filter((preset) => preset.id !== activeCustom.id);
    const { custom: _removed, ...restModels } = settings.delegationModels;
    const delegationModels =
      remaining.length > 0 ? { ...restModels, custom: remaining } : restModels;
    update({
      delegationModels,
      ...(settings.delegationMode === activeCustom.id ? { delegationMode: "off" } : {}),
    });
    setEditing(null);
  };
  const examples = {
    trivial: gt`A lookup or a mechanical edit.`,
    easy: gt`A small, well-defined change.`,
    medium: gt`A change across several files with tests.`,
    hard: gt`Complex debugging or a cross-component change.`,
    expert: gt`High-risk work or unfamiliar architecture.`,
    review: gt`Reviews use the task difficulty unless you pin a review model.`,
  };
  const colors = {
    trivial: "bg-success",
    easy: "bg-info",
    medium: "bg-update",
    hard: "bg-warning",
    expert: "bg-error",
    review: "bg-guest",
  };
  const labels = {
    trivial: gt`Trivial`,
    easy: gt`Easy`,
    medium: gt`Medium`,
    hard: gt`Hard`,
    expert: gt`Expert`,
    review: gt`Review`,
  };
  return (
    <SettingsSection
      {...searchableSetting("worker-routing")}
      description={gt`The chat model estimates task difficulty. An explicit target overrides a pin. Automatic routing tries models from left to right, skipping unavailable models and unsupported effort levels.`}
    >
      <SettingsRow
        title={gt`Default routing`}
        settingKeys={["delegationMode"]}
        control={<DelegationModePicker environmentId={environmentId} disabled={disabled} />}
      />
      <SettingsRow
        title={gt`Edit preset`}
        status={
          fallbackMode === "economy" ? "Arena Coding Index · 2026-12-18 · P50 USD" : undefined
        }
        description={gt`Edits apply to all chats using this preset. Changing the preview leaves the default unchanged.`}
        control={
          <div className="flex w-full items-center gap-1.5 @min-[32rem]/settings-row:w-auto">
            <Select<WorkerPreset>
              value={mode}
              onValueChange={(value) => {
                if (value) {
                  setEditing(value);
                  setCreating(false);
                }
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`Edit preset`}>
                <SelectValue>{modeLabel}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end">
                {BUILTIN_WORKER_PRESETS.map((key) => (
                  <SelectItem key={key} value={key}>
                    {builtinModes[key]}
                  </SelectItem>
                ))}
                {customPresets.length > 0 ? <SelectSeparator /> : null}
                {customPresets.map((preset) => (
                  <SelectItem key={preset.id} value={preset.id}>
                    {preset.name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            {!disabled ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={customPresets.length >= MAX_CUSTOM_WORKER_PRESETS}
                onClick={() => {
                  setCreating((open) => !open);
                  setNewPresetName("");
                }}
              >
                <PlusIcon className="size-3.5" />
                {gt`New`}
              </Button>
            ) : null}
            {Object.keys(pins).length > 0 && !disabled ? (
              <SettingResetButton
                ariaLabel={gt`Reset preset to automatic`}
                onClick={() => save({})}
              />
            ) : null}
          </div>
        }
      >
        {creating ? (
          <form
            className="flex flex-wrap items-center gap-2 pt-3 pb-2"
            onSubmit={(event) => {
              event.preventDefault();
              createPreset();
            }}
          >
            <Input
              size="sm"
              className="w-56 max-w-full"
              value={newPresetName}
              maxLength={CUSTOM_WORKER_PRESET_NAME_MAX_CHARS}
              placeholder={gt`Preset name`}
              aria-label={gt`New preset name`}
              autoFocus
              onChange={(event) => setNewPresetName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setCreating(false);
                  setNewPresetName("");
                }
              }}
            />
            <Button type="submit" size="sm" disabled={!newPresetName.trim()}>
              {gt`Create`}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setCreating(false);
                setNewPresetName("");
              }}
            >
              {gt`Cancel`}
            </Button>
          </form>
        ) : activeCustom ? (
          <div className="flex flex-wrap items-center gap-2 pt-3 pb-2">
            <Input
              key={`${activeCustom.id}:${activeCustom.name}`}
              size="sm"
              className="w-56 max-w-full"
              defaultValue={activeCustom.name}
              maxLength={CUSTOM_WORKER_PRESET_NAME_MAX_CHARS}
              aria-label={gt`Preset name`}
              disabled={disabled}
              onBlur={(event) => {
                const value = event.currentTarget.value.trim();
                if (!value) {
                  event.currentTarget.value = activeCustom.name;
                  return;
                }
                renameActiveCustom(value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.currentTarget.blur();
                } else if (event.key === "Escape") {
                  event.currentTarget.value = activeCustom.name;
                  event.currentTarget.blur();
                }
              }}
            />
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">{gt`Fallback`}</span>
              <Select<BuiltinWorkerPreset>
                disabled={disabled}
                value={fallbackMode}
                onValueChange={(value) => {
                  if (value) changeActiveCustomFallback(value);
                }}
              >
                <SelectTrigger size="sm" className="min-w-28" aria-label={gt`Automatic fallback`}>
                  <SelectValue>{builtinModes[fallbackMode]}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end">
                  {BUILTIN_WORKER_PRESETS.map((key) => (
                    <SelectItem key={key} value={key}>
                      {builtinModes[key]}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
            {!disabled ? (
              <Button
                type="button"
                variant="ghost-muted"
                size="icon-sm"
                aria-label={gt`Delete preset`}
                onClick={deleteActiveCustom}
              >
                <Trash2Icon className="size-3.5" />
              </Button>
            ) : null}
          </div>
        ) : null}
      </SettingsRow>
      {(["trivial", "easy", "medium", "hard", "expert", "review"] as const).map((tier) => {
        const candidates = tier === "review" ? [] : workerCandidates(fallbackMode, tier);
        const points =
          fallbackMode === "economy" && tier !== "review" ? economyCandidates(tier) : [];
        const preview =
          tier === "review"
            ? undefined
            : routeDelegation({ mode: fallbackMode, difficulty: tier }, undefined, available);
        const previewInstance = entries.find(
          (entry) => entry.instanceId === preview?.providerInstanceId,
        );
        const previewModel = previewInstance?.models.find((model) => model.slug === preview?.model);
        const previewEffort = preview?.options?.[0]?.value;
        const renderSelection = (backup: boolean) => {
          const pin = backup ? pins.fallbacks?.[tier] : pins[tier];
          const label = backup ? labels[tier] + " · " + gt`Fallback model` : labels[tier];
          const setPin = (next: typeof pin) => {
            const updated = { ...pins };
            if (!backup) {
              if (next) updated[tier] = next;
              else delete updated[tier];
              save(updated);
              return;
            }
            const fallbacks = { ...pins.fallbacks };
            if (next) fallbacks[tier] = next;
            else delete fallbacks[tier];
            if (Object.keys(fallbacks).length) updated.fallbacks = fallbacks;
            else delete updated.fallbacks;
            save(updated);
          };
          const provider = available.find((item) => item.instanceId === pin?.instanceId);
          const pinnedModel = provider && pin ? advertisedModel(provider, pin.model) : undefined;
          const reasoning = pinnedModel && workerReasoning(pinnedModel);
          const effort = pin?.options?.find((option) =>
            reasoning
              ? option.id === reasoning.id
              : ["reasoningEffort", "thought_level", "effort", "variant"].includes(option.id),
          )?.value;
          const effortLabel = effort === undefined ? gt`Default effort` : String(effort);
          const active = pin?.instanceId ?? preview?.providerInstanceId ?? first?.instanceId;
          const instance = entries.find((entry) => entry.instanceId === active);
          const providerName = instance?.displayName ?? pin?.instanceId;
          const pinTitle =
            pin && gt`Pinned to ${{ model: pin.model }} · ${{ provider: pin.instanceId }}`;
          return (
            <>
              <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                {backup ? <span>{gt`Fallback model`}</span> : null}
                {instance && (pin || (!backup && preview)) ? (
                  <ProviderInstanceIcon
                    driverKind={instance.driverKind}
                    displayName={instance.displayName}
                    accentColor={instance.accentColor}
                    acpRegistryAgentId={instance.acpRegistryAgentId}
                    acpRegistryIconUrl={instance.acpRegistryIconUrl}
                    size="compact"
                    showBadge={false}
                  />
                ) : null}
                {pin ? (
                  <>
                    <span className="truncate">{providerName}</span>
                    <PinIcon className="size-3 shrink-0 text-info" aria-label={pinTitle} />
                    {!pinnedModel ? <span className="text-warning">{gt`Unavailable`}</span> : null}
                  </>
                ) : backup ? null : (
                  <span className="truncate">
                    {tier === "review" ? (
                      gt`Automatic`
                    ) : (
                      <>
                        {gt`Preview`} · {preview ? providerName : gt`Unavailable`}
                      </>
                    )}
                  </span>
                )}
              </div>
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)_1.25rem] items-center gap-1.5">
                {active ? (
                  <ProviderModelPicker
                    environmentId={environmentId}
                    activeInstanceId={active}
                    model={pin?.model ?? (backup ? "" : (preview?.model ?? ""))}
                    popupAlign="end"
                    lockedProvider={null}
                    instanceEntries={entries}
                    modelOptionsByInstance={options}
                    disabled={disabled || !first}
                    triggerClassName={`${SETTINGS_PICKER_TRIGGER_CLASSNAME} w-full`}
                    triggerAriaLabel={label}
                    triggerSuffix={
                      <ChevronDownIcon className="ms-auto size-3.5 shrink-0 text-icon-muted" />
                    }
                    triggerLabel={
                      pin
                        ? pinnedModel?.name || pin.model
                        : backup
                          ? gt`Automatic fallback`
                          : (previewModel?.name ?? preview?.model ?? gt`Choose model`)
                    }
                    onInstanceModelChange={(instanceId, model) => setPin({ instanceId, model })}
                  />
                ) : (
                  <span className="col-span-2 text-xs text-muted-foreground">{gt`Enable a provider to choose a model.`}</span>
                )}
                {pin && reasoning?.type === "select" && reasoning.options.length > 0 ? (
                  <Select<string>
                    disabled={disabled}
                    value={typeof effort === "string" ? effort : ""}
                    onValueChange={(value) => {
                      if (value === null) return;
                      const options = (pin.options ?? []).filter(
                        (option) => option.id !== reasoning.id,
                      );
                      if (value) options.push({ id: reasoning.id, value });
                      setPin({ ...pin, options });
                    }}
                  >
                    <SelectTrigger
                      className="min-w-0!"
                      size="sm"
                      aria-label={gt`${{ tier: label }} effort`}
                    >
                      <SelectValue>
                        {reasoning.options.find((option) => option.id === effort)?.label ??
                          effortLabel}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup align="end">
                      <SelectItem value="">{gt`Default effort`}</SelectItem>
                      {reasoning.options.map((option) => (
                        <SelectItem key={option.id} value={option.id}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                ) : (
                  <span className="truncate text-center text-xs font-medium text-muted-foreground capitalize">
                    {pin ? effortLabel : backup ? null : previewEffort}
                  </span>
                )}
                {pin && !disabled ? (
                  <SettingResetButton
                    ariaLabel={gt`Reset ${{ tier: label }} to automatic`}
                    onClick={() => setPin(undefined)}
                  />
                ) : null}
              </div>
            </>
          );
        };
        return (
          <SettingsRow
            key={tier}
            title={
              <span className="flex items-center gap-2">
                <span className={`size-2 shrink-0 rounded-full ${colors[tier]}`} />
                {labels[tier]}
              </span>
            }
            description={examples[tier]}
            settingKeys={["delegationModels"]}
            control={
              <div className="flex w-full min-w-0 flex-col gap-1.5 @min-[32rem]/settings-row:w-72 @min-[42rem]/settings-row:w-88">
                {renderSelection(false)}
                {renderSelection(true)}
              </div>
            }
          >
            {tier !== "review" && (
              <details className="group/route pb-2 text-xs text-muted-foreground">
                <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-sm py-1 hover:text-foreground">
                  <ChevronRightIcon className="size-3.5 group-open/route:rotate-90" />
                  {gt`Automatic · ${{ chain: String(candidates.length) }}`}
                </summary>
                <ol className="mt-1 flex flex-wrap gap-2">
                  {candidates.map(([driver, model, level], index) => {
                    const selected =
                      preview?.model === model &&
                      previewEffort === level &&
                      previewInstance?.driverKind === driver;
                    const provider = selected
                      ? previewInstance
                      : (entries.find(
                          (item) =>
                            item.driverKind === driver &&
                            item.models.some((entry) => entry.slug === model),
                        ) ?? entries.find((item) => item.driverKind === driver));
                    const name =
                      provider?.models.find((entry) => entry.slug === model)?.name ?? model;
                    const point = points[index];
                    return (
                      <li
                        key={`${driver}-${model}-${level}`}
                        className={`min-w-0 flex-[1_1_10rem] rounded-lg border px-3 py-2 ${selected ? "border-info/30 bg-info/5" : "border-border bg-muted/30"}`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="tabular-nums">{index + 1}</span>
                          <ProviderInstanceIcon
                            driverKind={ProviderDriverKind.make(driver)}
                            displayName={provider?.displayName ?? driver}
                            size="compact"
                            showBadge={false}
                          />
                          <span className="truncate">{provider?.displayName ?? driver}</span>
                        </div>
                        <div className="mt-1 font-medium wrap-anywhere text-foreground">{name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-2">
                          <span className="capitalize">{level}</span>
                          {point ? (
                            <span className="tabular-nums">
                              {point.index} ·{" "}
                              <span className="text-success">
                                ${(point.cents / 100).toFixed(2)}
                              </span>
                            </span>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </details>
            )}
          </SettingsRow>
        );
      })}
    </SettingsSection>
  );
}
