import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveSelfInvocation, type SelfInvocation } from "@t3tools/shared/nodeRuntime";
import { readCustomModelEntries } from "@t3tools/shared/model";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as EffectAcpErrors from "effect-acp/errors";

import type * as AcpSessionRuntime from "@t3tools/provider-acp/server/AcpSessionRuntime";
import {
  makeAcpAdapter,
  type AcpAdapterFlavor,
  type AcpAdapterRuntimeInput,
} from "@t3tools/provider-acp/server/adapter";
import { makeAcpNativeLoggerFactory } from "@t3tools/provider-acp/server/nativeLogging";
import { findModelConfigOption } from "@t3tools/provider-acp/server/runtimeModel";
import {
  ProviderAdapterDriverCreateError,
  type ProviderAdapterDriver,
  type ProviderAdapterDriverCreateInput,
} from "@t3tools/provider-core/server/adapterDriver";
import { makeProviderFailure } from "@t3tools/provider-core/server/failure";
import type * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import type * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as ProviderEventLoggers from "@t3tools/provider-core/server/ProviderEventLoggers";
import type * as ProviderHost from "@t3tools/provider-core/server/ProviderHost";

import type { CommandCodeSettings } from "../settings.ts";
import {
  commandCodeRuntimeModeForSessionMode,
  commandCodeSessionMode,
  commandCodeTurnUsage,
  makeCommandCodeAcpRuntime,
} from "./acpSupport.ts";
import { COMMAND_CODE_DRIVER_KIND, CommandCodeProviderCapabilities } from "./constants.ts";

export const COMMAND_CODE_PROVIDER = COMMAND_CODE_DRIVER_KIND;

export interface CommandCodeAdapterOptions {
  readonly instanceId: Parameters<typeof makeAcpAdapter>[0]["instanceId"];
  readonly settings: CommandCodeSettings;
  readonly environment: NodeJS.ProcessEnv;
  readonly selfInvocation: SelfInvocation;
  readonly nativeLogging?: Parameters<typeof makeAcpAdapter>[0]["nativeLogging"];
  /** Replaces the `cmdc acp` launch (tests). Command Code's session setup still applies. */
  readonly makeRuntime?: (
    input: AcpAdapterRuntimeInput,
  ) => Effect.Effect<
    AcpSessionRuntime.AcpSessionRuntime["Service"],
    EffectAcpErrors.AcpError,
    ChildProcessSpawner.ChildProcessSpawner | SecureRandom.SecureRandom | Scope.Scope
  >;
  readonly assertComplete?: Effect.Effect<void, EffectAcpErrors.AcpError>;
  readonly testHooks?: Parameters<typeof makeAcpAdapter>[0]["testHooks"];
}

type Runtime = AcpSessionRuntime.AcpSessionRuntime["Service"];

/**
 * Remembers which runtime serves each session, so a settled turn can name the
 * model it ran on: Command Code's prompt response does not, and its `model`
 * option holds the session's model, the thread's pick or Command Code's default.
 */
function makeSessionModels() {
  const runtimes = new Map<string, Runtime>();
  const track = (runtime: Runtime): Runtime => {
    const remember = <E>(
      opened: Effect.Effect<AcpSessionRuntime.AcpSessionRuntimeStartResult, E>,
    ) => Effect.tap(opened, (result) => Effect.sync(() => runtimes.set(result.sessionId, runtime)));
    return {
      ...runtime,
      start: () => remember(runtime.start()),
      newSession: (options) => remember(runtime.newSession(options)),
      loadSession: (sessionId, options) => remember(runtime.loadSession(sessionId, options)),
      resumeSession: (sessionId, options) => remember(runtime.resumeSession(sessionId, options)),
      forkSession: (sessionId, options, meta) =>
        remember(runtime.forkSession(sessionId, options, meta)),
    };
  };
  const executedModel = (sessionId: string) => {
    const runtime = runtimes.get(sessionId);
    if (runtime === undefined) return Effect.undefined;
    return Effect.map(runtime.getConfigOptions, (configOptions) => {
      const model = findModelConfigOption(configOptions)?.currentValue.trim();
      return model ? model : undefined;
    });
  };
  return { track, executedModel };
}

const isAcpRequestError = Schema.is(EffectAcpErrors.AcpRequestError);

/**
 * Command Code's prompt errors are meant for the user (live 1.93: -32603 "POST
 * /alpha/generate → 400 error: You have insufficient credits…"), so they are shown
 * instead of the generic failure text; makeProviderFailure bounds and redacts them.
 */
function commandCodePromptFailure(cause: unknown) {
  return makeProviderFailure({
    cause,
    ...(isAcpRequestError(cause) ? { message: cause.errorMessage, code: String(cause.code) } : {}),
    class: "provider_error",
  });
}

