/**
 * The dashboard's mocked chain: the connected test wallet's agreements,
 * history, offers and protocol figures. Shared by the dashboard suite and
 * the README screens so both show the same data.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  fixedWallet,
  freshness,
  loanView,
  mockApi,
  offer,
  ok,
  UNIT,
} from "../borrow/mock";

export const SLOT_ZERO_MS = 1_655_683_200_000;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const slot = (ms: number) =>
  String(Math.floor((ms - SLOT_ZERO_MS) / 1000));
export const coverage = {
  ...freshness(),
  complete: true,
  rollbacks: 0,
  lastRollback: null,
  label: "Complete since the deployment",
};

export type Hist = {
  loanId: string;
  outcome: "active" | "repaid" | "defaulted" | "refinanced";
  principal: number;
  interest: number;
  opened: number;
  closed?: number;
};
export function role(loans: Hist[]) {
  const count = (o: string) => loans.filter((l) => l.outcome === o).length;
  return {
    agreements: loans.length,
    active: count("active"),
    repaid: count("repaid"),
    defaulted: count("defaulted"),
    refinanced: count("refinanced"),
    unclassified: 0,
    firstSlot: loans.length
      ? slot(Math.min(...loans.map((l) => l.opened)))
      : null,
    lastSlot: loans.length
      ? slot(Math.max(...loans.map((l) => l.opened)))
      : null,
    loans: loans.map((l) => ({
      loanId: l.loanId,
      outcome: l.outcome,
      asset: UNIT,
      principal: String(l.principal),
      interest: String(l.interest),
      partialRepayments: 0,
      createdTx: txOf("c", l.loanId),
      createdSlot: slot(l.opened),
      closedTx: l.closed ? txOf("d", l.loanId) : null,
      closedSlot: l.closed ? slot(l.closed) : null,
    })),
  };
}

export const id = (c: string) => c.repeat(64).slice(0, 64);
/** A distinct transaction hash per agreement and step. */
export const txOf = (step: string, loanId: string) =>
  `${step}${loanId.slice(1)}`;

/** An indexed transition of an agreement, `ago` ms before now. */
export function step(
  loanId: string,
  tag: string,
  action: string,
  detail: string | null,
  at: number,
  height: number,
) {
  return {
    eventId: `${height}-${tag}`,
    action,
    kind: "Agreement",
    lane: "native",
    loanId,
    txHash: txOf(tag, loanId),
    blockHeight: height,
    blockHash: "e".repeat(64),
    slot: slot(at),
    inputRef: null,
    outputRef: null,
    priorVersion: null,
    newVersion: action === "agreement-closed" ? null : "1",
    flows: detail
      ? action === "agreement-closed"
        ? { closeAction: detail }
        : { updateAction: detail }
      : {},
  };
}

