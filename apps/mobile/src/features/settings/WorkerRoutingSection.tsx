import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import {
  CUSTOM_WORKER_PRESET_NAME_MAX_CHARS,
  MAX_CUSTOM_WORKER_PRESETS,
  type CustomWorkerPreset,
  type DelegationTiers,
  type ServerSettings,
  type ServerSettingsPatch,
} from "@t3tools/contracts/settings";
import { type ServerProvider } from "@t3tools/contracts/server";
import {
  availableWorkerProviders,
  BUILTIN_WORKER_PRESETS,
  createCustomWorkerPresetId,
  customWorkerPresets,
  findCustomWorkerPreset,
  isBuiltinWorkerPreset,
  isKnownWorkerPreset,
  resolveDelegationMode,
  routeDelegation,
  workerFallbackMode,
  workerPins,
  workerReasoning,
  type WorkerPreset,
  type WorkerTier,
} from "@t3tools/shared/delegationRouter";
import type { MenuAction } from "@react-native-menu/menu";
import * as Haptics from "expo-haptics";
import { useGT } from "gt-react-native";
import { useState } from "react";

import { SymbolView } from "../../components/ui/AppSymbol";
import * as Dialog from "../../components/ui/Dialog";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListRowLayout } from "../../components/ui/ListRowLayout";
import { Menu } from "../../components/ui/Menu";
import { useEnvironmentScope } from "../../state/session";
import { useWorkerPresetLabels } from "../threads/workerPresets";
import { SettingsSection } from "./components/SettingsSection";
import type { SettingsTarget } from "./settings-environment-filter";
import { resolveMobileSettingsTargets } from "./settings-scoped-server";
import { useSettingsWriter } from "./useSettingsWriter";

const TIERS = ["trivial", "easy", "medium", "hard", "expert", "review"] as const;

interface Choice {
  readonly title: string;
  readonly selected?: boolean;
  readonly onPress?: () => void;
  readonly choices?: readonly Choice[];
}

/** Ids are paths into `choices`, so a provider and model never need escaping. */
function menuActions(choices: readonly Choice[], prefix = ""): MenuAction[] {
  return choices.map((choice, index) => ({
    id: `${prefix}${index}`,
    title: choice.title,
    state: choice.selected ? "on" : "off",
    ...(choice.choices ? { subactions: menuActions(choice.choices, `${prefix}${index}.`) } : {}),
  }));
}

function choiceAt(choices: readonly Choice[], id: string): Choice | undefined {
  const [head, ...rest] = id.split(".");
  const choice = choices[Number(head)];
  return rest.length === 0 ? choice : choiceAt(choice?.choices ?? [], rest.join("."));
}

