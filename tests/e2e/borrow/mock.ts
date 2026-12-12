/**
 * A mocked API and wallet for agreement screens (borrow, portfolio, loan,
 * repayment, refinance). Shared by the borrow, repayment and refinance
 * mocked suites; the real chain runs use the server and Preprod instead.
 */
import { AxeBuilder } from "@axe-core/playwright";
import { decodeAbi, encodeAbi } from "@cushionlend/shared";
import { expect, type Page, type Route } from "@playwright/test";
import manifest from "../../../deployments/preprod.json" with { type: "json" };
import golden from "../../fixtures/abi/v1.json" with { type: "json" };
import { settled } from "../fixtures/settled";
import { PREPROD_WALLET, type Row, TestWallet } from "../wallet/harness";

export const UNIT = manifest.native.principalUnit;
export const VAULT = manifest.native.vaultAddress;
export const POLICY = manifest.native.loanAuthPolicy;
/** Mocked ledger tip: slot 112,000,000 is this POSIX time in ms. */
export const TIP_SLOT = 112_000_000;
export const NOW_MS = 1_655_683_200_000 + TIP_SLOT * 1000;

export const freshness = (stale = false) => ({
  indexedHeight: 5_510_000,
  tipHeight: 5_510_002,
  stale,
  staleReason: stale ? "provider unavailable" : null,
  coverageStartHeight: 5_506_381,
});
const meta = {
  network: "preprod",
  asOf: "2026-12-09T00:00:00Z",
  stale: false,
  requestId: "r",
};
export const ok = (data: unknown) => ({ ok: true, data, meta });
export const fail = (
  status: number,
  code: string,
  message: string,
  retryable = false,
) => ({
  status,
  body: { ok: false, error: { code, message, retryable, requestId: "r" } },
});

let n = 0;
export function offer(extra: Record<string, string | null> = {}) {
  n++;
  return {
    ref: `${n.toString(16).padStart(64, "a")}#0`,
    lane: "native",
    lender: "1".repeat(56),
    termsHash: "2".repeat(64),
    asset: UNIT,
    principal: "1000",
    interest: "50",
    collateralLovelace: "20000000",
    depositLovelace: "3000000",
    durationMs: "604800000",
    expiryMs: String(NOW_MS + 86_400_000),
    minProtection: "0",
    maxProtection: "600",
    maxPremium: "30",
    allowedBorrower: null,
    createdSlot: "111990000",
    status: "open",
    ...extra,
  };
}

export function commitment(
  offerRef: string,
  i: number,
  extra: Record<string, string> = {},
) {
  return {
    ref: `${(i + 1).toString(16).padStart(64, "c")}#${i}`,
    lane: "native",
    offerRef,
    termsHash: "2".repeat(64),
    protector: (0x30 + i).toString(16).repeat(28),
    reserve: "200",
    premium: "10",
    expiryMs: String(NOW_MS + 86_400_000),
    depositLovelace: "3000000",
    createdSlot: "111990100",
    status: "open",
    ...extra,
  };
}

