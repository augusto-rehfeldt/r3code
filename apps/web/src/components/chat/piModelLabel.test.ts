import { expect, it } from "vite-plus/test";
import { piModelLabel } from "./piModelLabel";

it.each([
  ["anthropic", "Anthropic API", "Anthropic API"],

  ["openai-codex", "Codex · ChatGPT", "Codex"],
  ["antigravity-cli", "AG · Antigravity CLI", "AG"],
  ["github-copilot", "Copilot disabled", "Copilot disabled"],
])("separates %s source %s from the model", (provider, source, subtitle) => {
  expect(piModelLabel(provider, `${source} · Model · Pro`)).toEqual({
    title: "Model · Pro",
    subtitle,
  });
});

it("also labels clean titles without stripping model qualifiers", () => {
  expect(piModelLabel("agy", "Gemini Neon")).toEqual({ title: "Gemini Neon", subtitle: "AG" });
  expect(piModelLabel("openai-codex", "GPT-6.3 Astra")).toEqual({
    title: "GPT-6.3 Astra",
    subtitle: "Codex",
  });
  expect(piModelLabel("other", "CC Max · Model")).toBeUndefined();
});

it.each([
  ["claude-code", "CC Max", "Claude Code", "Max"],
  ["anthropic", "Claude Max · OAuth", "Claude", "Max"],
  ["claude-code", "Claude Code [Max 5x]", "Claude Code", "Max 5x"],
  ["openai-codex", "Codex [Pro Lite]", "Codex", "Pro Lite"],
  ["github-copilot", "Copilot [Pro+]", "Copilot", "Pro+"],
  ["hyper", "Hyper [Team]", "Hyper", "Team"],
  ["opencode-go", "OpenCode Go", "OpenCode", "Go"],
])(
  "keeps the subscription tier in the caption for %s from %s",
  (provider, prefix, subtitle, tier) => {
    expect(piModelLabel(provider, `${prefix} · Model`)).toEqual({
      title: "Model",
      subtitle: `${subtitle} [${tier}]`,
    });
  },
);
