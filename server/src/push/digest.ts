import { type LoanFacts, type Party, shortId, slotMs } from "./messages.js";

/**
 * The weekly digest of one wallet, built from indexed agreements only:
 * loans due in the next 7 days, repayments and claims in the last 7 days,
 * and how many open offers take protection now. Pure: the same input
 * always gives the same digest.
 */

export const DAY = 86_400_000;
const WEEK = 7 * DAY;

export type DigestLoan = LoanFacts & {
  /** The wallet's role in this agreement. */
  role: Party;
  remainingDebt: string;
};

export type Digest = {
  address: string;
  /** ISO week of `to`, e.g. "2026-W50". */
  week: string;
  from: string;
  to: string;
  dueSoon: {
    loanId: string;
    role: Party;
    maturityMs: string;
    remainingDebt: string;
    asset: string;
  }[];
  repayments: {
    loanId: string;
    role: Party;
    txHash: string;
    atMs: number;
    kind: "full" | "partial";
    /** Base units repaid, where the index tags them. */
    amount: string | null;
    asset: string;
  }[];
  claims: { loanId: string; role: Party; txHash: string; atMs: number }[];
  /** Open, unexpired lending offers that take protection. */
  openProtectionOpportunities: number;
  limitations: string[];
};

/** ISO 8601 week ("2026-W50") of a UTC instant. */
export function isoWeek(ms: number): string {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday 0
  // The Thursday of this week decides the year.
  const thursday = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() - day + 3,
  );
  const year = new Date(thursday).getUTCFullYear();
  const firstThursday = Date.UTC(year, 0, 4);
  const firstDay = (new Date(firstThursday).getUTCDay() + 6) % 7;
  const week1 = firstThursday - (firstDay - 3) * DAY;
  const n = 1 + Math.floor((thursday - week1) / WEEK);
  return `${year}-W${String(n).padStart(2, "0")}`;
}

/** Monday 00:00 UTC of the week holding `ms`. */
export function weekStart(ms: number): number {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
}

const assetOf = (loan: LoanFacts) =>
  loan.lane === "native" ? "tUSDM" : "tokens";

export function buildDigest(input: {
  address: string;
  nowMs: number;
  loans: DigestLoan[];
  openProtectionOpportunities: number;
  truncated?: boolean;
}): Digest {
  const { nowMs } = input;
  const from = nowMs - WEEK;
  const until = nowMs + WEEK;
  // Each agreement once, as first listed.
  const byId = new Map<string, DigestLoan>();
  for (const l of input.loans) if (!byId.has(l.loanId)) byId.set(l.loanId, l);
  const loans = [...byId.values()];
  const dueSoon = loans
    .filter((l) => {
      const m = Number(l.maturityMs);
      return l.status === "active" && m > nowMs && m <= until;
    })
    .sort(
      (a, b) =>
        Number(a.maturityMs) - Number(b.maturityMs) ||
        (a.loanId < b.loanId ? -1 : 1),
    )
    .map((l) => ({
      loanId: l.loanId,
      role: l.role,
      maturityMs: l.maturityMs,
      remainingDebt: l.remainingDebt,
      asset: assetOf(l),
    }));
  const repayments: Digest["repayments"] = [];
  const claims: Digest["claims"] = [];
  for (const l of loans)
    for (const t of l.transitions) {
      const atMs = slotMs(t.slot);
      if (!(atMs > from && atMs <= nowMs)) continue;
      const flows = t.flows ?? {};
      const repay = flows["tokens:Repayment"];
      const amount = repay && /^(0|[1-9]\d{0,39})$/.test(repay) ? repay : null;
      if (t.action === "agreement-closed" && flows.closeAction === "RepayTag")
        repayments.push({
          loanId: l.loanId,
          role: l.role,
          txHash: t.txHash,
          atMs,
          kind: "full",
          amount,
          asset: assetOf(l),
        });
      else if (
        t.action === "agreement-updated" &&
        flows.updateAction === "PartialTag"
      )
        repayments.push({
          loanId: l.loanId,
          role: l.role,
          txHash: t.txHash,
          atMs,
          kind: "partial",
          amount,
          asset: assetOf(l),
        });
      else if (
        t.action === "agreement-closed" &&
        flows.closeAction === "DefaultTag"
      )
        claims.push({ loanId: l.loanId, role: l.role, txHash: t.txHash, atMs });
    }
  const newest = (a: { atMs: number }, b: { atMs: number }) => b.atMs - a.atMs;
  return {
    address: input.address,
    week: isoWeek(nowMs),
    from: new Date(from).toISOString(),
    to: new Date(nowMs).toISOString(),
    dueSoon,
    repayments: repayments.sort(newest),
    claims: claims.sort(newest),
    openProtectionOpportunities: Math.max(
      0,
      Math.floor(input.openProtectionOpportunities),
    ),
    limitations: [
      "From this deployment's index since its coverage start; not financial advice.",
      "Times are ledger times; a maturity is when repayment closes.",
      ...(input.truncated
        ? ["The wallet has more agreements than one digest reads."]
        : []),
    ],
  };
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** One line for the notification body. */
export function digestSummary(d: Digest): string {
  const parts = [
    `${plural(d.dueSoon.length, "loan", "loans")} due in 7 days`,
    `${plural(d.repayments.length, "repayment", "repayments")}`,
    `${plural(d.claims.length, "claim", "claims")}`,
    `${plural(d.openProtectionOpportunities, "protection opportunity", "protection opportunities")} open`,
  ];
  return `${parts.join(" · ")}.`;
}

const ROLE: Record<Party, string> = {
  borrower: "you borrow",
  lender: "you lend",
  protector: "you protect",
};
const units = (s: string) =>
  /^(0|[1-9]\d*)$/.test(s) ? BigInt(s).toLocaleString("en-US") : s;
const date = (ms: number) =>
  `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** The digest as plain text for a chat message, with the app's link. */
export function digestText(d: Digest, link: string): string {
  const lines = [`CushionLend weekly digest, ${d.week}`, ""];
  lines.push(`Due in the next 7 days: ${d.dueSoon.length}`);
  for (const l of d.dueSoon.slice(0, 10))
    lines.push(
      `• ${shortId(l.loanId)} (${ROLE[l.role]}): ${units(l.remainingDebt)} ${l.asset} by ${date(Number(l.maturityMs))}`,
    );
  lines.push("", `Repayments in the last 7 days: ${d.repayments.length}`);
  for (const r of d.repayments.slice(0, 10))
    lines.push(
      `• ${shortId(r.loanId)} (${ROLE[r.role]}): ${r.kind === "full" ? "repaid in full" : "partly repaid"}${r.amount ? `, ${units(r.amount)} ${r.asset}` : ""}`,
    );
  lines.push(
    "",
    `Claims after maturity in the last 7 days: ${d.claims.length}`,
  );
  for (const c of d.claims.slice(0, 10))
    lines.push(`• ${shortId(c.loanId)} (${ROLE[c.role]})`);
  lines.push(
    "",
    `Open protection opportunities: ${d.openProtectionOpportunities.toLocaleString("en-US")}`,
    "",
    `Full digest: ${link}`,
    "Preprod testnet; test assets only. Send /stop to unlink this chat.",
  );
  return lines.join("\n");
}