export async function setup(
  page: import("@playwright/test").Page,
  opts: {
    offers?: (key: string, now: number) => unknown[];
    /** Settled protector history, for the protection page only. */
    settled?: (now: number) => Hist[];
    commitments?: (key: string, now: number) => unknown[];
    /** Secondary-market listings; the wallet's own are those it signed. */
    listings?: (
      key: string,
      now: number,
    ) => { seller: string; validity?: unknown }[];
    /** The index's latest transitions (analytics), e.g. position sales. */
    recent?: (now: number) => unknown[];
    /** The protocol's totals per asset (analytics). */
    assets?: unknown[];
    /** Protocol transactions per 30-day window (analytics). */
    transactions?: unknown;
    /** Further API answers by path, e.g. transactions for the X-Ray. */
    routes?: (path: string) => unknown;
  } = {},
) {
  const now = Date.now();
  const { key, refs } = await fixedWallet(page);
  const other = "2".repeat(56);
  const view = (
    loanId: string,
    o: Partial<ReturnType<typeof loanView>>,
    base: Parameters<typeof loanView>[0],
  ) => ({ ...loanView({ ...base, id: loanId }), ...o });
  const lending = [
    view(
      id("3482"),
      {
        originalPrincipal: "2500",
        originalInterest: "263",
        remainingDebt: "2763",
        startedAtMs: String(now - 5 * DAY),
        maturityMs: String(now + 20 * DAY),
      },
      { borrower: other, lender: key },
    ),
    view(
      id("51a9"),
      {
        originalPrincipal: "1700",
        originalInterest: "140",
        remainingDebt: "1840",
        startedAtMs: String(now - 2 * DAY),
        // Within 24 hours of the chain tip: a maturity reminder.
        maturityMs: String(now + 20 * HOUR),
      },
      { borrower: other, lender: key },
    ),
  ];
  const borrowing = [
    view(
      id("7710"),
      {
        originalPrincipal: "2000",
        originalInterest: "100",
        remainingDebt: "2100",
        startedAtMs: String(now - 6 * DAY),
        maturityMs: String(now + 24 * DAY),
      },
      { borrower: key },
    ),
  ];
  const protecting = [
    view(
      id("9051"),
      {
        originalPrincipal: "3000",
        originalInterest: "180",
        maturityMs: String(now + 20 * DAY),
      },
      {
        borrower: other,
        protectors: [
          { key, reserve: 250n, premium: 15n },
          { key: "4".repeat(56), reserve: 200n, premium: 12n },
        ],
      },
    ),
  ];
  const repaidHistory: Hist[] = Array.from({ length: 8 }, (_, i) => ({
    loanId: id(`2930${i}`),
    outcome: "repaid",
    principal: 1000,
    interest: 50,
    opened: now - (85 - i * 10) * DAY,
    closed: i === 7 ? now - 2 * HOUR : now - (78 - i * 10) * DAY,
  }));
  const credit = {
    address: "",
    paymentKeyHash: key,
    coverage,
    truncated: false,
    borrower: role([
      ...repaidHistory,
      {
        loanId: id("7710"),
        outcome: "active",
        principal: 2000,
        interest: 100,
        opened: now - 9 * DAY,
      },
    ]),
    lender: role([
      {
        loanId: id("3482"),
        outcome: "active",
        principal: 2500,
        interest: 263,
        opened: now - 12 * DAY,
      },
      {
        loanId: id("51a9"),
        outcome: "active",
        principal: 1700,
        interest: 140,
        opened: now - 26 * HOUR,
      },
    ]),
    protector: role([
      {
        loanId: id("9051"),
        outcome: "active",
        principal: 3000,
        interest: 180,
        opened: now - 5 * HOUR,
      },
      ...(opts.settled?.(now) ?? []),
    ]),
    limitations: [],
  };
  const analytics = {
    coverage,
    truncated: false,
    agreements: {
      originated: 41,
      active: 9,
      closed: 32,
      repaid: 27,
      defaulted: 3,
      refinanced: 2,
      unclassified: 0,
      partialRepayments: 6,
      assignments: 2,
    },
    assets: opts.assets ?? [],
    activeCollateralLovelace: "128430000000",
    openOffers: 4,
    openProtection: 3,
    recent: opts.recent?.(now) ?? [],
    transactions: opts.transactions ?? null,
  };
  // The index's transitions of each followed agreement (the activity feed).
  const views = new Map(
    [...lending, ...borrowing, ...protecting].map((v) => [v.loanId, v]),
  );
  const history: Record<string, ReturnType<typeof step>[]> = {
    [id("7710")]: [
      step(
        id("7710"),
        "c",
        "agreement-created",
        null,
        now - 9 * DAY,
        5_400_100,
      ),
      step(
        id("7710"),
        "f",
        "agreement-updated",
        "PartialTag",
        now - 2 * DAY,
        5_509_200,
      ),
    ],
    [id("3482")]: [
      step(
        id("3482"),
        "c",
        "agreement-created",
        null,
        now - 12 * DAY,
        5_380_000,
      ),
      step(
        id("3482"),
        "a",
        "agreement-updated",
        "AssignLenderTag",
        now - 3 * DAY,
        5_505_100,
      ),
      step(
        id("3482"),
        "f",
        "agreement-updated",
        "PartialTag",
        now - 3 * HOUR,
        5_509_900,
      ),
    ],
    [id("51a9")]: [
      step(
        id("51a9"),
        "c",
        "agreement-created",
        null,
        now - 26 * HOUR,
        5_509_500,
      ),
    ],
    [id("9051")]: [
      step(
        id("9051"),
        "c",
        "agreement-created",
        null,
        now - 5 * HOUR,
        5_509_850,
      ),
    ],
  };
  await mockApi(page, {
    utxoRefs: refs,
    offers: opts.offers?.(key, now),
    // The detail of the first listed offer, live on chain.
    offer: opts.offers
      ? () => ({ body: ok({ offer: opts.offers?.(key, now)[0], live: true }) })
      : undefined,
    positions: {
      address: "",
      paymentKeyHash: key,
      borrowing,
      lending,
      protecting,
      openOffers: [],
      openProtection: opts.commitments?.(key, now) ?? [],
      freshness: freshness(),
    },
    loans: Object.fromEntries(
      [...views].map(([loanId, loan]) => [
        loanId,
        {
          loan,
          transitions: history[loanId] ?? [],
          successor: null,
          freshness: freshness(),
        },
      ]),
    ),
    extra: (_method, path) =>
      opts.routes?.(path)
        ? { body: ok(opts.routes(path)) }
        : opts.listings && path.startsWith("/api/v1/listings?")
          ? {
              body: ok({
                items: opts
                  .listings(key, now)
                  .filter((l) => !path.includes("seller=") || l.seller === key)
                  .filter(
                    (l) =>
                      path.includes("includeStale=true") ||
                      l.validity === "valid",
                  ),
              }),
            }
          : path.startsWith("/api/v1/credit/")
            ? { body: ok(credit) }
            : path === "/api/v1/analytics"
              ? { body: ok(analytics) }
              : null,
  });
  // The chain tip is now, so ledger time and the fixtures' times agree.
  await page.route("**/api/v1/protocol-parameters", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(
        ok({
          minFeeA: "44",
          minFeeB: "155381",
          maxTxSize: 16384,
          coinsPerUtxoByte: "4310",
          tip: { height: 5_510_002, slot: slot(now), hash: "e".repeat(64) },
        }),
      ),
    }),
  );
}

