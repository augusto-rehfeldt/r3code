import type { DelegationMode } from "@t3tools/contracts/composerContext";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { BUILTIN_WORKER_PRESETS, customWorkerPresets } from "@t3tools/shared/delegationRouter";
import { useGT } from "gt-react-native";

/** Off, then the built-in worker presets, then the user's own. */
export function useWorkerPresetLabels(
  models: ServerSettings["delegationModels"] | undefined,
): ReadonlyArray<{ readonly id: DelegationMode; readonly label: string }> {
  const gt = useGT();
  const builtin = {
    fast: gt`Fast`,
    economy: gt`Economy`,
    quality: gt`Quality`,
  };
  return [
    { id: "off", label: gt`Off` },
    ...BUILTIN_WORKER_PRESETS.map((id) => ({ id, label: builtin[id] })),
    ...customWorkerPresets(models).map((preset) => ({ id: preset.id, label: preset.name })),
  ];
}
