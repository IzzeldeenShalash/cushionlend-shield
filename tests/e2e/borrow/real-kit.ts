/**
 * Shared steps for the real Preprod agreement runs (Stages 29–30): wallet
 * sessions, reviewed signing followed to ledger confirmation, index waits,
 * and the lender, protector and borrower actions through the UI.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type Browser,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import { PREPROD_WALLET, TestWallet } from "../wallet/harness";

export const gateway =
  process.env.PREPROD_GATEWAY_URL ?? "http://127.0.0.1:4888/api/v1/";
export const API = "http://127.0.0.1:4011/api/v1/";
export const root = fileURLToPath(new URL("../../../", import.meta.url));

export type Step = {
  step: string;
  txHash: string;
  block?: number;
  slot?: number;
};
export type Session = Awaited<ReturnType<typeof session>>;

export async function session(browser: Browser, seed: string) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  const wallet = new TestWallet(seed, gateway);
  wallet.mode = { ...PREPROD_WALLET };
  await wallet.install(page);
  return { page, wallet, close: () => context.close() };
}

export async function connect(page: Page) {
  await page.getByTestId("wallet-button").click();
  await page
    .getByRole("button", { name: "Connect Shield Test Wallet" })
    .click();
  await expect(page.getByTestId("wallet-readiness")).toHaveText(
    "Preprod wallet verified",
  );
  await page.keyboard.press("Escape");
  // The page takes clicks again once the panel has finished closing.
  await expect(page.getByRole("dialog", { name: "Wallet" })).toHaveCount(0);
}

async function txInfo(hash: string) {
  const response = await fetch(new URL("tx_info", gateway), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _tx_hashes: [hash] }),
  });
  const [row] = (await response.json()) as {
    block_height?: number;
    absolute_slot?: number;
  }[];
  return row;
}

/** Ledger time now, from the provider tip. */
export async function chainNowMs(): Promise<number> {
  const [tip] = (await (await fetch(new URL("tip", gateway))).json()) as {
    abs_slot: number;
  }[];
  return 1_655_683_200_000 + (tip?.abs_slot ?? 0) * 1000;
}

/** A loan's indexed view from the API. */
export async function loanFromApi(id: string) {
  const response = await fetch(new URL(`loans/${id}`, API));
  const body = (await response.json()) as {
    ok: boolean;
    data?: {
      loan: {
        currentRef: string;
        version: string;
        status: string;
        maturityMs: string;
        remainingDebt: string;
      };
      successor: string | null;
    };
  };
  return body.ok ? (body.data ?? null) : null;
}

