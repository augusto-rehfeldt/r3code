/* oxlint-disable effecttsgo/global-date, effecttsgo/global-fetch, effecttsgo/global-timers -- renderer-session callbacks run outside Effect; fetch must omit credentials and reject redirects */
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import { collectLimitPools, type LimitPool } from "@t3tools/shared/usageLimits";
import { tokenPassProvider } from "@t3tools/shared/vercelTokenPass";

function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object" && Object.hasOwn(value, key)
    ? Reflect.get(value, key)
    : undefined;
}

function amount(value: unknown) {
  const n = typeof value === "string" && /^\d+(\.\d+)?$/u.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function tokenPassWindows(payload: unknown, now: number) {
  const pass = field(payload, "token_pass");
  const session = field(pass, "window");
  const windows: ServerProviderUsageWindow[] = [];
  function add(
    kind: "session" | "monthly",
    cap: number | undefined,
    value: number | undefined,
    reset: unknown,
  ) {
    if (!cap || value === undefined) return;
    const at = typeof reset === "string" ? Date.parse(reset) : NaN;
    if (at <= now) return;
    const used = kind === "monthly" ? cap - value : value;
    windows.push({
      id: kind,
      kind,
      label: kind === "monthly" ? "1mo" : "5h",
      usedPercent: Math.max(0, Math.min(100, Math.round(100 * (used / cap)))),
      ...(kind === "session" ? { windowDurationMins: 300 } : {}),
      ...(Number.isFinite(at) ? { resetsAt: new Date(at).toISOString() } : {}),
    });
  }
  add(
    "session",
    amount(field(session, "limit")),
    amount(field(session, "used")),
    field(session, "resets_at"),
  );
  add(
    "monthly",
    amount(field(pass, "granted")),
    amount(field(pass, "remaining")),
    field(pass, "resets_at"),
  );
  return windows;
}

// One session per renderer. The key never enters settings, atoms, RPCs or the observable snapshot.
export function createTokenPassUsage() {
  const listeners = new Set<() => void>();
  let snapshot: { pool?: LimitPool; status: "idle" | "loading" | "ready" | "failed" | "empty" } = {
    status: "idle",
  };
  let key = "";
  let local = false;
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function publish(next: typeof snapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }
  function clear() {
    key = "";
    local = false;
    clearTimeout(timer);
    request?.abort();
    request = undefined;
    publish({ status: "idle" });
  }
  async function refresh() {
    if ((!local && !key) || request) return;
    clearTimeout(timer);
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 12_000);
    if (!snapshot.pool) publish({ status: "loading" });
    try {
      const endpoint = local
        ? "http://127.0.0.1:49732/token-pass"
        : "https://ai-gateway.vercel.sh/v1/credits";
      const response = await fetch(endpoint, {
        headers: local ? { "X-R3-Quota": "token-pass" } : { Authorization: `Bearer ${key}` },
        cache: "no-store",
        redirect: "error",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      });
      if (!response.ok) {
        if (request === controller && (response.status === 401 || response.status === 403))
          key = "";
        throw new Error("Gateway unavailable");
      }
      const data: unknown = await response.json();
      if (request !== controller) return;
      const now = Date.now();
      const windows = tokenPassWindows(data, now);
      if (!windows.length) {
        publish({ status: "empty" });
        return;
      }
      const [pool] = collectLimitPools(
        [
          {
            key: tokenPassProvider,
            driver: ProviderDriverKind.make(tokenPassProvider),
            displayName: "Vercel Token Pass",
            email: undefined,
            plan: undefined,
            accentColor: undefined,
            environments: [],
            sourceLabel: null,
            redeem: null,
            limits: { checkedAt: new Date(now).toISOString(), windows },
          },
        ],
        now,
      );
      if (pool) publish({ status: "ready", pool });
    } catch {
      if (request === controller) publish({ status: "failed" });
    } finally {
      clearTimeout(timeout);
      if (request === controller) {
        request = undefined;
        if (local || key) timer = setTimeout(refresh, 60_000);
      }
    }
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => snapshot,
    isLocal: () => local,
    connectLocal() {
      clear();
      local = true;
      return refresh();
    },
    connect(value: string) {
      clear();
      key = value.trim();
      return refresh();
    },
    clear,
    refresh,
  };
}
