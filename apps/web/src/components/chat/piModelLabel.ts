// Keep provider IDs and searchable catalog names intact. Older Pi catalogs
// include a billing qualifier in the title; unwrap only known prefixes.
const sources = new Map<string, string>([
  ["anthropic", "Anthropic API"],
  ["claude-code", "Claude Code"],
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
  ["anthropic", ["Claude Max · OAuth", "Claude"]],
  ["claude-code", ["CC Max", "Claude Code"]],
  ["openai-codex", ["Codex · ChatGPT", "Codex"]],
  ["antigravity-cli", ["AG · Antigravity CLI", "AG"]],
  ["github-copilot", ["Copilot disabled", "Copilot disabled"]],
  ["lmstudio", ["Local · LM Studio", "Local"]],
]);

export function piModelLabel(provider: string, name: string) {
  const source = sources.get(provider);
  if (!source) return undefined;
  // Tier annotations are supplied by the local account configuration, not inferred from a model ID.
  const tagged =
    /^(Claude Code|Claude|Codex|OpenCode|AG|Copilot) \[([^\]\r\n]{1,24})\] · (.+)$/u.exec(name);
  if (
    tagged &&
    (tagged[1] === source ||
      (provider === "anthropic" && tagged[1] === "Claude") ||
      (provider === "opencode-go" && tagged[1] === "OpenCode"))
  ) {
    return { title: tagged[3]!, subtitle: tagged[1]!, tier: tagged[2] };
  }
  const old = legacy.get(provider);
  const [prefix, subtitle] = old && name.startsWith(`${old[0]} · `) ? old : [source, source];
  const marker = `${prefix} · `;
  const title = name.startsWith(marker) ? name.slice(marker.length) || name : name;
  if (prefix === "CC Max" || prefix === "Claude Max · OAuth")
    return { title, subtitle, tier: "Max" };
  if (provider === "opencode-go") return { title, subtitle: "OpenCode", tier: "Go" };
  return { title, subtitle };
}
