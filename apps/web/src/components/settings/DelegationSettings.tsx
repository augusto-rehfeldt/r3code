import { useLocation } from "@tanstack/react-router";
import { ProviderDriverKind, type EnvironmentId, type ServerProvider } from "@t3tools/contracts";
import {
  economyCandidates,
  routeDelegation,
  workerReasoning,
  workerPins,
  workerCandidates,
  type WorkerPreset,
} from "@t3tools/shared/delegationRouter";
import { ChevronDownIcon, ChevronRightIcon, PinIcon } from "lucide-react";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { useState } from "react";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { useGT } from "gt-react";
import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import { providerInstanceEntriesFor } from "../../providerInstances";
import { DelegationModePicker } from "../chat/DelegationModePicker";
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
  const options = getCustomModelOptionsByInstance(settings, providers);
  const first = entries[0];
  const available = providers
    .filter(
      (provider) =>
        entries.some(
          (entry) => entry.instanceId === provider.instanceId && entry.enabled && entry.isAvailable,
        ) &&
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
  const requested = useLocation({ select: (location) => location.state.workerPreset });
  const [editing, setEditing] = useState<WorkerPreset | null>(
    requested === "fast" || requested === "economy" || requested === "quality" ? requested : null,
  );
  const mode = editing ?? (settings.delegationMode === "off" ? "fast" : settings.delegationMode);
  const modes = { fast: gt`Fast`, economy: gt`Economy`, quality: gt`Quality` };
  const pins = workerPins(settings.delegationModels, mode);
  const save = (next: typeof pins) =>
    update({
      delegationModels: { ...settings.delegationModels, [mode]: next },
    });
  const examples = {
    trivial: gt`A lookup or a mechanical edit.`,
    easy: gt`A small, well-defined change.`,
    medium: gt`A change across several files with tests.`,
    hard: gt`Complex debugging or a cross-component change.`,
    expert: gt`High-risk work or unfamiliar architecture.`,
    review: gt`A review pin overrides difficulty. Otherwise a difficulty pin wins, then expert reviews use Expert and other reviews use this list.`,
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
        status={mode === "economy" ? "Arena Coding Index · 2026-12-18 · P50 USD" : undefined}
        description={gt`Edits apply to all chats using this preset. Changing the preview leaves the default unchanged.`}
        control={
          <div className="flex w-full items-center gap-1.5 @min-[32rem]/settings-row:w-auto">
            <Select<WorkerPreset>
              value={mode}
              onValueChange={(value) => {
                if (value) setEditing(value);
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`Edit preset`}>
                <SelectValue>{modes[mode]}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end">
                {(["fast", "economy", "quality"] as const).map((key) => (
                  <SelectItem key={key} value={key}>
                    {modes[key]}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            {Object.keys(pins).length > 0 && !disabled ? (
              <SettingResetButton
                ariaLabel={gt`Reset preset to automatic`}
                onClick={() => save({})}
              />
            ) : null}
          </div>
        }
      />
      {(["trivial", "easy", "medium", "hard", "expert", "review"] as const).map((tier) => {
        const pin = pins[tier];
        const pinnedModel = available
          .find((provider) => provider.instanceId === pin?.instanceId)
          ?.models.find((model) => model.slug === pin?.model);
        const reasoning = pinnedModel && workerReasoning(pinnedModel);
        const effort = pin?.options?.find((option) =>
          reasoning
            ? option.id === reasoning.id
            : ["reasoningEffort", "thought_level", "effort", "variant"].includes(option.id),
        )?.value;
        const effortLabel = effort === undefined ? gt`Default effort` : String(effort);
        const candidates = workerCandidates(mode, tier);
        const points = mode === "economy" ? economyCandidates(tier) : [];
        const preview = routeDelegation(
          { mode, difficulty: tier === "review" ? "medium" : tier },
          tier === "review" ? "review" : undefined,
          available,
        );
        const active = pin?.instanceId ?? preview?.providerInstanceId ?? first?.instanceId;
        const instance = entries.find((entry) => entry.instanceId === active);
        const previewInstance = entries.find(
          (entry) => entry.instanceId === preview?.providerInstanceId,
        );
        const previewModel = previewInstance?.models.find((model) => model.slug === preview?.model);
        const previewEffort = preview?.options?.[0]?.value;
        const providerName = instance?.displayName ?? pin?.instanceId;
        const pinTitle =
          pin && gt`Pinned to ${{ model: pin.model }} · ${{ provider: pin.instanceId }}`;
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
                <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  {instance && (pin || preview) ? (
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
                      {!pinnedModel ? (
                        <span className="text-warning">{gt`Unavailable`}</span>
                      ) : null}
                    </>
                  ) : (
                    <span className="truncate">
                      {gt`Preview`} · {preview ? providerName : gt`Unavailable`}
                    </span>
                  )}
                </div>
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)_1.25rem] items-center gap-1.5">
                  {active ? (
                    <ProviderModelPicker
                      environmentId={environmentId}
                      activeInstanceId={active}
                      model={pin?.model ?? preview?.model ?? ""}
                      popupAlign="end"
                      lockedProvider={null}
                      instanceEntries={entries}
                      modelOptionsByInstance={options}
                      disabled={disabled || !first}
                      triggerClassName={`${SETTINGS_PICKER_TRIGGER_CLASSNAME} w-full`}
                      triggerAriaLabel={labels[tier]}
                      triggerSuffix={
                        <ChevronDownIcon className="ms-auto size-3.5 shrink-0 text-icon-muted" />
                      }
                      triggerLabel={
                        pin
                          ? pinnedModel?.name || pin.model
                          : (previewModel?.name ?? preview?.model ?? gt`Choose model`)
                      }
                      onInstanceModelChange={(instanceId, model) =>
                        save({ ...pins, [tier]: { instanceId, model } })
                      }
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
                        save({ ...pins, [tier]: { ...pin, options } });
                      }}
                    >
                      <SelectTrigger
                        className="min-w-0!"
                        size="sm"
                        aria-label={gt`${{ tier: labels[tier] }} effort`}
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
                      {pin ? effortLabel : previewEffort}
                    </span>
                  )}
                  {pin && !disabled ? (
                    <SettingResetButton
                      ariaLabel={gt`Reset ${{ tier: labels[tier] }} to automatic`}
                      onClick={() => {
                        const delegationModels = { ...pins };
                        delete delegationModels[tier];
                        save(delegationModels);
                      }}
                    />
                  ) : null}
                </div>
              </div>
            }
          >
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
                            <span className="text-success">${(point.cents / 100).toFixed(2)}</span>
                          </span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </details>
          </SettingsRow>
        );
      })}
    </SettingsSection>
  );
}
