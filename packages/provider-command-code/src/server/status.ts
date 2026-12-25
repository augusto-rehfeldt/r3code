import * as NodeOS from "node:os";

import { type ModelCapabilities, type ProviderOptionDescriptor } from "@t3tools/contracts/model";
import { type ServerProviderAuth, type ServerProviderModel } from "@t3tools/contracts/server";
import type * as EffectAcpSchema from "effect-acp/compat";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { createModelCapabilities } from "@t3tools/shared/model";
import { resolveCommandPath, resolveSpawnCommand } from "@t3tools/shared/shell";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type * as HttpClient from "effect/http/HttpClient";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";

import {
  flattenSelectChoices,
  acpProviderOptionDescriptors,
  isAcpThoughtLevelOption,
} from "@t3tools/provider-acp/server/sessionConfig";
import { findModelConfigOption } from "@t3tools/provider-acp/server/runtimeModel";
import { loadProviderModule } from "@t3tools/provider-core/server/lazyAdapter";
import {
  AUTH_PROBE_TIMEOUT_MS,
  buildServerProvider,
  COMPACT_SLASH_COMMAND,
  isCommandMissingCause,
  parseCliVersionResult,
  type ProviderProbeResult,
  providerModelsFromSettings,
  providerProbeEnvironment,
  resolveProviderProbeTimeoutMs,
  type ServerProviderDraft,
  spawnAndCollect,
} from "@t3tools/provider-core/server/snapshotProbe";

import type { CommandCodeSettings } from "../settings.ts";
import {
  commandCodeModelAllowed,
  commandCodePlanName,
  readCommandCodeModelAccess,
  readCommandCodeUsage,
} from "./account.ts";
import {
  COMMAND_CODE_API_KEY_ENV,
  COMMAND_CODE_DEFAULT_BINARY,
  COMMAND_CODE_DEFAULT_MODEL_SLUG,
  COMMAND_CODE_DISPLAY_NAME,
  COMMAND_CODE_DRIVER_KIND,
  COMMAND_CODE_SUPPORTED_RUNTIME_MODES,
} from "./constants.ts";
import { resolveCommandCodeLaunch } from "./launch.ts";

const COMMAND_CODE_PRESENTATION = {
  displayName: COMMAND_CODE_DISPLAY_NAME,
  // Command Code's `plan` mode backs T3's plan interaction mode.
  showInteractionModeToggle: true,
  supportedRuntimeModes: COMMAND_CODE_SUPPORTED_RUNTIME_MODES,
} as const;
const EMPTY_CAPABILITIES: ModelCapabilities = createModelCapabilities({ optionDescriptors: [] });
const BUILT_IN_MODELS: ReadonlyArray<ServerProviderModel> = [
  {
    slug: COMMAND_CODE_DEFAULT_MODEL_SLUG,
    name: "Command Code default",
    isCustom: false,
    isDefault: true,
    capabilities: EMPTY_CAPABILITIES,
  },
];
const PROBE_TIMEOUT_PROVIDER = "command_code";
const VERSION_PROBE_TIMEOUT_MS = 10_000;
const MODEL_PROBE_TIMEOUT_MS = 30_000;
/** Command Code 1.93 switched its 105 models in 0.6 s; slower agents keep what they reported. */
const MODEL_DISCOVERY_TIMEOUT = "15 seconds";
const PROBE_SESSION_CLOSE_TIMEOUT = "5 seconds";
// Every Command Code command but `acp` and `update` checks for a self-update first, and the
// update it starts runs detached through cmd.exe, which opens a console window on Windows.
const NO_AUTO_UPDATE = "--no-auto-update";

/** A model Command Code advertised, with the options it reports while that model runs. */
export interface CommandCodeProbedModel {
  readonly id: string;
  readonly name: string;
  readonly options: ReadonlyArray<ProviderOptionDescriptor>;
}

export interface CommandCodeModelCatalog {
  readonly models: ReadonlyArray<CommandCodeProbedModel>;
  /** The model a new session runs: the user's Command Code default. */
  readonly currentModelId: string | null;
}

const capabilitiesOf = (options: ReadonlyArray<ProviderOptionDescriptor>) =>
  options.length === 0
    ? EMPTY_CAPABILITIES
    : createModelCapabilities({ optionDescriptors: options });

