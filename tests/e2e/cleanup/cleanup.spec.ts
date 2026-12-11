/**
 * Real Preprod cleanup through the UI: every offer and commitment the test
 * wallets still hold is cancelled from "Your open offers" / "Your
 * commitments" (expired ones included), every matured agreement the lender
 * holds is claimed from the matured-claim screen, and every unmatured
 * agreement the borrower holds is repaid in full. The API's positions view
 * drives the work list; afterwards it must be empty for all five wallets,
 * and every refund is moved to a plain output so the wallets stay usable.
 * Run by tests/e2e/cleanup/run-real.ps1 with the test seeds.
 */
import { writeFileSync } from "node:fs";
import { encodeAddress } from "@cushionlend/shared/xray";
import { expect, type Page, test } from "@playwright/test";
import {
  API,
  chainNowMs,
  connect,
  kit,
  loanFromApi,
  type Session,
  session,
} from "../borrow/real-kit";

const seeds = {
  lender: process.env.SHIELD_TEST_WALLET_SEED,
  borrower: process.env.SHIELD_BORROWER_SEED,
  protector1: process.env.SHIELD_PROTECTOR_SEED,
  protector2: process.env.SHIELD_PROTECTOR2_SEED,
  protector3: process.env.SHIELD_PROTECTOR3_SEED,
};
test.skip(
  Object.values(seeds).some((s) => !s),
  "run-real.ps1 supplies the five test seeds",
);

const k = kit("cleanup");

type Positions = {
  borrowing: { loanId: string; maturityMs: string }[];
  lending: { loanId: string; maturityMs: string }[];
  protecting: { loanId: string }[];
  openOffers: { ref: string; expiryMs: string }[];
  openProtection: { ref: string; expiryMs: string }[];
};

async function positions(s: Session): Promise<Positions> {
  const address = encodeAddress(s.wallet.addressBytes(0));
  const response = await fetch(new URL(`wallet/${address}/positions`, API));
  const body = (await response.json()) as { ok: boolean; data: Positions };
  if (!body.ok) throw new Error(`positions for ${address} failed`);
  return body.data;
}

/** Cancel one listed item through its row and wait until the index drops it. */
async function cancelOne(
  page: Page,
  path: string,
  attr: string,
  button: string,
  ref: string,
  name: string,
) {
  await k.untilIndexed(page, path, `[${attr}="${ref}"]`, true);
  const click = () =>
    page
      .locator(`[${attr}="${ref}"]`)
      .getByRole("button", { name: button })
      .click();
  await click();
  await k.signAndConfirm(
    page,
    page.locator(`[data-cancel-flow="${ref}"]`),
    name,
    async () => {
      await page.goto(path);
      await connect(page);
      await click();
    },
  );
  const end = Date.now() + 900_000;
  for (;;) {
    await page.goto(path);
    await connect(page);
    await page.waitForLoadState("networkidle");
    if ((await page.locator(`[${attr}="${ref}"]`).count()) === 0) return;
    if (Date.now() > end) throw new Error(`${ref} stayed listed.`);
    await page.waitForTimeout(15_000);
  }
}

