/**
 * Contract visualizer on real Preprod: the "active, partly repaid" state on a
 * live agreement. Through the UI, the lender posts an offer, a protector
 * commits a reserve, the borrower opens the agreement and repays part of it.
 * While the agreement is still active, the 3D scene graph and the 2D diagram
 * must match the API's decoded state. The borrower then repays in full and
 * the closed state is checked the same way, so no position is left open.
 * Run by tests/e2e/visualizer/run-partial.ps1 with the test seeds.
 */
import { writeFileSync } from "node:fs";
import { encodeAddress } from "@cushionlend/shared/xray";
import { expect, type Page, test } from "@playwright/test";
import { kit, session } from "../borrow/real-kit";
import { expectedState, expectParity } from "./parity";

const seeds = {
  lender: process.env.SHIELD_TEST_WALLET_SEED,
  borrower: process.env.SHIELD_BORROWER_SEED,
  p1: process.env.SHIELD_PROTECTOR_SEED,
};
test.skip(
  Object.values(seeds).some((s) => !s),
  "run-partial.ps1 supplies the three test seeds",
);

const k = kit("stage34-followup");
const API = "http://127.0.0.1:4011/api/v1";

const loan = async (id: string) => {
  const r = await fetch(`${API}/loans/${id}`);
  expect(r.status).toBe(200);
  return (await r.json()).data;
};

/** Opens the visualizer read-only and checks parity with the API. */
async function check(page: Page, loanId: string, name: string) {
  const d = await loan(loanId);
  await page.goto(`/app/explorer/${loanId}`);
  await expect(page.getByTestId("scene")).toHaveAttribute("data-webgl", "true");
  const snap = await expectParity(page, d);
  for (const tr of d.transitions)
    await expect(
      page.locator(
        `[data-timeline="${tr.txHash}"] a[href="https://preprod.cardanoscan.io/transaction/${tr.txHash}"]`,
      ),
    ).toHaveCount(1);
  await page.screenshot({ path: `${k.shots}${name}.png`, fullPage: true });
  return {
    ...snap,
    name,
    status: d.loan.status,
    remainingDebt: d.loan.remainingDebt,
    expectedState: expectedState(d),
    timeline: d.transitions.map(
      (x: {
        action: string;
        txHash: string;
        blockHeight: number;
        flows: Record<string, string>;
      }) => ({
        action: x.action,
        detail: x.flows?.updateAction ?? x.flows?.closeAction ?? null,
        txHash: x.txHash,
        block: x.blockHeight,
      }),
    ),
  };
}

test("a live partly repaid agreement matches in 3D and 2D", async ({
  browser,
}) => {
  const lender = await session(browser, seeds.lender as string);
  const borrower = await session(browser, seeds.borrower as string);
  const p1 = await session(browser, seeds.p1 as string);
  const viewer = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  const record: Record<string, unknown> = {};
  const checks: unknown[] = [];
  try {
    // Refunds and payouts from earlier runs sit in tagged outputs that
    // builders do not spend; each wallet moves them first in the UI.
    for (const [name, s] of [
      ["lender", lender],
      ["borrower", borrower],
      ["p1", p1],
    ] as const)
      await k.tidyWallet(s, `${name}-tidy`);

    // Same terms as the settlement run's protected agreement: 105 tUSDM owed over two
    // days, with a 40 tUSDM reserve.
    const offer = await k.postOffer(lender, "partial-live", {
      min: "30",
      max: "50",
      premium: "3",
      term: "2",
      unit: "days",
    });
    const commitment = await k.commit(
      p1,
      offer,
      "partial-live-commit",
      "40",
      "2",
    );
    const opened = await k.borrow(borrower, "partial-live", offer, [
      commitment,
    ]);
    record.loanId = opened.loanId;

    const partial = await k.settle(
      borrower,
      opened.loanId,
      "partial",
      "partial-live-partial",
      "35",
    );
    expect(partial.after.loan.status).toBe("active");
    expect(partial.after.loan.remainingDebt).toBe("70");
    expect(partial.after.loan.version).toBe("1");

    // The point of this run: the live active, partly repaid state.
    const active = await check(viewer, opened.loanId, "visualizer-partial");
    expect(active.status).toBe("active");
    expect(active.expectedState).toBe("partial");
    expect(active.state).toBe("partial");
    await expect(
      viewer.getByText("Active, partly repaid").first(),
    ).toBeVisible();
    checks.push(active);

    // Repay the rest so no position is left open, and check the close.
    await k.tidy(borrower, opened.loanId, "partial-live-consolidate");
    const full = await k.settle(
      borrower,
      opened.loanId,
      "full",
      "partial-live-repay",
    );
    expect(full.after.loan.status).toBe("closed");
    const closed = await check(viewer, opened.loanId, "visualizer-repaid");
    expect(closed.expectedState).toBe("repaid");
    expect(closed.state).toBe("repaid");
    checks.push(closed);
    Object.assign(record, { offer, commitment });
  } finally {
    writeFileSync(
      `${k.evidence}partial-live.json`,
      `${JSON.stringify(
        {
          network: "preprod",
          observedAt: new Date().toISOString(),
          lender: encodeAddress(lender.wallet.addressBytes(0)),
          borrower: encodeAddress(borrower.wallet.addressBytes(0)),
          protector: encodeAddress(p1.wallet.addressBytes(0)),
          ...record,
          checks,
          steps: k.steps,
        },
        null,
        2,
      )}\n`,
    );
    await viewer.close();
    for (const s of [lender, borrower, p1]) await s.close();
  }
});
