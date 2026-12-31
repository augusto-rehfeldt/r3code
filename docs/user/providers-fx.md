# fx

Run [fx](https://fx.sh) in T3 Code using the fx login and backends configured on your server machine. Requires **fx 0.0.13+** (macOS 15+ for releases after 0.0.13).

## Set up and update

1. Install fx on the server machine:
   ```bash
   curl -fsSL https://fx.sh/setup.sh | bash
   ```
2. Run `fx login` on that machine.
3. Enable **fx** in **Settings → Providers** and refresh (set **Command** if `fx` isn't on `PATH`).

All fx instances on a machine share that machine's fx login.

- **Updates**: Click **Update** in **Settings → Providers** for standalone (`fx upgrade`) or Homebrew (`fx-agent`) installs. Update mise, MacPorts, Nix, or dev-channel installs manually.

## Vercel Token Pass on Windows (R3)

For a local Windows server, use a trusted x86-64 WSL distribution with the standard `/mnt` drive mounts and a `nobody` user. The launcher runs fx as that user. It reads the `vercel-ai-gateway` API key from Pi's `~/.pi/agent/auth.json` and passes it into WSL for Gateway status and chat. It does not copy the key into settings.

1. Download [fx-linux-x86_64.tar.gz from fx 0.0.21](https://github.com/vercel-labs/fx/releases/download/v0.0.21/fx-linux-x86_64.tar.gz).
2. From the checkout, using Python 3.12+ and Node 24, run `python -I scripts/r3-fx.py --install Ubuntu fx-linux-x86_64.tar.gz` with your distribution name and archive path. The installer checks the archive hash and refuses to overwrite an existing installation.
3. Choose **Settings → Providers → Add provider → fx**. Name it **Vercel fx**, expand **Advanced**, and set **Command** to the printed `fx.cmd` path.

This launcher requests strict `token-pass` routing, defaults to GLM 5.4, and limits the Gateway list in R3 to Token Pass models. It does not support native Windows tools or `fx upgrade`. Remove the provider in Settings before deleting `~/.local/bin/fx.cmd` and `~/.local/lib/r3-fx`. Session data stays in `~/.local/share/r3-fx`.

## Backends, models, skills, and MCP

- **Backends**: fx supports Vercel AI Gateway, Google, Codex, Grok, and custom OpenAI-compatible endpoints. Each backend appears under its own heading in the model picker; switching backends applies per thread without changing your terminal's `fx provider` default. Signed-out backends show their login command (e.g. `fx login grok`).
- **Default model & effort**: **Default** uses fx's configured default for that project folder. **Effort** defaults to Medium.
- **Skills & MCP**: Type `$` to invoke skills discovered by fx (case-insensitive deduplication; type exact case if two skills differ only in casing). MCP servers load from `~/.fx/mcp.json`.

## Permission modes and steering

| Mode            | Behavior                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------- |
| **Supervised**  | Asks before edits and commands; reads proceed without asking.                                |
| **Auto**        | Handles routine actions automatically; forwards remaining prompts to you.                    |
| **Full access** | Runs all actions without asking (requires **fx 0.0.14+**; refresh provider after upgrading). |

- **Auto-accept edits** is not supported (falls back to Supervised). Changing modes reloads the fx session.
- On fx 0.0.14+, setting a mode in T3 Code also updates fx's saved default permission mode.
- Steering into a running turn stops that turn and answers the new message in the same session.

## Sub-agents and limitations

- **Sub-agents**: Shown as child threads with their task and summarized reply (individual steps are hidden). fx does not forward sub-agent permission prompts—use **Auto** or **Full access** so sub-agents don't stall waiting for approval.
- **Not supported**: **Auto-accept edits**, and T3 Code text generation (titles, commit messages, PR descriptions, branch names)—pick another provider for those.
