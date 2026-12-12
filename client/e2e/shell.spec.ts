import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

// The Preprod ledger attacks the Security page reports, read from the
// same exported manifest the page shows, so a new run cannot stale the test.
const manifest = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../public/security-manifest.json", import.meta.url)),
    "utf8",
  ),
) as {
  preprodLedgerRuns: { attacks: number; rejectedInPhase2: number }[];
};
const ledgerAttacks = manifest.preprodLedgerRuns.reduce(
  (n, r) => n + r.attacks,
  0,
);

const shots = fileURLToPath(
  new URL("../../evidence/stages/23/screenshots", import.meta.url),
);

// Colours are read once the app's finite motion has finished: text halfway
// through a fade would read as low contrast. Endless decoration is ignored.
async function settled(page: Page) {
  await page
    .waitForFunction(
      () =>
        document
          .getAnimations()
          .every(
            (a) =>
              a.playState !== "running" ||
              a.effect?.getComputedTiming().iterations ===
                Number.POSITIVE_INFINITY,
          ) &&
        Array.from(document.querySelectorAll(".route-enter")).every(
          (e) => Number(getComputedStyle(e).opacity) === 1,
        ),
      undefined,
      { timeout: 5_000 },
    )
    .catch(() => {});
}

async function expectAccessible(page: Page) {
  await settled(page);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    result.violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    ),
  ).toEqual([]);
}

