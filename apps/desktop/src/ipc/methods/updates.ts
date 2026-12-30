import {
  DesktopUpdateActionResultSchema,
  DesktopUpdateChannelSchema,
  DesktopUpdateCheckResultSchema,
  DesktopUpdateStateSchema,
} from "@t3tools/contracts/ipc";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as SubscriptionRef from "effect/SubscriptionRef";
import * as Stream from "effect/Stream";
import * as Ref from "effect/Ref";
import * as DesktopState from "../../app/DesktopState.ts";
import * as ElectronApp from "../../electron/ElectronApp.ts";
import * as DesktopUpdates from "../../updates/DesktopUpdates.ts";
import { requestLaunchRestart } from "../../updates/launchRestart.ts";
import * as IpcChannels from "../channels.ts";
import * as DesktopIpc from "../DesktopIpc.ts";

export const getUpdateState = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.UPDATE_GET_STATE_CHANNEL,
  payload: Schema.Void,
  result: DesktopUpdateStateSchema,
  handler: Effect.fn("desktop.ipc.updates.getState")(function* () {
    const updates = yield* DesktopUpdates.DesktopUpdates;
    return yield* updates.getState;
  }),
});

export const setUpdateChannel = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.UPDATE_SET_CHANNEL_CHANNEL,
  payload: Schema.Struct({
    channel: DesktopUpdateChannelSchema,
    minimumVersion: Schema.optional(Schema.String),
  }),
  result: DesktopUpdateStateSchema,
  handler: Effect.fn("desktop.ipc.updates.setChannel")(function* ({ channel, minimumVersion }) {
    const updates = yield* DesktopUpdates.DesktopUpdates;
    return yield* updates.setChannel(channel, { minimumVersion });
  }),
});

export const downloadUpdate = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.UPDATE_DOWNLOAD_CHANNEL,
  payload: Schema.Void,
  result: DesktopUpdateActionResultSchema,
  handler: Effect.fn("desktop.ipc.updates.download")(function* () {
    const updates = yield* DesktopUpdates.DesktopUpdates;
    return yield* updates.download;
  }),
});

export const installUpdate = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.UPDATE_INSTALL_CHANNEL,
  /**
   * A version installs only that downloaded build, never one that replaced it. A forced install
   * does not wait for running tasks.
   */
  payload: Schema.Union([
    Schema.UndefinedOr(Schema.String),
    Schema.Struct({ expectedVersion: Schema.String, force: Schema.Literal(true) }),
    Schema.Struct({
      expectedVersion: Schema.String,
      confirmedLaunch: Schema.Literal(true),
      immediate: Schema.optional(Schema.Literal(true)),
    }),
  ]),
  result: DesktopUpdateActionResultSchema,
  handler: Effect.fn("desktop.ipc.updates.install")(function* (payload) {
    const updates = yield* DesktopUpdates.DesktopUpdates;
    if (payload === undefined) return yield* updates.install;
    const current = yield* updates.getState;
    const confirmed = typeof payload === "object" && "confirmedLaunch" in payload;
    if (confirmed || (typeof payload === "string" && payload === current.launchUpdateVersion)) {
      const version = typeof payload === "string" ? payload : payload.expectedVersion;
      if (version !== current.launchUpdateVersion) {
        return { accepted: false, completed: false, state: current };
      }
      const desktop = yield* DesktopState.DesktopState;
      const refused = { accepted: false, completed: false, state: current };
      const immediate = confirmed && payload.immediate === true;
      if (yield* Ref.get(desktop.quitting)) return refused;
      if (confirmed && !immediate) {
        const idle = yield* SubscriptionRef.changes(desktop.activeWorkSources).pipe(
          Stream.filter((sources) => sources.size === 0),
          Stream.runHead,
          Effect.as(true),
          Effect.timeoutOrElse({ duration: "24 hours", orElse: () => Effect.succeed(false) }),
        );
        if (!idle || (yield* Ref.get(desktop.quitting))) return refused;
      }
      if (
        (yield* updates.isInstallActive) ||
        (yield* updates.getState).launchUpdateVersion !== version
      )
        return refused;
      const ready = yield* Effect.promise(() =>
        requestLaunchRestart(current.currentVersion, version, confirmed, immediate).catch(
          () => undefined,
        ),
      );
      if (typeof ready !== "function") return { ...refused, accepted: ready === true };
      const app = yield* ElectronApp.ElectronApp;
      const quit =
        !(yield* updates.isInstallActive) &&
        !(yield* Ref.get(desktop.quitting)) &&
        (yield* updates.getState).launchUpdateVersion === version &&
        (immediate || (yield* SubscriptionRef.get(desktop.activeWorkSources)).size === 0);
      ready(quit);
      if (quit) yield* app.quit;
      return { accepted: quit, completed: false, state: current };
    }
    const { accepted, completed, state } =
      typeof payload === "string"
        ? yield* updates.installPrepared(payload)
        : yield* updates.installPrepared(payload.expectedVersion, { whenBusy: "install" });
    return { accepted, completed, state };
  }),
});

export const checkForUpdate = DesktopIpc.makeIpcMethod({
  channel: IpcChannels.UPDATE_CHECK_CHANNEL,
  payload: Schema.Void,
  result: DesktopUpdateCheckResultSchema,
  handler: Effect.fn("desktop.ipc.updates.check")(function* () {
    const updates = yield* DesktopUpdates.DesktopUpdates;
    return yield* updates.check("web-ui");
  }),
});
