import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import {
  deriveProviderInstanceEntries,
  resolveProviderInstanceInitials,
} from "~/providerInstances";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { UsageBarControls } from "./UsageBar";
import { UsageLimitsPooled } from "./UsageLimitsPooled";

const now = Date.parse("2026-01-01T00:00:00.000Z");

function claude(instanceId: string, usedPercent: number, resetsAt: string): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ProviderDriverKind.make("claudeAgent"),
    displayName: "Claude",
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated", email: `${instanceId}@example.com` },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt: "2026-01-01T00:00:00.000Z",
      windows: [
        {
          id: "seven_day",
          kind: "weekly",
          label: "Weekly",
          usedPercent,
          resetsAt,
          windowDurationMins: 7 * 24 * 60,
        },
      ],
    },
  };
}

it.each([
  ["default account resets first", "2026-01-03T00:00:00.000Z", "2026-01-07T00:00:00.000Z"],
  ["second account resets first", "2026-01-07T00:00:00.000Z", "2026-01-03T00:00:00.000Z"],
])("popover badges match the model picker when the %s", async (_, defaultReset, secondReset) => {
  const providers = [
    claude("claudeAgent", 88, defaultReset),
    claude("claudeAgent_2", 0, secondReset),
  ];
  const entries = deriveProviderInstanceEntries(providers);
  const [defaultBadge, secondBadge] = entries.map((entry) =>
    resolveProviderInstanceInitials(entry, entries),
  );
  expect(defaultBadge).not.toBe(secondBadge);

  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsageLimitsPooled
        now={now}
        presentations={
          new Map([
            [
              EnvironmentId.make("primary"),
              { entry: { target: { label: "Local" } }, serverConfig: { providers } },
            ],
          ])
        }
      />
    </RegistryContext.Provider>,
  );

  const popoverBadge = async (segment: RegExp, left: string) => {
    await screen.getByRole("button", { name: segment }).first().hover();
    // The outgoing segment's panel stays mounted while the shared popover moves.
    const panel = () => page.getByRole("dialog").query()?.querySelector("[data-current]");
    await expect.poll(() => panel()?.textContent).toContain(left);
    return panel()?.querySelector("[aria-hidden]:not(svg)")?.textContent;
  };
  expect({
    default: await popoverBadge(/12% left/, "12%"),
    second: await popoverBadge(/100% left/, "100%"),
  }).toEqual({ default: defaultBadge, second: secondBadge });
});

it("offers both plan dashboards when there are no live windows", async () => {
  const presentations = new Map([
    [
      EnvironmentId.make("primary"),
      { entry: { target: { label: "Local" } }, serverConfig: { providers: [] } },
    ],
  ]);
  await using screen = await render(<UsageLimitsPooled presentations={presentations} now={now} />);
  for (const name of ["Command Code", "Vercel Token Pass"]) {
    await expect.element(screen.getByRole("heading", { name })).toBeVisible();
  }
  const heading = screen.getByRole("heading", { name: "Vercel Token Pass" }).element();
  expect(heading.closest("section")?.querySelector("svg polygon")).not.toBeNull();
  expect(screen.getByRole("button", { name: "Manage usage" }).all()).toHaveLength(2);
});

it("shares live Token Pass windows with the bar without counting Gateway credits", async () => {
  localStorage.clear();
  localStorage.setItem("usage-bar-providers", JSON.stringify(["vercel-token-pass"]));
  const presentations = new Map([
    [
      EnvironmentId.make("primary"),
      { entry: { target: { label: "Local" } }, serverConfig: { providers: [] } },
    ],
  ]);
  await using screen = await render(
    <>
      <UsageBarControls pools={[]} />
      <UsageLimitsPooled presentations={presentations} now={now} />
    </>,
  );
  const original = window.fetch;
  const credits = vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url !== "https://ai-gateway.vercel.sh/v1/credits") return original(url, init);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer fixture-key");
    return Response.json({
      balance: "900",
      total_used: "80",
      token_pass: {
        granted: "5",
        remaining: "4.75",
        window: { limit: "1", used: "0.25" },
      },
    });
  });
  try {
    await screen.getByLabelText("API key").fill("fixture-key");
    await screen.getByRole("button", { name: "Connect" }).click();
    await expect.element(screen.getByRole("button", { name: "Remove key" })).toBeVisible();
    const pass = screen.getByRole("heading", { name: "Vercel Token Pass" }).element();
    expect(pass.querySelector("svg polygon")).not.toBeNull();
    for (const percent of ["75%", "95%"]) {
      expect(
        screen.container.querySelector("[aria-label='Usage provider']")?.parentElement?.textContent,
      ).toContain(percent);
      expect(screen.container.querySelector("section:has(h2)")?.textContent).toContain(percent);
    }
    expect(JSON.stringify(localStorage)).not.toContain("fixture-key");
    await screen.getByRole("button", { name: "Remove key" }).click();
    await expect.element(screen.getByLabelText("API key")).toBeVisible();
    expect(screen.container.textContent).not.toContain("75%");
  } finally {
    credits.mockRestore();
  }
});