test("clear every open position the Preprod test wallets hold", async ({
  browser,
}) => {
  const s: Record<string, Session> = {};
  for (const [name, seed] of Object.entries(seeds))
    s[name] = await session(browser, seed as string);
  const lender = s.lender as Session;
  const borrower = s.borrower as Session;
  const before: Record<string, Positions> = {};
  const after: Record<string, Positions> = {};
  const done: { action: string; target: string; expired?: boolean }[] = [];
  try {
    for (const [name, w] of Object.entries(s))
      before[name] = await positions(w);
    const now = await chainNowMs();

    // 0. Earlier refunds sit in tagged outputs; move them so fees can be paid.
    for (const [name, w] of Object.entries(s))
      await k.tidyWallet(w, `${name}-tidy-first`);

    // 1. Offers and commitments, expired ones too, by their owners.
    for (const [name, w] of Object.entries(s)) {
      for (const [i, o] of (before[name]?.openOffers ?? []).entries()) {
        await cancelOne(
          w.page,
          "/app/market",
          "data-own-offer",
          "Cancel offer",
          o.ref,
          `${name}-offer-cancel-${i + 1}`,
        );
        done.push({
          action: "cancel-offer",
          target: o.ref,
          expired: Number(o.expiryMs) <= now,
        });
      }
      for (const [i, c] of (before[name]?.openProtection ?? []).entries()) {
        await cancelOne(
          w.page,
          "/app/protection",
          "data-own-commitment",
          "Cancel commitment",
          c.ref,
          `${name}-commitment-cancel-${i + 1}`,
        );
        done.push({
          action: "cancel-commitment",
          target: c.ref,
          expired: Number(c.expiryMs) <= now,
        });
      }
    }

    // 2. Matured agreements: the lender claims from the matured-claim screen.
    for (const [i, l] of (before.lender?.lending ?? []).entries()) {
      if (Number(l.maturityMs) > (await chainNowMs())) continue;
      const claim = await k.settle(
        lender,
        l.loanId,
        "claim",
        `matured-claim-${i + 1}`,
      );
      expect(claim.after.loan.status).toBe("closed");
      done.push({ action: "claim", target: l.loanId });
    }

    // 3. Unmatured agreements: the borrower repays in full.
    for (const [i, l] of (before.borrower?.borrowing ?? []).entries()) {
      if (Number(l.maturityMs) <= (await chainNowMs())) continue;
      const view = await loanFromApi(l.loanId);
      if (view?.loan.status !== "active") continue;
      await borrower.page.goto(`/app/loans/${l.loanId}/repay`);
      await connect(borrower.page);
      const box = borrower.page.getByTestId("consolidate");
      if (await box.isVisible({ timeout: 10_000 }).catch(() => false))
        await k.tidy(borrower, l.loanId, `repay-consolidate-${i + 1}`);
      const repay = await k.settle(
        borrower,
        l.loanId,
        "full",
        `repay-${i + 1}`,
      );
      expect(repay.after.loan.status).toBe("closed");
      done.push({ action: "repay", target: l.loanId });
    }

    // 4. Refunds and payouts are moved to plain outputs, so each wallet can
    //    fund its next transaction.
    for (const [name, w] of Object.entries(s))
      await k.tidyWallet(w, `${name}-tidy`);

    // 5. Nothing is left open for any test wallet.
    for (const [name, w] of Object.entries(s)) {
      const end = Date.now() + 600_000;
      for (;;) {
        const p = await positions(w);
        after[name] = p;
        const left =
          p.openOffers.length +
          p.openProtection.length +
          p.borrowing.length +
          p.lending.length +
          p.protecting.length;
        if (left === 0) break;
        if (Date.now() > end)
          throw new Error(`${name} still holds ${left} open positions.`);
        await new Promise((r) => setTimeout(r, 15_000));
      }
    }
    await lender.page.goto("/app/portfolio");
    await connect(lender.page);
    await lender.page.screenshot({
      path: `${k.shots}lender-portfolio-empty.png`,
      fullPage: true,
    });
  } finally {
    const count = (p?: Positions) =>
      p && {
        openOffers: p.openOffers.length,
        openProtection: p.openProtection.length,
        borrowing: p.borrowing.length,
        lending: p.lending.length,
        protecting: p.protecting.length,
      };
    writeFileSync(
      `${k.evidence}cleanup.json`,
      `${JSON.stringify(
        {
          network: "preprod",
          observedAt: new Date().toISOString(),
          before: Object.fromEntries(
            Object.entries(before).map(([n, p]) => [n, count(p)]),
          ),
          after: Object.fromEntries(
            Object.entries(after).map(([n, p]) => [n, count(p)]),
          ),
          done,
          steps: k.steps,
        },
        null,
        2,
      )}\n`,
    );
    for (const w of Object.values(s)) await w.close();
  }
});