/** The market's five open offers, one of them the wallet's own. */
export function marketOffers(key: string, now: number) {
  const at = (o: Record<string, string | null>) =>
    offer({ expiryMs: String(now + 20 * HOUR), ...o });
  return [
    at({
      lender: "5".repeat(56),
      principal: "2000",
      interest: "250",
      collateralLovelace: "10000000000",
      durationMs: String(30 * DAY),
      minProtection: "500",
      maxProtection: "1000",
    }),
    at({
      lender: "6".repeat(56),
      principal: "1500",
      interest: "165",
      collateralLovelace: "7500000000",
      durationMs: String(60 * DAY),
      minProtection: "300",
      maxProtection: "800",
    }),
    at({
      lender: "7".repeat(56),
      principal: "1000",
      interest: "105",
      collateralLovelace: "5000000000",
      durationMs: String(30 * DAY),
      maxProtection: "0",
    }),
    at({
      lender: key,
      principal: "3000",
      interest: "294",
      collateralLovelace: "15000000000",
      durationMs: String(90 * DAY),
      minProtection: "1000",
      maxProtection: "2000",
    }),
    at({
      lender: "8".repeat(56),
      principal: "750",
      interest: "71",
      collateralLovelace: "3750000000",
      durationMs: String(30 * DAY),
      allowedBorrower: "9".repeat(56),
    }),
  ];
}

/* Real Preprod transactions the indexer tests replay, for the X-Ray. */
const CHAIN = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("./xray-transactions.json", import.meta.url)),
    "utf8",
  ),
) as {
  blocks: {
    height: number;
    slot: number;
    txs: { txHash: string; cbor: string }[];
  }[];
};
export const chainTx = (prefix: string) => {
  for (const b of CHAIN.blocks)
    for (const t of b.txs)
      if (t.txHash.startsWith(prefix))
        return { ...t, height: b.height, slot: String(b.slot) };
  throw new Error(`No fixture transaction ${prefix}`);
};

/**
 * The X-Ray's scene: an agreement opened on Preprod, its repayment, an
 * offer and a commitment, with the options `setup` needs to serve them.
 */
