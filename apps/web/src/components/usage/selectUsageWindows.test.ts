import { expect, it } from "vite-plus/test";
import { selectUsageWindows, usageWindowLabel } from "./selectUsageWindows";

it("shows exactly the chosen window kinds, including none", () => {
  const session = { kind: "session" } as const;
  const weekly = { kind: "weekly" } as const;
  const monthly = { kind: "monthly" } as const;
  const all = [session, weekly, weekly, monthly];
  expect(selectUsageWindows(all, ["session", "weekly", "monthly"])).toEqual(all);
  expect(selectUsageWindows(all, ["weekly"])).toEqual([weekly, weekly]);
  expect(selectUsageWindows(all, ["session", "monthly"])).toEqual([session, monthly]);
  expect(selectUsageWindows(all, [])).toEqual([]);
  expect(selectUsageWindows([weekly], ["session"])).toEqual([]);
});

it("shortens 5-hour and Claude and GPT labels for the bar", () => {
  const window = (label: string, kind: "session" | "weekly", windowDurationMins: number) =>
    ({
      kind,
      label,
      members: [{ window: { windowDurationMins } }],
    }) as unknown as Parameters<typeof usageWindowLabel>[0];

  expect(usageWindowLabel(window("Session", "session", 300))).toBe("5h");
  expect(usageWindowLabel(window("Session", "session", 60))).toBe("Session");
  expect(usageWindowLabel(window("Go session", "session", 300))).toBe("Go 5h");
  expect(usageWindowLabel(window("Weekly", "weekly", 10_080))).toBe("Weekly");
  expect(usageWindowLabel(window("Claude and GPT session", "session", 300))).toBe(
    "Claude & GPT 5h",
  );
  expect(usageWindowLabel(window("Claude and GPT weekly", "weekly", 10_080))).toBe(
    "Claude & GPT weekly",
  );
});
