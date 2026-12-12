/**
 * The lender's offer ladder on the Lend screen and the borrower's
 * repayment planner on an agreement page. Both are plans: a ladder rung
 * opens the offer form prefilled and builds nothing, and an instalment
 * opens the repay screen with its amount. API and wallet are mocked; the
 * planner reads ledger time from the mocked tip.
 */
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { accessible, connect, freshness, loanView, ok } from "../borrow/mock";
import { TestWallet } from "../wallet/harness";
import { DAY, id, setup } from "./scene";

/** The fixed test wallet's payment key (the same seed `setup` installs). */
const walletKey = () =>
  Buffer.from(
    new TestWallet("7".repeat(64), "http://127.0.0.1:9/").keyHash,
  ).toString("hex");

/** Count the build requests: planning must never build or sign. */
async function countBuilds(page: Page) {
  const builds: string[] = [];
  await page.route("**/api/v1/build/**", (route) => {
    builds.push(route.request().url());
    return route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({ ok: false }),
    });
  });
  return builds;
}

/* ---------------------------------------------------------------- ladder */

test("ladder: a total split into rungs, each opened in the offer form for its own review", async ({
  page,
}) => {
  await setup(page);
  const builds = await countBuilds(page);
  await page.goto("/app/market/new");
  await connect(page);

  const ladder = page.getByTestId("offer-ladder");
  await expect(
    ladder.getByRole("heading", { name: "Plan a ladder" }),
  ).toBeVisible();
  // The defaults: 3,000 tUSDM at 8% a year over 7, 30 and 90 days, 300 ADA.
  const rungs = ladder
    .getByRole("list", { name: "Ladder rungs" })
    .getByRole("listitem");
  await expect(rungs).toHaveCount(3);
  const field = (n: number, f: string) =>
    rungs.nth(n).locator(`[data-field="${f}"]`);
  for (const [n, interest] of [
    [0, "2 tUSDM"],
    [1, "7 tUSDM"],
    [2, "20 tUSDM"],
  ] as const) {
    await expect(field(n, "principal")).toHaveText("1,000 tUSDM");
    await expect(field(n, "interest")).toHaveText(interest);
    await expect(field(n, "collateral")).toHaveText("100 ADA");
  }
  await expect(rungs.nth(0)).toContainText("Rung 1 · 7 days");
  await expect(rungs.nth(2)).toContainText("8% a year");
  const totals = ladder.getByTestId("ladder-totals");
  await expect(totals.locator('[data-field="principal"]')).toHaveText(
    "3,000 tUSDM",
  );
  await expect(totals.locator('[data-field="interest"]')).toHaveText(
    "29 tUSDM",
  );
  await expect(totals.locator('[data-field="repay"]')).toHaveText(
    "3,029 tUSDM",
  );

  // An uneven total, weighted to the shorter rungs: still exact.
  await ladder.getByLabel("Ladder total (tUSDM)").fill("1001");
  await ladder.getByLabel("Split", { exact: true }).selectOption("shorter");
  await ladder.getByLabel("Rate basis").selectOption("term");
  await ladder.getByLabel("Target rate (%)").fill("2.5");
  await expect(field(0, "principal")).toHaveText("500 tUSDM");
  await expect(field(1, "principal")).toHaveText("334 tUSDM");
  await expect(field(2, "principal")).toHaveText("167 tUSDM");
  await expect(totals.locator('[data-field="principal"]')).toHaveText(
    "1,001 tUSDM",
  );
  await expect(field(0, "interest")).toHaveText("13 tUSDM");

  // A rate of its own for one rung.
  await ladder.getByLabel("Set a different rate for each rung").check();
  await ladder.getByLabel("Rate for rung 1 (%)").fill("4");
  await expect(field(0, "interest")).toHaveText("20 tUSDM");
  await expect(rungs.nth(0)).toContainText("4% for the term");

  // A total too small for the rungs is refused, with the reason.
  await ladder.getByLabel("Ladder total (tUSDM)").fill("2");
  await expect(ladder.getByTestId("ladder-problem")).toHaveText(
    "A total of 2 cannot give 3 offers of at least 1 each.",
  );
  await expect(rungs).toHaveCount(0);

  // Custom rungs: four, a week apart.
  await ladder.getByLabel("Ladder total (tUSDM)").fill("2000");
  await ladder.getByLabel("Set a different rate for each rung").uncheck();
  await ladder.getByLabel("Split", { exact: true }).selectOption("even");
  await ladder.getByLabel("Rungs", { exact: true }).selectOption("custom");
  await ladder.getByLabel("How many").fill("4");
  await ladder.getByLabel("First (days)").fill("7");
  await ladder.getByLabel("Spacing (days)").fill("7");
  await expect(rungs).toHaveCount(4);
  await expect(rungs.nth(3)).toContainText("Rung 4 · 28 days");
  await expect(field(3, "principal")).toHaveText("500 tUSDM");
  await expect(field(3, "collateral")).toHaveText("75 ADA");
  await accessible(page);

  // Rung 2 opens in the offer form, filled in for review; nothing is built.
  await rungs
    .nth(1)
    .getByRole("link", { name: "Open in the offer form rung 2" })
    .click();
  await expect(page).toHaveURL(
    /\/app\/market\/new\?principal=500&interest=13&days=14&collateral=75&from=ladder&rung=2-of-4$/,
  );
  const form = page.getByRole("form", { name: "Offer terms" });
  await expect(form.getByLabel(/^Principal/)).toHaveValue("500");
  await expect(page.locator('input[name="interest"]')).toHaveValue("13");
  await expect(form.getByLabel(/^Term/)).toHaveValue("14");
  await expect(form.getByRole("combobox", { name: "Unit" })).toHaveValue(
    "days",
  );
  await expect(page.locator('input[name="collateralAda"]')).toHaveValue("75");
  await expect(page.getByTestId("ladder-draft")).toContainText(
    "Rung 2 of 4 from your ladder.",
  );
  await expect(page.getByTestId("ladder-draft")).toContainText(
    "Nothing is sent until you review and sign this one offer in your wallet.",
  );
  await expect(page.getByTestId("assistant-draft")).toHaveCount(0);
  await expect(page.getByTestId("offer-summary")).toContainText(
    "You lend 500 tUSDM for 14 days at 2.60%",
  );
  await expect(rungs.nth(1)).toContainText("Opened");

  // The next rung replaces the form's terms.
  await rungs
    .nth(2)
    .getByRole("link", { name: "Open in the offer form rung 3" })
    .click();
  await expect(form.getByLabel(/^Principal/)).toHaveValue("500");
  await expect(form.getByLabel(/^Term/)).toHaveValue("21");
  await expect(page.getByTestId("ladder-draft")).toContainText(
    "Rung 3 of 4 from your ladder.",
  );
  expect(builds).toEqual([]);
  await accessible(page);
});