export function xrayScene() {
  const borrow = chainTx("3fa54ac0c4");
  const repay = chainTx("7613c0c9db");
  const lend = chainTx("d41a4a8c9b");
  const protect = chainTx("39022e7e1a");
  const loan =
    "21fe4fb17025f1634bf800777148e9cd18ab7be70157c6c15edbd65c7356b9a2";
  const event = (
    t: ReturnType<typeof chainTx>,
    action: string,
    kind: string,
    o: Record<string, unknown> = {},
  ) => ({
    eventId: `${t.txHash}:${action}`,
    kind,
    action,
    lane: "native",
    blockHeight: t.height,
    slot: t.slot,
    inputRef: null,
    outputRef: null,
    loanId: null,
    priorVersion: null,
    newVersion: null,
    flows: {},
    ...o,
  });
  const events: Record<string, unknown[]> = {
    [borrow.txHash]: [
      event(borrow, "agreement-created", "Agreement", {
        outputRef: `${borrow.txHash}#0`,
        loanId: loan,
        newVersion: "0",
      }),
      event(borrow, "protection-spent", "ProtectionOffer", {
        inputRef: `${protect.txHash}#0`,
      }),
      event(borrow, "offer-spent", "LendingOffer", {
        inputRef: `${lend.txHash}#0`,
      }),
    ],
    [repay.txHash]: [
      event(repay, "agreement-closed", "Agreement", {
        loanId: loan,
        priorVersion: "0",
        flows: {
          closeAction: "RepayTag",
          "tokens:Repayment": "65000",
          "tokens:Collateral": "0",
          "tokens:StateDeposit": "0",
        },
      }),
    ],
    [lend.txHash]: [
      event(lend, "offer-posted", "LendingOffer", {
        outputRef: `${lend.txHash}#0`,
      }),
    ],
    [protect.txHash]: [
      event(protect, "protection-posted", "ProtectionOffer", {
        outputRef: `${protect.txHash}#0`,
      }),
    ],
  };
  const txs = [borrow, repay, lend, protect];
  // The learned check: scored for the opened agreement, and not enough
  // indexed history for the repayment.
  const learnedCheck = (hash: string, scored: boolean) => ({
    txHash: hash,
    status: scored ? "scored" : "insufficient-data",
    minimumTrainingSize: 50,
    trainingSize: scored ? 64 : 12,
    trainedAt: new Date().toISOString(),
    truncated: false,
    model: {
      method: "isolation-forest",
      trees: 100,
      sampleSize: scored ? 64 : 0,
      seed: 24301,
      features: [],
    },
    score: scored ? 0.43 : null,
    percentile: scored ? 41 : null,
    verdict: scored ? "typical" : null,
    contributions: scored
      ? [
          {
            feature: "events",
            detail:
              "3 protocol events in one transaction, against a median of 1.",
            weight: 1.6,
          },
        ]
      : [],
    coverage,
    note: "Experimental and informational.",
  });
  const options: Parameters<typeof setup>[1] = {
    assets: [
      {
        unit: UNIT,
        originated: 41,
        active: 12,
        originatedPrincipal: String(41 * 60_500),
        outstandingDebt: "31250",
        activeReserves: "9800",
        reserveCoverageBps: "3136",
      },
    ],
    transactions: {
      days: 30,
      current: { total: 128, flagged: 2, highRisk: 1, verified: 126 },
      previous: { total: 104, flagged: 3, highRisk: 1, verified: 101 },
    },
    recent: () =>
      [repay, lend, protect, borrow].map((t) => ({
        txHash: t.txHash,
        action: "agreement-updated",
        detail: null,
        loanId: t === repay ? loan : null,
        newVersion: null,
        blockHeight: t.height,
        slot: t.slot,
      })),
    routes: (path) => {
      for (const t of txs) {
        if (path === `/api/v1/tx/${t.txHash}`)
          return {
            txHash: t.txHash,
            status: "confirmed",
            blockHash: "e".repeat(64),
            blockHeight: t.height,
            slot: t.slot,
            confirmations: 5_510_002 - t.height + 1,
            cbor: t.cbor,
            tipHeight: 5_510_002,
          };
        if (path === `/api/v1/explorer/tx/${t.txHash}`)
          return { txHash: t.txHash, events: events[t.txHash], coverage };
        if (path === `/api/v1/analytics/anomaly/${t.txHash}`)
          return learnedCheck(t.txHash, t !== repay);
      }
      return null;
    },
  };
  return { borrow, repay, lend, protect, loan, options };
}
