// Pi and Oh My Pi expose the source in the model name. Keep the original name
// searchable and the actual provider/slug untouched for grouping and routing.
const sources = new Map([
  ["anthropic", ["Anthropic API", "Claude Max · OAuth"]],
  ["claude-code", ["CC Max"]],
  ["openai-codex", ["Codex · ChatGPT"]],
  ["antigravity-cli", ["AG · Antigravity CLI"]],
  ["github-copilot", ["Copilot disabled", "Copilot"]],
  ["google", ["Google API"]],
  ["opencode", ["OpenCode Zen"]],
  ["opencode-go", ["OpenCode Go"]],
  ["openrouter", ["OpenRouter API"]],
  ["nvidia", ["NVIDIA API"]],
  ["lmstudio", ["Local · LM Studio"]],
  ["minimax", ["MiniMax API"]],
  ["ollama-cloud", ["Ollama Cloud"]],
  ["commandcode", ["Command Code"]],
  ["hyper", ["Hyper"]],
  ["radius", ["Radius"]],
]);

export function piModelLabel(provider: string, name: string) {
  for (const source of sources.get(provider) ?? []) {
    const prefix = `${source} · `;
    if (!name.startsWith(prefix) || name.length === prefix.length) continue;
    const detail = source.toLowerCase().startsWith(`${provider.toLowerCase()} `)
      ? source.slice(provider.length + 1)
      : source;
    const subtitle =
      provider.toLowerCase() === detail.toLowerCase() ? provider : `${provider} · ${detail}`;
    return { title: name.slice(prefix.length), subtitle };
  }
  return undefined;
}
