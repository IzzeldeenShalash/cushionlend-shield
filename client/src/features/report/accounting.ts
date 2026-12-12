/**
 * Accounting export: one row per event the chain records for a wallet, in
 * each role it holds. Everything comes from the wallet's indexed history
 * (agreements and their opening and closing transactions) and, where it was
 * read, each agreement's indexed transitions with their settlement flows.
 *
 * Amounts are signed from the wallet's side: positive into the wallet,
 * negative out of it (or forfeited). An event whose transaction is known but
 * whose amount the index does not state for this wallet keeps a blank
 * amount; an event the index does not record at all is left out. Nothing is
 * estimated.
 *
 * Self-contained (no imports), so it compiles on its own for unit tests.
 */

export type AccountingRole = "borrower" | "lender" | "protector";

export type AccountingEvent =
  | "origination"
  | "interest earned"
  | "premium received"
  | "premium paid"
  | "partial repayment"
  | "full repayment"
  | "default claim"
  | "position sale"
  | "refinance";

/** One agreement in the wallet's indexed history (credit endpoint). */
export type HistoryLoan = {
  loanId: string;
  outcome: string;
  asset: string;
  principal: string;
  interest: string;
  partialRepayments: number;
  createdTx: string | null;
  createdSlot: string | null;
  closedTx: string | null;
  closedSlot: string | null;
};

export type WalletHistory = {
  borrower: { loans: HistoryLoan[] };
  lender: { loans: HistoryLoan[] };
  protector: { loans: HistoryLoan[] };
};

/** The parts of an agreement's indexed detail the export reads. */
export type AgreementDetail = {
  loan: {
    status: string;
    principalAsset: string;
    remainingDebt: string;
    remainingCollateralLovelace: string;
    protectors: {
      protector: string;
      originalReserve: string;
      remainingReserve: string;
      premiumPaid: string;
    }[];
  };
  transitions: {
    action: string;
    txHash: string;
    slot: string;
    flows?: Record<string, string>;
  }[];
};

export type AccountingRow = {
  /** Ledger time in POSIX milliseconds. */
  atMs: number;
  loanId: string;
  role: AccountingRole;
  event: AccountingEvent;
  /** "ADA", the settlement ticker, or the asset unit. */
  asset: string;
  /** Signed base units (lovelace for ADA); null when not stated. */
  amount: bigint | null;
  txHash: string;
};

/** Preprod slot zero in POSIX milliseconds; one slot per second. */
export const SLOT_ZERO_MS = 1_655_683_200_000;

export const slotToMs = (slot: string) => SLOT_ZERO_MS + Number(slot) * 1000;

const ROLE_ORDER: Record<AccountingRole, number> = {
  borrower: 0,
  lender: 1,
  protector: 2,
};
const EVENT_ORDER: Record<AccountingEvent, number> = {
  origination: 0,
  "premium paid": 1,
  "premium received": 2,
  "position sale": 3,
  "partial repayment": 4,
  "full repayment": 5,
  refinance: 6,
  "interest earned": 7,
  "default claim": 8,
};

function big(v: string | undefined | null): bigint | null {
  if (v === undefined || v === null || !/^-?\d+$/.test(v)) return null;
  return BigInt(v);
}

const neg = (v: bigint | null) => (v === null ? null : -v);
const total = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);

/**
 * The wallet's accounting rows, oldest first.
 *
 * `details` maps loan IDs to their indexed detail; a missing or null entry
 * means it could not be read, and only the history's own facts are used.
 */
export function accountingRows(
  history: WalletHistory,
  details: ReadonlyMap<string, AgreementDetail | null>,
  opts: { paymentKeyHash: string; assetName: (unit: string) => string },
): AccountingRow[] {
  const out: AccountingRow[] = [];
  const roles: [AccountingRole, HistoryLoan[]][] = [
    ["borrower", history.borrower.loans],
    ["lender", history.lender.loans],
    ["protector", history.protector.loans],
  ];
  for (const [role, loans] of roles)
    for (const l of loans)
      out.push(
        ...rowsFor(role, l, details.get(l.loanId) ?? null, opts.paymentKeyHash)
          .filter((r) => r.txHash)
          .map((r) => ({
            ...r,
            loanId: l.loanId,
            role,
            asset: r.asset === "ADA" ? "ADA" : opts.assetName(r.asset),
          })),
      );
  return out.sort(
    (a, b) =>
      a.atMs - b.atMs ||
      a.loanId.localeCompare(b.loanId) ||
      ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
      EVENT_ORDER[a.event] - EVENT_ORDER[b.event] ||
      a.asset.localeCompare(b.asset),
  );
}

