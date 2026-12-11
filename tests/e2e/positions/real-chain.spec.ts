/**
 * Real Preprod position sale through the UI:
 * - a fresh unprotected agreement (lender → borrower);
 * - the lender lists the lender position, withdraws it and lists it again
 *   (CIP-30 signData proofs; the wallet's outputs are unchanged);
 * - the real API refuses a replayed proof and a proof over changed terms;
 * - the buyer builds the AssignLender body; seller and borrower each open
 *   the shared link, run the X-Ray and sign; the buyer page refuses a
 *   witness over another body and a witness from a non-party key; the
 *   ledger refuses the body with one signature missing; with all three the
 *   assignment confirms;
 * - afterwards the listing is stale, a build on the old output is refused
 *   (409), and the borrower repays the new lender in full.
 * Run by tests/e2e/positions/run-real.ps1 with the test seeds.
 */
import { writeFileSync } from "node:fs";
import {
  attachWitnesses,
  combineWitnessSets,
  encodeAddress,
} from "@cushionlend/shared/xray";
import { expect, type Page, test } from "@playwright/test";
import {
  API,
  connect,
  gateway,
  kit,
  loanFromApi,
  type Session,
  session,
} from "../borrow/real-kit";
import { PREPROD_WALLET, TestWallet } from "../wallet/harness";

const seeds = {
  lender: process.env.SHIELD_TEST_WALLET_SEED,
  borrower: process.env.SHIELD_BORROWER_SEED,
  buyer: process.env.SHIELD_PROTECTOR3_SEED,
  stranger: process.env.SHIELD_PROTECTOR_SEED,
};
test.skip(
  Object.values(seeds).some((s) => !s),
  "run-real.ps1 supplies the four test seeds",
);

const k = kit(31);
const keyOf = (s: Session) => Buffer.from(s.wallet.keyHash).toString("hex");
const addressOf = (s: Session) => encodeAddress(s.wallet.addressBytes(0));

/** The wallet's live outputs, for the "a listing moves nothing" check. */
async function outputs(address: string) {
  const response = await fetch(new URL("address_utxos", gateway), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _addresses: [address], _extended: true }),
  });
  const rows = (await response.json()) as {
    tx_hash: string;
    tx_index: number;
    value: string;
  }[];
  return rows.map((r) => `${r.tx_hash}#${r.tx_index}:${r.value}`).sort();
}

async function api(method: string, path: string, body?: unknown) {
  const response = await fetch(new URL(path, API), {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: response.status,
    body: (await response.json()) as {
      ok: boolean;
      data?: Record<string, unknown>;
      error?: { code: string; field?: string };
    },
  };
}

async function ogmiosSubmit(cbor: string) {
  const response = await fetch(new URL("ogmios", gateway), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "submitTransaction",
      params: { transaction: { cbor } },
    }),
  });
  return (await response.json()) as {
    result?: { transaction?: { id?: string } };
    error?: { code: number; message: string };
  };
}

/** List the lender position from the positions page; returns the listing ID. */
async function list(page: Page, loanId: string, price: string) {
  const posted = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith("/api/v1/listings"),
  );
  await page.goto("/app/positions");
  await connect(page);
  const row = page.locator(`[data-listable="${loanId}"][data-role="lender"]`);
  await expect(row).toBeVisible({ timeout: 120_000 });
  await row.getByLabel("Price (tUSDM units)").fill(price);
  await row.getByLabel("Listed for").selectOption({ label: "1 day" });
  await row.getByRole("button", { name: "Sign and list" }).click();
  await expect(page.locator('[data-notice="LISTED"]')).toBeVisible({
    timeout: 60_000,
  });
  const body = (await posted).postDataJSON() as Record<string, string>;
  const mine = await api(
    "GET",
    `listings?seller=${encodeURIComponent(body.seller as string)}`,
  );
  const items = (mine.body.data?.items ?? []) as {
    listingId: string;
    price: string;
    loanId: string;
  }[];
  const found = items.find((l) => l.loanId === loanId && l.price === price);
  if (!found) throw new Error("The new listing is not listed.");
  return { listingId: found.listingId, body };
}

