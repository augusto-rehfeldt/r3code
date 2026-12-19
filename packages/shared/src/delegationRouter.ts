import type {
  OrchestratorMcpDelegateTaskInput,
  OrchestratorMcpTarget,
  ServerProvider,
  ServerSettings,
} from "@t3tools/contracts";

type Route = NonNullable<OrchestratorMcpDelegateTaskInput["router"]>;

// Effort is part of each benchmarked configuration.
const models = {
  luna: ["codex", "gpt-6-luna", "low"],
  ember: ["opencode", "opencode-go/muse-ember-1.1", "max"],
  terra: ["codex", "gpt-6.1-terra", "medium"],
  ultra: ["codex", "gpt-6.3-astra", "ultra"],
  helium: ["antigravity", "gemini-helium", "xhigh"],
  heliumMedium: ["antigravity", "gemini-helium", "medium"],
  astra: ["codex", "gpt-6.3-astra", "medium"],
  neon: ["antigravity", "gemini-4-neon", "xhigh"],
  neonMedium: ["antigravity", "gemini-4-neon", "medium"],
  max: ["codex", "gpt-6.3-astra", "max"],
  fable: ["claudeAgent", "claude-fable-5-2", "max"],
} as const;

// https://arena.ai/leaderboard/agent/code/pareto — 2026-12-18, P50 USD per coding task.
const frontier = [
  { key: "luna", index: 1039, cents: 1 },
  { key: "ember", index: 1122, cents: 5 },
  { key: "terra", index: 1192, cents: 27 },
  { key: "astra", index: 1367, cents: 159 },
  { key: "max", index: 1428, cents: 823 },
] as const;

const routes = {
  economy: {
    trivial: ["ember", "luna"],
    easy: ["ember", "luna"],
    medium: ["heliumMedium", "helium", "terra", "ember"],
    hard: ["neonMedium", "neon", "astra", "terra"],
    expert: ["astra", "max", "ultra"],
    review: ["astra", "max", "ultra"],
  },
  fast: {
    trivial: ["helium", "luna"],
    easy: ["helium", "terra"],
    medium: ["helium", "astra"],
    hard: ["astra", "neon"],
    expert: ["neon", "max"],
    review: ["astra", "helium"],
  },
  quality: {
    trivial: ["helium", "terra"],
    easy: ["helium", "astra"],
    medium: ["astra", "neon"],
    hard: ["neon", "max"],
    expert: ["fable", "max", "neon"],
    review: ["max", "neon"],
  },
} as const satisfies Record<
  Route["mode"],
  Record<Route["difficulty"] | "review", readonly (keyof typeof models)[]>
>;

export type WorkerPreset = Route["mode"];
export type WorkerTier = keyof typeof routes.fast;

export function workerPins(settings: ServerSettings["delegationModels"], mode: WorkerPreset) {
  const { fast, economy, quality, ...legacy } = settings;
  return { fast, economy, quality }[mode] ?? legacy;
}

export function economyCandidates(tier: WorkerTier) {
  return routes.economy[tier].map((key) => frontier.find((point) => point.key === key));
}

export function workerCandidates(mode: WorkerPreset, tier: WorkerTier) {
  return routes[mode][tier].map((key) => models[key]);
}

export function workerReasoning(entry: ServerProvider["models"][number]) {
  return entry.capabilities?.optionDescriptors?.find(
    (option) =>
      option.role === "reasoning" ||
      ["reasoningEffort", "thought_level", "effort", "variant"].includes(option.id),
  );
}

export function routeDelegation(
  route: Route,
  role: OrchestratorMcpDelegateTaskInput["role"],
  providers: readonly ServerProvider[],
  preferredInstance?: string,
): OrchestratorMcpTarget | undefined {
  const preferred = providers.find((provider) => provider.instanceId === preferredInstance);
  const ordered = preferred
    ? [preferred, ...providers.filter((provider) => provider !== preferred)]
    : providers;
  const tier = role === "review" && route.difficulty !== "expert" ? "review" : route.difficulty;
  for (const [driver, model, effort] of workerCandidates(route.mode, tier)) {
    for (const provider of ordered) {
      if (provider.driver !== driver) continue;
      const entry = provider.models.find(
        (candidate) => candidate.slug === model && !candidate.isLegacy,
      );
      if (!entry) continue;
      const reasoning = workerReasoning(entry);
      if (reasoning?.type !== "select" || !reasoning.options.some((option) => option.id === effort))
        continue;
      const options = [{ id: reasoning.id, value: effort as string }];
      if (
        route.mode === "economy" &&
        entry.capabilities?.optionDescriptors?.some(
          (option) =>
            option.id === "serviceTier" &&
            option.type === "select" &&
            option.options.some((choice) => choice.id === "default"),
        )
      ) {
        options.push({ id: "serviceTier", value: "default" });
      }
      return {
        providerInstanceId: provider.instanceId,
        model,
        options,
      };
    }
  }
  return undefined;
}
