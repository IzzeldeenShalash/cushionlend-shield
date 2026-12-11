/**
 * Real Preprod refinance from the UI. The borrower replaces the borrowing
 * run's three-protector agreement with a new protected offer in one atomic
 * transaction. A first attempt is declined in the wallet and the old
 * agreement stays exactly as it was. After the refinance both agreements
 * show their lineage, the old one is refused as a stale source (UI and live
 * builder), and an offer too small to cover the debt is refused as
 * insufficient funding (UI and live builder), then cancelled.
 * Run by tests/e2e/refinance-ui/run-real.ps1 with the test seeds.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { encodeAddress } from "@cushionlend/shared/xray";
import { expect, test } from "@playwright/test";
import {
  API,
  connect,
  gateway,
  kit,
  loanFromApi,
  session,
} from "../borrow/real-kit";

const seeds = {
  lender: process.env.SHIELD_TEST_WALLET_SEED,
  borrower: process.env.SHIELD_BORROWER_SEED,
  p2: process.env.SHIELD_PROTECTOR2_SEED,
};
test.skip(
  Object.values(seeds).some((s) => !s),
  "run-real.ps1 supplies the three test seeds",
);

const k = kit(30);
const stage28 = JSON.parse(
  readFileSync(
    new URL("../../../evidence/stages/28/real-chain.json", import.meta.url),
    "utf8",
  ),
) as { loans: { label: string; loanId: string }[] };
const oldId = stage28.loans.find((l) => l.label === "three")?.loanId ?? "";

/** A builder request straight to the live API, as the browser would send it. */
async function buildDirect(
  address: string,
  body: Record<string, unknown>,
  onlySmallest = false,
) {
  const rows = (await (
    await fetch(new URL("address_utxos", gateway), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ _addresses: [address], _extended: true }),
    })
  ).json()) as {
    tx_hash: string;
    tx_index: number;
    value: string;
    asset_list?: unknown[];
    inline_datum?: unknown;
  }[];
  const plain = rows.filter((r) => !r.inline_datum);
  const pure = plain
    .filter((r) => !r.asset_list?.length)
    .sort((a, b) => Number(BigInt(b.value) - BigInt(a.value)));
  const key = (r: { tx_hash: string; tx_index: number }) =>
    `${r.tx_hash}#${r.tx_index}`;
  const collateral = pure[0] ? [key(pure[0])] : [];
  const rest = plain.filter((r) => r !== pure[0]);
  // A wallet held to its smallest plain ADA output: no tUSDM for premiums.
  const smallest = pure.slice(1).at(-1);
  const wallet = {
    changeAddress: address,
    funding:
      onlySmallest && smallest ? [key(smallest)] : rest.slice(0, 40).map(key),
    collateral,
    maxFee: "2000000",
  };
  const response = await fetch(new URL("build/refinance", API), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wallet, ...body }),
  });
  return {
    status: response.status,
    body: (await response.json()) as { ok: boolean; error?: { code: string } },
  };
}