type Draft = Omit<AccountingRow, "loanId" | "role">;

function rowsFor(
  role: AccountingRole,
  l: HistoryLoan,
  d: AgreementDetail | null,
  pkh: string,
): Draft[] {
  const rows: Draft[] = [];
  const unit = d?.loan.principalAsset ?? l.asset;
  const principal = BigInt(l.principal);
  const interest = BigInt(l.interest);
  const opened =
    l.createdTx && l.createdSlot !== null
      ? { txHash: l.createdTx, atMs: slotToMs(l.createdSlot) }
      : null;
  const closedAt =
    l.closedTx && l.closedSlot !== null
      ? { txHash: l.closedTx, atMs: slotToMs(l.closedSlot) }
      : null;
  const at = (t: { txHash: string; slot: string }) => ({
    txHash: t.txHash,
    atMs: slotToMs(t.slot),
  });
  const add = (
    when: { txHash: string; atMs: number } | null,
    event: AccountingEvent,
    amount: bigint | null,
    asset = unit,
  ) => {
    if (when) rows.push({ ...when, event, asset, amount });
  };

  const transitions = d?.transitions ?? [];
  const tagOf = (t: AgreementDetail["transitions"][number]) =>
    t.flows?.updateAction ?? t.flows?.closeAction ?? null;
  const closing = transitions.find((t) => t.action === "agreement-closed");
  const flows = closing?.flows ?? {};
  const outcome = l.outcome;
  // The last state of a closed agreement: what its closing transaction settled.
  const last = d && d.loan.status === "closed" ? d.loan : null;
  const finalDebt = last ? BigInt(last.remainingDebt) : null;
  const finalCollateral = last
    ? BigInt(last.remainingCollateralLovelace)
    : null;
  const settled =
    big(flows["tokens:Repayment"]) ??
    finalDebt ??
    (l.partialRepayments === 0 ? principal + interest : null);

  // Partial repayments: the debt each one removed.
  const partials = (from: number) =>
    transitions
      .slice(from)
      .filter((t) => t.action === "agreement-updated")
      .filter((t) => tagOf(t) === "PartialTag")
      .map((t) => {
        const delta = big(t.flows?.debtDelta);
        return {
          t,
          paid:
            delta !== null && delta < 0n
              ? -delta
              : big(t.flows?.["tokens:Repayment"]),
        };
      });
  const lastIndexOf = (tag: string) => {
    let n = -1;
    transitions.forEach((t, i) => {
      if (t.action === "agreement-updated" && tagOf(t) === tag) n = i;
    });
    return n;
  };

  if (role === "borrower") {
    add(opened, "origination", principal);
    if (d) {
      const premiums = total(
        d.loan.protectors.map((p) => BigInt(p.premiumPaid)),
      );
      if (premiums > 0n) add(opened, "premium paid", -premiums);
    }
    for (const { t, paid } of partials(0))
      add(at(t), "partial repayment", neg(paid));
    if (outcome === "repaid") add(closedAt, "full repayment", neg(settled));
    if (outcome === "refinanced") add(closedAt, "refinance", neg(settled));
    if (outcome === "defaulted")
      add(
        closedAt,
        "default claim",
        neg(big(flows["lovelace:DefaultProceeds"]) ?? finalCollateral),
        "ADA",
      );
    return rows;
  }

  if (role === "lender") {
    // History follows the current holder: after a sale the wallet is the
    // buyer, so it did not fund the loan and its record starts at the sale.
    const sale = lastIndexOf("AssignLenderTag");
    const bought = sale >= 0;
    const saleTx = transitions[sale];
    if (bought && saleTx)
      add(
        at(saleTx),
        "position sale",
        neg(big(saleTx.flows?.["tokens:Purchase"])),
      );
    else add(opened, "origination", -principal);
    for (const { t, paid } of partials(bought ? sale + 1 : 0))
      add(at(t), "partial repayment", paid);
    if (outcome === "repaid") add(closedAt, "full repayment", settled);
    if (outcome === "refinanced") add(closedAt, "refinance", settled);
    if ((outcome === "repaid" || outcome === "refinanced") && !bought)
      add(closedAt, "interest earned", interest);
    if (outcome === "defaulted") {
      add(
        closedAt,
        "default claim",
        big(flows["lovelace:DefaultProceeds"]) ?? finalCollateral,
        "ADA",
      );
      const tokens = big(flows["tokens:DefaultProceeds"]);
      const reserves = last
        ? total(last.protectors.map((p) => BigInt(p.remainingReserve)))
        : null;
      // In-kind reserves, where the closing flows state them.
      if (tokens !== null || (reserves !== null && reserves > 0n))
        add(closedAt, "default claim", tokens);
    }
    return rows;
  }

  // Protector: the wallet's own shares of the reserves.
  if (!d) {
    add(opened, "origination", null);
    if (outcome === "repaid") add(closedAt, "full repayment", null);
    if (outcome === "refinanced") add(closedAt, "refinance", null);
    if (outcome === "defaulted") add(closedAt, "default claim", null);
    return rows;
  }
  const own = d.loan.protectors.filter((p) => p.protector === pkh);
  const all = d.loan.protectors.length;
  const ownRemaining = total(own.map((p) => BigInt(p.remainingReserve)));
  const sale = lastIndexOf("AssignProtectorTag");
  const saleTx = transitions[sale];
  if (sale < 0) {
    add(
      opened,
      "origination",
      -total(own.map((p) => BigInt(p.originalReserve))),
    );
    const premium = total(own.map((p) => BigInt(p.premiumPaid)));
    if (premium > 0n) add(opened, "premium received", premium);
  } else if (all === 1 && own.length === 1 && saleTx) {
    // The only share changed hands, and the wallet holds it: it bought it.
    add(
      at(saleTx),
      "position sale",
      neg(big(saleTx.flows?.["tokens:Purchase"])),
    );
  }
  // With several shares and a sale, whose share moved is not recorded.
  const released = last ? ownRemaining : null;
  if (outcome === "repaid") add(closedAt, "full repayment", released);
  if (outcome === "refinanced") add(closedAt, "refinance", released);
  if (outcome === "defaulted") {
    // Exact only when the wallet holds every share; reserves left over after
    // the claim come back tagged as Reserve.
    const sole = last !== null && own.length === all && all > 0;
    const back = big(flows["tokens:Reserve"]) ?? 0n;
    add(
      closedAt,
      "default claim",
      sole && closing ? -(ownRemaining - back) : null,
    );
  }
  return rows;
}

