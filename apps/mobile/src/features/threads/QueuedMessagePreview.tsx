import { useGT } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";

import {
  measureQueuePreview,
  QUEUE_PREVIEW_LINES,
  type QueuePreviewState,
} from "./threadQueueControlPresentation";

export function QueuedMessagePreview(props: {
  readonly title: string;
  readonly guestName: string | undefined;
  readonly editing: boolean;
  readonly children: (preview: ReactNode) => ReactNode;
}) {
  const gt = useGT();
  const [state, setState] = useState<QueuePreviewState>("fits");
  const expanded = state === "expanded";
  const content = (
    <>
      {props.guestName === undefined ? null : (
        <Text className="font-t3-medium text-adaptive-fuchsia-600-300">{`${props.guestName}  `}</Text>
      )}
      {props.title}
    </>
  );
  return (
    <View className="min-w-0 flex-1">
      {props.children(
        <View>
          {/* Android reports only visible lines. Measure one extra at the edit row's actual width. */}
          <Text
            aria-hidden
            pointerEvents="none"
            className="absolute inset-x-0 text-sm opacity-0"
            numberOfLines={QUEUE_PREVIEW_LINES + 1}
            onTextLayout={({ nativeEvent }) => {
              const lines = nativeEvent.lines.length;
              setState((current) => measureQueuePreview(current, lines));
            }}
          >
            {content}
          </Text>
          <Text
            className={props.editing ? "text-sm text-foreground-muted" : "text-sm text-foreground"}
            numberOfLines={expanded ? undefined : QUEUE_PREVIEW_LINES}
          >
            {content}
          </Text>
        </View>,
      )}
      {state !== "fits" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          className="min-h-[48px] justify-center self-start pr-3 active:opacity-70"
          onPress={() => setState(expanded ? "collapsed" : "expanded")}
        >
          <Text className="font-t3-medium text-sm text-primary-text">
            {expanded ? gt`Show less` : gt`Show more`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
