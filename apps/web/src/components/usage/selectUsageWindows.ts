import type { LimitPoolWindow } from "@t3tools/shared/usageLimits";

export const USAGE_WINDOW_KINDS = ["session", "weekly", "monthly"] as const;
export type UsageWindowKind = (typeof USAGE_WINDOW_KINDS)[number];

export function selectUsageWindows<T extends Pick<LimitPoolWindow, "kind">>(
  windows: readonly T[],
  kinds: readonly LimitPoolWindow["kind"][],
) {
  return windows.filter((window) => kinds.includes(window.kind));
}

export function usageWindowLabel(
  window: Pick<LimitPoolWindow, "kind" | "label" | "members">,
): string {
  const label = window.label.replace(/\bClaude and GPT\b/gi, "Claude & GPT");
  const fiveHours =
    window.kind === "session" &&
    window.members.every(({ window }) => window.windowDurationMins === 300);
  if (!fiveHours) return label;
  if (/^session$/i.test(label)) return "5h";
  return label.replace(/\bsession$/i, "5h");
}