/** A loan view whose datum is the exact ABI encoding of the fields shown. */
export function loanView(o: {
  borrower: string;
  lender?: string;
  version?: bigint;
  debt?: bigint;
  collateral?: bigint;
  startedAtMs?: bigint;
  maturityMs?: bigint;
  protectors?: { key: string; reserve: bigint; premium: bigint }[];
  refinanceFrom?: string | null;
  id?: string;
  status?: "active" | "closed";
}) {
  const id = o.id ?? "ab".repeat(32);
  const lender = o.lender ?? "1".repeat(56);
  const version = o.version ?? 1n;
  const debt = o.debt ?? 1050n;
  const collateral = o.collateral ?? 20_000_000n;
  const started = o.startedAtMs ?? BigInt(NOW_MS - 3_600_000);
  const maturity = o.maturityMs ?? BigInt(NOW_MS + 86_400_000);
  const protectors = o.protectors ?? [];
  const owner = (key: string) => ({
    kind: "Owner",
    payment_key_hash: key,
    payout_address: {
      kind: "Address",
      payment_credential: { kind: "VerificationKey", value: key },
      stake_credential: { kind: "None" },
    },
  });
  const sample = decodeAbi(
    "datum",
    golden.vectors.find((v) => v.name === "agreementUnprotected")?.cbor ?? "",
  ) as { kind: "Agreement"; value: Record<string, unknown> };
  const datum = {
    kind: "Agreement",
    value: {
      ...sample.value,
      id,
      state_version: version,
      principal_asset: {
        kind: "AssetId",
        policy_id: UNIT.slice(0, 56),
        asset_name: UNIT.slice(56),
      },
      original_principal: 1000n,
      original_interest: 50n,
      remaining_debt: debt,
      original_collateral_ada: 20_000_000n,
      remaining_collateral_ada: collateral,
      lender: owner(lender),
      borrower: owner(o.borrower),
      protectors: protectors.map((p) => ({
        kind: "ProtectorShare",
        owner: owner(p.key),
        original_reserve: p.reserve,
        remaining_reserve: p.reserve,
        premium_paid: p.premium,
      })),
      deposits: [
        {
          kind: "DepositRefund",
          owner: owner(o.borrower),
          lovelace: 3_000_000n,
          ordinal: 0n,
        },
      ],
      started_at_ms: started,
      maturity_ms: maturity,
      refinance_from: o.refinanceFrom
        ? { kind: "Some", value: o.refinanceFrom }
        : { kind: "None" },
    },
  };
  const datumCbor = encodeAbi("datum", datum as never);
  return {
    loanId: id,
    lane: "native",
    status: o.status ?? "active",
    currentRef: `${"9".repeat(64)}#0`,
    version: version.toString(),
    borrower: o.borrower,
    lender,
    protectors: protectors.map((p) => ({
      protector: p.key,
      originalReserve: p.reserve.toString(),
      remainingReserve: p.reserve.toString(),
      premiumPaid: p.premium.toString(),
    })),
    principalAsset: UNIT,
    originalPrincipal: "1000",
    originalInterest: "50",
    remainingDebt: debt.toString(),
    remainingCollateralLovelace: collateral.toString(),
    startedAtMs: started.toString(),
    maturityMs: maturity.toString(),
    confirmedSlot: "111996400",
    lastTx: "8".repeat(64),
    datumCbor,
    refinanceFrom: o.refinanceFrom ?? null,
  };
}

export type Mock = {
  offer?: () => { status?: number; body: unknown };
  offers?: unknown[];
  protections?: unknown[];
  positions?: unknown;
  loans?: Record<string, unknown>;
  build?: (path: string, body: unknown) => { status?: number; body: unknown };
  utxoRefs?: string[];
  /** Any other route (method, path, JSON body); null falls through to 404. */
  extra?: (
    method: string,
    path: string,
    body: unknown,
  ) => { status?: number; body: unknown } | null;
};

