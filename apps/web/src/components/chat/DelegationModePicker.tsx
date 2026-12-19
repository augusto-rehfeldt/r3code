import { Link } from "@tanstack/react-router";
import { Button } from "../ui/button";
import type { DelegationMode, EnvironmentId } from "@t3tools/contracts";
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

export function DelegationModePicker({
  environmentId,
  threadKey,
  disabled,
}: {
  environmentId: EnvironmentId;
  threadKey?: string;
  disabled?: boolean;
}) {
  const gt = useGT();
  const { labels, mode, defaultMode, effective } = useDelegationDisplay(environmentId, threadKey);
  const setMode = useSetDelegationMode(environmentId, threadKey);
  const inherited = gt`Default (${{ mode: labels[defaultMode] }})`;
  const current = mode === "inherit" ? inherited : labels[mode];
  return (
    <>
      <Select<DelegationMode | "inherit"> value={mode} disabled={disabled} onValueChange={setMode}>
        <SelectTrigger size="sm" aria-label={gt`Worker routing`}>
          <SelectValue>{threadKey ? gt`Workers · ${{ mode: current }}` : current}</SelectValue>
        </SelectTrigger>
        <SelectPopup align="end" alignItemWithTrigger={false}>
          {threadKey ? <SelectItem value="inherit">{inherited}</SelectItem> : null}
          {(["off", "fast", "economy", "quality"] as const).map((value) => (
            <SelectItem key={value} value={value}>
              {labels[value]}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      {threadKey ? (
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
                workerPreset: effective,
              }}
            />
          }
        >
          {gt`Edit presets`}
        </Button>
      ) : null}
    </>
  );
}
