import { expect, it } from "vite-plus/test";
import { piModelLabel } from "./piModelLabel";

it.each([
  ["anthropic", "Anthropic API", "Anthropic API"],
  ["anthropic", "Claude Max · OAuth", "CC Max"],
  ["claude-code", "CC Max", "CC Max"],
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