/** Steps for one evidence folder: a stage number, or a folder under evidence/. */
export function kit(stage: number | string) {
  const folder = typeof stage === "number" ? `stages/${stage}` : stage;
  const evidence = fileURLToPath(
    new URL(`../../../evidence/${folder}/`, import.meta.url),
  );
  const shots = `${evidence}screenshots/real/`;
  mkdirSync(shots, { recursive: true });
  const steps: Step[] = [];

  /**
   * Review, approve and wait for block inclusion. A transaction that misses
   * its validity window is reported expired by the app, and a relay can
   * refuse a submission; with `again` the helper dismisses either and builds
   * again (up to `tries` times in all), and records each one.
   */
  async function signAndConfirm(
    page: Page,
    scope: Locator,
    name: string,
    again?: () => Promise<void>,
    tries = 3,
  ): Promise<string> {
    await expect(scope.getByTestId("xray")).toContainText(
      "This exact transaction matches",
      {
        timeout: 180_000,
      },
    );
    await page.screenshot({
      path: `${shots}${name}-review.png`,
      fullPage: true,
    });
    await scope
      .getByRole("button", { name: "Approve and sign in wallet" })
      .click();
    const pending = scope.locator('[data-tx-state="pending"]');
    // The relay can refuse a valid body for its own reasons (for example
    // MempoolTxTooSlow when its mempool check overruns): nothing was spent,
    // so with `again` the helper builds once more and records the refusal.
    const refused = scope.locator('[data-error-code="SUBMIT_REFUSED"]');
    await expect(pending.or(refused)).toBeVisible({ timeout: 120_000 });
    if (await refused.isVisible()) {
      steps.push({ step: `${name}-submit-refused`, txHash: "" });
      if (!again || tries <= 1)
        throw new Error(`${name}: the relay refused the submission.`);
      await refused.getByRole("button", { name: "Dismiss" }).click();
      await again();
      return signAndConfirm(page, scope, name, again, tries - 1);
    }
    const txHash =
      (await pending.getByTestId("tx-hash").textContent())?.trim() ?? "";
    expect(txHash).toMatch(/^[0-9a-f]{64}$/);
    const confirmed = scope.locator('[data-tx-state="confirmed"]');
    const expired = scope.locator('[data-error-code="TX_EXPIRED"]');
    await expect(confirmed.or(expired)).toBeVisible({ timeout: 900_000 });
    if (await expired.isVisible()) {
      steps.push({ step: `${name}-expired`, txHash });
      if (!again || tries <= 1)
        throw new Error(`${name}: ${txHash} expired unconfirmed.`);
      await expired.getByRole("button", { name: "Dismiss" }).click();
      await again();
      return signAndConfirm(page, scope, name, again, tries - 1);
    }
    await page.screenshot({
      path: `${shots}${name}-confirmed.png`,
      fullPage: true,
    });
    const info = await txInfo(txHash);
    steps.push({
      step: name,
      txHash,
      block: info?.block_height,
      slot: info?.absolute_slot,
    });
    return txHash;
  }

  async function untilIndexed(
    page: Page,
    path: string,
    selector: string,
    wallet = false,
  ) {
    const end = Date.now() + 900_000;
    for (;;) {
      await page.goto(path);
      if (wallet) await connect(page);
      try {
        await expect(page.locator(selector).first()).toBeVisible({
          timeout: 20_000,
        });
        return;
      } catch (error) {
        if (Date.now() > end) throw error;
      }
    }
  }

  /** Wait until the API shows the loan at a new output (or closed). */
  async function untilMoved(id: string, from: string) {
    const end = Date.now() + 900_000;
    for (;;) {
      const view = await loanFromApi(id);
      if (
        view &&
        (view.loan.currentRef !== from || view.loan.status !== "active")
      )
        return view;
      if (Date.now() > end)
        throw new Error(`Agreement ${id} did not move from ${from}.`);
      await new Promise((r) => setTimeout(r, 10_000));
    }
  }

  async function postOffer(
    lender: Session,
    name: string,
    t: {
      min: string;
      max: string;
      premium: string;
      term: string;
      unit: "minutes" | "days";
      principal?: string;
    },
  ) {
    await lender.page.goto("/app/market/new");
    await connect(lender.page);
    const form = lender.page.getByRole("form", { name: "Offer terms" });
    for (const [label, value] of [
      [/^Principal/, t.principal ?? "100"],
      [/^Interest/, "5"],
      [/^Collateral/, "10"],
      [/^Term/, t.term],
      [/^Offer lifetime/, "6"],
      [/^Minimum protection/, t.min],
      [/^Maximum protection/, t.max],
      [/^Maximum premium/, t.premium],
      [/^Locked ADA/, "3"],
    ] as const)
      await form.getByLabel(label).fill(value);
    await form.getByRole("combobox", { name: "Unit" }).selectOption(t.unit);
    const again = () =>
      form.getByRole("button", { name: "Build and review" }).click();
    await again();
    const hash = await signAndConfirm(
      lender.page,
      lender.page.locator("main"),
      `${name}-offer`,
      again,
    );
    return `${hash}#0`;
  }

  async function commit(
    protector: Session,
    offerRef: string,
    name: string,
    reserve: string,
    premium: string,
  ) {
    await untilIndexed(
      protector.page,
      `/app/protection?offer=${encodeURIComponent(offerRef)}`,
      '[data-testid="commit-form"]',
      true,
    );
    const form = protector.page.getByTestId("commit-form");
    await form.getByLabel(/^Reserve/).fill(reserve);
    await form.getByLabel(/^Premium/).fill(premium);
    await form.getByLabel(/^Lifetime/).fill("6");
    const again = () =>
      form.getByRole("button", { name: "Build and review" }).click();
    await again();
    const hash = await signAndConfirm(protector.page, form, name, again);
    return `${hash}#0`;
  }

  /** Accept through the borrow page; returns the new loan ID once indexed. */
  async function borrow(
    borrower: Session,
    label: string,
    offerRef: string,
    protections: string[],
  ) {
    await untilIndexed(
      borrower.page,
      `/app/borrow/${encodeURIComponent(offerRef)}`,
      protections.length
        ? `[data-provider="${protections.at(-1)}"]`
        : '[data-testid="no-providers"]',
      true,
    );
    for (const ref of protections)
      await borrower.page
        .locator(`[data-provider="${ref}"]`)
        .getByRole("checkbox")
        .check();
    await borrower.page.getByTestId("risk-ack").check();
    await expect(borrower.page.getByTestId("borrow-blockers")).toHaveCount(0);
    const again = () =>
      borrower.page.getByRole("button", { name: "Build and review" }).click();
    await again();
    const acceptTx = await signAndConfirm(
      borrower.page,
      borrower.page.getByTestId("borrow-flow"),
      `${label}-accept`,
      again,
    );
    const href =
      (await borrower.page.getByTestId("new-loan-link").getAttribute("href")) ??
      "";
    const loanId = href.split("/").pop() ?? "";
    expect(loanId).toMatch(/^[0-9a-f]{64}$/);
    await untilIndexed(
      borrower.page,
      `/app/loans/${loanId}`,
      '[data-testid="loan-state"]',
    );
    return { loanId, acceptTx };
  }

  /** Repay page action (full, partial or claim) through review and confirmation. */
  async function settle(
    s: Session,
    loanId: string,
    mode: "full" | "partial" | "claim",
    name: string,
    payment?: string,
  ) {
    const before = await loanFromApi(loanId);
    if (!before) throw new Error(`Agreement ${loanId} is not indexed.`);
    await s.page.goto(
      `/app/loans/${loanId}/repay${mode === "full" ? "" : `?mode=${mode}`}`,
    );
    await connect(s.page);
    if (payment) await s.page.getByLabel(/^Payment/).fill(payment);
    await expect(s.page.getByTestId("repay-blockers")).toHaveCount(0, {
      timeout: 60_000,
    });
    await s.page.screenshot({
      path: `${shots}${name}-releases.png`,
      fullPage: true,
    });
    const again = () =>
      s.page.getByRole("button", { name: "Build and review" }).click();
    await again();
    const tx = await signAndConfirm(
      s.page,
      s.page.getByTestId("repay-flow"),
      name,
      again,
    );
    const after = await untilMoved(loanId, before.loan.currentRef);
    return { tx, after };
  }

  /** Move the wallet's tagged payouts into one plain output from the repay page. */
  async function tidy(s: Session, loanId: string, name: string) {
    await s.page.goto(`/app/loans/${loanId}/repay`);
    await connect(s.page);
    const box = s.page.getByTestId("consolidate");
    await expect(box).toBeVisible({ timeout: 60_000 });
    const again = () =>
      box
        .getByRole("button", { name: "Move payouts to a plain output" })
        .click();
    await again();
    return signAndConfirm(s.page, box, name, again);
  }

  /**
   * Move every tagged payout in the wallet to plain outputs from the
   * portfolio page (at most 20 per transaction), so later builds can spend
   * them. Returns the confirmed hashes; none when nothing is tagged.
   */
  async function tidyWallet(s: Session, name: string) {
    const hashes: string[] = [];
    for (let round = 1; round <= 4; round++) {
      await s.page.goto("/app/portfolio");
      await connect(s.page);
      await s.page.waitForLoadState("networkidle");
      const box = s.page.getByTestId("consolidate");
      if (!(await box.isVisible({ timeout: 15_000 }).catch(() => false)))
        return hashes;
      const again = () =>
        box
          .getByRole("button", { name: "Move payouts to a plain output" })
          .click();
      await again();
      hashes.push(await signAndConfirm(s.page, box, `${name}-${round}`, again));
      // The wallet rereads its outputs on the next connect.
      await s.wallet.chainRows(true);
    }
    return hashes;
  }

  /** Run a ledger-rejection case with the test seeds already in this process. */
  function rejection(
    kind: string,
    loanRef: string,
    loanId: string,
    seeds: { lender: string; borrower: string },
  ) {
    const run = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "scripts/ledger-rejection.ts",
        kind,
        loanRef,
        loanId,
        `${evidence}ledger-rejection.jsonl`,
      ],
      {
        cwd: root,
        encoding: "utf8",
        env: {
          ...process.env,
          SHIELD_LENDER_SEED: seeds.lender,
          SHIELD_BORROWER_SEED: seeds.borrower,
          PREPROD_GATEWAY_URL: gateway,
        },
      },
    );
    if (run.status !== 0)
      throw new Error(
        `Rejection case ${kind} failed: ${
          (run.stderr || run.stdout)
            .split("\n")
            .filter((l) => /Error/.test(l))
            .slice(0, 3)
            .join(" | ") || (run.stderr || run.stdout).slice(-800)
        }`,
      );
    const record = JSON.parse(run.stdout) as {
      phase1Unsigned: { accepted: boolean; error: { code: number } | null };
      phase2Signed: { accepted: boolean; error: { code: number } | null };
      signedEvaluation: { error: { code: number } | null };
    };
    expect(record.phase2Signed.accepted).toBe(false);
    expect(record.phase2Signed.error?.code).toBe(3136);
    expect(record.signedEvaluation.error?.code).toBe(3010);
    return record;
  }

  return {
    tidy,
    tidyWallet,
    evidence,
    shots,
    steps,
    signAndConfirm,
    untilIndexed,
    untilMoved,
    postOffer,
    commit,
    borrow,
    settle,
    rejection,
  };
}
