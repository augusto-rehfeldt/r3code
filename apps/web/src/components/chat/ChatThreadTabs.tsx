import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { BotIcon, MessageSquareIcon, XIcon } from "lucide-react";

import { resolveChatTabHost, useChatTabsStore } from "~/chatTabsStore";
import { cn } from "~/lib/utils";
import { useQuietThreadShell } from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";

/**
 * Browser-style tabs over the chat: the thread that started its subagents first, then each
 * subagent opened from it, to its right. Hidden until a subagent has been opened as a tab.
 */
export function ChatThreadTabs({ activeRef }: { readonly activeRef: ScopedThreadRef | null }) {
  const gt = useGT();
  const navigate = useNavigate();
  const tabsByHostKey = useChatTabsStore((state) => state.tabsByHostKey);
  if (activeRef === null) return null;
  const host = resolveChatTabHost(tabsByHostKey, activeRef);
  const tabIds = tabsByHostKey[scopedThreadKey(host)];
  if (tabIds === undefined || tabIds.length === 0) return null;

  const show = (ref: ScopedThreadRef) =>
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  const close = (threadId: ThreadId) => {
    const index = tabIds.indexOf(threadId);
    useChatTabsStore.getState().closeTab(host, threadId);
    if (threadId !== activeRef.threadId) return;
    // Like a browser: the tab to the left takes over, which is the parent for the first one.
    const next = index > 0 ? tabIds[index - 1]! : host.threadId;
    show(scopeThreadRef(host.environmentId, next));
  };

  return (
    <div
      role="tablist"
      aria-label={gt`Thread tabs`}
      data-testid="chat-thread-tabs"
      className="flex min-w-0 shrink-0 items-end gap-0.5 overflow-x-auto border-b border-border/70 px-(--workspace-gutter-start) pt-1 [scrollbar-width:none]"
    >
      <ChatThreadTab
        threadRef={host}
        active={host.threadId === activeRef.threadId}
        onSelect={() => show(host)}
        onClose={null}
      />
      {tabIds.map((threadId) => {
        const ref = scopeThreadRef(host.environmentId, threadId);
        return (
          <ChatThreadTab
            key={threadId}
            threadRef={ref}
            active={threadId === activeRef.threadId}
            onSelect={() => show(ref)}
            onClose={() => close(threadId)}
          />
        );
      })}
    </div>
  );
}

function ChatThreadTab(props: {
  readonly threadRef: ScopedThreadRef;
  readonly active: boolean;
  readonly onSelect: () => void;
  /** Null for the parent's tab, which stays while its subagents are open. */
  readonly onClose: (() => void) | null;
}) {
  const gt = useGT();
  const shell = useQuietThreadShell(props.threadRef);
  // An archived or deleted subagent leaves the row; its stored tab stays harmless.
  if (props.onClose !== null && (shell?.archivedAt != null || shell?.deletedAt != null)) {
    return null;
  }
  const title = shell?.title.trim() || gt`Subagent`;
  const Icon = props.onClose === null ? MessageSquareIcon : BotIcon;
  const dot = shell === null ? null : tabStatusDot(resolveThreadListStatus(shell));
  return (
    <div
      className={cn(
        "group/tab relative -mb-px flex h-8 max-w-56 min-w-28 shrink-0 items-center rounded-t-lg border border-transparent text-xs",
        props.active
          ? "border-border/70 border-b-background bg-background text-foreground"
          : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={props.active}
        onClick={props.onSelect}
        onAuxClick={(event) => {
          if (event.button === 1 && props.onClose) props.onClose();
        }}
        className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 pl-2.5 pr-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
      >
        <span className="relative shrink-0">
          <Icon aria-hidden className="size-3.5" />
          {dot === null ? null : (
            <span
              aria-hidden
              className={cn(
                "absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full ring-1 ring-background",
                dot,
              )}
            />
          )}
        </span>
        <span className="min-w-0 truncate">{title}</span>
      </button>
      {props.onClose === null ? (
        <span className="w-2 shrink-0" />
      ) : (
        <button
          type="button"
          aria-label={gt`Close ${title}`}
          onClick={props.onClose}
          className="mr-1 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-60 outline-none hover:bg-accent hover:opacity-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
        >
          <XIcon aria-hidden className="size-3" />
        </button>
      )}
    </div>
  );
}

/** A static dot on the tab's icon for a thread that is busy, waiting, or needs the user. */
function tabStatusDot(status: ReturnType<typeof resolveThreadListStatus>): string | null {
  switch (status) {
    case "approval":
    case "input":
    case "action":
    case "request":
      return "bg-amber-500";
    case "preparing":
    case "working":
      return "bg-sky-500";
    case "waiting":
    case "limited":
      return "bg-violet-500";
    case "failed":
      return "bg-destructive";
    default:
      return null;
  }
}
