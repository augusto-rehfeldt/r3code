import { describe, expect, it } from "vite-plus/test";

import { effortDotCount, resolveEffortGlyph } from "./EffortGlyph";

it("uses a fixed five-dot scale without treating automatic or workflow modes as minimal", () => {
  expect(["minimal", "low", "medium", "high", "xhigh", "max"].map(effortDotCount)).toEqual([
    0, 1, 2, 3, 4, 5,
  ]);
  expect(effortDotCount("Extra High")).toBe(4);
  for (const value of [null, "auto", "off", "ultrathink"]) expect(effortDotCount(value)).toBeNull();
});

const descriptor = (ids: ReadonlyArray<string>, promptInjectedValues?: ReadonlyArray<string>) => ({
  id: "effort",
  label: "Reasoning",
  type: "select" as const,
  options: ids.map((id) => ({ id, label: id[0]!.toUpperCase() + id.slice(1) })),
  ...(promptInjectedValues ? { promptInjectedValues } : {}),
});

describe("resolveEffortGlyph", () => {
  const claude = descriptor(
    ["low", "medium", "high", "xhigh", "max", "ultracode", "ultrathink"],
    ["ultrathink"],
  );

  const codex = descriptor(["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]);

  it("fills bars up to the current level and leaves max and workflow levels off the scale", () => {
    for (const model of [claude, codex]) {
      expect(resolveEffortGlyph(model, "xhigh")).toEqual({
        count: 4,
        filled: 4,
        special: null,
        label: "Xhigh",
      });
    }
  });
});
