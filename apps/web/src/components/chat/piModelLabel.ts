// Keep provider IDs and searchable catalog names intact. Older Pi catalogs
// include a billing qualifier in the title; unwrap only known prefixes.
const sources = new Map<string, string>([
  ["anthropic", "Anthropic API"],
  ["claude-code", "CC Max"],
  ["openai-codex", "Codex"],
  ["antigravity-cli", "AG"],
  ["agy", "AG"],
  ["github-copilot", "Copilot"],
  ["google", "Google API"],
  ["opencode", "OpenCode Zen"],
  ["opencode-go", "OpenCode Go"],
  ["openrouter", "OpenRouter API"],
  ["nvidia", "NVIDIA API"],
  ["lmstudio", "Local"],
  ["minimax", "MiniMax API"],
  ["ollama-cloud", "Ollama Cloud"],
  ["commandcode", "Command Code"],
  ["hyper", "Hyper"],
  ["radius", "Radius"],
]);

const legacy = new Map<string, readonly [string, string]>([
  ["anthropic", ["Claude Max · OAuth", "CC Max"]],
  ["openai-codex", ["Codex · ChatGPT", "Codex"]],
  ["antigravity-cli", ["AG · Antigravity CLI", "AG"]],
  ["github-copilot", ["Copilot disabled", "Copilot disabled"]],
  ["lmstudio", ["Local · LM Studio", "Local"]],
]);

export function piModelLabel(provider: string, name: string) {
  const source = sources.get(provider);
  if (!source) return undefined;
  const old = legacy.get(provider);
  const [prefix, subtitle] = old && name.startsWith(`${old[0]} · `) ? old : [source, source];
  const marker = `${prefix} · `;
  const title = name.startsWith(marker) ? name.slice(marker.length) || name : name;
  return { title, subtitle };
}
