// Optional companion for trusted custom desktop builds with __R3_LOCAL_PI_QUOTA__ enabled.
// Run `node scripts/r3-token-pass.mjs` or call servePass() from the local UI watcher.
// Local processes can read the quota snapshot; the Pi key stays in this process.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";

const origin = "t3code://app";
async function readPass() {
  const auth = JSON.parse(await readFile(join(homedir(), ".pi", "agent", "auth.json"), "utf8"));
  const entry = auth["vercel-ai-gateway"];
  const key = entry?.type === "api_key" && typeof entry.key === "string" && entry.key.trim();
  if (!key || /^[!$]/.test(key)) throw Error("No Gateway key");
  const response = await fetch("https://ai-gateway.vercel.sh/v1/credits", {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(9000),
    redirect: "error",
  });
  if (!response.ok) throw Error("Gateway unavailable");
  return response.json();
}

function allowance({ token_pass: pass }) {
  const scalar = (value) =>
    typeof value === "number" || typeof value === "string" ? value : undefined;
  const w = pass?.window;
  return JSON.stringify({
    token_pass: pass
      ? {
          granted: scalar(pass.granted),
          remaining: scalar(pass.remaining),
          resets_at: scalar(pass.resets_at),
          window: w
            ? { limit: scalar(w.limit), used: scalar(w.used), resets_at: scalar(w.resets_at) }
            : undefined,
        }
      : null,
  });
}

export function servePass(port = 49732, read = readPass) {
  let expires = 0,
    pending;
  const server = createServer(async (req, res) => {
    // Electron strips Origin for the custom scheme. Require a non-simple header
    // and allow preflights only for the desktop origin, never a wildcard.
    const marked =
      req.method === "OPTIONS"
        ? req.headers["access-control-request-headers"]?.toLowerCase() === "x-r3-quota"
        : req.headers["x-r3-quota"] === "token-pass";
    if (
      !marked ||
      req.headers.host !== `127.0.0.1:${server.address().port}` ||
      (req.headers.origin !== undefined && req.headers.origin !== origin) ||
      req.url !== "/token-pass" ||
      !["GET", "OPTIONS"].includes(req.method)
    ) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res
        .writeHead(204, {
          "Access-Control-Allow-Headers": "X-R3-Quota",
          "Access-Control-Allow-Methods": "GET",
          "Access-Control-Allow-Private-Network": "true",
        })
        .end();
      return;
    }
    try {
      if (Date.now() >= expires) {
        expires = Date.now() + 15000;
        pending = read().then(allowance);
      }
      const body = await pending;
      res.writeHead(200, { "Content-Type": "application/json" }).end(body);
    } catch {
      res.writeHead(503).end();
    }
  });
  server.on("error", (error) => {
    if (error.code !== "EADDRINUSE") console.error("Pi quota helper unavailable");
  });
  return server.listen(port, "127.0.0.1");
}
if (import.meta.main) servePass();
