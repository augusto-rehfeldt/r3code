/// <reference types="node" />
// oxlint-disable effecttsgo/node-builtin-import -- Pi and OMP load this file directly in their own Node-compatible runtime.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { tokenPassConfig } from "../../shared/src/vercelTokenPass.ts";

function piGatewayKey() {
  const directory =
    process.env.PI_CODING_AGENT_DIR || NodePath.join(NodeOS.homedir(), ".pi", "agent");
  if (!NodePath.isAbsolute(directory)) return;
  try {
    const auth = JSON.parse(NodeFS.readFileSync(NodePath.join(directory, "auth.json"), "utf8"));
    const entry = auth?.["vercel-ai-gateway"];
    if (entry?.type === "api_key" && typeof entry.key === "string") {
      const key = entry.key.trim();
      if (!key.startsWith("!") && !key.startsWith("$")) return key;
    }
  } catch {
    // Missing or malformed credentials must not disable the agent's other providers.
  }
}

export default function tokenPass(agent: {
  registerProvider(name: string, config: Record<string, unknown>): void;
}) {
  const fromPi = process.env.R3_TOKEN_PASS_FROM_PI === "1";
  const apiKey = fromPi ? piGatewayKey() : process.env.VERCEL_TOKEN_PASS_API_KEY?.trim();
  if (apiKey) agent.registerProvider("vercel-token-pass", { ...tokenPassConfig, apiKey });
}
