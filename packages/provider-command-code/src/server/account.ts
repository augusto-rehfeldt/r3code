import type { ServerProviderUsageLimits, ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import {
  clampPercent,
  makeUnavailableUsageLimits,
  makeUsageLimits,
} from "@t3tools/provider-core/server/usageLimits";

import { COMMAND_CODE_API_KEY_ENV } from "./constants.ts";

const API_BASE_URL = "https://api.commandcode.ai";
const REQUEST_TIMEOUT = "5 seconds";

/**
 * The model categories each plan unlocks, and the plans from lowest to highest, as Command
 * Code 1.93 gates its model picker. Each model's own category and minimum plan come from the
 * live catalog; a plan id missing here is treated as unlocking every model, as the CLI does.
 */
const PLAN_CATEGORIES: Readonly<Record<string, ReadonlyArray<string>>> = {
  "individual-go": ["opensource"],
  "individual-go-v1": ["opensource"],
  "individual-goat": ["opensource"],
  "individual-pro": ["premium", "opensource"],
  "individual-pro-v1": ["premium", "opensource"],
  "individual-provider": ["premium", "opensource"],
  "individual-max": ["premium", "opensource"],
  "individual-ultra": ["premium", "opensource"],
  "teams-pro": ["premium", "opensource"],
};
const PLAN_ORDER = Object.keys(PLAN_CATEGORIES);
const ACTIVE_SUBSCRIPTION = new Set(["active", "trialing", "past_due"]);

export interface CommandCodeUsageWindow {
  readonly used: number;
  readonly cap: number;
  readonly resetsAt?: string;
}

/** The signed-in account's plan and credit balances. Never holds the API key. */
export interface CommandCodeAccount {
  /** The active subscription's plan id, such as `individual-pro`; null without one. */
  readonly planId: string | null;
  readonly monthlyCredits: number;
  readonly purchasedCredits: number;
  readonly freeCredits: number;
  /** Credits spent from the plan's monthly allowance in the current billing period. */
  readonly monthlySpent?: number;
  readonly periodEnd?: string;
  readonly fiveHour?: CommandCodeUsageWindow;
  readonly weekly?: CommandCodeUsageWindow;
}

/** A catalog model's plan gate: its category and the lowest plan that runs it. */
export interface CommandCodeModelAccess {
  readonly category?: string;
  /** Null locks the model for every plan; absent falls back to its category. */
  readonly minimumPlan?: string | null;
}

const Finite = Schema.Finite;
const Window = Schema.NullOr(
  Schema.Struct({
    used: Finite,
    cap: Finite,
    resetAt: Schema.optional(Schema.NullOr(Schema.Union([Finite, Schema.String]))),
  }),
);
const Whoami = Schema.Struct({
  org: Schema.optional(Schema.NullOr(Schema.Struct({ id: Schema.String }))),
});
const Subscription = Schema.Struct({
  data: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        planId: Schema.optional(Schema.NullOr(Schema.String)),
        status: Schema.optional(Schema.NullOr(Schema.String)),
        currentPeriodStart: Schema.optional(Schema.NullOr(Schema.String)),
        currentPeriodEnd: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
});
const Credits = Schema.Struct({
  credits: Schema.Struct({
    monthlyCredits: Schema.optional(Finite),
    purchasedCredits: Schema.optional(Finite),
    freeCredits: Schema.optional(Finite),
  }),
  windowLimits: Schema.optional(
    Schema.NullOr(
      Schema.Struct({ fiveHour: Schema.optional(Window), weekly: Schema.optional(Window) }),
    ),
  ),
});
const Summary = Schema.Struct({ totalMonthlyCredits: Schema.optional(Finite) });
const Catalog = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      aliases: Schema.optional(Schema.Array(Schema.String)),
      category: Schema.optional(Schema.NullOr(Schema.String)),
      minimumPlan: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
});
const AuthFile = Schema.fromJsonString(Schema.Struct({ apiKey: Schema.optional(Schema.String) }));
const decodeAuthFile = Schema.decodeUnknownOption(AuthFile);

/** Command Code's API host. Like the CLI, only its sandbox mode honors `COMMANDCODE_API_URL`. */
const apiBaseUrl = (environment: NodeJS.ProcessEnv) =>
  environment.COMMANDCODE_SANDBOX === "true" && environment.COMMANDCODE_API_URL?.trim()
    ? environment.COMMANDCODE_API_URL.trim().replace(/\/+$/u, "")
    : API_BASE_URL;

/**
 * The key Command Code signs requests with: `COMMAND_CODE_API_KEY`, else the stored
 * login in `~/.commandcode/auth.json`, which is read only when `readAuthFile` allows it.
 */
