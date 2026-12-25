import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import {
  resolveSubagentUsageLimit,
  subagentCardDetail,
  subagentCardPreview,
  subagentDetailPreview,
} from "./subagentDisplay.js";

describe("subagentDetailPreview", () => {
  it("prefers progress for live work and results for settled work", () => {
    const details = { progress: "Reading files", result: "Found two\n  problems" };
    expect(subagentDetailPreview({ ...details, status: "running" })).toBe("Reading files");
    expect(subagentDetailPreview({ ...details, status: "completed" })).toBe("Found two problems");
    expect(
      subagentDetailPreview({ status: "failed", progress: "Last progress", result: " " }),
    ).toBe("Last progress");
    expect(subagentDetailPreview({ status: "pending" })).toBeNull();
  });

  it("cuts long previews without splitting a grapheme", () => {
    const preview = (prefix: string, grapheme: string) =>
      subagentDetailPreview({
        status: "running",
        progress: `${prefix}${grapheme}${"x".repeat(9)}`,
      });
    expect(preview("a".repeat(278), "🇺🇸")).toBe(`${"a".repeat(278)}…`);
    expect(preview("a".repeat(276), "👩‍💻")).toBe(`${"a".repeat(276)}…`);
    expect(preview("a".repeat(279), "e\u0301")).toBe(`${"a".repeat(279)}…`);
  });
});

describe("subagent card text", () => {
  it("drops Markdown syntax and keeps the words", () => {
    const result =
      "Summary.\n\n## Follow-up\n**Result:** fixed *all* of `snake_case`\n- see [docs](https://a.dev)";
    const text = "Summary. Follow-up Result: fixed all of snake_case see docs";
    expect(subagentCardDetail(result)).toBe(text);
    expect(subagentCardPreview({ status: "completed", result })).toBe(text);
    expect(subagentCardPreview({ status: "running", progress: "_Reading_ files" })).toBe(
      "Reading files",
    );
  });

  it("keeps characters that are not Markdown syntax", () => {
    for (const literal of [
      "The parser treats # as a comment marker.",
      "Issue #12: 2 * 3 * 4 = 24 and a*b*c",
      "Matched src/**/*.ts and test/**/*.ts, then *.ts,*.js",
      "Renamed my_var_name in __init__.py and _private_ones",
    ]) {
      expect(subagentCardDetail(literal)).toBe(literal);
      expect(subagentCardPreview({ status: "completed", result: literal })).toBe(literal);
    }
    expect(subagentCardDetail("**Added** `__init__.py` under `src/**/*.ts`")).toBe(
      "Added __init__.py under src/**/*.ts",
    );
  });

  it("hides the placeholder a child task ends with", () => {
    const result = "Child task ended with status completed";
    expect(subagentCardDetail(result)).toBeNull();
    expect(subagentCardPreview({ status: "completed", result })).toBeNull();
  });
});

describe("resolveSubagentUsageLimit", () => {
  const exhaustedCodex = {
    driver: "codex",
    models: [],
    usageLimits: {
      checkedAt: "2026-12-19T17:00:00.000Z",
      windows: [
        {
          id: "secondary",
          kind: "weekly",
          label: "Weekly",
          usedPercent: 100,
          resetsAt: "2026-12-20T00:00:00.000Z",
        },
      ],
    },
  } as unknown as ServerProvider;

  it("flags a failed subagent whose child shell hit a usage limit", () => {
    expect(
      resolveSubagentUsageLimit({
        status: "failed",
        active: false,
        childShell: {
          lastErrorClass: "usage_limit",
          usageLimitResetAt: "2026-12-20T00:00:00.000Z",
        },
        nowMs: Date.parse("2026-12-19T18:00:00.000Z"),
      }),
    ).toEqual({ kind: "failed", resetsAt: "2026-12-20T00:00:00.000Z" });
  });

  it("flags an active subagent whose provider usage window is exhausted", () => {
    expect(
      resolveSubagentUsageLimit({
        status: "running",
        active: true,
        provider: exhaustedCodex,
        modelSlug: "gpt-6.3-astra",
        nowMs: Date.parse("2026-12-19T18:00:00.000Z"),
      }),
    ).toEqual({ kind: "exhausted", resetsAt: "2026-12-20T00:00:00.000Z" });
  });

  it("does not flag a completed subagent when the provider later exhausts its window", () => {
    expect(
      resolveSubagentUsageLimit({
        status: "completed",
        active: false,
        provider: exhaustedCodex,
        modelSlug: "gpt-6.3-astra",
        nowMs: Date.parse("2026-12-19T18:00:00.000Z"),
      }),
    ).toBeNull();
  });
});
