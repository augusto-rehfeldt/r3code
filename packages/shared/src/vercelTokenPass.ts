// https://vercel.com/docs/ai-gateway/token-pass — featured models, December 2026.
const models = [
  ["moonshotai/kimi-k3.1-pro", "Kimi K3.1 Pro", 1000000, 262144, true],
  ["moonshotai/kimi-k3", "Kimi K3", 1000000, 131072, true],
  ["zai/glm-5.4", "GLM 5.4", 1048576, 262144, true],
  ["zai/glm-5.3", "GLM 5.3", 1000000, 131072, false],
  ["zai/glm-5.3-flash", "GLM 5.3 Flash", 1000000, 131000, true],
  ["deepseek/deepseek-v4.1-flash", "DeepSeek V4.1 Flash", 1048576, 32768, true],
  ["deepseek/deepseek-v4.1-flash-1017", "DeepSeek V4.1 Flash 1017", 1048576, 262144, true],
  ["deepseek/deepseek-v4.1-flash-1214", "DeepSeek V4.1 Flash 1214", 1048576, 262144, true],
  ["amazon/ergo-1.0", "Amazon Ergo 1.0", 1048576, 131072, false],
] as const;

export const tokenPassProvider = "vercel-token-pass";
export const tokenPassKeyEnv = "VERCEL_TOKEN_PASS_API_KEY";
export const tokenPassConfig = {
  baseUrl: "https://ai-gateway.vercel.sh/v1",
  api: "openai-completions",
  models: models.map(([id, name, contextWindow, maxTokens, vision]) => ({
    id,
    name: `Vercel Token Pass · ${name}`,
    reasoning: true,
    input: vision ? ["text", "image"] : ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow,
    maxTokens,
  })),
};
