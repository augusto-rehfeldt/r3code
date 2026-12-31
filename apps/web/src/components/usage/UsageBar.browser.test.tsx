import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { type ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import { collectLimitPools, type LimitAccount } from "@t3tools/shared/usageLimits";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { UsageBarControls } from "./UsageBar";

const NOW = Date.parse("2026-12-15T12:00:00Z");

function account(driver: string, windows: ReadonlyArray<ServerProviderUsageWindow>): LimitAccount {
  return {
    key: driver,
    driver: ProviderDriverKind.make(driver),
    displayName: null,
    email: undefined,
    plan: undefined,
    accentColor: undefined,
    environments: [],
    sourceLabel: null,
    redeem: null,
    limits: { checkedAt: "2026-12-15T12:00:00Z", windows },
  };
}

const accounts = [
  account("codex", [
    {
      kind: "session",
      label: "Session",
      id: "primary",
      usedPercent: 35,
      windowDurationMins: 300,
    },
    {
      kind: "weekly",
      label: "Weekly",
      id: "secondary",
      usedPercent: 60,
      windowDurationMins: 10_080,
    },
  ]),
  account("antigravity", [
    {
      kind: "session",
      label: "Session",
      id: "gemini-5h",
      usedPercent: 20,
      windowDurationMins: 300,
    },
    {
      kind: "weekly",
      label: "Weekly",
      id: "gemini-weekly",
      usedPercent: 55,
      windowDurationMins: 10_080,
    },
    {
      kind: "session",
      label: "Claude and GPT session",
      id: "3p-5h",
      usedPercent: 0,
      windowDurationMins: 300,
    },
    {
      kind: "weekly",
      label: "Claude and GPT weekly",
      id: "3p-weekly",
      usedPercent: 10,
      windowDurationMins: 10_080,
    },
  ]),
  account("cursor", [{ kind: "other", label: "Overall", id: "totalPercentUsed", usedPercent: 25 }]),
  account("claudeAgent", [
    {
      kind: "session",
      label: "Session",
      id: "five_hour",
      usedPercent: 90,
      windowDurationMins: 300,
    },
  ]),
  account("kiro", [{ kind: "monthly", label: "Monthly", id: "monthly", usedPercent: 15 }]),
  account("opencode", [
    { kind: "weekly", label: "Weekly", id: "weekly", usedPercent: 5, windowDurationMins: 10_080 },
    { kind: "monthly", label: "Go monthly", id: "go_monthly", usedPercent: 30 },
  ]),
];
const pools = collectLimitPools(accounts, NOW);

it("switches providers with icons, shows Antigravity, and filters and inverts usage", async () => {
  localStorage.clear();
  localStorage.setItem("usage-bar-numbers-only", "false");
  await page.viewport(1440, 900);
  await using screen = await render(<UsageBarControls pools={pools} />);

  const provider = screen.getByRole("combobox", { name: "Usage provider" });
  await expect.element(provider).toBeVisible();
  expect(provider.element().querySelector("svg")).not.toBeNull();
  await expect.element(screen.getByText("65%")).toBeVisible();
  await expect.element(screen.getByText("40%")).toBeVisible();

  await provider.click();
  const antigravity = page.getByRole("option", { name: "Antigravity" });
  const grokBuild = page.getByRole("option", { name: "Grok Build" });
  await expect.element(antigravity).toBeVisible();
  await expect.element(grokBuild).toBeVisible();
  expect(antigravity.element().querySelector("svg")).not.toBeNull();
  expect(grokBuild.element().querySelector("[data-provider-package-icon]")).not.toBeNull();
  await antigravity.click();
  await page.getByRole("option", { name: "Codex" }).click();
  await userEvent.keyboard("{Escape}");

  await expect.element(provider.getByText("Antigravity")).toBeVisible();
  await expect.element(screen.getByText("Claude & GPT 5h")).toBeVisible();
  await expect.element(screen.getByText("Claude & GPT weekly")).toBeVisible();
  await expect.element(screen.getByText("80%")).toBeVisible();
  await expect.element(screen.getByText("45%")).toBeVisible();
  await expect.element(screen.getByText("100%")).toBeVisible();
  await expect.element(screen.getByText("90%")).toBeVisible();

  const windows = screen.getByRole("group", { name: "Usage windows" });
  const percentages = screen.getByRole("group", { name: "Usage percentage" });
  expect(windows.element().getBoundingClientRect().width).toBeLessThan(115);
  expect(percentages.element().getBoundingClientRect().width).toBeLessThan(85);
  await windows.getByRole("button", { name: "Weekly" }).click();
  await expect.element(screen.getByText("Claude & GPT weekly")).not.toBeInTheDocument();
  await expect.element(screen.getByText("45%")).not.toBeInTheDocument();
  await expect.element(screen.getByText("80%")).toBeVisible();
  await expect.element(screen.getByText("100%")).toBeVisible();

  await windows.getByRole("button", { name: "5h" }).click();
  await windows.getByRole("button", { name: "Weekly" }).click();
  await expect.element(screen.getByText("Claude & GPT 5h")).not.toBeInTheDocument();
  await expect.element(screen.getByText("45%")).toBeVisible();
  await expect.element(screen.getByText("90%")).toBeVisible();

  await screen.getByRole("button", { name: "Show usage consumed" }).click();
  await expect.element(screen.getByText("55%")).toBeVisible();
  await expect.element(screen.getByText("10%")).toBeVisible();
  await expect.element(screen.getByText("45%")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Show remaining usage" }).click();
  await expect.element(screen.getByText("45%")).toBeVisible();

  await provider.click();
  await page.getByRole("option", { name: /OpenCode/i }).click();
  await antigravity.click();
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByText("95%")).toBeVisible();
  await expect.element(screen.getByText("70%")).toBeVisible();
  await windows.getByRole("button", { name: "Monthly" }).click();
  await expect.element(screen.getByText("70%")).not.toBeInTheDocument();

  await windows.getByRole("button", { name: "Weekly" }).click();
  await expect.element(screen.getByText("95%")).not.toBeInTheDocument();
  await expect.element(screen.getByText("Unavailable")).not.toBeInTheDocument();
  expect(localStorage.getItem("usage-bar-windows")).toBe("[]");
});

it("colors usage from green to red and compacts up to five providers", async () => {
  localStorage.clear();
  await page.viewport(1440, 900);
  await using screen = await render(<UsageBarControls pools={pools} />);

  const fresh = getComputedStyle(screen.getByText("65%").element()).color;
  const spent = getComputedStyle(screen.getByText("40%").element()).color;
  expect(fresh).not.toBe(spent);

  const provider = screen.getByRole("combobox", { name: "Usage provider" });
  await provider.click();
  for (const name of [/Antigravity/, /Claude/, /Kiro/, /OpenCode/i]) {
    await page.getByRole("option", { name }).click();
  }
  await expect
    .element(page.getByRole("option", { name: "Grok Build" }))
    .toHaveAttribute("data-disabled");
  await userEvent.keyboard("{Escape}");

  for (const name of [/Codex/, /Antigravity/, /Claude/, /Kiro/, /OpenCode/i]) {
    await expect.element(screen.getByRole("group", { name })).toBeVisible();
  }
  await expect
    .element(screen.getByRole("group", { name: /Claude/ }).getByText("10%"))
    .toBeVisible();
  await expect.element(provider.getByText("Codex")).not.toBeInTheDocument();
  const row = screen.container.querySelector<HTMLElement>(".overflow-x-auto")!;
  expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
});

it("shows only percentages by default and bars when toggled off", async () => {
  localStorage.clear();
  await page.viewport(1440, 900);
  await using screen = await render(<UsageBarControls pools={pools} />);
  const toggle = screen.getByRole("button", { name: "Show percentages only" });
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByText("65%")).toBeVisible();
  expect(screen.container.querySelector("strong")?.previousElementSibling?.className).toContain(
    "hidden",
  );

  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
  await expect.element(screen.getByText("5h", { exact: true }).first()).toBeVisible();
  expect(localStorage.getItem("usage-bar-numbers-only")).toBe("false");
});

