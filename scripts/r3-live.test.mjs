import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("renderer publication reuses unchanged assets, skips identical reloads and rolls back", (t) => {
  const root = mkdtempSync(join(tmpdir(), "r3-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "web");
  const live = join(root, "live-ui", "current");
  const publish = (folder = source) =>
    execFileSync(process.execPath, [fileURLToPath(new URL("./r3-live.mjs", import.meta.url)), "frontend", folder], {
      env: { ...process.env, T3CODE_HOME: root },
      encoding: "utf8",
      stdio: "pipe",
    });
  mkdirSync(join(source, "assets"), { recursive: true });
  writeFileSync(join(source, "index.html"), '<script src="/assets/main.js"></script>');
  writeFileSync(join(source, "assets", "main.js"), "v1");
  publish();
  const before = statSync(join(live, "index.html")).mtimeMs;
  assert.match(publish(), /no reload/);
  assert.equal(statSync(join(live, "index.html")).mtimeMs, before);
  writeFileSync(join(source, "assets", "main.js"), "v2");
  assert.match(publish(), /1 unchanged/);
  assert.equal(readFileSync(join(live, "assets", "main.js"), "utf8"), "v2");
  rmSync(join(source, "assets", "main.js"));
  assert.throws(() => publish(), /Missing asset/);
  publish("rollback");
  assert.equal(readFileSync(join(live, "assets", "main.js"), "utf8"), "v1");
});
