import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

test("desktop quota helper rejects unrelated origins and returns only plan windows, never credentials", async (t) => {
  assert.ok(
    existsSync(new URL("./r3-token-pass.mjs", import.meta.url)),
    "no desktop Pi quota source",
  );
  const { servePass } = await import("./r3-token-pass.mjs");
  let calls = 0;
  const server = servePass(0, async () => {
    calls++;
    return {
      token_pass: {
        granted: "5",
        remaining: "3",
        window: { limit: 1, used: 0.4, extra: "secret" },
      },
      balance: 10,
      secret: "secret",
    };
  });
  t.after(() => server.close());
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/token-pass`;
  const headers = { "x-r3-quota": "token-pass" };
  assert.equal((await fetch(url)).status, 403);
  const options = await fetch(url, {
    method: "OPTIONS",
    headers: { "Access-Control-Request-Headers": "x-r3-quota" },
  });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("access-control-allow-headers"), "X-R3-Quota");
  assert.equal(
    (await fetch(url, { headers: { ...headers, origin: "https://example.org" } })).status,
    403,
  );
  assert.equal((await fetch(url, { method: "POST", headers })).status, 403);
  assert.equal(calls, 0);
  const result = await fetch(url, { headers });
  assert.equal(result.headers.get("access-control-allow-origin"), "t3code://app");
  assert.deepEqual(await result.json(), {
    token_pass: { granted: "5", remaining: "3", window: { limit: 1, used: 0.4 } },
  });
  await fetch(url, { headers });
  assert.equal(calls, 1);
});
