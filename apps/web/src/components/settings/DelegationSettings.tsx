import { useLocation } from "@tanstack/react-router";
import type { EnvironmentId, ServerProvider } from "@t3tools/contracts";
import {
  economyCandidates,
  routeDelegation,
  workerReasoning,
  workerPins,
  workerCandidates,
  type WorkerPreset,
} from "@t3tools/shared/delegationRouter";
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
          <div className="flex flex-wrap items-center gap-1.5">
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
        const pinnedModel = providers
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
        const chain = candidates
          .map(([driver, model, effort], index) => {
            const provider = providers.find(
              (item) => item.driver === driver && item.models.some((entry) => entry.slug === model),
            );
            const name = provider?.models.find((entry) => entry.slug === model)?.name ?? model;
            const point = points[index];
            const label = `${name} (${driver}, ${effort})`;
            return point ? `${label} · ${point.index} · $${(point.cents / 100).toFixed(2)}` : label;
          })
          .join(" → ");
        const preview = routeDelegation(
          { mode, difficulty: tier === "review" ? "medium" : tier },
          tier === "review" ? "review" : undefined,
          available,
        );
        const active = pin?.instanceId ?? preview?.providerInstanceId ?? first?.instanceId;
        const instance = entries.find((entry) => entry.instanceId === active);
        const previewModel = instance?.models.find((model) => model.slug === preview?.model);
        const previewEffort = preview?.options?.[0]?.value;
        return (
          <SettingsRow
            key={tier}
            title={labels[tier]}
            description={examples[tier]}
            status={
              <span className="break-words">
                {pin ? (
                  <span className="block">
                    {gt`Pinned to ${{ model: pin.model }} · ${{ provider: pin.instanceId }}`}
                    {" · "}
                    {effortLabel}
                  </span>
                ) : (
                  <span className="block font-medium text-foreground">
                    {gt`Preview`} ·{" "}
                    {preview
                      ? [
                          previewModel?.name ?? preview.model,
                          instance?.displayName ?? preview.providerInstanceId,
                          previewEffort,
                        ].join(" · ")
                      : gt`Unavailable`}
                  </span>
                )}
                {gt`Automatic · ${{ chain }}`}
              </span>
            }
            settingKeys={["delegationModels"]}
            control={
              <div className="flex flex-wrap items-center gap-1.5">
                {active ? (
                  <ProviderModelPicker
                    environmentId={environmentId}
                    activeInstanceId={active}
                    model={pin?.model ?? ""}
                    popupAlign="end"
                    lockedProvider={null}
                    instanceEntries={entries}
                    modelOptionsByInstance={options}
                    disabled={disabled || !first}
                    triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                    triggerAriaLabel={labels[tier]}
                    triggerLabel={pin ? pinnedModel?.name || pin.model : gt`Choose model`}
                    onInstanceModelChange={(instanceId, model) =>
                      save({ ...pins, [tier]: { instanceId, model } })
                    }
                  />
                ) : (
                  gt`Enable a provider to choose a model.`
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
                    <SelectTrigger size="sm" aria-label={gt`${{ tier: labels[tier] }} effort`}>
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
                ) : null}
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
            }
          />
        );
      })}
    </SettingsSection>
  );
}
