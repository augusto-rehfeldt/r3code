import type {
  OrchestrationV2ThreadShell,
  OrchestrationV2TurnItemStatus,
  ServerProvider,
} from "@t3tools/contracts";
import { deadlineStore } from "@t3tools/client-runtime/clock";
import {
  resolveSubagentUsageLimit,
  type SubagentUsageLimit,
} from "@t3tools/client-runtime/state/subagent-display";
import { exhaustedUsageWindow } from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react";
import { TriangleAlertIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function useModelLimit(provider: ServerProvider | undefined, model: string) {
  const gt = useGT();
  const windows = provider?.usageLimits?.windows;
  const subscribe = (notify: () => void) => {
    const subscriptions = (windows ?? []).flatMap((window) =>
      window.usedPercent >= 100 && window.resetsAt
        ? [deadlineStore(Date.parse(window.resetsAt)).subscribe(notify)]
        : [],
    );
    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  };
  const read = () => exhaustedUsageWindow(provider, Date.now(), model);
  const limit = useSyncExternalStore(subscribe, read, read);
  if (!limit) return null;
  const resetMs = limit.resetsAt ? Date.parse(limit.resetsAt) : Number.NaN;
  if (!Number.isFinite(resetMs)) return gt`Usage limit reached`;
  const resetTime = new Date(resetMs).toLocaleString(undefined, {
    dateStyle: "short",
    timeStyle: "short",
  });
  return gt`Usage limit reached. Retry after ${{ resetTime }}.`;
}

export function useSubagentUsageLimit(input: {
  readonly status: OrchestrationV2TurnItemStatus;
  readonly active: boolean;
  readonly childShell?:
    | Pick<OrchestrationV2ThreadShell, "lastErrorClass" | "usageLimitResetAt">
    | null
    | undefined;
  readonly provider?: ServerProvider | undefined;
  readonly modelSlug?: string | null | undefined;
}): SubagentUsageLimit | null {
  const windows = input.active ? input.provider?.usageLimits?.windows : undefined;
  const subscribe = (notify: () => void) => {
    const subscriptions = (windows ?? []).flatMap((window) =>
      window.usedPercent >= 100 && window.resetsAt
        ? [deadlineStore(Date.parse(window.resetsAt)).subscribe(notify)]
        : [],
    );
    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
  };
  const read = () => {
    const limit = resolveSubagentUsageLimit({ ...input, nowMs: Date.now() });
    return limit ? `${limit.kind}\u0000${limit.resetsAt ?? ""}` : null;
  };
  const encoded = useSyncExternalStore(subscribe, read, read);
  if (encoded === null) return null;
  const [kind, resetsAt] = encoded.split("\u0000");
  return {
    kind: kind === "failed" ? "failed" : "exhausted",
    resetsAt: resetsAt || null,
  };
}

export function ModelLimitWarning({ label }: { label: string }) {
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <span role="img" aria-label={label} className="inline-flex shrink-0 text-warning">
          <TriangleAlertIcon aria-hidden="true" className="size-3.5" />
        </span>
      }
    />
  );
}

export function ModelLimit({
  provider,
  model,
}: {
  provider: ServerProvider | undefined;
  model: string;
}) {
  const label = useModelLimit(provider, model);
  return label ? <ModelLimitWarning label={label} /> : null;
}
