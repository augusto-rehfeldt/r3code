import { createTokenPassUsage } from "@t3tools/client-runtime/state/token-pass-usage";
import type { LimitPool } from "@t3tools/shared/usageLimits";
import { tokenPassProvider } from "@t3tools/shared/vercelTokenPass";
import { useGT } from "gt-react";
import { useSyncExternalStore } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

const gateway = "AI Gateway";
declare const __R3_LOCAL_PI_QUOTA__: boolean;
const localAvailable =
  typeof __R3_LOCAL_PI_QUOTA__ !== "undefined" &&
  __R3_LOCAL_PI_QUOTA__ &&
  window.desktopBridge?.isCustomFrontend?.() === true;
const session = createTokenPassUsage();
if (localAvailable) void session.connectLocal();
export const refreshTokenPass = session.refresh;

function usePass() {
  return useSyncExternalStore(session.subscribe, session.getSnapshot);
}

export function useTokenPassPools(pools: readonly LimitPool[]) {
  const { pool } = usePass();
  return pool ? [...pools.filter((entry) => entry.driver !== tokenPassProvider), pool] : pools;
}

export function TokenPassConnection() {
  const { status } = usePass();
  const gt = useGT();
  if (session.isLocal()) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>Pi · {gt`Local`}</span>
        {status === "loading" ? gt`Loading…` : null}
        {status === "failed" ? gt`Refresh failed.` : null}
        {status === "empty" ? gt`No limits reported.` : null}
        <Button size="xs" variant="ghost-muted" onClick={session.clear}>{gt`Turn off`}</Button>
      </div>
    );
  }
  if (status === "ready" || status === "loading") {
    return (
      <div className="flex items-center gap-2">
        {status === "loading" ? gt`Loading…` : null}
        <Button size="xs" variant="ghost-muted" onClick={session.clear}>{gt`Remove key`}</Button>
      </div>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const key = new FormData(form).get("gateway");
        form.reset();
        if (typeof key === "string") void session.connect(key);
      }}
    >
      {localAvailable ? (
        <Button
          size="xs"
          variant="ghost-muted"
          type="button"
          onClick={() => void session.connectLocal()}
        >
          Pi · {gt`Local`}
        </Button>
      ) : null}
      <label className="flex items-center gap-2">
        <span className="w-36">
          <Input
            name="gateway"
            aria-label={gt`API key`}
            placeholder={`${gateway} · ${gt`API key`}`}
            type="password"
            size="compact"
            autoComplete="off"
            required
          />
        </span>
        {gt`Not saved`}
      </label>
      <Button size="xs" type="submit">{gt`Connect`}</Button>
      {status !== "idle" ? (
        <>
          <span role="status">
            {status === "empty" ? gt`No limits reported.` : gt`Refresh failed.`}
          </span>
          <Button
            size="xs"
            variant="ghost-muted"
            type="button"
            onClick={session.clear}
          >{gt`Remove key`}</Button>
        </>
      ) : null}
    </form>
  );
}
