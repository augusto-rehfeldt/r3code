import { msg } from "gt-i18n";

import type { MessageResolver } from "../../i18n/messages.ts";

interface PairingState {
  readonly connecting: boolean;
  readonly addsRoute: boolean;
}

/** Android's labeled button under the pairing form. */
export function pairingButtonLabel(state: PairingState, resolve: MessageResolver): string {
  if (state.connecting) return resolve(msg({ context: "connection status" })`Connecting`);
  return state.addsRoute ? resolve(msg("Add route")) : resolve(msg("Connect"));
}

/** The pairing screen's header checkmark; Android uses the labeled button instead. */
export function pairingHeaderItem(os: string, state: PairingState, resolve: MessageResolver) {
  if (os === "android") return null;
  return {
    id: "add",
    title: state.connecting
      ? resolve(msg({ context: "connection status" })`Connecting`)
      : state.addsRoute
        ? resolve(msg("Add route"))
        : resolve(msg("Add environment")),
    systemImage: "checkmark",
  };
}