test("landing page renders the thesis, roles, risks and testnet badge", async ({
  page,
}, info) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "CushionLend Shield",
  );
  await expect(
    page.getByRole("link", { name: /^Cardano Preprod, network settings$/ }),
  ).toBeVisible();
  await expect(page.getByTestId("home-hero")).toContainText(
    "A non-custodial lending, borrowing, and protection protocol",
  );
  for (const name of [
    "Features",
    "Documentation",
    "Security",
    "Protocol Status",
  ])
    await expect(
      page.getByRole("heading", { level: 2, name, exact: true }),
    ).toBeAttached();
  await expect(
    page.getByRole("heading", { name: "Three roles, one agreement" }),
  ).toBeAttached();
  await expect(
    page.getByRole("heading", { name: "Protocol risks" }),
  ).toBeAttached();
  await expect(page.getByText("Testnet only.")).toBeAttached();
  // Each section previews a page of its own.
  await expect(
    page.getByRole("link", { name: /Security Overview/ }),
  ).toHaveAttribute("href", "/security");
  // The connect buttons open the wallet panel.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page
    .getByRole("button", { name: "Connect Wallet", exact: true })
    .first()
    .click();
  await expect(page.getByRole("dialog", { name: "Wallet" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await expectAccessible(page);
  await page.screenshot({
    path: `${shots}/landing-${info.project.name}.png`,
    fullPage: true,
  });
  // The design's frame: 1672 × 941.
  if (info.project.name === "desktop")
    await page.setViewportSize({ width: 1672, height: 941 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({
    path: fileURLToPath(
      new URL(
        `../../design/screenshots/home-${info.project.name}-viewport.png`,
        import.meta.url,
      ),
    ),
  });
});

test("public pages: features, documentation, security and protocol status", async ({
  page,
}, info) => {
  const nav = page.getByRole("navigation", { name: "Site" });
  await page.goto("/");
  // The nav opens each page and marks it current.
  await nav.getByRole("link", { name: "Documentation" }).click();
  await expect(page).toHaveURL(/\/documentation$/);
  await expect(
    nav.getByRole("link", { name: "Documentation" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Documentation",
  );
  const library = page.getByTestId("docs-library");
  await expect(library.locator("[data-category]")).toHaveCount(5);
  await expect(library.locator("[data-category] li")).toHaveCount(26);
  await expect(page.getByTestId("docs-record")).toContainText("26 documents");
  await expectAccessible(page);
  await page.screenshot({
    path: `${shots}/public-documentation-${info.project.name}.png`,
    fullPage: true,
  });

  await nav.getByRole("link", { name: "Security" }).click();
  await expect(page).toHaveURL(/\/security$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Security");
  await expect(page.getByTestId("security-record")).toContainText("50 / 50");
  await expect(page.getByTestId("security-record")).toContainText(
    `${ledgerAttacks} / ${ledgerAttacks}`,
  );
  await expect(
    page.getByTestId("security-catalogue").locator("tbody tr"),
  ).toHaveCount(50);
  await expect(page.getByTestId("security-runs").locator("li")).toHaveCount(
    manifest.preprodLedgerRuns.length,
  );
  await expect(
    page.getByRole("heading", { name: "Protocol risks" }),
  ).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({
    path: `${shots}/public-security-${info.project.name}.png`,
    fullPage: true,
  });

  await nav.getByRole("link", { name: "Protocol Status" }).click();
  await expect(page).toHaveURL(/\/protocol-status$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Protocol Status",
  );
  await expect(
    page.getByTestId("status-checks").locator("[data-check]"),
  ).toHaveCount(6);
  await expect(
    page.getByTestId("status-checks").locator('[data-state="checking"]'),
  ).toHaveCount(0);
  await expect(
    page.getByTestId("status-scripts").locator("[data-contract]"),
  ).toHaveCount(16);
  await expectAccessible(page);
  await page.screenshot({
    path: `${shots}/public-status-${info.project.name}.png`,
    fullPage: true,
  });

  // Features sits behind the nav's menu.
  await nav.getByRole("button", { name: "Features" }).click();
  await page.getByRole("link", { name: "All features" }).click();
  await expect(page).toHaveURL(/\/features$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Features");
  for (const [group, count] of [
    ["markets", 4],
    ["tools", 5],
    ["account", 4],
    ["developer", 3],
  ] as const)
    await expect(
      page.getByTestId(`features-${group}`).locator("li"),
    ).toHaveCount(count);
  await page.getByRole("link", { name: "How It Works" }).click();
  await expect(page).toHaveURL(/\/features#how$/);
  await expect(
    page.getByRole("heading", { name: "Three roles, one agreement" }),
  ).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectAccessible(page);
  await page.screenshot({
    path: `${shots}/public-features-${info.project.name}.png`,
    fullPage: true,
  });
  if (info.project.name === "desktop") {
    await page.setViewportSize({ width: 1672, height: 941 });
    for (const path of [
      "/features",
      "/documentation",
      "/security",
      "/protocol-status",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(800);
      await page.screenshot({
        path: fileURLToPath(
          new URL(
            `../../design/screenshots/public${path.replace("/", "-")}-desktop-viewport.png`,
            import.meta.url,
          ),
        ),
      });
    }
  }
});

test("application shell shows live service health and a read-only dashboard", async ({
  page,
}, info) => {
  await page.goto("/app");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /^Good (morning|afternoon|evening)$/,
  );
  await expect(page.getByTestId("provider-health")).toHaveText(
    "Service online · koios",
  );
  // Without a wallet nothing personal is shown, only a prompt to connect.
  await expect(page.getByText("Read-only view.")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(
    /₳|ADA \d|tUSDM \d|\d tUSDM|\d+\.\d+%/,
  );
  await expectAccessible(page);
  await page.screenshot({
    path: `${shots}/app-${info.project.name}.png`,
    fullPage: true,
  });
});

test("navigation is keyboard reachable on desktop and through the sheet on mobile", async ({
  page,
}, info) => {
  await page.goto("/app");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
  if (info.project.name === "mobile") {
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav).toBeHidden();
    await page.getByRole("button", { name: "Open navigation" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expectAccessible(page);
    await page.screenshot({ path: `${shots}/mobile-nav-open.png` });
    await dialog.getByRole("link", { name: "Risk Lab" }).click();
    await expect(dialog).toBeHidden();
  } else {
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Risk Lab" })
      .click();
  }
  await expect(page).toHaveURL(/\/app\/risk$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Risk Lab");
});

test("wrong-network server state blocks with an explicit banner", async ({
  page,
}, info) => {
  await page.route("**/health", (route) =>
    route.fulfill({
      json: {
        ok: true,
        data: { status: "ok", network: "devnet", provider: "yaci" },
        meta: {
          network: "devnet",
          asOf: "",
          stale: false,
          requestId: "fixture-0001",
        },
      },
    }),
  );
  await page.goto("/app");
  await expect(page.getByTestId("wrong-network")).toContainText(
    "Wrong network",
  );
  await expect(page.getByTestId("provider-health")).toHaveText(
    "Network mismatch",
  );
  await expectAccessible(page);
  await page.screenshot({
    path: `${shots}/wrong-network-${info.project.name}.png`,
  });
});

test("service outage is reported rather than hidden", async ({ page }) => {
  await page.route("**/health", (route) => route.abort());
  await page.goto("/app");
  await expect(page.getByTestId("provider-health")).toHaveText(
    "Service unavailable",
    { timeout: 15_000 },
  );
});

test("a failed network check is shown, never an endless loading screen", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/v1/network", (route) => {
    calls++;
    return route.fulfill({
      status: 429,
      headers: { "Retry-After": "60" },
      json: {
        ok: false,
        error: {
          code: "RATE_LIMITED",
          message: "Too many requests.",
          retryable: true,
          requestId: "fixture-0002",
        },
      },
    });
  });
  await page.goto("/app/analytics");
  const alert = page.getByRole("alert").filter({
    hasText: "Chain data is unavailable",
  });
  await expect(alert).toContainText("limiting requests from this device");
  const before = calls;
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => calls).toBeGreaterThan(before);
  await expectAccessible(page);
});

test("unknown routes recover safely without internals", async ({ page }) => {
  await page.goto("/app/does-not-exist");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Page not found",
  );
  await expect(page.locator("body")).not.toContainText(
    /stack|at \w+ \(|node_modules/i,
  );
  await expectAccessible(page);
});

test("an invalid public configuration shows the missing-config screen", async ({
  page,
}, info) => {
  await page.goto("http://127.0.0.1:4174/app");
  await expect(page.getByTestId("config-error")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("VITE_APP_NETWORK");
  await expectAccessible(page);
  await page.screenshot({
    path: `${shots}/missing-config-${info.project.name}.png`,
  });
});
