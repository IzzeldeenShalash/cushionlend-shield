/**
 * What a phone is told, derived from the same indexed facts as the in-app
 * notifications (client/src/features/activity/notifications.ts and
 * reserve-returned.ts): maturity within 24 hours or 1 hour, repayments,
 * claims after maturity, and a protector's reserve coming back. Pure.
 */

/** Preprod's slot zero in ms, as the client uses for ledger time. */
export const SLOT_ZERO_MS = 1_655_683_200_000;
const HOUR = 3_600_000;

export type Party = "borrower" | "lender" | "protector";

/** One indexed agreement as the read API serves it, with its transitions. */
export type LoanFacts = {
  loanId: string;
  lane: "native" | "programmable";
  status: "active" | "closed";
  borrower: string;
  lender: string;
  maturityMs: string;
  originalPrincipal: string;
  originalInterest: string;
  protectors: {
    protector: string;
    originalReserve: string;
    remainingReserve: string;
  }[];
  transitions: {
    eventId: string;
    action: string;
    txHash: string;
    blockHeight: number;
    slot: string;
    flows?: Record<string, string>;
  }[];
};

/** One message for one wallet (payment key hash). */
export type PushMessage = {
  /** Stable per wallet and event: the same event is sent once. */
  id: string;
  key: string;
  title: string;
  body: string;
  /** A same-origin app path the notification opens. */
  url: string;
  urgency: "normal" | "high";
};

export const shortId = (hex: string) => `${hex.slice(0, 8)}…${hex.slice(-6)}`;
const grouped = (n: bigint) => n.toLocaleString("en-US");
const INT = /^-?(0|[1-9]\d{0,39})$/;
const int = (v: string | undefined): bigint | null =>
  v !== undefined && INT.test(v) ? BigInt(v) : null;
export const slotMs = (slot: string) => SLOT_ZERO_MS + Number(slot) * 1000;
const tickerOf = (loan: LoanFacts) =>
  loan.lane === "native" ? "tUSDM" : "tokens";

/** Each party key of an agreement once, borrower first. */
export function parties(loan: LoanFacts): [string, Party][] {
  const out = new Map<string, Party>();
  out.set(loan.borrower, "borrower");
  if (!out.has(loan.lender)) out.set(loan.lender, "lender");
  for (const p of loan.protectors)
    if (!out.has(p.protector)) out.set(p.protector, "protector");
  return [...out.entries()];
}

/**
 * Reserve returned to `key` by each repayment, by the client's rule
 * (spec/ECONOMICS.md, Settlement): a full repayment returns each remaining
 * reserve; a partial payment releases floor(R0 × D ÷ D0) − floor(R0 × D′ ÷ D0)
 * and a zero release is omitted. When the index's figures disagree with
 * the tagged payouts, or one is missing, the amount is null.
 */
export function reserveReleases(
  key: string,
  loan: LoanFacts,
): { txHash: string; partial: boolean; amount: bigint | null }[] {
  const mine = loan.protectors
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.protector === key);
  if (mine.length === 0) return [];
  const p0 = int(loan.originalPrincipal);
  const i0 = int(loan.originalInterest);
  const d0 = p0 !== null && i0 !== null ? p0 + i0 : null;
  const r0 = loan.protectors.map((p) => int(p.originalReserve));
  const steps = [...loan.transitions].sort(
    (a, b) => a.blockHeight - b.blockHeight,
  );
  const out: { txHash: string; partial: boolean; amount: bigint | null }[] = [];
  let debt: bigint | null = d0 !== null && d0 > 0n ? d0 : null;
  for (const t of steps) {
    const flows = t.flows ?? {};
    const tagged = int(flows["tokens:Reserve"]);
    if (t.action === "agreement-updated") {
      const delta = int(flows.debtDelta);
      const before = debt;
      if (flows.updateAction !== "PartialTag") {
        if (delta !== null && delta !== 0n) debt = null;
        continue;
      }
      const after = before !== null && delta !== null ? before + delta : null;
      debt = after;
      let amount: bigint | null = null;
      const known = r0.every((r): r is bigint => r !== null);
      if (before !== null && after !== null && d0 !== null && known) {
        const release = (r0 as bigint[]).map(
          (r) => (r * before) / d0 - (r * after) / d0,
        );
        const own = mine.reduce((sum, { i }) => sum + (release[i] ?? 0n), 0n);
        const total = release.reduce((sum, x) => sum + x, 0n);
        if (own <= 0n) continue;
        amount = tagged === null || tagged === total ? own : null;
      } else if (loan.protectors.length === 1) {
        amount = tagged;
      }
      if (amount === null || amount <= 0n) continue;
      out.push({ txHash: t.txHash, partial: true, amount });
    } else if (
      t.action === "agreement-closed" &&
      flows.closeAction === "RepayTag"
    ) {
      const own = mine.reduce(
        (sum, { p }) => sum + (int(p.remainingReserve) ?? 0n),
        0n,
      );
      const total = loan.protectors.reduce(
        (sum, p) => sum + (int(p.remainingReserve) ?? 0n),
        0n,
      );
      if (own === 0n) continue;
      out.push({
        txHash: t.txHash,
        partial: false,
        amount: tagged === null || tagged === total ? own : null,
      });
    }
  }
  return out;
}