/**
 * "Default" keeps the session's own model, Command Code's default, and is named
 * after it; the rest are the models Command Code advertised over ACP.
 */
export function commandCodeModels(
  settings: Pick<CommandCodeSettings, "customModels">,
  catalog?: CommandCodeModelCatalog,
): ReadonlyArray<ServerProviderModel> {
  const current = catalog?.models.find((model) => model.id === catalog.currentModelId);
  const defaultModel: ServerProviderModel = {
    slug: COMMAND_CODE_DEFAULT_MODEL_SLUG,
    name: current === undefined ? "Command Code default" : `Default (${current.name})`,
    isCustom: false,
    isDefault: true,
    capabilities: capabilitiesOf(current?.options ?? []),
  };
  const listed =
    catalog === undefined || catalog.models.length === 0
      ? BUILT_IN_MODELS
      : [
          defaultModel,
          ...catalog.models
            .filter((model) => model.id !== COMMAND_CODE_DEFAULT_MODEL_SLUG)
            .map((model): ServerProviderModel => ({
              slug: model.id,
              name: model.name,
              isCustom: false,
              capabilities: capabilitiesOf(model.options),
            })),
        ];
  return providerModelsFromSettings(listed, settings.customModels, EMPTY_CAPABILITIES);
}

const snapshot = (
  settings: CommandCodeSettings,
  checkedAt: string,
  probe: ProviderProbeResult,
  catalog?: CommandCodeModelCatalog,
) =>
  buildServerProvider({
    driver: COMMAND_CODE_DRIVER_KIND,
    presentation: COMMAND_CODE_PRESENTATION,
    enabled: settings.enabled,
    checkedAt,
    models: commandCodeModels(settings, catalog),
    slashCommands: [COMPACT_SLASH_COMMAND],
    probe,
  });

export const buildInitialCommandCodeProviderSnapshot = Effect.fn(
  "CommandCodeProvider.buildInitialSnapshot",
)(function* (settings: CommandCodeSettings): Effect.fn.Return<ServerProviderDraft> {
  const now = yield* DateTime.now;
  return snapshot(settings, DateTime.formatIso(now), {
    installed: settings.enabled,
    version: null,
    status: "warning",
    auth: { status: "unknown" },
    message: settings.enabled
      ? "Checking Command Code CLI availability..."
      : "Command Code is disabled in T3 Code settings.",
  });
});

const runCommandCode = Effect.fn("CommandCodeProvider.runCli")(function* (
  settings: CommandCodeSettings,
  args: ReadonlyArray<string>,
  environment: NodeJS.ProcessEnv,
) {
  const launch = yield* resolveCommandCodeLaunch(settings.binaryPath, environment);
  const spawnCommand =
    launch.shell === false
      ? { command: launch.command, args: [...launch.args, ...args], shell: false }
      : yield* resolveSpawnCommand(launch.command, [...launch.args, ...args], {
          env: environment,
        });
  return yield* spawnAndCollect(
    launch.command,
    ChildProcess.make(spawnCommand.command, spawnCommand.args, {
      env: environment,
      shell: spawnCommand.shell,
    }),
  );
});

const CommandCodeStatus = Schema.fromJsonString(
  Schema.Struct({
    authenticated: Schema.Boolean,
    user: Schema.optional(Schema.String),
    error: Schema.optional(Schema.String),
  }),
);
const decodeCommandCodeStatus = Schema.decodeUnknownOption(CommandCodeStatus);

/**
 * Reads `cmdc status --json`: `{"authenticated":true,"user":"…",…}` when
 * signed in, `{"authenticated":false,…}` when not. An API key in the
 * environment signs Command Code in without a stored login.
 */
export function commandCodeAuthFromStatus(
  output: { readonly code: number; readonly stdout: string } | undefined,
  environment: NodeJS.ProcessEnv,
): ServerProviderAuth {
  if (output === undefined) return { status: "unknown" };
  const status = Option.getOrUndefined(decodeCommandCodeStatus(output.stdout.trim()));
  if (status === undefined) return { status: "unknown" };
  if (!status.authenticated) {
    return status.error === undefined ? { status: "unauthenticated" } : { status: "unknown" };
  }
  if (environment[COMMAND_CODE_API_KEY_ENV]?.trim()) {
    return { status: "authenticated", type: "api_key", label: "Command Code API key" };
  }
  return { status: "authenticated", label: "Command Code account" };
}

