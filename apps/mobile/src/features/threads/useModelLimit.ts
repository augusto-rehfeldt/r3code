import { subscribeUsageResets } from "@t3tools/client-runtime/clock";
import type { ServerProvider } from "@t3tools/contracts/server";
import { exhaustedUsageWindow } from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react-native";
import { useSyncExternalStore } from "react";

/** Why the model cannot run now, or null while its plan has room. */
export function useModelLimit(provider: ServerProvider | undefined, model: string): string | null {
  const gt = useGT();
  const subscribe = (notify: () => void) =>
    subscribeUsageResets(provider?.usageLimits?.windows, notify);
  const read = () => exhaustedUsageWindow(provider, Date.now(), model);
  const limit = useSyncExternalStore(subscribe, read, read);
  if (!limit) return null;
  const resetMs = limit.resetsAt ? Date.parse(limit.resetsAt) : Number.NaN;
  if (!Number.isFinite(resetMs)) return gt`Usage limit reached`;
  const resetTime = new Date(resetMs).toLocaleString([], {
    dateStyle: "short",
    timeStyle: "short",
  });
  return gt`Usage limit reached. Retry after ${{ resetTime }}.`;
}
