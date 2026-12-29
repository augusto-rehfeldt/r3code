# Subagents and delegation

T3 Code supports running parallel agents—either spawned natively by a provider or delegated through T3 Code's orchestration tools—so a parent thread can split up research, implementation, or reviews across models, worktrees, or machines.

## Two kinds of subagents

| Type                         | How it starts                                                                                                                                                        | Interactive?                                | Where approvals go                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------- |
| **T3-delegated subagent**    | Agent calls `delegate_task` (supports choosing another provider/model, an isolated git worktree, or a [linked machine](./remote-access.md#link-another-environment)) | Yes—has its own composer                    | In the child thread (and surfaced via parent)            |
| **Provider-native subagent** | Spawned internally by Claude, Codex, Grok Build, GitHub Copilot, Antigravity, fx, or Pi                                                                              | Read-only—message the parent thread instead | Bubbles up to the parent thread with the subagent's name |

> Tip: Type `@` and part of a model name (such as `@opus` or `@opus:opencode`) in your prompt to tell the agent which model to delegate to without changing the current thread's model.

## Route workers by difficulty

On web and desktop, open **Settings → Providers → Worker routing**. Choose a default for the selected environment. Routing starts off. Enabling it lets the lead model send delegated tasks and workspace context to other enabled providers.

- **Fast** favors short completion times: Helium for trivial tasks, Astra for easy and medium tasks, and Opus for hard and expert tasks.
- **Economy** tries Helium first for routine tasks, with lower-cost alternatives such as Luna.
- **Quality** favors Neon and Fable for difficult work.

Leave a difficulty on **Automatic** to use the preset, or pin a model for that difficulty in the selected preset. Reviews follow the task difficulty unless you pin **Review**. If a pin is unavailable, R3 tries its configured backup before automatic selection. Reset a pin to restore automatic selection.

The lead grades each assignment on its own. A lookup is trivial, a bounded edit or routine review is easy, and ordinary implementation is medium. Hard and expert require a reason. Open the child thread to see the preset, difficulty, selection method and any reason in its first message.

If verification reveals incomplete work, the lead can send the remaining safe work to the next tier once, within the two-worker budget. The new worker receives the previous report and failed check. This applies to completed local workers in the shared checkout, not isolated worktrees, explicitly targeted models or pinned reviews. A cancellation, provider error or timeout does not trigger a retry.

In chat, open the model picker to choose the lead. Use **Workers** in its footer to override the mode for this thread on this device. Choose **Default** to follow the environment again. The slash menu shortcuts `/router-fast`, `/router-economy`, `/router-quality` and `/router-off` set the same override.

For example, select Antigravity’s **Orchestrator (Neon)** as lead, choose **Fast**, and pin Helium for easy and medium work. Ask the lead to split two routine fixes between workers. Name a model with `@` to override a pin for a task.

The mode applies to new chat turns. Existing workers keep their assignments. The lead decides when to delegate, estimates difficulty and requests a route. R3 selects an eligible model for each routed local delegation. Native swarms and linked-machine tasks use their own model selection. Presets use fixed preferences and do not track live prices or remaining quotas.

## Follow and manage subagents

- Expand the work duration and select a subagent to see its timeline. Use **Show more** to reveal the remaining agents in place and **Show less** to shorten the list. On mobile, tap the agent count beside the collapsed duration to open **Agents**.
- **Subagent list and tabs**: On web and desktop, a thread's subagents are listed above the composer; click the summary to expand the list. Clicking a subagent opens it in a tab to the right of its parent, above the chat, like a browser tab. Close a tab with its **×** or a middle-click. A dot on a tab's icon shows the subagent is working, waiting, or needs you. Subagents never open in the side panel; side chats follow **Settings → Chat → Open side chats in**.
- **Fewer status updates**: Turn on **Settings → Labs → Fold background updates** on each device to fold short subagent and pull request updates once a newer reply replaces them. Answers to your messages and longer updates stay in view.
- **Stopping & archiving**: Pressing **Stop** on a parent thread also stops its delegated subagents. Wait for or cancel active delegated tasks before archiving the parent thread.
- **Deleting**: On web and desktop, open the subagent in the main view and choose **Delete** from its title menu. On mobile, touch and hold a finished subagent in **Agents** and choose **Delete**.
- **Permissions**: A delegated subagent can never exceed its parent thread's [permission mode](./permission-modes.md).
- **Speed**: `service_tier` in Codex's `config.toml` does not turn on Fast or Ultrafast for a task on a different model than its parent. Those speeds need the agent to pick them, or you to save them with your default or fallback model.
- **PR watching**: Subagents cannot watch pull requests—the parent thread watches PRs instead.
- **Linked machines**: Delegating to a linked machine runs a regular thread on that host and wakes the parent when done; you can watch it live (read-only) without pairing directly ([Read a linked machine's threads](./remote-access.md#read-a-linked-machines-threads)).