/** The model-specific options (reasoning effort) Command Code reports for its current model. */
const modelOptionsOf = (configOptions: ReadonlyArray<EffectAcpSchema.SessionConfigOption>) =>
  acpProviderOptionDescriptors({
    configOptions: configOptions.filter(isAcpThoughtLevelOption),
    modeState: undefined,
  });

/**
 * Command Code writes a session's model to `~/.commandcode/projects/<project>/<id>.meta.json`
 * when it changes, so the probe removes the files its own session left there.
 */
const removeProbeSessionFiles = Effect.fn("CommandCodeProvider.removeProbeSessionFiles")(function* (
  environment: NodeJS.ProcessEnv,
  sessionId: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = environment.HOME ?? environment.USERPROFILE ?? (yield* HostProcess.HomeDirectory);
  const projects = path.join(home, ".commandcode", "projects");
  const directories = yield* fs
    .readDirectory(projects)
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
  for (const directory of directories) {
    for (const suffix of [".meta.json", ".jsonl", ".checkpoints.jsonl", ".prompts.jsonl"]) {
      yield* fs
        .remove(path.join(projects, directory, `${sessionId}${suffix}`), { force: true })
        .pipe(Effect.ignore);
    }
  }
});

/**
 * Lists Command Code's models over ACP: `session/new` reports them in its `model`
 * option, but each model's reasoning levels only while it runs, so the probe
 * switches its session through them. The session runs in the system temp folder
 * with no MCP servers and is closed and removed afterwards.
 */
const probeCommandCodeModels = Effect.fn("CommandCodeProvider.probeModels")(function* (
  settings: CommandCodeSettings,
  environment: NodeJS.ProcessEnv,
) {
  const { makeCommandCodeAcpRuntime } = yield* loadProviderModule(() => import("./acpSupport.ts"));
  const runtime = yield* makeCommandCodeAcpRuntime({
    settings,
    environment,
    cwd: NodeOS.tmpdir(),
    clientInfo: { name: "t3-code-provider-probe", version: "0.0.0" },
    authenticateOnAuthRequired: false,
  });
  const started = yield* runtime.start();
  yield* Effect.addFinalizer(() =>
    runtime
      .closeSession(started.sessionId)
      .pipe(
        Effect.timeoutOption(PROBE_SESSION_CLOSE_TIMEOUT),
        Effect.ignore,
        Effect.andThen(removeProbeSessionFiles(environment, started.sessionId)),
      ),
  );
  const configOptions = yield* runtime.getConfigOptions;
  const modelOption = findModelConfigOption(configOptions);
  if (modelOption === undefined) {
    return { models: [], currentModelId: null } satisfies CommandCodeModelCatalog;
  }
  const currentModelId = modelOption.currentValue;
  const learned = new Map([[currentModelId, modelOptionsOf(configOptions)]]);
  const choices = flattenSelectChoices(modelOption.options);
  yield* Effect.forEach(
    choices.filter((choice) => choice.value !== currentModelId),
    (choice) =>
      runtime.setConfigOption(modelOption.id, choice.value).pipe(
        Effect.andThen(runtime.getConfigOptions),
        Effect.tap((options) =>
          Effect.sync(() => {
            if (findModelConfigOption(options)?.currentValue === choice.value) {
              learned.set(choice.value, modelOptionsOf(options));
            }
          }),
        ),
        // A model Command Code refuses keeps no options; the rest still count.
        Effect.ignore,
      ),
    { discard: true },
  ).pipe(Effect.timeoutOption(MODEL_DISCOVERY_TIMEOUT));
  return {
    models: choices.map((choice) => ({
      id: choice.value,
      name: choice.name.trim() || choice.value,
      options: learned.get(choice.value) ?? [],
    })),
    currentModelId,
  } satisfies CommandCodeModelCatalog;
}, Effect.scoped);