/** The reserve sentence, worded as the in-app alert. */
export function reserveSentence(
  loanId: string,
  amount: bigint | null,
  partial: boolean,
  ticker = "tUSDM",
): string {
  const loan = shortId(loanId);
  if (partial)
    return amount === null
      ? `Part of your reserve on loan ${loan} was returned: the borrower repaid part of the loan.`
      : `${grouped(amount)} ${ticker} of your reserve on loan ${loan} was returned: the borrower repaid part of the loan.`;
  return amount === null
    ? `Your reserve on loan ${loan} was returned: the borrower repaid.`
    : `Your reserve of ${grouped(amount)} ${ticker} on loan ${loan} was returned: the borrower repaid.`;
}

const loanPath = (loanId: string) => `/app/loans/${loanId}`;

/**
 * Messages for one confirmed transition of `loan`: a full or partial
 * repayment, or a claim after maturity. Other steps are not pushed.
 */
export function eventMessages(
  loan: LoanFacts,
  txHash: string,
  action: string,
): PushMessage[] {
  const t = loan.transitions.find(
    (x) => x.txHash === txHash && x.action === action,
  );
  if (!t) return [];
  const flows = t.flows ?? {};
  const kind =
    action === "agreement-closed" && flows.closeAction === "RepayTag"
      ? "repaid"
      : action === "agreement-updated" && flows.updateAction === "PartialTag"
        ? "partial"
        : action === "agreement-closed" && flows.closeAction === "DefaultTag"
          ? "claimed"
          : null;
  if (!kind) return [];
  const ref = shortId(loan.loanId);
  const id = `tx:${txHash}:${action}`;
  const out: PushMessage[] = [];
  for (const [key, role] of parties(loan)) {
    if (role === "protector") {
      if (kind === "claimed")
        out.push({
          id,
          key,
          title: "Reserve claimed",
          body: `Your reserve on loan ${ref} was claimed after maturity.`,
          url: loanPath(loan.loanId),
          urgency: "normal",
        });
      continue;
    }
    const borrower = role === "borrower";
    const text =
      kind === "repaid"
        ? {
            title: "Repaid in full",
            body: borrower
              ? `Your loan ${ref} has been fully repaid.`
              : `Loan ${ref} has been fully repaid.`,
          }
        : kind === "partial"
          ? {
              title: "Partial repayment confirmed",
              body: `A partial repayment was confirmed for loan ${ref}.`,
            }
          : {
              title: borrower ? "Collateral claimed" : "Claim confirmed",
              body: borrower
                ? `The collateral and reserves of loan ${ref} were claimed after maturity.`
                : `Your claim on loan ${ref} is confirmed: the collateral and reserves were paid out.`,
            };
    out.push({
      id,
      key,
      ...text,
      url: loanPath(loan.loanId),
      urgency: "normal",
    });
  }
  // Protectors: the reserve a repayment returned to them.
  if (kind === "repaid" || kind === "partial")
    for (const p of new Set(loan.protectors.map((x) => x.protector))) {
      const release = reserveReleases(p, loan).find((r) => r.txHash === txHash);
      if (!release) continue;
      out.push({
        id: `reserve:${txHash}:${loan.loanId}`,
        key: p,
        title: release.partial ? "Reserve partly returned" : "Reserve returned",
        body: reserveSentence(
          loan.loanId,
          release.amount,
          release.partial,
          tickerOf(loan),
        ),
        url: "/app/protection",
        urgency: "normal",
      });
    }
  return out;
}

/**
 * Maturity reminders: within 24 hours, then within 1 hour, by the clock.
 * Only the most urgent reached step is sent, each step once per wallet.
 */
export function reminderMessages(
  loan: LoanFacts,
  nowMs: number,
): PushMessage[] {
  if (loan.status !== "active") return [];
  const left = Number(loan.maturityMs) - nowMs;
  if (!(left > 0) || left > 24 * HOUR) return [];
  const step = left <= HOUR ? "1h" : "24h";
  const within = step === "1h" ? "1 hour" : "24 hours";
  const ref = shortId(loan.loanId);
  return parties(loan).map(([key, role]) => ({
    id: `maturity:${loan.loanId}:${step}`,
    key,
    title: "Maturity reminder",
    body:
      role === "borrower"
        ? `Loan ${ref} matures within ${within}. Repay before maturity to keep your collateral.`
        : `Loan ${ref} matures within ${within}.`,
    url:
      role === "borrower"
        ? `${loanPath(loan.loanId)}/repay`
        : loanPath(loan.loanId),
    urgency: step === "1h" ? "high" : "normal",
  }));
}