export const readCommandCodeApiKey = Effect.fn("CommandCode.readApiKey")(function* (
  environment: NodeJS.ProcessEnv,
  readAuthFile: boolean,
) {
  const fromEnvironment = environment[COMMAND_CODE_API_KEY_ENV]?.trim();
  if (fromEnvironment) return fromEnvironment;
  if (!readAuthFile) return undefined;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = environment.HOME ?? environment.USERPROFILE ?? (yield* HostProcess.HomeDirectory);
  const contents = yield* fs
    .readFileString(path.join(home, ".commandcode", "auth.json"))
    .pipe(Effect.option);
  if (Option.isNone(contents)) return undefined;
  return Option.getOrUndefined(decodeAuthFile(contents.value))?.apiKey?.trim() || undefined;
});

const getJson = Effect.fn("CommandCode.getJson")(
  function* <S extends Schema.Top>(
    environment: NodeJS.ProcessEnv,
    route: string,
    schema: S,
    apiKey?: string,
  ) {
    const client = yield* HttpClient.HttpClient;
    const request = HttpClientRequest.get(`${apiBaseUrl(environment)}${route}`);
    const response = yield* client.execute(
      apiKey === undefined ? request : request.pipe(HttpClientRequest.bearerToken(apiKey)),
    );
    if (response.status < 200 || response.status >= 300) return Option.none<S["Type"]>();
    return yield* HttpClientResponse.schemaBodyJson(schema)(response).pipe(Effect.asSome);
  },
  Effect.timeout(REQUEST_TIMEOUT),
  Effect.orElseSucceed(() => Option.none()),
);

const withQuery = (route: string, params: Record<string, string | null | undefined>) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const encoded = query.toString();
  return encoded ? `${route}?${encoded}` : route;
};

const resetIso = (value: number | string | null | undefined) => {
  if (value === null || value === undefined) return undefined;
  // Epoch values below 1e12 are seconds.
  const date = DateTime.make(typeof value === "number" && value < 1e12 ? value * 1000 : value);
  return Option.isSome(date) ? DateTime.formatIso(date.value) : undefined;
};

const usageWindow = (
  window: typeof Window.Type | undefined,
): CommandCodeUsageWindow | undefined => {
  if (!window || window.cap <= 0) return undefined;
  const resetsAt = resetIso(window.resetAt);
  return { used: window.used, cap: window.cap, ...(resetsAt ? { resetsAt } : {}) };
};

/**
 * Reads the account's plan, credits and rate windows from the same endpoints `cmdc usage`
 * uses. Undefined when Command Code cannot be reached or rejects the key.
 */
export const readCommandCodeAccount = Effect.fn("CommandCode.readAccount")(function* (
  environment: NodeJS.ProcessEnv,
  apiKey: string,
) {
  const whoami = yield* getJson(
    environment,
    withQuery("/alpha/whoami", { limits: "1" }),
    Whoami,
    apiKey,
  );
  if (Option.isNone(whoami)) return undefined;
  const orgId = whoami.value.org?.id;
  const [subscription, credits] = yield* Effect.all(
    [
      getJson(
        environment,
        withQuery("/alpha/billing/subscriptions", { orgId }),
        Subscription,
        apiKey,
      ),
      getJson(environment, withQuery("/alpha/billing/credits", { orgId }), Credits, apiKey),
    ],
    { concurrency: "unbounded" },
  );
  if (Option.isNone(credits)) return undefined;
  const plan = Option.getOrUndefined(subscription)?.data ?? undefined;
  const planId =
    plan?.planId && plan.status && ACTIVE_SUBSCRIPTION.has(plan.status) ? plan.planId : null;
  const summary =
    planId !== null && plan?.currentPeriodStart
      ? yield* getJson(
          environment,
          withQuery("/alpha/usage/summary", { orgId, since: plan.currentPeriodStart }),
          Summary,
          apiKey,
        )
      : Option.none<typeof Summary.Type>();
  const balances = credits.value.credits;
  const fiveHour = usageWindow(credits.value.windowLimits?.fiveHour);
  const weekly = usageWindow(credits.value.windowLimits?.weekly);
  const monthlySpent = Option.getOrUndefined(summary)?.totalMonthlyCredits;
  const periodEnd = planId !== null ? resetIso(plan?.currentPeriodEnd) : undefined;
  return {
    planId,
    monthlyCredits: Math.max(0, balances.monthlyCredits ?? 0),
    purchasedCredits: Math.max(0, balances.purchasedCredits ?? 0),
    freeCredits: Math.max(0, balances.freeCredits ?? 0),
    ...(monthlySpent !== undefined ? { monthlySpent: Math.max(0, monthlySpent) } : {}),
    ...(periodEnd ? { periodEnd } : {}),
    ...(fiveHour ? { fiveHour } : {}),
    ...(weekly ? { weekly } : {}),
  } satisfies CommandCodeAccount;
});

