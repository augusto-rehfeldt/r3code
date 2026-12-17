import { expect, it } from "vite-plus/test";
import * as host from "./HostResources.ts";

it("expires abandoned waits, keeps stop reasons and rejects malformed reports", () => {
  const report = { threadId: "job", reason: "ram", limit: 48, since: 1, updated: 100 };
  expect(host.parseResourceWait(report, 200)).toEqual({
    threadId: "job",
    reason: "ram",
    limit: 48,
    since: 1,
  });
  expect(host.parseResourceWait(report, 91000)).toBeNull();
  expect(host.parseResourceWait({ ...report, reason: "abort", limit: 70 }, 91000)?.reason).toBe(
    "abort",
  );
  expect(host.parseResourceWait({ ...report, reason: "abort" }, 3700000)?.reason).toBe("abort");
  for (const invalid of [
    null,
    { ...report, limit: 102 },
    { ...report, reason: "text" },
    { ...report, since: 200 },
  ])
    expect(host.parseResourceWait(invalid, 200)).toBeNull();
});
