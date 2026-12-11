/**
 * Risk Lab against the independent golden vectors of
 * tests/risk/golden.py: every scenario typed in, every slider driven by the
 * keyboard, every output and chart table compared exactly (12 places);
 * zero/debt limits, high/low prices, 0 and 3 providers, precision, bound
 * errors, warnings, and the separation of chain data from model inputs.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fromBaseUnits } from "@cushionlend/shared";
import { expect, type Page, test } from "@playwright/test";
import { Decimal } from "decimal.js";
import golden from "../../risk/golden.json" with { type: "json" };
import { accessible, loanView, mockApi } from "../borrow/mock";

const evidence = fileURLToPath(
  new URL("../../../evidence/stages/33/", import.meta.url),
);
const shots = `${evidence}screenshots/`;
mkdirSync(shots, { recursive: true });

type Scenario = (typeof golden.scenarios)[number];
const byName = (name: string) =>
  golden.scenarios.find((s) => s.name === name) as Scenario;
const fixed = (v: string | null) =>
  v === null || v === "null"
    ? "null"
    : new Decimal(v).toFixed(12, Decimal.ROUND_HALF_EVEN);
const pct = (fraction: string) => new Decimal(fraction).times(100).toFixed();

async function enter(page: Page, s: Scenario["input"]) {
  const d = s.assetDecimals;
  const fill = (id: string, v: string) =>
    page.locator(`[data-input="${id}"]`).fill(v);
  await fill("decimals", String(d));
  await fill("principal", fromBaseUnits(BigInt(s.principal), d));
  await fill("debt", fromBaseUnits(BigInt(s.debt), d));
  await fill("collateralAda", fromBaseUnits(BigInt(s.collateralLovelace), 6));
  await fill("adaPrice", s.adaPrice);
  await fill("tokenPrice", s.tokenPrice);
  await fill("haircut", pct(s.haircut));
  await fill("probability", pct(s.defaultProbability));
  await page
    .locator(`input[name="protector-count"][value="${s.protectors.length}"]`)
    .check();
  for (const [n, p] of s.protectors.entries()) {
    await fill(`reserve-${n}`, fromBaseUnits(BigInt(p.remainingReserve), d));
    await fill(`premium-${n}`, fromBaseUnits(BigInt(p.premium), d));
    await fill(`costs-${n}`, p.costs);
  }
}

/** Every output on screen against the golden point, exactly. */
async function expectPoint(page: Page, s: Scenario) {
  const flat: [string, string | null][] = [
    ["debtValue", s.point.debtValue],
    ...(["unprotected", "protected"] as const).flatMap((k) =>
      (["recovered", "shortfall", "coverage"] as const).map(
        (f) => [`${k}.${f}`, s.point[k][f]] as [string, string | null],
      ),
    ),
    ["protected.overRecovery", s.point.protected.overRecovery],
    ...Object.entries(s.point.lender).map(
      ([k, v]) => [`lender.${k}`, v] as [string, string | null],
    ),
    ["strategicDefaultPrice", s.point.strategicDefaultPrice],
    ["overRecoveryPrice", s.point.overRecoveryPrice],
    ...s.point.protectors.flatMap((p, n) =>
      Object.entries(p).map(
        ([k, v]) => [`protectors.${n}.${k}`, v] as [string, string | null],
      ),
    ),
  ];
  await expect(page.locator("[data-out]").first()).toBeVisible();
  const shown = await page
    .locator("[data-out]")
    .evaluateAll((els) =>
      Object.fromEntries(
        els.map((e) => [
          e.getAttribute("data-out"),
          e.getAttribute("data-value"),
        ]),
      ),
    );
  expect(Object.keys(shown).length).toBe(flat.length);
  for (const [id, value] of flat)
    expect(fixed(shown[id] ?? "missing"), `${s.name} ${id}`).toBe(fixed(value));
  return flat.length;
}