/* --------------------------------------------------------------- planner */

const unfold = (ics: string) => ics.replace(/\r\n /g, "").split("\r\n");
const icsDate = (ms: number) =>
  `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
const when = (ms: number) =>
  `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** Pick a number of payments by its visible chip (the radio is visually hidden). */
async function choose(group: Locator, n: number) {
  await group.getByText(String(n), { exact: true }).click();
  await expect(
    group.getByRole("radio", { name: String(n), exact: true }),
  ).toBeChecked();
}

/** The wallet's own agreement: 1,050 owed of 1,050, 20 ADA locked. */
async function ownLoan(page: Page, maturity: number) {
  const loanId = id("b0a7");
  const loan = loanView({
    id: loanId,
    borrower: walletKey(),
    debt: 1050n,
    collateral: 20_000_000n,
    startedAtMs: BigInt(Date.now() - 5 * DAY),
    maturityMs: BigInt(maturity),
  });
  await page.route(`**/api/v1/loans/${loanId}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ok({ loan, transitions: [], successor: null, freshness: freshness() }),
      ),
    }),
  );
  return loanId;
}

test("planner: the remaining debt in instalments before maturity, a calendar file and pay links", async ({
  page,
}) => {
  await setup(page);
  const builds = await countBuilds(page);
  // A whole minute, 30 days ahead: the last payment is due a day before.
  const maturity = (Math.floor(Date.now() / 60_000) + 30 * 24 * 60) * 60_000;
  const loanId = await ownLoan(page, maturity);
  await page.goto(`/app/loans/${loanId}`);
  await connect(page);

  const plan = page.getByTestId("repayment-plan");
  await expect(
    plan.getByRole("heading", { name: "Plan repayments" }),
  ).toBeVisible();
  const group = plan.getByRole("group", { name: "Number of payments" });
  await expect(group.getByRole("radio")).toHaveCount(5);
  await expect(
    group.getByRole("radio", { name: "3", exact: true }),
  ).toBeChecked();

  const rows = plan
    .getByRole("list", { name: "Proposed payments" })
    .getByRole("listitem");
  await expect(rows).toHaveCount(3);
  const cell = (n: number, f: string) =>
    rows.nth(n).locator(`[data-field="${f}"]`);
  const expected = [
    ["350 tUSDM", "700 tUSDM", "13.333334 ADA", "partial"],
    ["350 tUSDM", "350 tUSDM", "6.666667 ADA", "partial"],
    ["350 tUSDM", "0 tUSDM", "0.000000 ADA", "full"],
  ] as const;
  for (const [n, [amount, after, collateral, kind]] of expected.entries()) {
    await expect(cell(n, "amount")).toHaveText(amount);
    await expect(cell(n, "debt-after")).toHaveText(after);
    await expect(cell(n, "collateral-after")).toHaveText(collateral);
    await expect(rows.nth(n)).toHaveAttribute("data-kind", kind);
  }
  await expect(rows.nth(2)).toContainText("Final, in full");
  await expect(cell(2, "due")).toHaveText(when(maturity - DAY));
  await expect(plan.getByTestId("plan-total")).toContainText(
    "3 payments totalling 1,050 tUSDM, the whole remaining debt. The last is due 1 day before maturity",
  );

  // Pay links: the partial ones carry their amount; the last repays in full.
  await expect(
    rows.nth(0).getByRole("link", { name: "Pay this instalment 1 of 3" }),
  ).toHaveAttribute(
    "href",
    `/app/loans/${loanId}/repay?mode=partial&amount=350`,
  );
  await expect(
    rows.nth(2).getByRole("link", { name: "Pay this instalment 3 of 3" }),
  ).toHaveAttribute("href", `/app/loans/${loanId}/repay`);

  // The calendar file: one event per payment.
  const add = plan.getByRole("button", { name: "Add schedule to calendar" });
  await expect(add).toHaveAccessibleDescription(
    "An .ics file with one event per payment, each with an alert a day before.",
  );
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    add.click(),
  ]);
  expect(download.suggestedFilename()).toBe(
    `cushionlend-loan-${loanId.slice(0, 8)}-repayment-plan.ics`,
  );
  const ics = readFileSync(await download.path(), "utf8");
  const lines = unfold(ics);
  expect(lines[0]).toBe("BEGIN:VCALENDAR");
  expect(lines.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(3);
  expect(lines.filter((l) => l.startsWith("DTSTART:")).at(-1)).toBe(
    `DTSTART:${icsDate(maturity - DAY)}`,
  );
  const origin = new URL(page.url()).origin;
  expect(lines).toContain(
    `URL:${origin}/app/loans/${loanId}/repay?mode=partial&amount=350`,
  );
  expect(lines).toContain(`URL:${origin}/app/loans/${loanId}/repay`);
  expect(lines).toContain(
    `SUMMARY:CushionLend loan ${loanId.slice(0, 8)}: payment 1 of 3\\, 350 tUSDM`,
  );

  // Two or six payments: amounts still sum to the debt.
  await choose(group, 2);
  await expect(rows).toHaveCount(2);
  await expect(cell(0, "amount")).toHaveText("525 tUSDM");
  await expect(cell(1, "amount")).toHaveText("525 tUSDM");
  await choose(group, 6);
  await expect(rows).toHaveCount(6);
  await expect(cell(5, "amount")).toHaveText("175 tUSDM");
  await expect(cell(5, "debt-after")).toHaveText("0 tUSDM");
  await accessible(page);

  // The first instalment opens the repay screen with its amount.
  await choose(group, 3);
  await rows
    .nth(0)
    .getByRole("link", { name: "Pay this instalment 1 of 3" })
    .click();
  await expect(page).toHaveURL(
    `/app/loans/${loanId}/repay?mode=partial&amount=350`,
  );
  await expect(page.locator('input[name="payment"]')).toHaveValue("350");
  expect(builds).toEqual([]);

  // Not the borrower: no planner.
  await page.goto(`/app/loans/${id("3482")}`);
  await expect(page.getByTestId("loan-page")).toBeVisible();
  await expect(page.getByTestId("repayment-plan")).toHaveCount(0);
});

test("planner: too little time for many payments says so; fewer fit", async ({
  page,
}) => {
  await setup(page);
  const loanId = await ownLoan(page, Date.now() + 30 * 60_000);
  await page.goto(`/app/loans/${loanId}`);
  await connect(page);
  const plan = page.getByTestId("repayment-plan");
  await expect(plan.getByTestId("plan-problem")).toHaveText(
    "Too little time is left before maturity for 3 payments at least 10 minutes apart; choose fewer.",
  );
  await choose(plan.getByRole("group", { name: "Number of payments" }), 2);
  await expect(plan.getByTestId("plan-problem")).toHaveCount(0);
  await expect(
    plan.getByRole("list", { name: "Proposed payments" }).getByRole("listitem"),
  ).toHaveCount(2);
  await accessible(page);
});
