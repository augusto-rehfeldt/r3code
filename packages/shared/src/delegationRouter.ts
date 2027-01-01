import { tokenPassConfig, tokenPassProvider } from "./vercelTokenPass.ts";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { advertisedModel, invalidOptionSelections, withLegacyUltracodeEffort } from "./model.ts";
import { exhaustedUsageWindow } from "./usageLimits.ts";
import {
  WORKER_PRESET_ID_MAX_CHARS,
  type BuiltinDelegationMode,
  type DelegationMode,
} from "@t3tools/contracts/composerContext";
import {
  type CustomWorkerPreset,
  type DelegationTiers,
  type ServerSettings,
} from "@t3tools/contracts/settings";
import {
  type OrchestratorMcpDelegateTaskInput,
  type OrchestratorMcpTarget,
} from "@t3tools/contracts/orchestratorMcp";
import { type ServerProvider } from "@t3tools/contracts/server";

type Route = NonNullable<OrchestratorMcpDelegateTaskInput["router"]>;

// Effort is part of each benchmarked configuration.
const models = {
  heliumLow: ["antigravity", "gemini-helium", "low"],
  heliumHigh: ["antigravity", "gemini-helium", "high"],
  astraLow: ["codex", "gpt-6.3-astra", "low"],
  astraHigh: ["codex", "gpt-6.3-astra", "high"],
  sonnet56Low: ["claudeAgent", "claude-sonnet-5-6", "low"],
  opus56Low: ["claudeAgent", "claude-opus-5-6", "low"],
  opus56High: ["claudeAgent", "claude-opus-5-6", "high"],
  emberHigh: ["opencode", "opencode-go/muse-ember-1.1", "high"],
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
  haiku: ["claudeAgent", "claude-haiku-5-5", "medium"],
  sonnet: ["claudeAgent", "claude-sonnet-5-5", "medium"],
  sonnetHigh: ["claudeAgent", "claude-sonnet-5-5", "high"],
  opus: ["claudeAgent", "claude-opus-5-5", "high"],
  opusMax: ["claudeAgent", "claude-opus-5-5", "max"],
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

export const BUILTIN_WORKER_PRESETS = ["fast", "economy", "quality"] as const;
export type BuiltinWorkerPreset = BuiltinDelegationMode;

const routes = {
  economy: {
    trivial: ["heliumMedium", "luna", "haiku", "ember"],
    easy: ["heliumMedium", "luna", "haiku", "ember"],
    medium: ["heliumMedium", "helium", "terra", "sonnet", "ember"],
    hard: ["neonMedium", "neon", "astra", "sonnetHigh", "terra"],
    expert: ["neon", "astra", "opus", "max", "ultra"],
  },
  // https://artificialanalysis.ai/leaderboards/models (2026-12-29): Intelligence Index vs
  // minutes per task, not first-token latency. First choices: 1.15, 1.22, 2.84, 4.44, 6.35.
  fast: {
    trivial: ["heliumLow", "luna", "sonnet56Low", "haiku", "emberHigh"],
    easy: ["astraLow", "heliumLow", "sonnet56Low", "terra", "haiku", "emberHigh"],
    medium: ["astra", "sonnet56Low", "heliumMedium", "sonnet", "emberHigh"],
    hard: ["opus56Low", "astraHigh", "heliumHigh", "sonnetHigh", "terra"],
    expert: ["opus56High", "astraHigh", "heliumHigh", "opus"],
  },
  quality: {
    trivial: ["helium", "terra", "haiku", "ember"],
    easy: ["helium", "astra", "sonnet", "ember"],
    medium: ["neon", "astra", "sonnetHigh", "helium"],
    hard: ["neon", "max", "opus", "astra"],
    expert: ["neon", "max", "fable", "opusMax", "ultra"],
  },
} as const satisfies Record<
  BuiltinWorkerPreset,
  Record<Route["difficulty"], readonly (keyof typeof models)[]>
>;

export type WorkerPreset = Route["mode"];
export type WorkerTier = Route["difficulty"] | "review";

export const nextWorkerDifficulty = {
  trivial: "easy",
  easy: "medium",
  medium: "hard",
  hard: "expert",
  expert: undefined,
} as const;

const RESERVED_PRESET_IDS = new Set(["off", "fast", "economy", "quality", "inherit"]);

export function isBuiltinWorkerPreset(mode: string): mode is BuiltinWorkerPreset {
  return mode === "fast" || mode === "economy" || mode === "quality";
}

export function customWorkerPresets(
  settings: ServerSettings["delegationModels"] | undefined,
): ReadonlyArray<CustomWorkerPreset> {
  return settings?.custom ?? [];
}

export function findCustomWorkerPreset(
  settings: ServerSettings["delegationModels"] | undefined,
  mode: string,
): CustomWorkerPreset | undefined {
  return customWorkerPresets(settings).find((preset) => preset.id === mode);
}

export function isKnownWorkerPreset(
  settings: ServerSettings["delegationModels"] | undefined,
  mode: string,
): boolean {
  return isBuiltinWorkerPreset(mode) || findCustomWorkerPreset(settings, mode) !== undefined;
}

export function resolveDelegationMode(
  settings: Pick<ServerSettings, "delegationMode" | "delegationModels">,
  threadOverride?: DelegationMode,
): DelegationMode {
  const isValid = (mode: DelegationMode | undefined): mode is DelegationMode =>
    mode !== undefined && (mode === "off" || isKnownWorkerPreset(settings.delegationModels, mode));
  if (isValid(threadOverride)) return threadOverride;
  return isValid(settings.delegationMode) ? settings.delegationMode : "off";
}

export function createCustomWorkerPresetId(name: string, existingIds: Iterable<string>): string {
  const taken = new Set(RESERVED_PRESET_IDS);
  for (const id of existingIds) {
    taken.add(id.toLowerCase());
  }
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = (slug || "custom").slice(0, WORKER_PRESET_ID_MAX_CHARS);
  if (!taken.has(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const tail = `-${suffix}`;
    const candidate = `${base.slice(0, WORKER_PRESET_ID_MAX_CHARS - tail.length)}${tail}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export function workerPins(
  settings: ServerSettings["delegationModels"],
  mode: WorkerPreset,
): DelegationTiers {
  if (isBuiltinWorkerPreset(mode)) {
    const { fast, economy, quality, custom: _custom, ...legacy } = settings;
    return { fast, economy, quality }[mode] ?? legacy;
  }
  return findCustomWorkerPreset(settings, mode)?.models ?? {};
}

export function workerFallbackMode(
  settings: ServerSettings["delegationModels"] | undefined,
  mode: WorkerPreset,
): BuiltinWorkerPreset {
  if (isBuiltinWorkerPreset(mode)) return mode;
  return findCustomWorkerPreset(settings, mode)?.fallback ?? "economy";
}

/** The providers a worker can run on now, without the models the user hid. */
export function availableWorkerProviders(
  providers: readonly ServerProvider[],
  settings: Pick<ServerSettings, "providerModelPreferences">,
): ServerProvider[] {
  return providers
    .filter(
      (provider) =>
        provider.enabled &&
        provider.installed &&
        provider.status !== "error" &&
        provider.status !== "disabled" &&
        provider.auth.status !== "unauthenticated",
    )
    .map((provider) => {
      const hidden = settings.providerModelPreferences?.[provider.instanceId]?.hiddenModels;
      return hidden?.length
        ? {
            ...provider,
            models: provider.models.filter(
              (model) => model.isCustom || !hidden.includes(model.slug),
            ),
          }
        : provider;
    });
}

export function economyCandidates(tier: Route["difficulty"]) {
  return routes.economy[tier].map((key) => frontier.find((point) => point.key === key));
}

export function workerCandidates(mode: BuiltinWorkerPreset, tier: Route["difficulty"]) {
  return routes[mode][tier].map((key) => models[key]);
}

export function workerReasoning(entry: ServerProvider["models"][number]) {
  return entry.capabilities?.optionDescriptors?.find(
    (option) =>
      option.role === "reasoning" ||
      ["reasoningEffort", "thought_level", "thinking", "effort", "variant"].includes(option.id),
  );
}

const effortOrder = ["minimal", "low", "medium", "high", "xhigh", "max", "ultra"];

export function routeDelegation(
  route: { readonly mode: BuiltinWorkerPreset; readonly difficulty: Route["difficulty"] },
  role: OrchestratorMcpDelegateTaskInput["role"],
  providers: readonly ServerProvider[],
  preferredInstance?: string,
  pins: DelegationTiers = {},
  // oxlint-disable-next-line effecttsgo/global-date -- Browser previews use wall time; the server supplies its Effect clock.
  now = Date.now(),
  previous?: { readonly model: string | null; readonly options: ModelSelection["options"] },
):
  | (OrchestratorMcpTarget & { tier: WorkerTier; source: "pin" | "fallback" | "automatic" })
  | undefined {
  const tiers = role === "review" ? (["review", route.difficulty] as const) : [route.difficulty];
  const improves = (
    model: string,
    optionId: string | undefined,
    effort: unknown,
    automatic: boolean,
  ) => {
    if (!previous) return true;
    if (previous.model === model) {
      const before = previous.options?.find((option) => option.id === optionId)?.value;
      const rank = effortOrder.indexOf(String(before));
      return rank >= 0 && effortOrder.indexOf(String(effort)) > rank;
    }
    // A fallback from a lower tier isn't a promotion just because the new tier also lists it.
    const before = frontier.find((point) => models[point.key][1] === previous.model);
    const after = frontier.find((point) => models[point.key][1] === model);
    if (before && after && after.index <= before.index) return false;
    if (!automatic) return true;
    for (const tier of ["trivial", "easy", "medium", "hard", "expert"] as const) {
      if (tier === route.difficulty) break;
      if (
        workerCandidates(route.mode, tier).some(
          ([, candidate, level]) => candidate === model && level === effort,
        )
      )
        return false;
    }
    return true;
  };
  const resolvePin = (pin: ModelSelection | undefined) => {
    if (!pin) return;
    const provider = providers.find((item) => item.instanceId === pin.instanceId);
    if (!provider) return;
    const entry = advertisedModel(provider, pin.model);
    if (!entry || entry.isLegacy || exhaustedUsageWindow(provider, now, entry.slug)) return;
    const descriptors = entry.capabilities?.optionDescriptors;
    const options = withLegacyUltracodeEffort(descriptors, pin.options) ?? [];
    if (invalidOptionSelections(options, descriptors).length > 0) return;
    const id = workerReasoning(entry)?.id;
    const effort = options.find((option) => option.id === id)?.value;
    return {
      providerInstanceId: pin.instanceId,
      model: entry.slug,
      options,
      improves: improves(entry.slug, id, effort, false),
    };
  };
  const pinned = (
    pin: NonNullable<ReturnType<typeof resolvePin>>,
    tier: WorkerTier,
    source: "pin" | "fallback",
  ) => {
    const { improves, ...selection } = pin;
    return improves ? { ...selection, tier, source } : undefined;
  };
  for (const key of tiers) {
    if (!pins[key]) continue;
    const target = resolvePin(pins[key]);
    if (target) return pinned(target, key, "pin");
    const backup = resolvePin(pins.fallbacks?.[key]);
    if (backup) return pinned(backup, key, "fallback");
  }

  const preferred = providers.find((provider) => provider.instanceId === preferredInstance);
  const ordered = preferred
    ? [preferred, ...providers.filter((provider) => provider !== preferred)]
    : providers;
  const tier = route.difficulty;
  for (const [driver, model, effort] of workerCandidates(route.mode, tier)) {
    for (const provider of ordered) {
      if (provider.driver !== driver) continue;
      const entry = provider.models.find(
        (candidate) => candidate.slug === model && !candidate.isLegacy,
      );
      if (!entry || exhaustedUsageWindow(provider, now, model)) continue;
      const reasoning = workerReasoning(entry);
      if (reasoning?.type !== "select" || !reasoning.options.some((option) => option.id === effort))
        continue;
      if (!improves(model, reasoning.id, effort, true)) continue;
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
        tier,
        source: "automatic",
        providerInstanceId: provider.instanceId,
        model,
        options,
      };
    }
  }
  for (const key of tiers) {
    if (pins[key]) continue;
    const target = resolvePin(pins.fallbacks?.[key]);
    if (target) return pinned(target, key, "fallback");
  }
  // Only the dedicated namespace opts in; ordinary Gateway credentials can bill overages.
  if (route.mode === "economy" && !previous) {
    for (const provider of ordered) {
      if (
        !provider.enabled ||
        !provider.installed ||
        provider.status !== "ready" ||
        provider.modelsRetained ||
        (provider.availability && provider.availability !== "available")
      )
        continue;
      for (const { id } of tokenPassConfig.models) {
        const model = `${tokenPassProvider}/${id}`;
        if (
          !provider.models.some(
            (entry) => entry.slug === model && !entry.isLegacy && !entry.isCustom,
          )
        )
          continue;
        if (exhaustedUsageWindow(provider, now, model)) continue;
        return {
          tier,
          source: "automatic",
          providerInstanceId: provider.instanceId,
          model,
          options: [],
        };
      }
    }
  }
  return undefined;
}
