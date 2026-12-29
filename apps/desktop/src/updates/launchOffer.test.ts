import { expect, it } from "vite-plus/test";
import { launchOffer } from "./launchOffer.ts";
const current = "0.1.19-nightly.20261229.74";
const next = "0.1.19-nightly.20261229.75";
const ticket = (v: string, digest = "a".repeat(64)) =>
  JSON.stringify([current, v, digest, digest, digest]);
it("offers only a newer build staged for the installed version", () => {
  expect(launchOffer(ticket(next), current)).toBe(next);
  expect(launchOffer(ticket(next), next)).toBeUndefined();
  expect(launchOffer(ticket(current), current)).toBeUndefined();
  expect(launchOffer(ticket("0.1.19-nightly.20261229.7"), current)).toBeUndefined();
});
it("ignores incomplete or invalid launch tickets", () => {
  for (const raw of ["[", ticket(next, "bad"), ticket("../installer"), ticket("1.0.0")])
    expect(launchOffer(raw, current)).toBeUndefined();
});
