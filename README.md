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

<p align="center">
  <img src="./.github/readme/r3/subagents.webp" width="100%" alt="R3 Code with a thread whose three subagents are running, listed above the composer, the Waiting shelf in the sidebar and the usage bar at the bottom" />
</p>

> [!IMPORTANT]
> R3 Code is **not** affiliated with, endorsed by, or maintained by T3 Tools, Inc. It is built
> from the MIT-licensed [T3 Code](https://github.com/pingdotgg/t3code) source code with a few
> extra features and its own name and icons. Report R3 Code problems
> [here](https://github.com/augusto-rehfeldt/r3code/issues), not upstream.

R3 Code runs the coding agents on your machine and gives them one interface: Claude Code, Codex,
OpenCode, and any [ACP](./docs/user/providers-acp.md) agent. The composer keeps the model name on the first line
and puts the provider and plan underneath when Pi supplies them, for example **GPT-6.3 Astra**
with **Codex [Pro Lite]** below it.

## Reading the reasoning dots

The composer lights up to five dots. The scale stays the same even when a provider skips a level.
Hover over the dots for the exact level, or choose **Settings → Appearance → Effort display**
to switch between dots, a word, and bars. This changes the display, not how much the model reasons.

| Minimal | Low | Medium | High | Extra High (XHigh) | Max |
| --- | --- | --- | --- | --- | --- |
| ○○○○○ | ●○○○○ | ●●○○○ | ●●●○○ | ●●●●○ | ●●●●● |

**Off** and **Auto** keep their names. Minimal means zero lit dots, not reasoning turned off.

## Updating the interface while agents work

From a checkout, run `node scripts/r3-live.mjs status` to see the saved frontend and pending
local update. [Live UI updates](./docs/user/custom-frontends.md#install-local-ui-changes-without-restarting-r3)
can apply a CSS patch to a published theme immediately or reload a trusted frontend build without
restarting the server. Save unsent edits before a window reload. Server and native changes still
need a desktop update.

## What R3 Code adds

| Branch                       | What it does                                                                                                                                                                                                                 |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feat/provider-usage-bar`    | Shows each provider's usage limits (for example Claude's 5-hour window) in a compact bar below the chat, colored green to red, up to four providers. Hovering a logo names the plan; hovering a window shows when it resets. |
| `feat/waiting-shelf`         | A Waiting shelf for stalled threads, and the working subagents listed above the composer, each opening as a chat tab.                                                                                                        |
| `feat/r3-thread-usage`       | A live token count beside each thread's title, and a breakdown in thread details by model, subagents, compaction and workflows, ordered by tokens or estimated API cost.                                                     |
| `feat/r3-settle-guard`       | Asks before settling a thread that is still working or waiting, since its agent keeps running.                                                                                                                               |
| `feat/r3-update-guard`       | Holds a desktop update until running tasks finish, so an install never cuts off an agent mid-task.                                                                                                                           |
| `feat/r3-branding`           | The R3 Code name and icons, as the T3 Code trademark policy asks of published forks.                                                                                                                                         |
| `feat/r3-packaging`          | Its own app id, install folder and installer, so R3 Code never installs over T3 Code.                                                                                                                                        |
| `feat/r3-cli-release`        | The `t3` command line downloads its releases from this repository.                                                                                                                                                           |
| `feat/r3-scheduled-status`   | Labels a thread that waits on a scheduled run as Scheduled and shows when that run is next.                                                                                                                                  |
| `feat/r3-followup-rule`      | Tells agents to schedule a follow-up before ending a turn on later work, so the check actually runs.                                                                                                                         |
| `feat/r3-preview-sleep`      | Hidden, idle preview tabs sleep to save memory and wake, with their history, when opened.                                                                                                                                    |
| `feat/r3-heap-snapshot`      | Saves a memory snapshot from Diagnostics on any OS.                                                                                                                                                                          |
| `feat/r3-lazy-main`          | Loads rarely used desktop libraries on first use, so the app starts faster.                                                                                                                                                  |
| `feat/command-code-provider` | Adds Command Code as a built-in provider, with its usage limits and token prices.                                                                                                                                            |
| `feat/r3-resource-wait`      | Shows a thread whose job waits for memory or a lock as Waiting, with the resource and elapsed time, or as Blocked once the job is stopped, even after the agent replies. Jobs opt in by reporting their waits.               |
| `feat/r3-routing`            | Sets worker models by task difficulty in Providers, with a routing override in the chat model picker. |

[`.github/r3-branches.txt`](./.github/r3-branches.txt) lists the feature branches used for upstream builds.

## What it looks like

All screenshots use invented projects and threads.

**Usage bar.** Each provider's remaining session and weekly limits, below the chat. Hovering a logo
names the plan. Command Code is one of the built-in providers.

<img src="./.github/readme/r3/usage-bar.webp" width="100%" alt="The usage bar below the composer with limits for Claude, Codex and Command Code, and a tooltip reading Command Code, Pro" />

**Working and Waiting shelves.** Threads that are running sit under Working. Threads that need
something sit under Waiting: out of usage (Limited), a background command, or another thread.

<img src="./.github/readme/r3/waiting-shelf.webp" width="300" alt="The sidebar with a Working shelf holding one thread with three subagents and a Waiting shelf holding three threads" />

**Scheduled threads.** A thread that waits on a scheduled run says so and shows when it runs next.

<img src="./.github/readme/r3/scheduled.webp" width="300" alt="Two sidebar threads labeled Scheduled in 46m and Scheduled in 18h" />

**Subagents above the composer.** The subagents a thread started, with their status and run
time. Clicking one opens it as a chat tab next to its parent.

<img src="./.github/readme/r3/subagents.webp" width="100%" alt="Three running subagents listed above the composer, each with its status and run time" />

**Thread tokens.** The thread's total beside its title, and where the tokens went: the main model,
subagents, workflows and compaction, with the uncached input, cached input and output below.

<img src="./.github/readme/r3/thread-tokens.webp" width="100%" alt="A 211K of 467K token chip with its $1.23 cost beside the thread title, and thread details listing tokens and cost for Opus, Sonnet subagents, a workflow and compaction" />

Counts move while the agent thinks and writes. Text still streaming is estimated until the provider
reports its own count.

<img src="./.github/readme/r3/tokens-live.webp" width="100%" alt="Animation: the token count and cost rise from 1.5K to 3.1K while the agent thinks and then writes its answer" />

The **⋯** menu orders the bar and list by tokens or estimated API cost and picks which figures show.
The other thread details stay folded until you open **More thread details**.

<p>
  <img src="./.github/readme/r3/tokens-menu.webp" width="49%" alt="The token options menu: order by all tokens, non-cached tokens or estimated API cost, and choose what to show" />
  <img src="./.github/readme/r3/tokens-more-details.webp" width="49%" alt="The thread details card ordered by cost and unfolded to show the checkout, branch and changes" />
</p>

**Settle guard.** Settling a thread that is still working or waiting asks first.

<img src="./.github/readme/r3/settle-confirm.webp" width="70%" alt="A dialog asking whether to settle a thread that is still working or waiting" />

**Update guard.** A downloaded update waits until running tasks finish. You can still install it
right away.

<img src="./.github/readme/r3/update-guard.webp" width="80%" alt="Settings, About: Update will install when tasks finish, with an Install now anyway button" />

**Sleeping preview tabs.** Hidden browser tabs unload after a while to free memory, and wake when
opened. Set the delay under Settings, Browser.

<img src="./.github/readme/r3/preview-sleep.webp" width="100%" alt="The Sleep hidden tabs setting, set to 10 minutes" />

**Memory snapshots.** Settings, Diagnostics saves a snapshot of what the app holds in memory.

<img src="./.github/readme/r3/memory-snapshot.webp" width="100%" alt="The Memory Snapshots section with its Save memory snapshot button" />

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

The `nightly:` and `stable:` entries carry the channel’s merged R3 baseline, including the
activity strip. Advance those branches when resolving upstream conflicts. Unprefixed branches
apply to both channels. To add a feature to every build, keep its branch rebased on upstream `main` and add it to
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
