import * as HostProcess from "@t3tools/shared/HostProcess";
import { resolveCommandPath } from "@t3tools/shared/shell";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { COMMAND_CODE_DEFAULT_BINARY } from "./constants.ts";

/** How to start Command Code: a program and the arguments before Command Code's own. */
export interface CommandCodeLaunch {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  /** `false` when `command` is a resolved executable that needs no shell. */
  readonly shell?: false;
}

// The script an npm (`"%dp0%\…"`) or pnpm (`"%~dp0\…"`) Windows shim hands to node.
const SHIM_SCRIPT = /"%(?:~dp0|dp0%)\\([^"%]+\.(?:mjs|cjs|js))"/iu;
const SCRIPT_EXTENSION = /\.(?:mjs|cjs|js)$/iu;
const SHIM_EXTENSION = /\.(?:cmd|bat)$/iu;

/** The JavaScript entry an npm or pnpm `.cmd` shim runs, relative to the shim's folder. */
export function commandCodeShimScript(contents: string): string | undefined {
  return SHIM_SCRIPT.exec(contents)?.[1];
}

/**
 * Windows npm installs `cmdc` as a `.cmd` shim, which needs cmd.exe (refused for ACP agents,
 * and killing it can leave node running), so its script runs under the node.exe beside it or
 * on PATH. Other platforms, and shims that name no script, launch as given.
 */
export const resolveCommandCodeLaunch = Effect.fn("CommandCode.resolveLaunch")(function* (
  binaryPath: string | undefined,
  environment: NodeJS.ProcessEnv,
) {
  const command = binaryPath?.trim() || COMMAND_CODE_DEFAULT_BINARY;
  if ((yield* HostProcess.Platform) !== "win32") {
    return { command, args: [] } satisfies CommandCodeLaunch;
  }
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const isFile = (filePath: string) =>
    fs.stat(filePath).pipe(
      Effect.map((info) => info.type === "File"),
      Effect.orElseSucceed(() => false),
    );
  const resolved = yield* resolveCommandPath(command, { env: environment });
  if (resolved === null) return { command, args: [] } satisfies CommandCodeLaunch;
  const folder = path.dirname(resolved);
  const isShim = SHIM_EXTENSION.test(resolved);
  const shimScript = isShim
    ? commandCodeShimScript(yield* fs.readFileString(resolved).pipe(Effect.orElseSucceed(() => "")))
    : undefined;
  const script = SCRIPT_EXTENSION.test(resolved)
    ? resolved
    : shimScript === undefined
      ? undefined
      : path.resolve(folder, shimScript);
  if (script === undefined || !(yield* isFile(script))) {
    return isShim
      ? ({ command: resolved, args: [] } satisfies CommandCodeLaunch)
      : ({ command: resolved, args: [], shell: false } satisfies CommandCodeLaunch);
  }
  const bundledNode = path.join(folder, "node.exe");
  const node = (yield* isFile(bundledNode))
    ? bundledNode
    : ((yield* resolveCommandPath("node", { env: environment })) ?? "node");
  return { command: node, args: [script], shell: false } satisfies CommandCodeLaunch;
});