test("refinance atomically from the UI on Preprod", async ({ browser }) => {
  const lender = await session(browser, seeds.lender as string);
  const borrower = await session(browser, seeds.borrower as string);
  const p2 = await session(browser, seeds.p2 as string);
  const borrowerAddress = encodeAddress(borrower.wallet.addressBytes(0));
  const record: Record<string, unknown> = { oldId };
  try {
    const old0 = await loanFromApi(oldId);
    expect(old0?.loan.status).toBe("active");

    // 1. A replacement offer large enough to pay the old debt, with protection.
    const fOffer = await k.postOffer(lender, "replacement", {
      min: "0",
      max: "60",
      premium: "3",
      term: "2",
      unit: "days",
      principal: "120",
    });
    const fCommit = await k.commit(p2, fOffer, "replacement-commit", "30", "2");
    // The page reads the offer's commitments once per selection: wait until
    // the index lists the new one before choosing the offer.
    for (let end = Date.now() + 300_000; ; ) {
      const listed = (await (
        await fetch(
          new URL(
            `protection-offers?offerRef=${encodeURIComponent(fOffer)}`,
            API,
          ),
        )
      ).json()) as { data?: { items: { ref: string }[] } };
      if (listed.data?.items.some((c) => c.ref === fCommit)) break;
      if (Date.now() > end) throw new Error("The commitment was not indexed.");
      await borrower.page.waitForTimeout(5_000);
    }

    // 2. Choose it on the refinance page and compare side by side.
    await k.untilIndexed(
      borrower.page,
      `/app/loans/${oldId}/refinance`,
      `[data-refi-offer="${fOffer}"][data-compatible="true"]`,
      true,
    );
    await borrower.page
      .locator(`[data-refi-offer="${fOffer}"]`)
      .getByRole("radio")
      .check();
    await expect(
      borrower.page.locator(`[data-provider="${fCommit}"]`),
    ).toBeVisible({ timeout: 120_000 });
    await borrower.page
      .locator(`[data-provider="${fCommit}"]`)
      .getByRole("checkbox")
      .check();
    await borrower.page.getByTestId("risk-ack").check();
    await expect(borrower.page.getByTestId("old-debt")).toHaveText("105 tUSDM");
    await expect(borrower.page.getByTestId("new-debt")).toHaveText("125 tUSDM");
    await expect(borrower.page.getByTestId("refi-cash")).toContainText(
      "You receive 15 tUSDM",
    );
    await expect(borrower.page.getByTestId("refi-blockers")).toHaveCount(0);
    await borrower.page.screenshot({
      path: `${k.shots}refi-compare.png`,
      fullPage: true,
    });

    // Insufficient wallet funding: the live builder refuses a wallet that
    // cannot pay the new premiums, before anything reaches the wallet.
    const offerF = (await (
      await fetch(new URL(`offers/${encodeURIComponent(fOffer)}`, API))
    ).json()) as { data: { offer: { termsHash: string } } };
    const commitsF = (await (
      await fetch(
        new URL(
          `protection-offers?offerRef=${encodeURIComponent(fOffer)}`,
          API,
        ),
      )
    ).json()) as {
      data: {
        items: {
          ref: string;
          protector: string;
          reserve: string;
          premium: string;
        }[];
      };
    };
    const pickF = commitsF.data.items.find((c) => c.ref === fCommit);
    expect(pickF).toBeTruthy();
    const unfunded = await buildDirect(
      borrowerAddress,
      {
        loan: {
          loanRef: old0?.loan.currentRef,
          loanId: oldId,
          version: old0?.loan.version,
        },
        acceptance: {
          offerRef: fOffer,
          termsHash: offerF.data.offer.termsHash,
          stateDeposit: "3000000",
          protections: [
            {
              ref: pickF?.ref,
              protector: pickF?.protector,
              reserve: pickF?.reserve,
              premium: pickF?.premium,
            },
          ],
        },
      },
      true,
    );
    expect(unfunded.status).toBe(422);
    expect(unfunded.body.error?.code).toBe("INSUFFICIENT_FUNDS");
    record.insufficientWalletFunding = unfunded;

    // 3. The wallet declines the first signature: nothing changes on chain.
    borrower.wallet.mode = { ...borrower.wallet.mode, declineSign: true };
    const flow = borrower.page.getByTestId("refi-flow");
    await borrower.page
      .getByRole("button", { name: "Build and review" })
      .click();
    await expect(flow.getByTestId("xray")).toContainText(
      "This exact transaction matches",
      { timeout: 180_000 },
    );
    await borrower.page.screenshot({
      path: `${k.shots}refi-review.png`,
      fullPage: true,
    });
    await flow
      .getByRole("button", { name: "Approve and sign in wallet" })
      .click();
    await expect(
      borrower.page.locator('[data-error-code="USER_DECLINED"]'),
    ).toBeVisible({ timeout: 60_000 });
    await borrower.page.screenshot({
      path: `${k.shots}refi-declined.png`,
      fullPage: true,
    });
    expect(borrower.wallet.calls).not.toContain("submitTx");
    const still = await loanFromApi(oldId);
    expect(still?.loan.status).toBe("active");
    expect(still?.loan.currentRef).toBe(old0?.loan.currentRef);
    expect(still?.loan.version).toBe(old0?.loan.version);
    record.declined = { oldRefUnchanged: still?.loan.currentRef };

    // 4. Signed this time: one transaction closes the old agreement and opens the new one.
    borrower.wallet.mode = { ...borrower.wallet.mode, declineSign: false };
    await borrower.page
      .getByRole("button", { name: "Build and review" })
      .click();
    const refiTx = await k.signAndConfirm(borrower.page, flow, "refinance");
    const href =
      (await borrower.page.getByTestId("new-loan-link").getAttribute("href")) ??
      "";
    const newId = href.split("/").pop() ?? "";
    expect(newId).toMatch(/^[0-9a-f]{64}$/);
    const moved = await k.untilMoved(oldId, old0?.loan.currentRef ?? "");
    expect(moved.loan.status).toBe("closed");

    // 5. Lineage in both directions, from the index.
    await k.untilIndexed(
      borrower.page,
      `/app/loans/${newId}`,
      '[data-testid="lineage-from"]',
      true,
    );
    await expect(borrower.page.getByTestId("lineage-from")).toHaveAttribute(
      "href",
      `/app/loans/${oldId}`,
    );
    await expect(borrower.page.getByTestId("remaining-debt")).toHaveText(
      "125 tUSDM",
    );
    await expect(
      borrower.page.getByTestId("loan-protectors").locator("li"),
    ).toHaveCount(1);
    await borrower.page.screenshot({
      path: `${k.shots}new-loan-lineage.png`,
      fullPage: true,
    });
    await k.untilIndexed(
      borrower.page,
      `/app/loans/${oldId}`,
      '[data-testid="lineage-to"]',
      true,
    );
    await expect(borrower.page.getByTestId("lineage-to")).toHaveAttribute(
      "href",
      `/app/loans/${newId}`,
    );
    await expect(borrower.page.getByTestId("loan-status")).toHaveText("closed");
    await borrower.page.screenshot({
      path: `${k.shots}old-loan-lineage.png`,
      fullPage: true,
    });

    // 6. Stale source: the UI refuses the closed agreement and so does the live builder.
    await borrower.page.goto(`/app/loans/${oldId}/refinance`);
    await connect(borrower.page);
    await expect(borrower.page.getByTestId("refi-blockers")).toContainText(
      "This agreement is closed.",
    );
    await borrower.page.screenshot({
      path: `${k.shots}stale-source.png`,
      fullPage: true,
    });

    // 7. Insufficient funding: an offer below the new debt, refused in the UI and by the builder.
    const gOffer = await k.postOffer(lender, "too-small", {
      min: "0",
      max: "20",
      premium: "1",
      term: "2",
      unit: "days",
      principal: "50",
    });
    await k.untilIndexed(
      borrower.page,
      `/app/loans/${newId}/refinance`,
      `[data-refi-offer="${gOffer}"]`,
      true,
    );
    await expect(
      borrower.page.locator(`[data-refi-offer="${gOffer}"]`),
    ).toHaveAttribute("data-compatible", "false");
    await borrower.page
      .locator(`[data-refi-offer="${gOffer}"]`)
      .getByRole("radio")
      .check();
    await expect(borrower.page.getByTestId("refi-blockers")).toContainText(
      "Insufficient funding",
    );
    await borrower.page.screenshot({
      path: `${k.shots}insufficient-funding.png`,
      fullPage: true,
    });
    const offerView = (await (
      await fetch(new URL(`offers/${encodeURIComponent(gOffer)}`, API))
    ).json()) as {
      data: { offer: { termsHash: string } };
    };
    // The live builder refuses the closed source even with a live offer.
    const stale = await buildDirect(borrowerAddress, {
      loan: {
        loanRef: old0?.loan.currentRef,
        loanId: oldId,
        version: old0?.loan.version,
      },
      acceptance: {
        offerRef: gOffer,
        termsHash: offerView.data.offer.termsHash,
        stateDeposit: "3000000",
        protections: [],
      },
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error?.code).toBe("UTXO_SPENT");
    const fresh = await loanFromApi(newId);
    const short = await buildDirect(borrowerAddress, {
      loan: {
        loanRef: fresh?.loan.currentRef,
        loanId: newId,
        version: fresh?.loan.version,
      },
      acceptance: {
        offerRef: gOffer,
        termsHash: offerView.data.offer.termsHash,
        stateDeposit: "3000000",
        protections: [],
      },
    });
    expect(short.status).toBe(422);
    expect(short.body.error?.code).toBe("INSUFFICIENT_FUNDS");

    // 8. The lender cancels the small offer.
    await k.untilIndexed(
      lender.page,
      "/app/market",
      `[data-own-offer="${gOffer}"]`,
      true,
    );
    await lender.page
      .locator(`[data-own-offer="${gOffer}"]`)
      .getByRole("button", { name: "Cancel offer" })
      .click();
    await k.signAndConfirm(
      lender.page,
      lender.page.locator(`[data-cancel-flow="${gOffer}"]`),
      "too-small-cancel",
    );

    Object.assign(record, {
      newId,
      refinanceTx: refiTx,
      replacementOffer: fOffer,
      replacementCommitment: fCommit,
      staleSource: stale,
      insufficientFunding: short,
    });
  } finally {
    writeFileSync(
      `${k.evidence}real-chain.json`,
      `${JSON.stringify(
        {
          network: "preprod",
          observedAt: new Date().toISOString(),
          lender: encodeAddress(lender.wallet.addressBytes(0)),
          borrower: borrowerAddress,
          protector: encodeAddress(p2.wallet.addressBytes(0)),
          ...record,
          steps: k.steps,
        },
        null,
        2,
      )}\n`,
    );
    for (const s of [lender, borrower, p2]) await s.close();
  }
});