export const checkCommandCodeProviderStatus = Effect.fn("checkCommandCodeProviderStatus")(
  function* (
    settings: CommandCodeSettings,
    environment: NodeJS.ProcessEnv,
    usageAccess: Effect.Effect<boolean> = Effect.succeed(false),
  ): Effect.fn.Return<
    ServerProviderDraft,
    never,
    | ChildProcessSpawner.ChildProcessSpawner
    | SecureRandom.SecureRandom
    | FileSystem.FileSystem
    | Path.Path
    | HttpClient.HttpClient
  > {
    const checkedAt = DateTime.formatIso(yield* DateTime.now);
    const probeEnvironment = providerProbeEnvironment(environment);
    const timeout = (defaultMs: number) =>
      resolveProviderProbeTimeoutMs(PROBE_TIMEOUT_PROVIDER, defaultMs, environment);

    // A disabled instance still reports whether `cmdc` is on PATH, so Settings can offer it.
    if (!settings.enabled) {
      const found = yield* resolveCommandPath(
        settings.binaryPath.trim() || COMMAND_CODE_DEFAULT_BINARY,
        { env: environment },
      );
      return snapshot(settings, checkedAt, {
        installed: found !== null,
        version: null,
        status: "warning",
        auth: { status: "unknown" },
        message: "Command Code is disabled in T3 Code settings.",
      });
    }
    const versionResult = yield* runCommandCode(
      settings,
      ["--version", NO_AUTO_UPDATE],
      probeEnvironment,
    ).pipe(Effect.timeoutOption(timeout(VERSION_PROBE_TIMEOUT_MS)), Effect.result);
    const missing = Result.isFailure(versionResult) && isCommandMissingCause(versionResult.failure);
    if (Result.isFailure(versionResult) || Option.isNone(versionResult.success)) {
      return snapshot(settings, checkedAt, {
        installed: !missing,
        version: null,
        status: "error",
        auth: { status: "unknown" },
        message: missing
          ? "Command Code (`cmdc`) is not installed or not on PATH. Install it with `npm i -g command-code`."
          : "Failed to run `cmdc --version`.",
      });
    }
    const versionOutput = versionResult.success.value;
    const version = parseCliVersionResult(versionOutput);
    if (versionOutput.code !== 0) {
      return snapshot(settings, checkedAt, {
        installed: true,
        version,
        status: "error",
        auth: { status: "unknown" },
        message: "Command Code is installed but failed to run.",
      });
    }

    const statusResult = yield* runCommandCode(
      settings,
      ["status", "--json", NO_AUTO_UPDATE],
      probeEnvironment,
    ).pipe(Effect.timeoutOption(timeout(AUTH_PROBE_TIMEOUT_MS)), Effect.result);
    const auth = commandCodeAuthFromStatus(
      Result.isSuccess(statusResult) ? Option.getOrUndefined(statusResult.success) : undefined,
      environment,
    );
    if (auth.status === "unauthenticated") {
      return snapshot(settings, checkedAt, {
        installed: true,
        version,
        status: "error",
        auth,
        message: "Command Code is installed but not signed in. Run `cmdc login`.",
      });
    }
    if (auth.status !== "authenticated") {
      return snapshot(settings, checkedAt, {
        installed: true,
        version,
        status: "warning",
        auth,
        message: "Could not confirm the Command Code sign-in. Run `cmdc status` to check.",
      });
    }
    const { probed, usage, modelAccess } = yield* Effect.all(
      {
        probed: probeCommandCodeModels(settings, probeEnvironment).pipe(
          Effect.timeoutOption(timeout(MODEL_PROBE_TIMEOUT_MS)),
          Effect.map(Option.getOrUndefined),
          Effect.orElseSucceed(() => undefined),
        ),
        usage: readCommandCodeUsage(environment, usageAccess),
        modelAccess: readCommandCodeModelAccess(environment),
      },
      { concurrency: "unbounded" },
    );
    const account = usage.account;
    // Command Code lists every model over ACP; keep only those the account's plan runs.
    const catalog =
      probed === undefined || account === undefined || modelAccess === undefined
        ? probed
        : {
            ...probed,
            models: probed.models.filter((model) =>
              commandCodeModelAllowed(account, modelAccess.get(model.id)),
            ),
          };
    const listed = catalog !== undefined && catalog.models.length > 0;
    const planAuth =
      account?.planId == null
        ? auth
        : { ...auth, label: `Command Code ${commandCodePlanName(account.planId)} plan` };
    return snapshot(
      settings,
      checkedAt,
      {
        installed: true,
        version,
        status: listed ? "ready" : "warning",
        auth: planAuth,
        usageLimits: usage.usageLimits,
        ...(listed ? {} : { message: "Command Code is signed in but did not list its models." }),
      },
      catalog,
    );
  },
);