function MenuRow(props: {
  readonly label: string;
  readonly description?: string;
  readonly detail: string;
  readonly disabled: boolean;
  readonly choices: readonly Choice[];
}) {
  const row = (
    <ListRowLayout
      label={props.label}
      description={props.description}
      detail={props.detail}
      accessory={
        props.disabled ? undefined : (
          <SymbolView
            name={{ ios: "chevron.up.chevron.down", android: "keyboard_arrow_down" }}
            size={14}
            tintColorClassName="accent-icon-subtle"
            type="monochrome"
          />
        )
      }
    />
  );
  if (props.disabled) return row;
  return (
    <Menu
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${props.label}, ${props.detail}`}
      title={props.label}
      actions={menuActions(props.choices)}
      onPressAction={({ nativeEvent }) => {
        const choice = choiceAt(props.choices, nativeEvent.event);
        if (!choice?.onPress) return;
        void Haptics.selectionAsync();
        choice.onPress();
      }}
    >
      {row}
    </Menu>
  );
}

export function WorkerRoutingSection({
  environment,
  providers,
  showEnvironment,
}: {
  readonly environment: SettingsTarget;
  readonly providers: readonly ServerProvider[];
  readonly showEnvironment: boolean;
}) {
  const gt = useGT();
  const { environmentId } = environment;
  const settings: ServerSettings = environment.serverConfig.settings;
  const models = settings.delegationModels;
  const disabled = !useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const write = useSettingsWriter();
  const update = (change: (current: ServerSettings) => ServerSettingsPatch) =>
    void write(resolveMobileSettingsTargets([environment], null), ([target]) =>
      target ? [{ environmentId, patch: change(target.environment.serverConfig.settings) }] : [],
    );
  const presetLabels = useWorkerPresetLabels(models);
  const labelOf = (id: string) => presetLabels.find((preset) => preset.id === id)?.label ?? id;
  const [editing, setEditing] = useState<WorkerPreset | null>(null);

  const defaultMode = resolveDelegationMode(settings);
  const mode: WorkerPreset =
    editing && isKnownWorkerPreset(models, editing)
      ? editing
      : defaultMode === "off"
        ? "fast"
        : defaultMode;
  const custom = findCustomWorkerPreset(models, mode);
  const customPresets = customWorkerPresets(models);
  const fallback = workerFallbackMode(models, mode);
  const pins = workerPins(models, mode);
  const available = availableWorkerProviders(providers, settings);

  const saveCustom = (id: string, change: (preset: CustomWorkerPreset) => CustomWorkerPreset) =>
    update(({ delegationModels }) => ({
      delegationModels: {
        ...delegationModels,
        custom: customWorkerPresets(delegationModels).map((preset) =>
          preset.id === id ? change(preset) : preset,
        ),
      },
    }));
  const savePins = (change: (current: DelegationTiers) => DelegationTiers) =>
    isBuiltinWorkerPreset(mode)
      ? update(({ delegationModels }) => ({
          delegationModels: {
            ...delegationModels,
            [mode]: change(workerPins(delegationModels, mode)),
          },
        }))
      : saveCustom(mode, (preset) => ({ ...preset, models: change(preset.models) }));
  const presetName = (value: string) =>
    value.trim().slice(0, CUSTOM_WORKER_PRESET_NAME_MAX_CHARS).trim();
  const createPreset = () =>
    Dialog.prompt({
      title: gt`New preset name`,
      placeholder: gt`Preset name`,
      initialValue: "",
      confirmText: gt`Create`,
      onConfirm: (value) => {
        const name = presetName(value);
        if (!name) return;
        let created: WorkerPreset | null = null;
        void write(resolveMobileSettingsTargets([environment], null), ([target]) => {
          if (!target) return [];
          const { delegationModels } = target.environment.serverConfig.settings;
          const current = customWorkerPresets(delegationModels);
          if (current.length >= MAX_CUSTOM_WORKER_PRESETS) {
            created = null;
            return [{ environmentId, patch: { delegationModels } }];
          }
          const id = createCustomWorkerPresetId(
            name,
            current.map((preset) => preset.id),
          );
          created = id;
          const custom = [...current, { id, name, fallback, models: {} }];
          return [{ environmentId, patch: { delegationModels: { ...delegationModels, custom } } }];
        }).then((saved) => {
          if (saved && created !== null) setEditing(created);
        });
      },
    });
  const renamePreset = (preset: CustomWorkerPreset) =>
    Dialog.prompt({
      title: gt`Preset name`,
      initialValue: preset.name,
      confirmText: gt`Save`,
      onConfirm: (value) => {
        const name = presetName(value);
        if (name && name !== preset.name)
          saveCustom(preset.id, (current) => ({ ...current, name }));
      },
    });
  const deletePreset = (preset: CustomWorkerPreset) =>
    Dialog.confirm({
      title: gt`Delete preset`,
      message: preset.name,
      confirmText: gt`Delete`,
      destructive: true,
      onConfirm: () => {
        update(({ delegationModels, delegationMode }) => {
          const remaining = customWorkerPresets(delegationModels).filter(
            (entry) => entry.id !== preset.id,
          );
          const { custom: _removed, ...rest } = delegationModels;
          return {
            delegationModels: remaining.length > 0 ? { ...rest, custom: remaining } : rest,
            ...(delegationMode === preset.id ? { delegationMode: "off" } : {}),
          };
        });
        setEditing(null);
      },
    });

  const tierLabels: Record<WorkerTier, string> = {
    trivial: gt`Trivial`,
    easy: gt`Easy`,
    medium: gt`Medium`,
    hard: gt`Hard`,
    expert: gt`Expert`,
    review: gt`Review`,
  };
  const examples: Record<WorkerTier, string> = {
    trivial: gt`A lookup or a mechanical edit.`,
    easy: gt`A small, well-defined change.`,
    medium: gt`A change across several files with tests.`,
    hard: gt`Complex debugging or a cross-component change.`,
    expert: gt`High-risk work or unfamiliar architecture.`,
    review: gt`A review pin overrides difficulty. Otherwise a difficulty pin wins, then expert reviews use Expert and other reviews use this list.`,
  };

  const tierRow = (tier: WorkerTier) => {
    const pin = pins[tier];
    const pinnedModel = available
      .find((provider) => provider.instanceId === pin?.instanceId)
      ?.models.find((model) => model.slug === pin?.model);
    const reasoning = pinnedModel && workerReasoning(pinnedModel);
    const effort = pin?.options?.find((option) => option.id === reasoning?.id)?.value;
    const preview = routeDelegation(
      { mode: fallback, difficulty: tier === "review" ? "medium" : tier },
      tier === "review" ? "review" : undefined,
      available,
    );
    const previewModel = available
      .find((provider) => provider.instanceId === preview?.providerInstanceId)
      ?.models.find((model) => model.slug === preview?.model);
    const automatic = gt`Automatic · ${{ model: previewModel?.name ?? gt`Unavailable` }}`;
    const setEffort = (value: string | null) => {
      if (!pin || !reasoning) return;
      const options = (pin.options ?? []).filter((option) => option.id !== reasoning.id);
      if (value !== null) options.push({ id: reasoning.id, value });
      savePins((current) => {
        const selected = current[tier];
        if (selected?.model !== pin.model || selected.instanceId !== pin.instanceId) return current;
        return { ...current, [tier]: { ...selected, options } };
      });
    };
    const choices: Choice[] = [
      {
        title: automatic,
        selected: !pin,
        onPress: () => {
          savePins((current) => {
            const next = { ...current };
            delete next[tier];
            return next;
          });
        },
      },
      ...(pin && reasoning?.type === "select" && reasoning.options.length > 0
        ? [
            {
              title: gt`${{ tier: tierLabels[tier] }} effort`,
              choices: [
                {
                  title: gt`Default effort`,
                  selected: effort === undefined,
                  onPress: () => setEffort(null),
                },
                ...reasoning.options.map((option) => ({
                  title: option.label,
                  selected: option.id === effort,
                  onPress: () => setEffort(option.id),
                })),
              ],
            },
          ]
        : []),
      ...available
        .filter((provider) => provider.models.length > 0)
        .map((provider) => ({
          title: provider.displayName ?? provider.instanceId,
          selected: provider.instanceId === pin?.instanceId,
          choices: provider.models
            .filter((model) => !model.isLegacy || model.slug === pin?.model)
            .map((model) => ({
              title: model.name,
              selected: provider.instanceId === pin?.instanceId && model.slug === pin?.model,
              onPress: () =>
                savePins((current) => ({
                  ...current,
                  [tier]: { instanceId: provider.instanceId, model: model.slug },
                })),
            })),
        })),
    ];
    const effortLabel =
      reasoning?.type === "select"
        ? reasoning.options.find((option) => option.id === effort)?.label
        : undefined;
    return (
      <MenuRow
        key={tier}
        label={tierLabels[tier]}
        description={examples[tier]}
        detail={
          pin
            ? pinnedModel
              ? [pinnedModel.name, effortLabel].filter(Boolean).join(" · ")
              : `${pin.model} · ${gt`Unavailable`}`
            : automatic
        }
        disabled={disabled}
        choices={choices}
      />
    );
  };

  return (
    <SettingsSection
      title={showEnvironment ? `${gt`Worker routing`} · ${environment.label}` : gt`Worker routing`}
      footer={gt`Edits apply to all chats using this preset. Changing the preview leaves the default unchanged.`}
    >
      <MenuRow
        label={gt`Default routing`}
        detail={labelOf(defaultMode)}
        disabled={disabled}
        choices={presetLabels.map((preset) => ({
          title: preset.label,
          selected: preset.id === defaultMode,
          onPress: () => update(() => ({ delegationMode: preset.id })),
        }))}
      />
      <MenuRow
        label={gt`Edit preset`}
        detail={labelOf(mode)}
        disabled={false}
        choices={presetLabels.flatMap((preset) =>
          preset.id === "off"
            ? []
            : [
                {
                  title: preset.label,
                  selected: preset.id === mode,
                  onPress: () => setEditing(preset.id),
                },
              ],
        )}
      />
      {TIERS.map(tierRow)}
      {custom ? (
        <MenuRow
          label={gt`Automatic fallback`}
          detail={labelOf(fallback)}
          disabled={disabled}
          choices={BUILTIN_WORKER_PRESETS.map((id) => ({
            title: labelOf(id),
            selected: id === fallback,
            onPress: () => saveCustom(custom.id, (current) => ({ ...current, fallback: id })),
          }))}
        />
      ) : null}
      {disabled ? null : (
        <>
          {custom ? (
            <ListActionRow
              icon="pencil"
              label={gt`Rename preset`}
              onPress={() => renamePreset(custom)}
            />
          ) : null}
          {Object.keys(pins).length > 0 ? (
            <ListActionRow
              icon="arrow.uturn.backward"
              label={gt`Reset preset to automatic`}
              onPress={() => savePins(() => ({}))}
            />
          ) : null}
          <ListActionRow
            icon="plus"
            label={gt`New preset`}
            disabled={customPresets.length >= MAX_CUSTOM_WORKER_PRESETS}
            onPress={createPreset}
          />
          {custom ? (
            <ListActionRow
              icon="trash"
              tone="danger"
              label={gt`Delete preset`}
              onPress={() => deletePreset(custom)}
            />
          ) : null}
        </>
      )}
    </SettingsSection>
  );
}
