/**
 * Security Inspector over the exported manifest: the page shows exactly the
 * report's identity, counts and rows; incomplete and missing evidence is
 * shown as such; a failing check becomes a visible finding; the live
 * deployment comparison says when it does not match; a missing report is
 * an error, not an empty success.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { accessible, mockApi } from "../borrow/mock";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const shots = `${root}evidence/stages/37/screenshots/`;
mkdirSync(shots, { recursive: true });
const report = JSON.parse(
  readFileSync(`${root}client/public/security-manifest.json`, "utf8"),
);

async function serve(page: Page, body: unknown, status = 200) {
  await page.route("**/security-manifest.json", (route) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    }),
  );
}
async function network(page: Page, vault: string, policy: string) {
  await page.route("**/api/v1/network", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        data: {
          network: "preprod",
          deploymentId: "d".repeat(64),
          provider: "gateway",
          lanes: [
            {
              lane: "native",
              vaultAddress: vault,
              loanAuthPolicy: policy,
              principalUnit: null,
            },
          ],
          freshness: {
            indexedHeight: 1,
            tipHeight: 1,
            stale: false,
            staleReason: null,
          },
        },
        meta: {},
      }),
    }),
  );
}

test("the page shows the exported report exactly, including what is incomplete", async ({
  page,
}) => {
  await mockApi(page, {});
  await network(
    page,
    report.deployment.vaultAddress,
    report.deployment.loanAuthPolicy,
  );
  await page.goto("/app/security");
  await expect(page.getByTestId("tested-commit")).toHaveText(
    report.tested.commit,
  );
  await expect(page.getByTestId("blueprint-digest")).toHaveText(
    report.tested.blueprintSha256,
  );
  const s = report.summary;
  const summary = page.getByTestId("summary");
  await expect(summary).toContainText(`Pass ${s.pass} of ${s.total}`);
  await expect(summary).toContainText(`Fail ${s.fail} of ${s.total}`);
  await expect(summary).toContainText(
    `Incomplete ${s.incomplete} of ${s.total}`,
  );
  await expect(page.getByTestId("unresolved")).toHaveText(
    String(s.unresolvedCriticalOrHigh),
  );
  await expect(page.getByTestId("code-match")).toContainText(
    "Matches: vault and policy this app reads",
  );
  await expect(page.getByTestId("budget-summary")).toContainText(
    `${report.budgets.measured} measured transactions`,
  );
  const rows = page.locator("[data-tid]");
  await expect(rows).toHaveCount(50);
  for (const t of report.tests)
    await expect(page.locator(`[data-tid="${t.id}"]`)).toHaveAttribute(
      "data-result",
      t.result,
    );
  await page.getByLabel("Not passing", { exact: true }).check();
  await expect(rows).toHaveCount(s.total - s.pass);
  await page.getByLabel("Contract-critical", { exact: true }).check();
  await expect(rows).toHaveCount(s.contractCritical);
  await page.getByLabel("All", { exact: true }).check();

  const t07 = page.locator('[data-tid="T07"]');
  await t07.getByRole("button").click();
  await expect(t07.getByRole("button")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  const expected = report.tests.find(
    (t: { id: string }) => t.id === "T07",
  ).checks;
  await expect(t07.locator("li")).toHaveCount(expected.length);
  await expect(t07).toContainText(
    "t07_t08_exact_principal_asset_amount_and_payee_and_lender_refund",
  );
  // Long step names and transaction references wrap inside their cards.
  const spilled = await page.evaluate(() =>
    Array.from(document.querySelectorAll("main li, main p"))
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => (el.textContent ?? "").slice(0, 60)),
  );
  expect(spilled, "text that overflows its box").toEqual([]);
  await page.screenshot({ path: `${shots}inspector.png`, fullPage: true });
  await accessible(page);
});

test("a failing check becomes a critical finding and a changed deployment is flagged", async ({
  page,
}) => {
  const broken = structuredClone(report);
  const t = broken.tests.find((x: { id: string }) => x.id === "T22");
  t.result = "fail";
  t.checks[0].result = "fail";
  broken.summary.fail = 1;
  broken.summary.pass -= 1;
  broken.summary.unresolvedCriticalOrHigh = 1;
  broken.findings = [
    {
      test: "T22",
      severity: "critical",
      summary: "A check for T22 did not hold.",
    },
  ];
  broken.code.deploymentBlueprintMatchesTested = false;
  await mockApi(page, {});
  await network(page, "addr_test1wsomethingelse0000000000000", "f".repeat(56));
  await serve(page, broken);
  await page.goto("/app/security");
  await expect(page.locator('[data-tid="T22"]')).toHaveAttribute(
    "data-result",
    "fail",
  );
  await expect(page.getByTestId("findings")).toContainText("critical");
  await expect(page.getByTestId("unresolved")).toHaveText("1");
  const match = page.getByTestId("code-match");
  await expect(match).toContainText(
    "Does not match: deployment blueprint digest",
  );
  await expect(match).toContainText(
    "Does not match: vault and policy this app reads",
  );
  await page.screenshot({
    path: `${shots}inspector-failing.png`,
    fullPage: true,
  });
  await accessible(page);
});

test("a missing report is an error with retry, not an empty success", async ({
  page,
}) => {
  await mockApi(page, {});
  await serve(page, { error: "not found" }, 404);
  await page.goto("/app/security");
  await expect(page.getByText("Security report unavailable")).toBeVisible();
  await expect(page.locator("[data-tid]")).toHaveCount(0);
  await page.screenshot({ path: `${shots}inspector-missing.png` });
});
