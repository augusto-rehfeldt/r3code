<p align="center">
  <a href="https://github.com/augusto-rehfeldt/r3code/releases/latest">
    <img src="./.github/readme/r3-logo.png" width="80" height="80" alt="R3 Code logo" />
  </a>
</p>

<h1 align="center">R3 Code</h1>

<p align="center">An unofficial fork based on the T3 Code source code.</p>

<p align="center">
  <a href="https://github.com/augusto-rehfeldt/r3code/releases/latest"><strong>Download</strong></a> ·
  <a href="https://github.com/augusto-rehfeldt/r3code/releases">All releases</a> ·
  <a href="./docs/README.md">Docs</a>
</p>

> [!IMPORTANT]
> R3 Code is **not** affiliated with, endorsed by, or maintained by T3 Tools, Inc. It is built
> from the MIT-licensed [T3 Code](https://github.com/pingdotgg/t3code) source code with a few
> extra features and its own name and icons. Report R3 Code problems
> [here](https://github.com/augusto-rehfeldt/r3code/issues), not upstream.

R3 Code runs the coding agents on your machine and gives them one interface: Claude Code, Codex,
OpenCode, and any [ACP](./docs/user/providers-acp.md) agent. It follows upstream closely. Every
build is current upstream plus the branches below.

## What R3 Code adds

| Branch                    | What it does                                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feat/provider-usage-bar` | Shows each provider's usage limits (for example Claude's 5-hour window) in a compact bar below the chat, colored green to red, up to four providers. |
| `feat/waiting-shelf`      | A Waiting shelf for stalled threads, and the working subagents listed above the composer, each opening as a chat tab.                                |
| `feat/r3-update-guard`    | Holds a desktop update until running tasks finish, so an install never cuts off an agent mid-task.                                                   |
| `feat/r3-branding`        | The R3 Code name and icons, as the T3 Code trademark policy asks of published forks.                                                                 |
| `feat/r3-packaging`       | Its own app id, install folder and installer, so R3 Code never installs over T3 Code.                                                                |
| `feat/r3-cli-release`     | The `t3` command line downloads its releases from this repository.                                                                                  |

[`.github/r3-branches.txt`](./.github/r3-branches.txt) lists the branches every build carries.

## Install

### Desktop app (Windows)

Download `R3-Code-<version>-x64.exe` from the [latest release](https://github.com/augusto-rehfeldt/r3code/releases/latest)
and run it. Nightly builds are marked as pre-releases on the [releases page](https://github.com/augusto-rehfeldt/r3code/releases).
The app updates itself from this repository.

R3 Code installs next to T3 Code without replacing it. Both read the same `~/.t3` data folder,
so threads and settings carry over.

### Command line

Each release also has the `t3` command line for Windows (`t3-<version>-win32-x64.zip`) and Linux
(`t3-<version>-linux-x64.tar.gz`). Unpack it and run `t3` to start the server and open the web app.

### Sign in to an agent

R3 Code needs one agent that is installed and signed in. For example, install
[Claude Code](https://claude.com/product/claude-code) and run `claude auth login`, or install
[Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`.
[Provider setup](./docs/user/install.md#providers) has the steps for each agent.

## How builds are made

[`r3-release.yml`](./.github/workflows/r3-release.yml) runs every four hours. For each channel it
takes the upstream base (nightly: the newest upstream nightly tag; stable: upstream `main`),
merges the branches in `r3-branches.txt` in order, applies the R3 branding, and publishes a
Windows installer and the CLI archives. A channel publishes nothing when upstream has not moved
and no branch changed, or when a branch no longer merges cleanly.

To add a feature to every build, keep its branch rebased on upstream `main` and add it to
`r3-branches.txt`.

## Documentation

[Memory use: Electron, Tauri, and what to optimize](./docs/r3/memory.md) is specific to R3 Code.
The upstream docs apply to R3 Code as well:

- [Install and first run](./docs/user/install.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [Connect outside agents over MCP](./docs/user/outside-agents.md)
- [FAQ](./docs/user/faq.md)

Build from source with the [development runbook](./docs/operations/00_development.md#first-checkout).
The [architecture overview](./docs/internals/01_architecture.md) explains how it works.

## License and trademarks

The source code is licensed under the [MIT License](./LICENSE), as upstream's is.

"T3 Code" and its name, wordmark, logos and icons are trademarks of T3 Tools, Inc., and the MIT
license does not cover them. R3 Code uses its own name and icons and mentions T3 Code only to say
where its source code comes from. See upstream's [TRADEMARK.md](./TRADEMARK.md).
