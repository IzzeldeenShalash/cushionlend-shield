/**
 * Explorer and analytics against the live Preprod index: the analytics page shows exactly
 * the API's figures, and the API's agreement counts equal an independent
 * recount straight from the MongoDB index; the explorer resolves a real
 * secondary-market sale and agreement with Preprod links; the credit
 * passport counts the position-sale borrower's agreements. Read-only: no wallet, no funds.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { MongoClient } from "mongodb";

const evidence = fileURLToPath(
  new URL("../../../evidence/stages/32/", import.meta.url),
);
const shots = `${evidence}screenshots/real/`;
mkdirSync(shots, { recursive: true });

const API = "http://127.0.0.1:4011/api/v1";
const PREPROD = "https://preprod.cardanoscan.io/";
// Confirmed in the real position-sale run (evidence/stages/31/real-chain.json).
const SALE_TX =
  "99798aae14c00c93404402a31c6f536a84957be58c50f88d15e3c5abff6dc2de";
const SOLD_LOAN =
  "501b21132bdc6394cdf95ff70192bb8b4ef38f3521949cd4bed63008b8c8f590";
const BORROWER =
  "addr_test1vql92mt7hmqal5zvkwcm3dmzm4hny62lkrv7t44q8x3e99sha5cvy";

const get = async (path: string) => {
  const r = await fetch(`${API}${path}`);
  expect(r.status, path).toBe(200);
  return (await r.json()).data;
};

/** Agreement outcomes counted directly from the index collections. */
async function recount(deploymentId: string) {
  const client = await MongoClient.connect(
    "mongodb://127.0.0.1:27017/?replicaSet=rs0",
  );
  try {
    const db = client.db(
      process.env.MONGODB_DB ?? "cushionlend_shield_preprod",
    );
    const scope = { network: "preprod", deploymentId };
    const events = db.collection("transitions");
    const created = await events.countDocuments({
      ...scope,
      kind: "Agreement",
      action: "agreement-created",
    });
    const closes = await events
      .find({
        ...scope,
        kind: "Agreement",
        action: "agreement-closed",
      })
      .toArray();
    const by = (tag: string) =>
      closes.filter((e) => e.flows?.closeAction === tag).length;
    const updates = await events
      .find({
        ...scope,
        kind: "Agreement",
        action: "agreement-updated",
      })
      .toArray();
    const updated = (re: RegExp) =>
      updates.filter((e) => re.test(e.flows?.updateAction ?? "")).length;
    return {
      originated: created,
      closed: closes.length,
      repaid: by("RepayTag"),
      defaulted: by("DefaultTag"),
      refinanced: by("RefinanceTag"),
      partialRepayments: updated(/^PartialTag$/),
      assignments: updated(/^Assign(Lender|Protector)Tag$/),
    };
  } finally {
    await client.close();
  }
}

test("live analytics, explorer and passport agree with the index", async ({
  page,
}) => {
  const api = await get("/analytics");
  const network = await get("/network");
  const independent = await recount(network.deploymentId);
  const a = api.agreements;
  expect(api.coverage.complete, api.coverage.label).toBe(true);
  for (const [k, v] of Object.entries(independent))
    expect(a[k], `recount ${k}`).toBe(v);
  expect(a.active + a.closed).toBe(a.originated);
  expect(a.repaid + a.defaulted + a.refinanced + a.unclassified).toBe(a.closed);

  await page.goto("/app/analytics");
  for (const [id, key] of <[string, string][]>[
    ["originated", "originated"],
    ["active", "active"],
    ["repaid", "repaid"],
    ["defaulted", "defaulted"],
    ["refinanced", "refinanced"],
    ["partial", "partialRepayments"],
    ["assignments", "assignments"],
    ["unclassified", "unclassified"],
  ])
    await expect(page.locator(`[data-figure="${id}"]`)).toHaveText(
      String(a[key]),
    );
  await expect(page.getByTestId("coverage-label")).toHaveText(
    api.coverage.label,
  );
  const external = await page
    .locator('a[target="_blank"]')
    .evaluateAll((as) => as.map((x) => (x as HTMLAnchorElement).href));
  for (const href of external) expect(href.startsWith(PREPROD)).toBe(true);
  await page.screenshot({ path: `${shots}analytics.png`, fullPage: true });

  const tx = await get(`/explorer/tx/${SALE_TX}`);
  expect(
    tx.events.some(
      (e: { flows: Record<string, string> }) =>
        e.flows.updateAction === "AssignLenderTag",
    ),
  ).toBe(true);
  await page.goto(`/app/explorer?q=${SALE_TX}`);
  const txCard = page.getByTestId("tx-result");
  await expect(txCard.getByTestId("tx-status")).toContainText(
    "Confirmed on chain",
  );
  await expect(txCard.getByTestId("tx-events")).toContainText(
    "lender position assigned",
    { ignoreCase: true },
  );
  await expect(
    txCard.locator(`a[href="${PREPROD}transaction/${SALE_TX}"]`),
  ).toHaveCount(1);
  await page.screenshot({ path: `${shots}explorer-sale.png`, fullPage: true });

  const loan = await get(`/loans/${SOLD_LOAN}`);
  await page.goto(`/app/explorer?q=${SOLD_LOAN}`);
  const loanCard = page.getByTestId("loan-result");
  await expect(loanCard).toContainText(`version ${loan.loan.version}`);
  await expect(loanCard.locator("[data-transition]")).toHaveCount(
    loan.transitions.length,
  );
  await loanCard.getByTestId("datum").locator("summary").click();
  await expect(loanCard.getByTestId("datum")).toContainText("remaining_debt");
  await page.screenshot({ path: `${shots}explorer-loan.png`, fullPage: true });

  const credit = await get(`/credit/${BORROWER}`);
  await page.goto(`/app/credit/${BORROWER}`);
  await expect(page.getByTestId("borrower-summary")).toContainText(
    `${credit.borrower.agreements} agreement(s)`,
  );
  await expect(page.locator(`[data-credit-loan="${SOLD_LOAN}"]`)).toContainText(
    "Repaid",
  );
  await page.screenshot({ path: `${shots}credit.png`, fullPage: true });

  writeFileSync(
    `${evidence}live-analytics.json`,
    `${JSON.stringify(
      {
        coverage: api.coverage,
        api: {
          agreements: a,
          assets: api.assets,
          collateral: api.activeCollateralLovelace,
        },
        independentRecount: independent,
        sale: { txHash: SALE_TX, events: tx.events.length },
        soldLoan: {
          loanId: SOLD_LOAN,
          version: loan.loan.version,
          status: loan.loan.status,
          transitions: loan.transitions.map(
            (t: {
              action: string;
              txHash: string;
              blockHeight: number;
              flows: Record<string, string>;
            }) => ({
              action: t.action,
              detail: t.flows.updateAction ?? t.flows.closeAction ?? null,
              txHash: t.txHash,
              block: t.blockHeight,
            }),
          ),
        },
        borrowerPassport: {
          agreements: credit.borrower.agreements,
          repaid: credit.borrower.repaid,
          defaulted: credit.borrower.defaulted,
          refinanced: credit.borrower.refinanced,
        },
      },
      null,
      2,
    )}\n`,
  );
});
