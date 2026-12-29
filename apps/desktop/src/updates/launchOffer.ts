import * as Schema from "effect/Schema";
import { compareSemverVersions } from "@t3tools/shared/semver";

const checksum = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/));
const decodeTicket = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Tuple([Schema.String, Schema.String, checksum, checksum, checksum])),
);

// Local Nightly installers are owned by the Windows launcher, not electron-updater.
// Never pass installation paths or commands from the ticket to the renderer.
export function launchOffer(raw: string, current: string) {
  const ticket = decodeTicket(raw);
  if (ticket._tag === "None") return undefined;
  const [from, version] = ticket.value;
  if (from !== current || !/^\d+\.\d+\.\d+-nightly\.\d{8}\.\d+$/.test(version)) return undefined;
  return compareSemverVersions(version, current) > 0 ? version : undefined;
}
