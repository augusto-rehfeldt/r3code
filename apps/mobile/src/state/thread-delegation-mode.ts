import { useAtomValue } from "@effect/atom-react";
import { resolveDelegationMode } from "@t3tools/shared/delegationRouter";
import type { DelegationMode } from "@t3tools/contracts/composerContext";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { AsyncResult } from "effect/reactivity";

import { appAtomRegistry } from "./atom-registry";
import { mobilePreferencesAtom, saveMobilePreferences } from "./preferences";
import { environmentServerConfigsAtom } from "./server";
import { useAtomCommand } from "./use-atom-command";

/** Worker routing for a message sent now from `key`: its thread's, or its new-task draft's. */
export function readDelegationMode(environmentId: EnvironmentId, key: string): DelegationMode {
  const settings = appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId)?.settings;
  if (settings === undefined) return "off";
  const preferences = appAtomRegistry.get(mobilePreferencesAtom);
  return resolveDelegationMode(
    settings,
    AsyncResult.isSuccess(preferences) ? preferences.value.threadDelegationModes?.[key] : undefined,
  );
}

export function useDelegationOverride(key: string | null): DelegationMode | undefined {
  const preferences = useAtomValue(mobilePreferencesAtom);
  return key !== null && AsyncResult.isSuccess(preferences)
    ? preferences.value.threadDelegationModes?.[key]
    : undefined;
}

function withoutOverride(modes: Readonly<Record<string, DelegationMode>>, key: string) {
  const rest = { ...modes };
  delete rest[key];
  return rest;
}

export function useDelegationOverrideActions() {
  const savePreferences = useAtomCommand(saveMobilePreferences);
  return {
    /** Undefined returns the thread to the server's default. */
    setOverride: (key: string, mode: DelegationMode | undefined) =>
      void savePreferences({
        transform: (current) => {
          const rest = withoutOverride(current.threadDelegationModes ?? {}, key);
          return { threadDelegationModes: mode === undefined ? rest : { ...rest, [key]: mode } };
        },
      }),
    /** A started task keeps the choice made in its draft; the draft starts over. */
    moveOverride: (from: string, to: string) => {
      const preferences = appAtomRegistry.get(mobilePreferencesAtom);
      if (!AsyncResult.isSuccess(preferences)) return;
      if (preferences.value.threadDelegationModes?.[from] === undefined) return;
      void savePreferences({
        transform: (current) => {
          const mode = current.threadDelegationModes?.[from];
          const rest = withoutOverride(current.threadDelegationModes ?? {}, from);
          return { threadDelegationModes: mode === undefined ? rest : { ...rest, [to]: mode } };
        },
      });
    },
  };
}
