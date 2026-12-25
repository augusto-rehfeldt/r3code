import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { type OrchestrationV2ProviderCapabilities } from "@t3tools/contracts/orchestrationV2";
import { type RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { AcpProviderCapabilities } from "@t3tools/provider-acp/server/capabilities";

export const COMMAND_CODE_DRIVER_KIND = ProviderDriverKind.make("commandCode");
export const COMMAND_CODE_DISPLAY_NAME = "Command Code";
/** The binary `npm i -g command-code` puts on PATH (`cmd` clashes with Windows' shell). */
export const COMMAND_CODE_DEFAULT_BINARY = "cmdc";
/** Command Code's API key variable, read instead of `cmdc login`'s stored key. */
export const COMMAND_CODE_API_KEY_ENV = "COMMAND_CODE_API_KEY";
/** T3's slug for "the session's model", which is the user's Command Code default. */
export const COMMAND_CODE_DEFAULT_MODEL_SLUG = "default";

/**
 * Command Code's permission modes that T3's runtime modes select. Command Code
 * also offers `plan`, which plan interaction mode selects, and `dont-ask`.
 */
export const COMMAND_CODE_SUPPORTED_RUNTIME_MODES = [
  "approval-required",
  "auto-accept-edits",
  "full-access",
] as const satisfies ReadonlyArray<RuntimeMode>;

export const CommandCodeProviderCapabilities = {
  ...AcpProviderCapabilities,
  sessions: {
    ...AcpProviderCapabilities.sessions,
    supportsModelSwitchInSession: true,
  },
  tools: {
    ...AcpProviderCapabilities.tools,
    supportsMcpTools: true,
  },
} satisfies OrchestrationV2ProviderCapabilities;