async function table(page: Page, id: string) {
  return page
    .locator(`table[data-chart="${id}"] tbody tr`)
    .evaluateAll((rows) =>
      rows.map((r) =>
        Object.fromEntries(
          Array.from(r.querySelectorAll("[data-key]")).map((c) => [
            c.getAttribute("data-key"),
            c.getAttribute("data-value"),
          ]),
        ),
      ),
    );
}

async function expectCharts(page: Page, s: Scenario) {
  const recovery = await table(page, "recovery");
  expect(recovery.length).toBe(s.recovery.length);
  s.recovery.forEach((row, n) => {
    for (const [k, v] of Object.entries(row))
      expect(
        fixed(recovery[n]?.[k] ?? "missing"),
        `${s.name} recovery ${n} ${k}`,
      ).toBe(fixed(v));
  });
  const payoff = await table(page, "payoff");
  expect(payoff.length).toBe(s.payoff.length);
  s.payoff.forEach((row, n) => {
    for (const [k, v] of Object.entries(row))
      expect(
        fixed(payoff[n]?.[k] ?? "missing"),
        `${s.name} payoff ${n} ${k}`,
      ).toBe(fixed(v));
  });
  const recovered = await table(page, "recovered");
  expect(recovered.map((r) => fixed(r.value ?? null))).toEqual(
    [
      s.point.debtValue,
      s.point.unprotected.recovered,
      s.point.protected.recovered,
    ].map(fixed),
  );
  return recovery.length * 2 + payoff.length * 3 + 3;
}

test.beforeEach(async ({ page }) => {
  await mockApi(page, {});
});

test("every golden scenario typed in matches every output and chart", async ({
  page,
}) => {
  await page.goto("/app/risk");
  const vector: { name: string; outputs: number; chartValues: number }[] = [];
  for (const s of golden.scenarios) {
    await enter(page, s.input);
    await expect(page.getByTestId("input-errors")).toHaveCount(0);
    const outputs = await expectPoint(page, s);
    const chartValues = await expectCharts(page, s);
    vector.push({ name: s.name, outputs, chartValues });
    if (
      [
        "baseline",
        "no-providers",
        "three-providers-at-debt-limit",
        "precision",
      ].includes(s.name)
    )
      await page.screenshot({
        path: `${shots}scenario-${s.name}.png`,
        fullPage: true,
      });
  }
  writeFileSync(
    `${evidence}scenario-vectors.json`,
    `${JSON.stringify({ source: "tests/risk/golden.py (Python decimal, 50 digits)", comparedAtPlaces: 12, scenarios: vector }, null, 2)}\n`,
  );
});

test("every slider moves by keyboard and lands on the golden figures", async ({
  page,
}) => {
  await page.goto("/app/risk");
  const base = byName("baseline");
  await expectPoint(page, base);
  const slider = (id: string) => page.locator(`[data-slider="${id}"]`);
  const value = (id: string) => page.locator(`[data-input="${id}"]`);
  const reset = () =>
    page.getByRole("button", { name: "Reset to the example" }).click();

  await slider("probability").focus();
  await page.keyboard.press("ArrowRight");
  await expect(value("probability")).toHaveValue("5.5");
  await page.keyboard.press("End");
  await expect(value("probability")).toHaveValue("100");
  await expectPoint(page, byName("certain-default"));
  await page.keyboard.press("Home");
  await expectPoint(page, byName("never-default"));

  for (const [id, key, scenario] of [
    ["haircut", "End", "full-haircut"],
    ["adaPrice", "Home", "zero-ada-price"],
    ["collateralAda", "Home", "no-collateral"],
  ] as const) {
    await reset();
    await slider(id).focus();
    await page.keyboard.press(key);
    await expectPoint(page, byName(scenario));
  }
  await reset();
  await page.locator('input[name="protector-count"][value="1"]').focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("no-protectors")).toBeVisible();
  await expectPoint(page, byName("no-providers"));

  // Every remaining slider changes its exact text value by one step.
  await reset();
  for (const [id, from, to] of [
    ["principal", "100", "101"],
    ["debt", "105", "106"],
    ["tokenPrice", "0.1", "0.11"],
    ["termDays", "30", "31"],
    ["reserve-0", "40", "41"],
    ["premium-0", "2", "3"],
    ["costs-0", "0", "0.01"],
  ] as const) {
    await expect(value(id)).toHaveValue(from);
    await slider(id).focus();
    await page.keyboard.press("ArrowRight");
    await expect(value(id)).toHaveValue(to);
  }
  await accessible(page);
});

