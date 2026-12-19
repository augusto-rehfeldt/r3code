import { expect, it } from "vite-plus/test";
import * as logic from "../Sidebar.logic";

it("separates waits and stops without concealing requests or carrying stops into a new run", () => {
  expect(logic.resourceGroup("waiting", undefined, 0)).toBe("waiting");
  expect(logic.resourceGroup("working", undefined, 0)).toBe("working");
  const report = { reason: "abort" as const, since: 100 };
  expect(logic.resourceGroup("working", report, 0)).toBe("blocked");
  expect(logic.resourceGroup("working", report, 101)).toBe("working");
  expect(logic.resourceGroup("input", report, 0)).toBe("attention");
  expect(logic.resourceGroup("working", { ...report, reason: "lock" }, 0)).toBe("waiting");
});