test("list, withdraw and sell a lender position on Preprod", async ({
  browser,
}) => {
  const lender = await session(browser, seeds.lender as string);
  const borrower = await session(browser, seeds.borrower as string);
  const buyer = await session(browser, seeds.buyer as string);
  const record: Record<string, unknown> = {
    parties: {
      lender: keyOf(lender),
      borrower: keyOf(borrower),
      buyer: keyOf(buyer),
    },
  };
  try {
    // 0. Move earlier tagged payouts to plain outputs so builders can fund.
    for (const [name, s] of [
      ["lender", lender],
      ["borrower", borrower],
      ["buyer", buyer],
    ] as const)
      await k.tidyWallet(s, `${name}-tidy`);

    // Agreements an earlier attempt already sold to the buyer: the borrower
    // repays the new lender first, which closes them.
    const held = await api(
      "GET",
      `wallet/${encodeURIComponent(addressOf(borrower))}/positions`,
    );
    const leftovers = (
      (held.body.data?.borrowing ?? []) as { loanId: string; lender: string }[]
    ).filter((l) => l.lender === keyOf(buyer));
    record.leftoverRepaid = [];
    for (const [i, l] of leftovers.entries()) {
      const done = await k.settle(
        borrower,
        l.loanId,
        "full",
        `leftover-repay-${i + 1}`,
      );
      expect(done.after.loan.status).toBe("closed");
      (record.leftoverRepaid as string[]).push(l.loanId);
    }

    // 1. A fresh unprotected agreement: 100 + 5 tUSDM for 2 days.
    const offer = await k.postOffer(lender, "sale", {
      min: "0",
      max: "50",
      premium: "2",
      term: "2",
      unit: "days",
    });
    const { loanId } = await k.borrow(borrower, "sale", offer, []);
    const opened = await loanFromApi(loanId);
    if (!opened) throw new Error("The agreement is not indexed.");
    record.loanId = loanId;
    record.openedAt = opened.loan.currentRef;

    // 2. List, withdraw, list again: signed metadata only.
    const before = await outputs(addressOf(lender));
    const first = await list(lender.page, loanId, "95");
    await lender.page.screenshot({
      path: `${k.shots}listing-created.png`,
      fullPage: true,
    });
    // T45 on the real API: the same proof again, and a changed price.
    const replay = await api("POST", "listings", first.body);
    const changed = await api("POST", "listings", {
      ...first.body,
      price: "1",
    });
    expect([replay.status, replay.body.error?.code]).toEqual([
      409,
      "SESSION_EXPIRED",
    ]);
    expect([changed.status, changed.body.error?.field]).toEqual([
      403,
      "PAYLOAD_MISMATCH",
    ]);
    await lender.page
      .locator(`[data-my-listing="${first.listingId}"]`)
      .getByRole("button", { name: "Withdraw" })
      .click();
    await expect(lender.page.locator('[data-notice="WITHDRAWN"]')).toBeVisible({
      timeout: 60_000,
    });
    const withdrawn = await api("GET", `listings/${first.listingId}`);
    expect(withdrawn.body.data?.validity).toBe("withdrawn");
    const second = await list(lender.page, loanId, "90");
    const after = await outputs(addressOf(lender));
    expect(after).toEqual(before);
    record.listings = {
      withdrawn: first.listingId,
      sold: second.listingId,
      replay: replay.body.error,
      changedPrice: changed.body.error,
      walletOutputsUnchanged: true,
      outputCount: after.length,
    };

    // 3. The sale: build, share, consent, refuse bad witnesses, submit.
    const sale: Record<string, unknown> = {};
    for (let attempt = 1; ; attempt++) {
      await buyer.page.goto(`/app/positions/${second.listingId}`);
      await connect(buyer.page);
      const card = buyer.page.getByTestId("buyer");
      const discard = card.getByRole("button", {
        name: "Discard and start over",
      });
      if (await discard.isVisible().catch(() => false)) await discard.click();
      await card.getByRole("button", { name: "Build the sale" }).click();
      await expect(card.getByTestId("xray")).toContainText(
        "This exact transaction matches",
        { timeout: 180_000 },
      );
      await buyer.page.screenshot({
        path: `${k.shots}buyer-review.png`,
        fullPage: true,
      });
      await card
        .getByRole("button", { name: "Approve and sign in wallet" })
        .click();
      const link = await card.getByTestId("share-link").inputValue();
      expect(link).toContain(`/app/positions/${second.listingId}#p=`);
      const stored = JSON.parse(
        (await buyer.page.evaluate(
          (id) => sessionStorage.getItem(`shield-assign-${id}`),
          second.listingId,
        )) ?? "{}",
      ) as {
        cbor: string;
        bodyHash: string;
        witnesses: Record<string, string>;
      };

      const consent = async (s: Session, role: string) => {
        await s.page.goto(link);
        await connect(s.page);
        const box = s.page.getByTestId("consent");
        await expect(box).toContainText(`Review and sign as the ${role}`);
        await expect(box.getByTestId("xray")).toContainText(
          "This exact transaction matches",
          { timeout: 60_000 },
        );
        await s.page.screenshot({
          path: `${k.shots}${role}-consent.png`,
          fullPage: true,
        });
        await box
          .getByRole("button", { name: "Approve and sign in wallet" })
          .click();
        return box.getByTestId("my-witness").inputValue();
      };
      const sellerText = await consent(lender, "seller");
      const borrowerText = await consent(borrower, "borrower");

      // A witness over another body, and one from a key outside the sale.
      const tamper = new TestWallet(seeds.lender as string, gateway);
      tamper.mode = { ...PREPROD_WALLET, signOtherBody: true };
      const altered = `${keyOf(lender)}:${await tamper.call("signTx", [stored.cbor, true])}`;
      const outsider = new TestWallet(seeds.stranger as string, gateway);
      const foreign = `${Buffer.from(outsider.keyHash).toString("hex")}:${await outsider.call("signTx", [stored.cbor, true])}`;
      const paste = card.getByRole("textbox", {
        name: "Paste the signatures you received",
      });
      const add = card.getByRole("button", { name: "Add signatures" });
      const refusal = card.locator('[data-error-code="INVALID_WITNESS"]');
      await paste.fill(altered);
      await add.click();
      await expect(refusal).toContainText(
        "not over this exact transaction body",
      );
      await paste.fill(foreign);
      await add.click();
      await expect(refusal).toContainText("not one of the three signers");
      await buyer.page.screenshot({
        path: `${k.shots}witness-refused.png`,
        fullPage: true,
      });

      // The ledger refuses the body without the borrower's signature.
      const witness = (text: string) => text.split(":")[1] as string;
      const missing = await ogmiosSubmit(
        attachWitnesses(
          stored.cbor,
          combineWitnessSets([
            stored.witnesses[keyOf(buyer)] as string,
            witness(sellerText),
          ]),
        ),
      );
      expect(missing.result?.transaction?.id).toBeUndefined();
      sale.missingSigner = {
        accepted: false,
        code: missing.error?.code,
        message: missing.error?.message?.slice(0, 300),
      };

      await paste.fill(`${sellerText}\n${borrowerText}`);
      await add.click();
      await expect(card.locator('[data-signed="true"]')).toHaveCount(3);
      const left = Number(
        await card.getByTestId("deadline").getAttribute("data-seconds-left"),
      );
      sale[`attempt${attempt}SecondsLeft`] = left;
      if (left <= 3) {
        if (attempt >= 3) throw new Error("The sale body expired three times.");
        continue;
      }
      await buyer.page.screenshot({
        path: `${k.shots}buyer-three-signatures.png`,
        fullPage: true,
      });
      await card.getByRole("button", { name: /^Submit \(3 of 3/ }).click();
      const pending = card.locator('[data-tx-state="pending"]');
      const failed = card.locator("[data-error-code]");
      await expect(pending.or(failed.first())).toBeVisible({ timeout: 90_000 });
      if (!(await pending.isVisible())) {
        sale[`attempt${attempt}Failure`] = await failed
          .first()
          .getAttribute("data-error-code");
        if (attempt >= 3) throw new Error("The sale submission failed.");
        continue;
      }
      const txHash =
        (await pending.getByTestId("tx-hash").textContent())?.trim() ?? "";
      await expect(card.locator('[data-tx-state="confirmed"]')).toBeVisible({
        timeout: 900_000,
      });
      await buyer.page.screenshot({
        path: `${k.shots}assignment-confirmed.png`,
        fullPage: true,
      });
      k.steps.push({ step: "assign-lender", txHash });
      sale.txHash = txHash;
      sale.bodyHash = stored.bodyHash;
      sale.attempts = attempt;
      break;
    }
    record.sale = sale;

    // 4. The agreement moved: the buyer is the lender, the listing is stale.
    const moved = await k.untilMoved(loanId, opened.loan.currentRef);
    const view = moved.loan as unknown as {
      lender: string;
      version: string;
      currentRef: string;
      remainingDebt: string;
    };
    expect(view.lender).toBe(keyOf(buyer));
    expect(view.version).toBe((BigInt(opened.loan.version) + 1n).toString());
    expect(view.remainingDebt).toBe(opened.loan.remainingDebt);
    const stale = await api("GET", `listings/${second.listingId}`);
    expect(stale.body.data?.validity).toBe("stale");
    await lender.page.goto("/app/positions");
    await connect(lender.page);
    await expect(
      lender.page.locator(`[data-my-listing="${second.listingId}"]`),
    ).toHaveAttribute("data-validity", "stale", { timeout: 60_000 });
    await lender.page.screenshot({
      path: `${k.shots}listing-stale.png`,
      fullPage: true,
    });
    await buyer.page.goto(`/app/positions/${second.listingId}`);
    await connect(buyer.page);
    await expect(
      buyer.page.locator('[data-error-code="LISTING_INVALID"]'),
    ).toBeVisible();
    // A build on the old output is refused.
    const rows = await buyer.wallet.chainRows(true);
    const plain = rows.filter((r) => !r.inline_datum && !r.asset_list?.length);
    const oldBuild = await api("POST", "build/assign", {
      wallet: {
        changeAddress: addressOf(buyer),
        funding: plain.slice(0, 2).map((r) => `${r.tx_hash}#${r.tx_index}`),
        collateral: [],
        maxFee: "2000000",
      },
      loan: {
        loanRef: opened.loan.currentRef,
        loanId,
        version: opened.loan.version,
      },
      position: { kind: "lender" },
      purchase: "90",
    });
    expect(oldBuild.status).toBe(409);
    record.afterSale = {
      lender: view.lender,
      version: view.version,
      currentRef: view.currentRef,
      listingValidity: stale.body.data?.validity,
      oldOutputBuild: [oldBuild.status, oldBuild.body.error?.code],
    };

    // 5. The borrower repays the new lender; everyone tidies their payouts.
    const repaid = await k.settle(borrower, loanId, "full", "assigned-repay");
    expect(repaid.after.loan.status).toBe("closed");
    for (const [name, s] of [
      ["lender", lender],
      ["buyer", buyer],
      ["borrower", borrower],
    ] as const)
      await k.tidyWallet(s, `${name}-final-tidy`);
  } finally {
    record.steps = k.steps;
    writeFileSync(
      `${k.evidence}real-chain.json`,
      `${JSON.stringify(record, null, 2)}\n`,
    );
    await lender.close();
    await borrower.close();
    await buyer.close();
  }
});
