import { THREAD_WORK_ROW_MIN_HEIGHT } from "../../lib/layout";
import { notificationChildThreadId } from "@t3tools/client-runtime/state/thread-execution";
import type {
  ThreadFeedActivity,
  ThreadFeedEntry,
} from "@t3tools/client-runtime/work-log/thread-feed";

// Linked task notices wrap even when collapsed. Both lists must measure them.
export function workLogChildThreadId(row: ThreadFeedActivity) {
  const { item } = row.projectedItem;
  return item.type === "notification" ? notificationChildThreadId(item.source) : undefined;
}

// Content-driven rows must be measured by LegendList: returning a fixed size
// makes the list skip native measurement entirely.
const TURN_FOLD_HEIGHT = 42;
const WORK_GROUP_TOGGLE_HEIGHT = THREAD_WORK_ROW_MIN_HEIGHT;

export function resolveThreadFeedFixedItemSize(
  entryType: ThreadFeedEntry["type"],
): number | undefined {
  switch (entryType) {
    case "run-fold":
      return TURN_FOLD_HEIGHT;
    case "work-toggle":
      return WORK_GROUP_TOGGLE_HEIGHT;
    case "activity-group":
    case "message":
      return undefined;
  }
}