/** Each model's plan gate from Command Code's public model catalog, keyed by id and alias. */
export const readCommandCodeModelAccess = Effect.fn("CommandCode.readModelAccess")(function* (
  environment: NodeJS.ProcessEnv,
) {
  const catalog = yield* getJson(environment, "/provider/v1/models?view=client", Catalog);
  if (Option.isNone(catalog)) return undefined;
  const access = new Map<string, CommandCodeModelAccess>();
  for (const model of catalog.value.data) {
    const entry: CommandCodeModelAccess = {
      ...(model.category ? { category: model.category } : {}),
      ...(model.minimumPlan !== undefined ? { minimumPlan: model.minimumPlan } : {}),
    };
    for (const id of [model.id, ...(model.aliases ?? [])]) access.set(id, entry);
  }
  return access as ReadonlyMap<string, CommandCodeModelAccess>;
});

/**
 * Whether the account may run a model, as Command Code decides it: extra credits or no
 * subscription leave every model open; otherwise the plan must reach the model's minimum.
 */
export function commandCodeModelAllowed(
  account: Pick<CommandCodeAccount, "planId" | "purchasedCredits" | "freeCredits">,
  access: CommandCodeModelAccess | undefined,
): boolean {
  if (account.purchasedCredits > 0 || account.freeCredits > 0) return true;
  if (account.planId === null) return true;
  const categories = PLAN_CATEGORIES[account.planId];
  if (categories === undefined || !access?.category) return true;
  if (access.minimumPlan === null) return false;
  const planRank = PLAN_ORDER.indexOf(account.planId);
  const minimumRank =
    access.minimumPlan === undefined ? -1 : PLAN_ORDER.indexOf(access.minimumPlan);
  if (minimumRank !== -1) return planRank >= minimumRank;
  return categories.includes(access.category);
}

/** `individual-pro-v1` → "Pro", `teams-pro` → "Teams Pro", `individual-goat` → "GOAT". */
export function commandCodePlanName(planId: string): string {
  const base = planId
    .replace(/^individual-/u, "")
    .replace(/^teams-/u, "teams ")
    .replace(/-v\d+$/u, "");
  if (base === "goat") return "GOAT";
  return base
    .split(/[\s-]+/u)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * The account and its usage bar. A key set in the instance environment is the user's own
 * input; the stored `cmdc login` is read only once the user allows usage access.
 */
export const readCommandCodeUsage = Effect.fn("CommandCode.readUsage")(function* (
  environment: NodeJS.ProcessEnv,
  usageAccess: Effect.Effect<boolean>,
) {
  const allowed = yield* usageAccess;
  const apiKey = yield* readCommandCodeApiKey(environment, allowed);
  const checkedAt = DateTime.formatIso(yield* DateTime.now);
  if (apiKey === undefined) {
    const usageLimits: ServerProviderUsageLimits = allowed
      ? makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" })
      : { checkedAt, windows: [], needsUsageAccess: true };
    return { account: undefined, usageLimits };
  }
  const account = yield* readCommandCodeAccount(environment, apiKey);
  return {
    account,
    usageLimits:
      account === undefined
        ? makeUnavailableUsageLimits({
            checkedAt,
            reason: "probeFailed",
            message: "Could not read Command Code usage.",
          })
        : commandCodeUsageLimits(account, checkedAt),
  };
});

const percent = (used: number, cap: number) => clampPercent((used / cap) * 100);

/** The account's 5-hour, weekly and monthly-credit windows for the usage bar. */
export function commandCodeUsageLimits(
  account: CommandCodeAccount,
  checkedAt: string,
): ServerProviderUsageLimits {
  const windows: ServerProviderUsageWindow[] = [];
  if (account.fiveHour) {
    windows.push({
      id: "five_hour",
      kind: "session",
      label: "Session",
      windowDurationMins: 5 * 60,
      usedPercent: percent(account.fiveHour.used, account.fiveHour.cap),
      ...(account.fiveHour.resetsAt ? { resetsAt: account.fiveHour.resetsAt } : {}),
    });
  }
  if (account.weekly) {
    windows.push({
      id: "weekly",
      kind: "weekly",
      label: "Weekly",
      windowDurationMins: 7 * 24 * 60,
      usedPercent: percent(account.weekly.used, account.weekly.cap),
      ...(account.weekly.resetsAt ? { resetsAt: account.weekly.resetsAt } : {}),
    });
  }
  const monthlyPool = (account.monthlySpent ?? 0) + account.monthlyCredits;
  if (account.planId !== null && account.monthlySpent !== undefined && monthlyPool > 0) {
    windows.push({
      id: "monthly_credits",
      kind: "monthly",
      label: "Monthly",
      usedPercent: percent(account.monthlySpent, monthlyPool),
      ...(account.periodEnd ? { resetsAt: account.periodEnd } : {}),
    });
  }
  if (windows.length === 0) {
    return makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" });
  }
  return makeUsageLimits({ checkedAt, windows });
}
