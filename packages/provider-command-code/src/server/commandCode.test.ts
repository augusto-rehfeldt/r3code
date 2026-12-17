import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import {
  commandCodeModelAllowed,
  commandCodePlanName,
  commandCodeUsageLimits,
  readCommandCodeModelAccess,
  readCommandCodeUsage,
} from "./account.ts";
import {
  commandCodeRuntimeModeForSessionMode,
  commandCodeSessionMode,
  commandCodeTurnUsage,
} from "./acpSupport.ts";
import { commandCodeShimScript } from "./launch.ts";
import { commandCodeAuthFromStatus, commandCodeModels } from "./status.ts";

const CHECKED_AT = "2026-12-16T12:00:00.000Z";

/** Serves Command Code's account API from fixtures, recording each route it is asked for. */
const fakeApi = (routes: Record<string, unknown>, seen: string[] = []) =>
  HttpClient.make((request) => {
    const url = new URL(request.url);
    const route = `${url.pathname}${url.search}`;
    seen.push(`${route} ${request.headers.authorization ?? "-"}`);
    const body = routes[route];
    return Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        body === undefined ? new Response("{}", { status: 404 }) : Response.json(body),
      ),
    );
  });

describe("Command Code", () => {
  it("finds the script an npm shim runs", () => {
    // The tail of the shim npm 11 writes for `npm i -g command-code` on Windows.
    const shim =
      'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\command-code\\dist\\index.mjs" %*';
    assert.strictEqual(commandCodeShimScript(shim), "node_modules\\command-code\\dist\\index.mjs");
    assert.strictEqual(commandCodeShimScript("@echo off\r\ncmdc.exe %*"), undefined);
  });

  it("reads the sign-in from cmdc status --json", () => {
    // Recorded from Command Code 1.93.2.
    const signedIn =
      '{"authenticated":true,"version":"1.93.2","user":"dev","provider":"command-code"}';
    assert.deepEqual(commandCodeAuthFromStatus({ code: 0, stdout: signedIn }, {}), {
      status: "authenticated",
      label: "Command Code account",
    });
    assert.deepEqual(
      commandCodeAuthFromStatus({ code: 0, stdout: signedIn }, { COMMAND_CODE_API_KEY: "key" }),
      { status: "authenticated", type: "api_key", label: "Command Code API key" },
    );
    assert.deepEqual(
      commandCodeAuthFromStatus(
        { code: 0, stdout: '{"authenticated":false,"version":"1.93.2"}' },
        {},
      ),
      { status: "unauthenticated" },
    );
    assert.deepEqual(commandCodeAuthFromStatus({ code: 1, stdout: "boom" }, {}), {
      status: "unknown",
    });
  });

  it("maps runtime modes to Command Code's permission modes and back", () => {
    assert.strictEqual(commandCodeSessionMode("full-access"), "bypass");
    assert.strictEqual(commandCodeSessionMode("auto-accept-edits"), "auto-accept");
    assert.strictEqual(commandCodeSessionMode("approval-required"), "default");
    assert.strictEqual(commandCodeRuntimeModeForSessionMode("bypass"), "full-access");
    assert.strictEqual(commandCodeRuntimeModeForSessionMode("dont-ask"), "full-access");
    assert.strictEqual(commandCodeRuntimeModeForSessionMode("auto-accept"), "auto-accept-edits");
    assert.strictEqual(commandCodeRuntimeModeForSessionMode("default"), "approval-required");
    assert.strictEqual(commandCodeRuntimeModeForSessionMode("plan"), undefined);
  });

  it("reports the turn's own usage from _meta, not the cumulative session usage", () => {
    const usage = commandCodeTurnUsage({
      stopReason: "end_turn",
      usage: { totalTokens: 9_000, inputTokens: 8_000, outputTokens: 1_000 },
      _meta: {
        usage: {
          inputTokens: 1_200,
          outputTokens: 300,
          cacheReadTokens: 1_000,
          cacheWriteTokens: 0,
        },
      },
    });
    assert.deepEqual(usage, {
      totalTokens: 1_500,
      inputTokens: 1_200,
      outputTokens: 300,
      cachedReadTokens: 1_000,
      cachedWriteTokens: 0,
    });
    assert.strictEqual(commandCodeTurnUsage({ stopReason: "end_turn" }), undefined);
  });

  it("names the default model after Command Code's current model", () => {
    const models = commandCodeModels(
      { customModels: [] },
      {
        currentModelId: "deepseek/deepseek-v4.1-flash",
        models: [
          { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", options: [] },
          { id: "claude-sonnet-5", name: "Claude Sonnet 5", options: [] },
        ],
      },
    );
    assert.deepEqual(
      models.map((model) => [model.slug, model.name]),
      [
        ["default", "Default (DeepSeek V4.1 Flash)"],
        ["deepseek/deepseek-v4.1-flash", "DeepSeek V4.1 Flash"],
        ["claude-sonnet-5", "Claude Sonnet 5"],
      ],
    );
  });

  it("gates models by plan the way Command Code's picker does", () => {
    const go = { planId: "individual-go", purchasedCredits: 0, freeCredits: 0 };
    const pro = { ...go, planId: "individual-pro" };
    const premium = { category: "premium", minimumPlan: "individual-pro" };
    const provider = { category: "premium", minimumPlan: "individual-provider" };
    const open = { category: "opensource", minimumPlan: "individual-go" };
    assert.isTrue(commandCodeModelAllowed(go, open));
    assert.isFalse(commandCodeModelAllowed(go, premium));
    assert.isTrue(commandCodeModelAllowed(pro, premium));
    assert.isFalse(commandCodeModelAllowed(pro, provider));
    // Without a minimum plan the model's category decides.
    assert.isFalse(commandCodeModelAllowed(go, { category: "premium" }));
    assert.isTrue(commandCodeModelAllowed(pro, { category: "premium" }));
    // A null minimum plan locks the model for every plan.
    assert.isFalse(commandCodeModelAllowed(pro, { category: "premium", minimumPlan: null }));
    // Extra credits, no subscription, an unknown plan or model leave every model open.
    assert.isTrue(commandCodeModelAllowed({ ...go, purchasedCredits: 5 }, provider));
    assert.isTrue(commandCodeModelAllowed({ ...go, freeCredits: 1 }, provider));
    assert.isTrue(commandCodeModelAllowed({ ...go, planId: null }, provider));
    assert.isTrue(commandCodeModelAllowed({ ...go, planId: "individual-future" }, provider));
    assert.isTrue(commandCodeModelAllowed(go, undefined));
  });

  it("names plans like Command Code does", () => {
    assert.strictEqual(commandCodePlanName("individual-pro-v1"), "Pro");
    assert.strictEqual(commandCodePlanName("individual-goat"), "GOAT");
    assert.strictEqual(commandCodePlanName("teams-pro"), "Teams Pro");
    assert.strictEqual(commandCodePlanName("individual-ultra"), "Ultra");
  });

  it("builds session, weekly and monthly windows from the account", () => {
    const limits = commandCodeUsageLimits(
      {
        planId: "individual-pro",
        monthlyCredits: 22.5,
        purchasedCredits: 0,
        freeCredits: 0,
        monthlySpent: 7.5,
        periodEnd: "2027-01-01T00:00:00.000Z",
        fiveHour: { used: 3, cap: 4, resetsAt: "2026-12-16T15:00:00.000Z" },
        weekly: { used: 12, cap: 10 },
      },
      CHECKED_AT,
    );
    assert.deepEqual(
      limits.windows.map(({ id, kind, usedPercent, resetsAt }) => ({
        id,
        kind,
        usedPercent,
        resetsAt,
      })),
      [
        { id: "five_hour", kind: "session", usedPercent: 75, resetsAt: "2026-12-16T15:00:00.000Z" },
        { id: "weekly", kind: "weekly", usedPercent: 100, resetsAt: undefined },
        {
          id: "monthly_credits",
          kind: "monthly",
          usedPercent: 25,
          resetsAt: "2027-01-01T00:00:00.000Z",
        },
      ],
    );
    assert.strictEqual(
      commandCodeUsageLimits(
        { planId: null, monthlyCredits: 0, purchasedCredits: 3, freeCredits: 0 },
        CHECKED_AT,
      ).unavailable?.reason,
      "unsupported",
    );
  });

  it.effect("reads no stored sign-in before usage access is allowed", () =>
    Effect.gen(function* () {
      const seen: string[] = [];
      const usage = yield* readCommandCodeUsage({ HOME: "/home/dev" }, Effect.succeed(false)).pipe(
        Effect.provideService(
          FileSystem.FileSystem,
          FileSystem.makeNoop({
            readFileString: () => Effect.die("auth.json must not be read without usage access"),
          }),
        ),
        Effect.provide(Path.layer),
        Effect.provideService(HttpClient.HttpClient, fakeApi({}, seen)),
      );
      assert.strictEqual(usage.account, undefined);
      assert.strictEqual(usage.usageLimits.needsUsageAccess, true);
      assert.deepEqual(seen, []);
    }),
  );

  it.effect("reads the plan, credits and windows with the stored key once allowed", () =>
    Effect.gen(function* () {
      const seen: string[] = [];
      const usage = yield* readCommandCodeUsage({ HOME: "/home/dev" }, Effect.succeed(true)).pipe(
        Effect.provideService(
          FileSystem.FileSystem,
          FileSystem.makeNoop({
            readFileString: (path) => {
              assert.strictEqual(path, "/home/dev/.commandcode/auth.json");
              return Effect.succeed('{"apiKey":"stored-key","userName":"dev"}');
            },
          }),
        ),
        Effect.provide(Path.layer),
        Effect.provideService(
          HttpClient.HttpClient,
          fakeApi(
            {
              "/alpha/whoami?limits=1": { success: true, user: { id: "u" }, org: null },
              "/alpha/billing/subscriptions": {
                success: true,
                data: {
                  planId: "individual-pro",
                  status: "active",
                  currentPeriodStart: "2026-12-01T00:00:00.000Z",
                  currentPeriodEnd: "2027-01-01T00:00:00.000Z",
                },
              },
              "/alpha/billing/credits": {
                credits: { monthlyCredits: 20, purchasedCredits: 0, freeCredits: 0 },
                windowLimits: {
                  limited: true,
                  fiveHour: { used: 1, cap: 2, resetAt: 1_797_000_000_000 },
                  weekly: null,
                },
              },
              "/alpha/usage/summary?since=2026-12-01T00%3A00%3A00.000Z": {
                totalMonthlyCredits: 5,
              },
            },
            seen,
          ),
        ),
      );
      assert.strictEqual(usage.account?.planId, "individual-pro");
      assert.deepEqual(
        usage.usageLimits.windows.map(({ id, usedPercent }) => [id, usedPercent]),
        [
          ["five_hour", 50],
          ["monthly_credits", 20],
        ],
      );
      assert.isTrue(seen.every((entry) => entry.endsWith("Bearer stored-key")));
    }),
  );

  it.effect("keys each catalog model's plan gate by id and alias", () =>
    Effect.gen(function* () {
      const access = yield* readCommandCodeModelAccess({}).pipe(
        Effect.provideService(
          HttpClient.HttpClient,
          fakeApi({
            "/provider/v1/models?view=client": {
              data: [
                {
                  id: "claude-sonnet-4-6",
                  aliases: ["claude-sonnet-4-6-20250929"],
                  category: "premium",
                  minimumPlan: "individual-pro",
                },
              ],
            },
          }),
        ),
      );
      assert.deepEqual(access?.get("claude-sonnet-4-6-20250929"), {
        category: "premium",
        minimumPlan: "individual-pro",
      });
      const offline = yield* readCommandCodeModelAccess({}).pipe(
        Effect.provideService(HttpClient.HttpClient, fakeApi({})),
      );
      assert.strictEqual(offline, undefined);
    }),
  );
});
