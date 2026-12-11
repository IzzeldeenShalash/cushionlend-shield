/**
 * Real Preprod settlement through the UI, on the agreements the borrowing
 * run opened (or, once those are settled, fresh agreements on the same terms
 * opened at the start of this run, so the whole flow runs in one pass) plus
 * two more fresh ones:
 * - full repayment of the unprotected agreement;
 * - partial then full repayment of the protected agreement;
 * - a 10-minute protected agreement repaid in part, then defaulted: before
 *   maturity the ledger rejects an early claim; after it the UI disables
 *   repayment, the ledger rejects a late repayment and a borrower's claim,
 *   and the lender claims through the matured-claim screen;
 * - a fresh unprotected agreement left open for the direct CLI exit, which
 *   runs afterwards with the API and database stopped (direct-exit.ps1).
 * Run by tests/e2e/repayment/run-real.ps1 with the test seeds.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { encodeAddress } from "@cushionlend/shared/xray";
import { expect, test } from "@playwright/test";
import {
  chainNowMs,
  connect,
  kit,
  loanFromApi,
  session,
} from "../borrow/real-kit";

const seeds = {
  lender: process.env.SHIELD_TEST_WALLET_SEED,
  borrower: process.env.SHIELD_BORROWER_SEED,
  p1: process.env.SHIELD_PROTECTOR_SEED,
};
test.skip(
  Object.values(seeds).some((s) => !s),
  "run-real.ps1 supplies the three test seeds",
);

// SHIELD_REPAY_EVIDENCE names another folder under evidence/ for a rerun.
const k = kit(process.env.SHIELD_REPAY_EVIDENCE ?? 29);
const stage28 = JSON.parse(
  readFileSync(
    new URL("../../../evidence/stages/28/real-chain.json", import.meta.url),
    "utf8",
  ),
) as { loans: { label: string; loanId: string }[] };
const idOf = (label: string) =>
  stage28.loans.find((l) => l.label === label)?.loanId ?? "";

test("repay, partially repay, default and claim on Preprod", async ({
  browser,
}) => {
  const lender = await session(browser, seeds.lender as string);
  const borrower = await session(browser, seeds.borrower as string);
  const p1 = await session(browser, seeds.p1 as string);
  const record: Record<string, unknown> = {};
  const rejections: unknown[] = [];
  const opened: Record<string, string> = {};
  try {
    // 0. The borrowing run's unprotected and protected agreements, or fresh ones on
    //    the same terms (100 + 5 tUSDM, 2 days; the protected one with a
    //    40 tUSDM reserve) when an earlier run already settled them.
    //    Refunds and payouts from earlier runs sit in tagged outputs that
    //    builders do not spend; each wallet moves them first in the UI.
    for (const [name, s] of [
      ["lender", lender],
      ["borrower", borrower],
      ["p1", p1],
    ] as const)
      await k.tidyWallet(s, `${name}-tidy`);
    const live = async (id: string) =>
      id !== "" && (await loanFromApi(id))?.loan.status === "active";
    let a = idOf("unprotected");
    if (!(await live(a))) {
      const offer = await k.postOffer(lender, "fresh-unprotected", {
        min: "0",
        max: "50",
        premium: "2",
        term: "2",
        unit: "days",
      });
      a = (await k.borrow(borrower, "fresh-unprotected", offer, [])).loanId;
      opened.unprotected = a;
    }
    let b = idOf("protected");
    if (!(await live(b))) {
      const offer = await k.postOffer(lender, "fresh-protected", {
        min: "30",
        max: "50",
        premium: "3",
        term: "2",
        unit: "days",
      });
      const c = await k.commit(p1, offer, "fresh-protected-commit", "40", "2");
      b = (await k.borrow(borrower, "fresh-protected", offer, [c])).loanId;
      opened.protected = b;
    }

    // 1. A short protected agreement starts its 10-minute clock first.
    const eOffer = await k.postOffer(lender, "short", {
      min: "30",
      max: "50",
      premium: "3",
      term: "10",
      unit: "minutes",
    });
    const eCommit = await k.commit(p1, eOffer, "short-commit", "40", "2");
    const short = await k.borrow(borrower, "short", eOffer, [eCommit]);
    const e0 = await loanFromApi(short.loanId);
    if (!e0) throw new Error("The short agreement is not indexed.");

    // 2. Before maturity the ledger rejects the lender's early claim.
    rejections.push(
      k.rejection("early-claim", e0.loan.currentRef, short.loanId, {
        lender: seeds.lender as string,
        borrower: seeds.borrower as string,
      }),
    );

    // 3. Partial repayment of the short agreement (50 of 105).
    const ePartial = await k.settle(
      borrower,
      short.loanId,
      "partial",
      "short-partial",
      "50",
    );
    expect(ePartial.after.loan.remainingDebt).toBe("55");
    expect(ePartial.after.loan.version).toBe("1");

    // 4. Full repayment of the unprotected agreement.
    // The principal reached the borrower as tagged payouts; move them to a
    // plain output through the UI so the repayment can spend them.
    await k.tidy(borrower, a, "consolidate");
    const aRepay = await k.settle(borrower, a, "full", "unprotected-repay");
    expect(aRepay.after.loan.status).toBe("closed");

    // 5. Partial then full repayment of the protected agreement.
    const bPartial = await k.settle(
      borrower,
      b,
      "partial",
      "protected-partial",
      "35",
    );
    expect(bPartial.after.loan.remainingDebt).toBe("70");
    await borrower.page.goto(`/app/loans/${b}`);
    await connect(borrower.page);
    await expect(borrower.page.getByTestId("remaining-debt")).toHaveText(
      "70 tUSDM",
    );
    await expect(borrower.page.getByTestId("loan-state")).toContainText(
      "version 1",
    );
    await borrower.page.screenshot({
      path: `${k.shots}protected-after-partial.png`,
      fullPage: true,
    });
    const bFull = await k.settle(borrower, b, "full", "protected-repay");
    expect(bFull.after.loan.status).toBe("closed");

    // 6. A fresh unprotected agreement for the direct CLI exit.
    const dOffer = await k.postOffer(lender, "exit", {
      min: "0",
      max: "50",
      premium: "2",
      term: "2",
      unit: "days",
    });
    const exit = await k.borrow(borrower, "exit", dOffer, []);
    const d0 = await loanFromApi(exit.loanId);

    // 7. Wait for the short agreement's maturity by ledger time.
    const maturity = Number(ePartial.after.loan.maturityMs);
    while ((await chainNowMs()) < maturity + 20_000)
      await borrower.page.waitForTimeout(15_000);

    // 8. Wrong time and wrong role are shut in the UI.
    await borrower.page.goto(`/app/loans/${short.loanId}/repay`);
    await connect(borrower.page);
    await expect(borrower.page.getByTestId("repay-blockers")).toContainText(
      "repayment is no longer accepted",
      { timeout: 60_000 },
    );
    await expect(
      borrower.page.getByRole("button", { name: "Build and review" }),
    ).toBeDisabled();
    await borrower.page.screenshot({
      path: `${k.shots}matured-repay-disabled.png`,
      fullPage: true,
    });
    await borrower.page.goto(`/app/loans/${short.loanId}/repay?mode=claim`);
    await connect(borrower.page);
    await expect(borrower.page.getByTestId("repay-blockers")).toContainText(
      "Only the lender can claim.",
    );
    await borrower.page.screenshot({
      path: `${k.shots}borrower-claim-disabled.png`,
      fullPage: true,
    });

    // 9. The ledger rejects a late repayment and a borrower's claim.
    const e1 = await loanFromApi(short.loanId);
    const seedPair = {
      lender: seeds.lender as string,
      borrower: seeds.borrower as string,
    };
    rejections.push(
      k.rejection(
        "late-repay",
        e1?.loan.currentRef ?? "",
        short.loanId,
        seedPair,
      ),
    );
    rejections.push(
      k.rejection(
        "wrong-role-claim",
        e1?.loan.currentRef ?? "",
        short.loanId,
        seedPair,
      ),
    );

    // 10. The lender claims through the matured-claim screen.
    await lender.page.goto(`/app/loans/${short.loanId}`);
    await connect(lender.page);
    await expect(lender.page.getByTestId("maturity-status")).toHaveAttribute(
      "data-state",
      "claimable",
    );
    await expect(lender.page.locator('[data-action="claim"]')).toHaveAttribute(
      "data-allowed",
      "true",
    );
    await lender.page.screenshot({
      path: `${k.shots}lender-claimable.png`,
      fullPage: true,
    });
    const claim = await k.settle(lender, short.loanId, "claim", "short-claim");
    expect(claim.after.loan.status).toBe("closed");
    await lender.page.goto(`/app/loans/${short.loanId}`);
    await expect(lender.page.getByTestId("loan-status")).toHaveText("closed", {
      timeout: 120_000,
    });
    await expect(lender.page.getByTestId("maturity-status")).toHaveAttribute(
      "data-state",
      "closed",
    );
    await lender.page.screenshot({
      path: `${k.shots}short-closed.png`,
      fullPage: true,
    });

    Object.assign(record, {
      short: {
        loanId: short.loanId,
        offer: eOffer,
        commitment: eCommit,
        maturityMs: String(maturity),
      },
      unprotected: a,
      protected: b,
      openedInThisRun: opened,
      exit: { loanId: exit.loanId, currentRef: d0?.loan.currentRef ?? null },
    });
  } finally {
    writeFileSync(
      `${k.evidence}real-chain.json`,
      `${JSON.stringify(
        {
          network: "preprod",
          observedAt: new Date().toISOString(),
          lender: encodeAddress(lender.wallet.addressBytes(0)),
          borrower: encodeAddress(borrower.wallet.addressBytes(0)),
          protector: encodeAddress(p1.wallet.addressBytes(0)),
          ...record,
          rejections: rejections.length,
          steps: k.steps,
        },
        null,
        2,
      )}\n`,
    );
    for (const s of [lender, borrower, p1]) await s.close();
  }
});
