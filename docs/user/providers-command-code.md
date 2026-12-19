# Command Code

Run [Command Code](https://commandcode.ai/) in T3 Code over its ACP mode (`cmdc acp`) with your Command Code account, plan and MCP servers.

## Set up Command Code

1. Install the CLI on the server machine: `npm i -g command-code` (Node.js 22 or newer).
2. Run `cmdc login`, or set `COMMAND_CODE_API_KEY` in the instance's environment variables.
3. Open **Settings → Providers**, enable **Command Code**, and refresh. Set **Binary path** if `cmdc` isn't on `PATH`.

On Windows, T3 Code runs the script behind npm's `cmdc.cmd` shim with Node directly, so no console window opens and stopping a thread stops Command Code.

## Models and plans

- **Models**: Listed from Command Code itself. **Default** keeps the model Command Code starts with (set with `/model` in the CLI); models with reasoning levels show an **Effort** selector.
- **Plans**: Command Code lists every model, including models your plan cannot run. When T3 Code can read your account (an API key in the instance environment, or usage access for your `cmdc login`), it hides models your plan does not include, using Command Code's live model catalog. Extra credits, or no subscription at all, leave every model listed, as in Command Code's own picker. Offline, the full list is shown.
- The settings card shows your plan, for example **Command Code Pro plan**.

## Usage limits

With usage access allowed, the usage bar shows your plan's **Session** (5-hour) and **Weekly** limits when Command Code applies them, and **Monthly** plan credits used in the current billing period, with their reset times. T3 Code reads your stored sign-in (`~/.commandcode/auth.json`) only to call Command Code's own API, and never stores the key.

## Permission modes

- **Supervised**: Command Code's `default` mode; it asks before edits and commands.
- **Auto-accept edits**: Command Code's `auto-accept` mode.
- **Full access**: Command Code's `bypass` mode.

**Auto** falls back to Supervised. **Plan** mode uses Command Code's `plan` mode.

## MCP servers and compaction

- **MCP**: T3 Code's tools reach Command Code over HTTP MCP. Command Code's own servers come from `~/.commandcode/mcp.json`.
- **Compaction**: Supports `/compact`.
