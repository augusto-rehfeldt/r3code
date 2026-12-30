# Subagents and delegation

For parallel edits, ask the agent to delegate each task in a separate Git worktree. **Uncommitted edits stay behind.** Without isolation, agents can edit the same files.

- **Same machine**. The worktree starts at the parent thread's commit. Commit any required edits first.
- **[Linked machine](./remote-access.md#link-another-environment)**. The worktree uses the target project's remote default branch when available. If it needs changes from your feature branch, give the agent a patch or a commit it can fetch.

Use `@` to suggest another model. A delegated agent can't exceed the parent's [permissions](./permission-modes.md).

Expand the work duration or tap the mobile agent count. Open a delegated thread to send instructions or approve work. Provider-native agents are read-only here. Message their parent instead.

Stopping the parent also stops delegated work. Finish or cancel it before archiving. Ask the parent to [watch PRs](./source-control.md#linked-pull-requests-and-watching).

- **Subagent list and tabs**: On web and desktop, a thread's subagents are listed above the composer; click the summary to expand the list. Clicking a subagent opens it in a tab to the right of its parent, above the chat, like a browser tab. Close a tab with its **×** or a middle-click. A dot on a tab's icon shows the subagent is working, waiting, or needs you. Subagents never open in the side panel; side chats follow **Settings → Chat → Open side chats in**.
- **Fewer status updates**: Turn on **Settings → Labs → Fold background updates** on each device to fold short subagent and pull request updates once a newer reply replaces them. Answers to your messages and longer updates stay in view.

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
