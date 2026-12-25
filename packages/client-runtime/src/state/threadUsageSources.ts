import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { Atom } from "effect/reactivity";

import { parseThreadKey, threadKey } from "./entities.ts";
import type { EnvironmentThreadStructure, LiveOutputTokens } from "./models.ts";
import type { createEnvironmentThreadDetailAtoms } from "./threads.ts";

type ThreadDetailAtoms = Pick<
  ReturnType<typeof createEnvironmentThreadDetailAtoms>,
  "quietThreadAtom" | "liveOutputTokensAtom"
>;
const NO_LIVE_OUTPUT_TOKENS: LiveOutputTokens = {};

/** What a thread's token usage reads beyond its own structure. */
export function createThreadUsageSourceAtoms(details: ThreadDetailAtoms) {
  const delegated = Atom.family((key: string) => {
    const root = parseThreadKey(key);
    return Atom.make((get) => {
      const owner = get(details.quietThreadAtom(root));
      const queue = owner ? [owner] : [];
      const seen = new Set([root.threadId]);
      const children: Array<{
        ref: ScopedThreadRef;
        title: string;
        structure: EnvironmentThreadStructure;
      }> = [];
      // Workflow and provider-native usage is already reported on the owning thread.
      for (const parent of queue) {
        for (const task of parent.projection.subagents) {
          const threadId = task.childThreadId;
          if (
            task.origin !== "app_owned" ||
            task.workflow ||
            threadId === null ||
            seen.has(threadId)
          ) {
            continue;
          }
          seen.add(threadId);
          const child = { environmentId: root.environmentId, threadId };
          const structure = get(details.quietThreadAtom(child));
          if (!structure) continue;
          queue.push(structure);
          children.push({ ref: child, title: task.title ?? task.prompt.slice(0, 80), structure });
        }
      }
      return children;
    });
  });
  const live = Atom.family((key: string) => {
    const refs = JSON.parse(key) as ScopedThreadRef[];
    let previous = NO_LIVE_OUTPUT_TOKENS;
    return Atom.make((get) => {
      const parts = refs.map((ref) => get(details.liveOutputTokensAtom(ref)));
      const next: LiveOutputTokens = Object.assign({}, ...parts);
      if (Object.keys(next).length > 0 || Object.keys(previous).length > 0) previous = next;
      return previous;
    });
  });
  return {
    delegatedThreadProjectionsAtom: (root: ScopedThreadRef) => delegated(threadKey(root)),
    liveOutputTokensAtom: (refs: ReadonlyArray<ScopedThreadRef>) => live(JSON.stringify(refs)),
  };
}
