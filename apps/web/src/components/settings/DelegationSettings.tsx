import type { EnvironmentId, ServerProvider } from "@t3tools/contracts";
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
      description={gt`The chat model leads. Delegated tasks may go to other enabled providers. Choose a preset or pin individual workers across presets.`}
    >
      <SettingsRow
        title={gt`Default routing`}
        settingKeys={["delegationMode"]}
        control={<DelegationModePicker environmentId={environmentId} disabled={disabled} />}
      />
      {(["trivial", "easy", "medium", "hard", "expert", "review"] as const).map((tier) => {
        const pin = settings.delegationModels[tier];
        if (!first && !pin) return null;
        return (
          <SettingsRow
            key={tier}
            title={labels[tier]}
            settingKeys={["delegationModels"]}
            control={
              <div className="flex items-center gap-1.5">
                <ProviderModelPicker
                  environmentId={environmentId}
                  activeInstanceId={pin?.instanceId ?? first!.instanceId}
                  model={pin?.model ?? ""}
                  lockedProvider={null}
                  instanceEntries={entries}
                  modelOptionsByInstance={options}
                  disabled={disabled || !first}
                  triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                  triggerAriaLabel={labels[tier]}
                  {...(!pin ? { triggerLabel: gt`Automatic` } : {})}
                  onInstanceModelChange={(instanceId, model) =>
                    update({
                      delegationModels: {
                        ...settings.delegationModels,
                        [tier]: { instanceId, model },
                      },
                    })
                  }
                />
                {pin && !disabled ? (
                  <SettingResetButton
                    ariaLabel={gt`Reset ${{ tier: labels[tier] }} to automatic`}
                    onClick={() => {
                      const delegationModels = { ...settings.delegationModels };
                      delete delegationModels[tier];
                      update({ delegationModels });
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
