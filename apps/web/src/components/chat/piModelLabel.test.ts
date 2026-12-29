import { expect, it } from "vite-plus/test";
import { piModelLabel } from "./piModelLabel";

it.each([
  ["anthropic", "Anthropic API", "anthropic · API"],
  ["anthropic", "Claude Max · OAuth", "anthropic · Claude Max · OAuth"],
  ["claude-code", "CC Max", "claude-code · CC Max"],
  ["openai-codex", "Codex · ChatGPT", "openai-codex · Codex · ChatGPT"],
  ["antigravity-cli", "AG · Antigravity CLI", "antigravity-cli · AG · Antigravity CLI"],
])("shows %s source %s below the model", (provider, source, subtitle) => {
  expect(piModelLabel(provider, `${source} · Model · Pro`)).toEqual({
    title: "Model · Pro",
    subtitle,
  });
});

it("preserves untagged names and unknown providers", () => {
  expect(piModelLabel("anthropic", "Claude · Latest")).toBeUndefined();
  expect(piModelLabel("other", "CC Max · Model")).toBeUndefined();
});
