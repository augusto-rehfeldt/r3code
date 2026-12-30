# Pi

Run your existing [Pi](https://pi.dev) (**0.84.3+**, Node.js **22.19+**) installation in T3 Code while keeping Pi's models, auth, extensions, skills, and native session history.

## Set up Pi

1. Install Pi on the server machine (via Pi's installer or `npm install -g --ignore-scripts @earendil-works/pi-coding-agent`).
2. Run `pi` and `/login` in a terminal on the server (over SSH for remote hosts, or set your model provider's API key in the Pi instance's environment variables).
3. Open **Settings → Providers**, enable **Pi**, and refresh. Set **Command** if `pi` isn't on `PATH`.

- In **Launch arguments**, `--provider` must be paired with `--model`. Flags that alter Pi's execution mode or session selection are rejected because T3 Code manages them.
- Update installer-managed Pi with `pi update`, or via your package manager (e.g. `nix profile upgrade pi`).

## Vercel Token Pass in R3 Code

1. Use an existing **Token Pass-scoped** key or create one in your team's [Vercel AI Gateway](https://vercel.com/docs/ai-gateway/token-pass). A regular Gateway key can spend paid credits after the pass runs out. R3 cannot verify the scope locally.
2. In **Settings → Providers**, open Pi or add a second Pi instance named **Oh My Pi** with the `omp` binary. If Pi already stores the scoped key under `vercel-ai-gateway`, set `R3_TOKEN_PASS_FROM_PI=1` in each intended instance’s environment variables. This reads only that API key from `~/.pi/agent/auth.json` (or an absolute `PI_CODING_AGENT_DIR`) when the agent starts. Otherwise add `VERCEL_TOKEN_PASS_API_KEY` as a sensitive variable. The Pi option takes precedence and never falls back to another key. Don't put the key in launch arguments.
3. Save and refresh. In a new chat choose that instance and search for **Vercel Token Pass**. For workers, pin the instance and model in delegation settings, or target e.g. `vercel-token-pass/zai/glm-5.4` with that instance ID. Economy can use the dedicated catalog as a last resort after configured fallbacks. A worker pin is not a spending cap: other routes can still use other providers.

The integration loads a Pi extension for chat, not unattended extension-free text generation. Removing the selected variable and refreshing disables it for new sessions. On an older R3 server without automatic registration, also add `--extension "<absolute checkout path>/packages/provider-pi/extensions/vercel-token-pass.ts"` to launch arguments. Remove that flag when upgrading.

Other agents can use the same Gateway through their native configuration. For OpenCode, merge this example into `opencode.json` and set the same sensitive variable on the OpenCode instance:

```json
{
  "provider": {
    "vercel-token-pass": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Vercel Token Pass",
      "options": {
        "baseURL": "https://ai-gateway.vercel.sh/v1",
        "apiKey": "{env:VERCEL_TOKEN_PASS_API_KEY}"
      },
      "models": { "zai/glm-5.4": { "name": "GLM 5.4" } }
    }
  }
}
```

For fx, follow [Vercel's agent setup](https://vercel.com/docs/ai-gateway/token-pass/coding-agents) and pin the exact model advertised by fx. Only the dedicated `vercel-token-pass/` namespace participates in the new automatic backup. Check Gateway Observability for `token-pass` to confirm billing.

## Features and extensions

- **Models, thinking & speed**: Discovers Pi models, thinking levels, and `serviceTiers` (exposed as a speed picker).
- Anthropic's Claude Fable 5.2, Claude Mythos 5.2, and Claude Opus 5.5 get a Fast option without a custom Pi model definition. Fast on Anthropic's Messages API sends `speed`; other selected tiers send `service_tier`. Standard leaves the endpoint's default.
- **Native sessions**: Resume, rollback, and same-instance forks use Pi's native session files; switching providers uses a [portable handoff](./composer.md#switch-providers).
- **Skills & extensions**: Pi user and trusted project skills appear in `$`. Extension `select`, `confirm`, `input`, and `editor` dialogs render in the composer, notifications appear in the activity log, and status text appears near the composer.
- **Subagents**: T3 Code's `delegate_task` creates full child threads; Pi's example `subagent` extension also displays task progress/results (read-only).

## Permission modes

- **Supervised**: Asks before commands, file edits, and extension tools (reads proceed).
- **Auto-accept edits**: Allows verified workspace edits by Pi's built-in edit and write tools. Other edits, commands, and extension tools ask for approval.
- **Full access**: Allows all tool calls without prompts.

**Auto** is not supported (behaves as Supervised). Changing modes restarts the Pi session and resumes the same conversation. Note that permissions govern Pi tool calls—not an OS sandbox.

## Troubleshooting

- **Untrusted project folder**: If Pi skips project extensions/skills/MCP, run `pi` in that folder on the server (with the same `PI_CODING_AGENT_DIR` if set), run `/trust`, and start a new thread in that worktree. Add `--no-approve` to launch arguments to keep project files disabled without the notice.
- **Discovery fails**: T3 Code keeps Pi usable with `Pi default` so an interactive session can handle startup prompts.
- **Context window**: Enable **Settings → Appearance → Thread details → Context window** (some model providers report usage only after the first reply completes).