/* ---------------------------------------------------------------- CSV */

export const CSV_HEADER = [
  "date_utc",
  "loan_id",
  "role",
  "event",
  "asset",
  "amount",
  "tx_hash",
] as const;

/** Exact decimal text of signed base units with `places` decimals. */
export function decimalText(value: bigint, places: number): string {
  const sign = value < 0n ? "-" : "";
  const abs = value < 0n ? -value : value;
  if (places === 0) return `${sign}${abs}`;
  const scale = 10n ** BigInt(places);
  const frac = (abs % scale).toString().padStart(places, "0");
  return `${sign}${abs / scale}.${frac}`;
}

/** One RFC 4180 field: quoted when it holds a comma, quote or line break. */
export function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The rows as RFC 4180 CSV: a header row, CRLF line ends. */
export function toCsv(rows: AccountingRow[]): string {
  const lines = [
    CSV_HEADER.join(","),
    ...rows.map((r) =>
      [
        new Date(r.atMs).toISOString(),
        r.loanId,
        r.role,
        r.event,
        r.asset,
        r.amount === null
          ? ""
          : decimalText(r.amount, r.asset === "ADA" ? 6 : 0),
        r.txHash,
      ]
        .map(csvField)
        .join(","),
    ),
  ];
  return `${lines.join("\r\n")}\r\n`;
}
