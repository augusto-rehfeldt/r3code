import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";

import type { LiveOutputTokens } from "./models.ts";
import { getProjectionArrayReplacementIndex } from "./orchestrationV2Projection.ts";

type TurnItem = OrchestrationV2ThreadProjection["turnItems"][number];
type ProviderTurn = OrchestrationV2ThreadProjection["providerTurns"][number];

export const NO_LIVE_OUTPUT_TOKENS: LiveOutputTokens = Object.freeze({});

const CHARACTERS_PER_TOKEN = 4;
// Readers re-render on each new value, so it moves a few times a second rather than per delta.
const TOKEN_STEP = 25;

interface TrackedTurn {
  readonly lengths: Map<string, number>;
  characters: number;
  /** Characters the provider's last usage report already covers. */
  covered: number;
  usage: string;
}

function streamedText(item: TurnItem): string | null {
  if (item.type === "assistant_message" || item.type === "reasoning") return item.text;
  return item.type === "proposed_plan" ? item.markdown : null;
}

function usageKey(turn: ProviderTurn): string {
  const usage = turn.turnTokenUsage;
  return [
    usage?.inputTokens,
    usage?.outputTokens,
    usage?.otherUsage?.inputTokens,
    usage?.otherUsage?.outputTokens,
  ].join();
}

/**
 * Providers count tokens once per model response, so text still streaming is in no report. This
 * estimates it from its length, and each new report starts the estimate over.
 */
export function createLiveOutputTokensProjector() {
  const tracked = new Map<string, TrackedTurn>();
  let previousTurns: OrchestrationV2ThreadProjection["providerTurns"] | null = null;
  let previousItems: OrchestrationV2ThreadProjection["turnItems"] = [];
  let running: ReadonlyArray<ProviderTurn> = [];
  let value = NO_LIVE_OUTPUT_TOKENS;

  const measure = (item: TurnItem) => {
    const text = streamedText(item);
    const turn = item.providerTurnId === null ? undefined : tracked.get(item.providerTurnId);
    if (text === null || turn === undefined) return;
    // Settled reasoning can arrive clipped to a preview, so a length never shrinks.
    const before = turn.lengths.get(item.id) ?? 0;
    if (text.length <= before) return;
    turn.lengths.set(item.id, text.length);
    turn.characters += text.length - before;
  };

  return (
    projection: Pick<OrchestrationV2ThreadProjection, "providerTurns" | "turnItems">,
  ): LiveOutputTokens => {
    const { providerTurns, turnItems } = projection;
    const added: ProviderTurn[] = [];
    if (providerTurns !== previousTurns) {
      previousTurns = providerTurns;
      running = providerTurns.filter((turn) => turn.status === "running");
      const ids = new Set<string>(running.map((turn) => turn.id));
      for (const id of tracked.keys()) if (!ids.has(id)) tracked.delete(id);
      for (const turn of running) {
        if (tracked.has(turn.id)) continue;
        tracked.set(turn.id, { lengths: new Map(), characters: 0, covered: 0, usage: "" });
        added.push(turn);
      }
    }
    if (running.length > 0) {
      const replaced = getProjectionArrayReplacementIndex(previousItems, turnItems);
      if (added.length > 0 || (turnItems !== previousItems && replaced === undefined)) {
        for (const item of turnItems) measure(item);
      } else if (replaced !== undefined) {
        measure(turnItems[replaced]!);
      }
    }
    previousItems = turnItems;

    for (const turn of added) {
      const state = tracked.get(turn.id)!;
      state.usage = usageKey(turn);
      if (turn.turnTokenUsage === undefined) continue;
      // Opened mid-turn: a report covers the items that had finished, as far as anyone can tell.
      state.covered = state.characters;
      for (const item of turnItems) {
        if (item.providerTurnId === turn.id && "streaming" in item && item.streaming) {
          state.covered -= state.lengths.get(item.id) ?? 0;
        }
      }
    }
    const next: Record<string, number> = {};
    for (const turn of running) {
      const state = tracked.get(turn.id)!;
      const usage = usageKey(turn);
      if (usage !== state.usage) {
        state.usage = usage;
        state.covered = state.characters;
      }
      const tokens =
        Math.floor((state.characters - state.covered) / CHARACTERS_PER_TOKEN / TOKEN_STEP) *
        TOKEN_STEP;
      if (tokens > 0) next[turn.id] = tokens;
    }
    const ids = Object.keys(next);
    if (ids.length !== Object.keys(value).length || ids.some((id) => next[id] !== value[id])) {
      value = ids.length === 0 ? NO_LIVE_OUTPUT_TOKENS : next;
    }
    return value;
  };
}