function makeCommandCodeAcpAdapterFlavor(
  options: CommandCodeAdapterOptions,
  fileSystem: FileSystem.FileSystem,
  path: Path.Path,
  random: SecureRandom.SecureRandom["Service"],
): AcpAdapterFlavor {
  const sessionModels = makeSessionModels();
  const makeRuntime =
    options.makeRuntime ??
    ((input: AcpAdapterRuntimeInput) => {
      const { runtimePolicy: _runtimePolicy, processEnvironment, ...runtimeInput } = input;
      return makeCommandCodeAcpRuntime({
        ...runtimeInput,
        settings: options.settings,
        environment: { ...options.environment, ...processEnvironment },
      }).pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
        Effect.provideService(Path.Path, path),
      );
    });
  return {
    driver: COMMAND_CODE_PROVIDER,
    runtimeHarness: "Command Code",
    capabilities: CommandCodeProviderCapabilities,
    customModels: readCustomModelEntries(options.settings.customModels).map((entry) => entry.slug),
    deferMcpTools: "proxy",
    // Command Code cannot start T3's stdio MCP bridge on Windows: it spawns MCP commands
    // through cmd.exe, which splits the unquoted "T3 Code (Beta).exe" path at the space.
    // It advertises `mcpCapabilities.http`, so it gets T3's MCP endpoint over ACP HTTP.
    mcpOverHttp: true,
    makeRuntime: (input) =>
      makeRuntime(input).pipe(
        Effect.provideService(SecureRandom.SecureRandom, random),
        Effect.map(sessionModels.track),
      ),
    executedModel: sessionModels.executedModel,
    promptUsage: commandCodeTurnUsage,
    promptFailure: commandCodePromptFailure,
    // Command Code answers `/compact` itself and lists it among its commands.
    compactViaAdvertisedCommand: true,
    sessionModeForPolicy: (policy) => commandCodeSessionMode(policy.runtimeMode),
    runtimeModeForSessionMode: commandCodeRuntimeModeForSessionMode,
    ...(options.assertComplete === undefined ? {} : { assertComplete: options.assertComplete }),
  };
}

export const makeCommandCodeAdapter = Effect.fn("makeCommandCodeAdapter")(function* (
  options: CommandCodeAdapterOptions,
) {
  return yield* makeAcpAdapter({
    instanceId: options.instanceId,
    flavor: makeCommandCodeAcpAdapterFlavor(
      options,
      yield* FileSystem.FileSystem,
      yield* Path.Path,
      yield* SecureRandom.SecureRandom,
    ),
    selfInvocation: options.selfInvocation,
    ...(options.nativeLogging === undefined ? {} : { nativeLogging: options.nativeLogging }),
    ...(options.testHooks === undefined ? {} : { testHooks: options.testHooks }),
  });
});

export type CommandCodeAdapterDriverEnv =
  | ChildProcessSpawner.ChildProcessSpawner
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | IdAllocator.IdAllocatorV2
  | Path.Path
  | McpProviderSessions.McpProviderSessions
  | ProviderEventLoggers.ProviderEventLoggers
  | ProviderHost.ProviderHost;

export const CommandCodeAdapterDriver: ProviderAdapterDriver<
  CommandCodeSettings,
  CommandCodeAdapterDriverEnv
> = {
  create: Effect.fn("CommandCodeAdapterDriver.create")(
    function* (input: ProviderAdapterDriverCreateInput<CommandCodeSettings>) {
      const hostEnvironment = yield* HostProcess.Environment;
      const selfInvocation = yield* resolveSelfInvocation();
      const providerEventLoggers = yield* ProviderEventLoggers.ProviderEventLoggers;
      const makeNativeLogger = yield* makeAcpNativeLoggerFactory();
      return yield* makeCommandCodeAdapter({
        instanceId: input.instanceId,
        settings: { ...input.config, enabled: input.enabled },
        environment: yield* mergeProviderInstanceEnvironment(input.environment, hostEnvironment),
        selfInvocation,
        nativeLogging: (threadId) =>
          makeNativeLogger({
            nativeEventLogger: providerEventLoggers.native,
            provider: COMMAND_CODE_PROVIDER,
            threadId,
          }),
      });
    },
    (effect, input) =>
      effect.pipe(
        Effect.mapError(
          (cause) =>
            new ProviderAdapterDriverCreateError({
              driver: COMMAND_CODE_PROVIDER,
              instanceId: input.instanceId,
              detail: "Failed to create Command Code ACP adapter.",
              cause,
            }),
        ),
      ),
  ),
};
