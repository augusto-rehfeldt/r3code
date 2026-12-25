import type * as EffectAcpSchema from "effect-acp/compat";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import * as HostProcess from "@t3tools/shared/HostProcess";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as EffectAcpErrors from "effect-acp/errors";

import * as AcpSessionRuntime from "@t3tools/provider-acp/server/AcpSessionRuntime";

import type { CommandCodeSettings } from "../settings.ts";
import { resolveCommandCodeLaunch } from "./launch.ts";

/** `cmdc acp` skips Command Code's background self-update, which other commands start. */
const COMMAND_CODE_ACP_ARGS = ["acp"] as const;

/**
 * The Command Code permission mode a T3 runtime mode selects. Command Code asks
 * before tools that change anything in `default`, accepts file edits in
 * `auto-accept`, and asks nothing in `bypass`; T3's runtime policy answers the
 * prompts it still sends.
 */
export function commandCodeSessionMode(runtimeMode: RuntimeMode): string {
  switch (runtimeMode) {
    case "full-access":
      return "bypass";
    case "auto-accept-edits":
      return "auto-accept";
    case "auto":
    case "approval-required":
      return "default";
  }
}

/** The runtime mode a Command Code permission mode grants; `plan` and unknown modes grant none. */
export function commandCodeRuntimeModeForSessionMode(modeId: string): RuntimeMode | undefined {
  switch (modeId) {
    case "bypass":
    case "dont-ask":
      return "full-access";
    case "auto-accept":
      return "auto-accept-edits";
    case "default":
      return "approval-required";
    default:
      return undefined;
  }
}

const NonNegative = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const decodeTurnUsage = Schema.decodeUnknownOption(
  Schema.Struct({
    usage: Schema.Struct({
      inputTokens: NonNegative,
      outputTokens: NonNegative,
      cacheReadTokens: Schema.optional(NonNegative),
      cacheWriteTokens: Schema.optional(NonNegative),
    }),
  }),
);

/**
 * The prompt's own usage. Command Code's `usage` counts the whole session, so the
 * turn's counters come from `_meta.usage`, which it sends only when the turn used
 * tokens. Its input count, as the AI SDK reports it, includes cache reads and
 * writes, which T3's usage contract expects.
 */
export function commandCodeTurnUsage(
  response: EffectAcpSchema.PromptResponse,
): EffectAcpSchema.Usage | undefined {
  const turn = Option.getOrUndefined(decodeTurnUsage(response._meta));
  if (turn === undefined) return undefined;
  const { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } = turn.usage;
  return {
    totalTokens: inputTokens + outputTokens,
    inputTokens,
    outputTokens,
    ...(cacheReadTokens === undefined ? {} : { cachedReadTokens: cacheReadTokens }),
    ...(cacheWriteTokens === undefined ? {} : { cachedWriteTokens: cacheWriteTokens }),
  };
}

type CommandCodeAcpRuntimeSettings = Pick<CommandCodeSettings, "binaryPath">;

export interface CommandCodeAcpRuntimeInput extends Omit<
  AcpSessionRuntime.AcpSessionRuntimeOptions,
  "spawn"
> {
  readonly settings: CommandCodeAcpRuntimeSettings | null | undefined;
  readonly environment?: NodeJS.ProcessEnv;
}

export const makeCommandCodeAcpRuntime = Effect.fn("CommandCodeAcpSupport.makeRuntime")(function* (
  input: CommandCodeAcpRuntimeInput,
): Effect.fn.Return<
  AcpSessionRuntime.AcpSessionRuntime["Service"],
  EffectAcpErrors.AcpError,
  | ChildProcessSpawner.ChildProcessSpawner
  | SecureRandom.SecureRandom
  | Scope.Scope
  | FileSystem.FileSystem
  | Path.Path
> {
  const { settings, environment, ...runtimeOptions } = input;
  const launch = yield* resolveCommandCodeLaunch(
    settings?.binaryPath,
    environment ?? (yield* HostProcess.Environment),
  );
  const context = yield* Layer.build(
    AcpSessionRuntime.layer({
      ...runtimeOptions,
      spawn: {
        command: launch.command,
        args: [...launch.args, ...COMMAND_CODE_ACP_ARGS],
        cwd: input.cwd,
        ...(environment === undefined ? {} : { env: environment }),
        ...(launch.shell === false ? { shell: false } : {}),
      },
    }),
  );
  return yield* Effect.service(AcpSessionRuntime.AcpSessionRuntime).pipe(Effect.provide(context));
});
