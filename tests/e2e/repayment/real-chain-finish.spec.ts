/**
 * The second part of the real Preprod settlement run, steps 8 to
 * 10, on the short agreement the first part opened, partly repaid and let
 * mature (evidence/stages/29/real-chain-part1.json). The first part stopped
 * when the rejection script's payout top-up cap refused to build the late
 * repayment; the agreements it left are exactly what these steps need.
 * Run by tests/e2e/repayment/run-real.ps1 -Finish with the test seeds.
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

const k = kit(29);
const part1 = JSON.parse(
  readFileSync(
    new URL(
      "../../../evidence/stages/29/real-chain-part1.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as {
  short: { loanId: string; maturityMs: string };
  exit: { loanId: string; currentRef: string };
  steps: unknown[];
};

/** Ledger-rejection cases this stage has recorded so far. */
const recorded = () =>
  readFileSync(
    new URL(
      "../../../evidence/stages/29/ledger-rejection.jsonl",
      import.meta.url,
    ),
    "utf8",
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { case: string; loanId: string });

test("default and claim the matured agreement on Preprod", async ({
  browser,
}) => {
  const lender = await session(browser, seeds.lender as string);
  const borrower = await session(browser, seeds.borrower as string);
  const p1 = await session(browser, seeds.p1 as string);
  const short = part1.short;
  const rejections: unknown[] = [];
  let closed = false;
  try {
    const e1 = await loanFromApi(short.loanId);
    expect(e1?.loan.status).toBe("active");
    expect(e1?.loan.remainingDebt).toBe("55");
    expect(await chainNowMs()).toBeGreaterThan(
      Number(short.maturityMs) + 20_000,
    );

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
    const seedPair = {
      lender: seeds.lender as string,
      borrower: seeds.borrower as string,
    };
    // A case already recorded for this agreement is not submitted again.
    const done = new Set(
      recorded()
        .filter((r) => r.loanId === short.loanId)
        .map((r) => r.case),
    );
    for (const kind of ["late-repay", "wrong-role-claim"])
      if (!done.has(kind))
        rejections.push(
          k.rejection(kind, e1?.loan.currentRef ?? "", short.loanId, seedPair),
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
    closed = true;
  } finally {
    const { steps: earlier, ...first } = part1;
    writeFileSync(
      `${k.evidence}real-chain.json`,
      `${JSON.stringify(
        {
          ...first,
          part: "1 and 2 of 2",
          observedAt: new Date().toISOString(),
          lender: encodeAddress(lender.wallet.addressBytes(0)),
          borrower: encodeAddress(borrower.wallet.addressBytes(0)),
          protector: encodeAddress(p1.wallet.addressBytes(0)),
          shortClosed: closed,
          rejections: recorded().length,
          steps: [...earlier, ...k.steps],
        },
        null,
        2,
      )}\n`,
    );
    for (const s of [lender, borrower, p1]) await s.close();
  }
});