export async function mockApi(page: Page, m: Mock) {
  const requests: { path: string; body: unknown }[] = [];
  await page.route("**/api/v1/**", async (route: Route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    requests.push({
      path: p + url.search,
      body:
        route.request().method() !== "GET"
          ? route.request().postDataJSON()
          : null,
    });
    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (p === "/api/v1/network")
      return json(
        200,
        ok({
          network: "preprod",
          deploymentId: "d".repeat(64),
          provider: "gateway",
          lanes: [
            {
              lane: "native",
              vaultAddress: VAULT,
              loanAuthPolicy: POLICY,
              principalUnit: UNIT,
            },
          ],
          freshness: freshness(),
        }),
      );
    if (p === "/api/v1/offers")
      return json(
        200,
        ok({ items: m.offers ?? [], nextCursor: null, freshness: freshness() }),
      );
    if (p.startsWith("/api/v1/offers/")) {
      const r = m.offer?.() ?? fail(404, "NOT_FOUND", "No such offer.");
      return json(r.status ?? 200, r.body);
    }
    if (p === "/api/v1/protection-offers")
      return json(
        200,
        ok({
          items: m.protections ?? [],
          nextCursor: null,
          freshness: freshness(),
        }),
      );
    if (p.startsWith("/api/v1/loans/")) {
      const id = decodeURIComponent(p.split("/").pop() ?? "");
      const found = m.loans?.[id];
      return found
        ? json(200, ok(found))
        : json(404, fail(404, "NOT_FOUND", "No such agreement.").body);
    }
    if (p.endsWith("/positions"))
      return json(
        200,
        ok(
          m.positions ?? {
            address: "",
            paymentKeyHash: "0".repeat(56),
            borrowing: [],
            lending: [],
            protecting: [],
            openOffers: [],
            openProtection: [],
            freshness: freshness(),
          },
        ),
      );
    if (p.startsWith("/api/v1/utxos/"))
      return json(
        200,
        ok({
          address: decodeURIComponent(p.split("/").pop() ?? ""),
          utxos: (m.utxoRefs ?? []).map((r) => ({
            txHash: r.split("#")[0],
            outputIndex: Number(r.split("#")[1]),
            lovelace: "1",
          })),
          truncated: false,
        }),
      );
    if (p === "/api/v1/protocol-parameters")
      return json(
        200,
        ok({
          minFeeA: "44",
          minFeeB: "155381",
          maxTxSize: 16384,
          coinsPerUtxoByte: "4310",
          tip: {
            height: 5_510_002,
            slot: String(TIP_SLOT),
            hash: "e".repeat(64),
          },
        }),
      );
    if (p.startsWith("/api/v1/build/") && m.build) {
      const r = m.build(p, route.request().postDataJSON());
      return json(r.status ?? 200, r.body);
    }
    const other = m.extra?.(
      route.request().method(),
      p + url.search,
      route.request().method() !== "GET"
        ? route.request().postDataJSON()
        : null,
    );
    if (other) return json(other.status ?? 200, other.body);
    return json(404, fail(404, "NOT_FOUND", "No mock.").body);
  });
  await page.route("**/health", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ok({ status: "ok", network: "preprod", provider: "gateway" }),
      ),
    }),
  );
  return requests;
}

/** A connected test wallet whose outputs are fixed rows the mocked API knows. */
export async function fixedWallet(
  page: Page,
  ada = 40_000_000n,
  tusdm = 5000n,
) {
  const wallet = new TestWallet("7".repeat(64), "http://127.0.0.1:9/");
  wallet.mode = { ...PREPROD_WALLET, utxos: "fixed" };
  const rows: Row[] = [
    {
      tx_hash: "c".repeat(64),
      tx_index: 0,
      value: ada.toString(),
      asset_list: tusdm
        ? [
            {
              policy_id: UNIT.slice(0, 56),
              asset_name: UNIT.slice(56),
              quantity: tusdm.toString(),
            },
          ]
        : [],
    },
    { tx_hash: "c".repeat(64), tx_index: 1, value: "8000000" },
  ];
  wallet.fixedRows = rows;
  await wallet.install(page);
  return {
    wallet,
    key: Buffer.from(wallet.keyHash).toString("hex"),
    refs: rows.map((r) => `${r.tx_hash}#${r.tx_index}`),
  };
}

export async function connect(page: Page) {
  await page.getByTestId("wallet-button").click();
  await page
    .getByRole("button", { name: "Connect Shield Test Wallet" })
    .click();
  await expect(page.getByTestId("wallet-readiness")).toHaveText(
    "Preprod wallet verified",
    { timeout: 30_000 },
  );
  await page.keyboard.press("Escape");
  // The page takes clicks again once the panel has finished closing.
  await expect(page.getByRole("dialog", { name: "Wallet" })).toHaveCount(0);
}

export async function accessible(page: Page) {
  await settled(page);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual(
    [],
  );
}