it("keeps the bar controls reachable at phone width", async () => {
  await page.viewport(390, 844);
  await using screen = await render(<UsageBarControls pools={pools} />);
  await expect.element(screen.getByRole("combobox", { name: "Usage provider" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Show usage consumed" })).toBeVisible();
});

it("keeps a provider without limits selectable and says why on hover", async () => {
  localStorage.clear();
  await page.viewport(1440, 900);
  const driver = ProviderDriverKind.make("kiro");
  await using screen = await render(
    <UsageBarControls
      pools={[
        ...pools.filter((pool) => pool.driver !== driver),
        { driver, accounts: [], windows: [] },
      ]}
      notices={
        new Map([
          [
            driver,
            {
              checkedAt: "2026-12-15T12:00:00Z",
              windows: [],
              unavailable: { reason: "unsupported" as const },
            },
          ],
        ])
      }
    />,
  );
  await screen.getByRole("combobox", { name: "Usage provider" }).click();
  await page.getByRole("option", { name: "Kiro" }).click();
  await userEvent.keyboard("{Escape}");
  const unavailable = screen.getByRole("group", { name: "Kiro" }).getByText("Unavailable");
  await unavailable.hover();
  await expect.element(page.getByText("This account has no subscription limits.")).toBeVisible();
});

it("offers both plan dashboards without duplicating live Command Code limits", async () => {
  localStorage.clear();
  await page.viewport(1440, 900);
  const live = account("commandCode", [
    { kind: "monthly", label: "Monthly", id: "monthly_credits", usedPercent: 31 },
  ]);
  await using screen = await render(<UsageBarControls pools={collectLimitPools([live], NOW)} />);
  await expect.element(screen.getByText("69%")).toBeVisible();
  await screen.getByRole("combobox", { name: "Usage provider" }).click();
  expect(page.getByRole("option", { name: "Command Code" }).all()).toHaveLength(1);
  const vercel = page.getByRole("option", { name: "Vercel Token Pass" });
  expect(vercel.element().querySelector("svg polygon")).not.toBeNull();
  await vercel.click();
  await userEvent.keyboard("{Escape}");
  const selected = screen.getByRole("group", { name: "Vercel Token Pass" }).element();
  expect(selected.querySelector("svg polygon")).not.toBeNull();
  expect(selected.textContent).not.toContain("VT");
  await expect.element(screen.getByRole("button", { name: "Manage usage" })).toBeVisible();
});