test("limits, warnings and errors are stated, never clamped", async ({
  page,
}) => {
  await page.goto("/app/risk");
  await enter(page, byName("high-ada-price").input);
  await expect(page.locator('[data-warning="over-recovery"]')).toContainText(
    "no surplus is returned to the borrower",
  );
  await enter(page, byName("zero-ada-price").input);
  await expect(
    page.locator('[data-warning="strategic-default"]'),
  ).toContainText("may rationally choose to default");
  await page.screenshot({ path: `${shots}warnings.png`, fullPage: true });
  await enter(page, byName("certain-default").input);
  await expect(
    page.locator('[data-warning="protector-1-negative"]'),
  ).toBeVisible();
  await enter(page, byName("zero-debt").input);
  await expect(page.locator('[data-warning="zero-debt"]')).toBeVisible();
  await expect(page.locator('[data-out="protected.coverage"]')).toHaveText(
    "n/a",
  );

  await enter(page, byName("baseline").input);
  await page.locator('[data-input="reserve-0"]').fill("106");
  await expect(page.getByTestId("bounds-error")).toContainText(
    "Reserves cannot exceed the remaining debt",
  );
  await expect(page.locator("[data-out]")).toHaveCount(0);
  await page.locator('[data-input="reserve-0"]').fill("40");
  await page.locator('[data-input="principal"]').fill("1.5");
  await expect(page.getByText("At most 0 decimal places.")).toBeVisible();
  await page.locator('[data-input="principal"]').fill("-1");
  await expect(page.getByTestId("input-errors")).toBeVisible();
  await expect(page.locator("[data-out]")).toHaveCount(0);
  await page.locator('[data-input="principal"]').fill("100");
  await page.locator('[data-input="haircut"]').fill("101");
  await expect(page.getByText("At most 100.")).toBeVisible();
  await page.screenshot({ path: `${shots}input-errors.png`, fullPage: true });
  await page.locator('[data-input="haircut"]').fill("5");
  await expectPoint(page, byName("baseline"));
  await expect(page.locator(".recharts-line")).toHaveCount(5);
  await expect(page.locator(".recharts-pie-sector")).toHaveCount(2);
  await expect(page.getByTestId("disclosures")).toContainText("Over-recovery");
  await accessible(page);
});

test("chain data is shown apart and only seeds the model on request", async ({
  page,
}) => {
  const loan = loanView({ borrower: "2".repeat(56) });
  await mockApi(page, {
    loans: { [loan.loanId]: { loan, transitions: [], successor: null } },
  });
  await page.goto(`/app/risk?loan=${loan.loanId}`);
  const chain = page.getByTestId("chain-data");
  await expect(chain).toContainText("(chain data)");
  await expect(chain).toContainText(`remaining debt ${loan.remainingDebt}`);
  await expect(page.locator('[data-input="debt"]')).toHaveValue("105");
  await chain
    .getByRole("button", { name: "Start the model from this agreement" })
    .click();
  await expect(page.locator('[data-input="debt"]')).toHaveValue(
    loan.remainingDebt,
  );
  await expect(page.locator('[data-input="collateralAda"]')).toHaveValue(
    String(Number(loan.remainingCollateralLovelace) / 1e6),
  );
  await expect(page.getByTestId("scenario-badge")).toHaveText(
    "Scenario — not on chain",
  );
  await accessible(page);
  await page.screenshot({ path: `${shots}chain-seeded.png`, fullPage: true });
});
