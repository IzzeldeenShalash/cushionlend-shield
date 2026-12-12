/**
 * An agreement's life as a timeline: origination and its protector
 * commitments, partial repayments, position sales, then repayment, claim
 * or refinance, each at its block's ledger time with the amounts the
 * validator's settlement tags (or the indexed state deltas) record. Pure:
 * the loan page and the printable receipt read the same entries.
 */

/** Preprod slot zero in POSIX milliseconds; one slot per second. */
export const SLOT_ZERO_MS = 1_655_683_200_000;

export type TimelineLoan = {
  loanId: string;
  status: "active" | "closed";
  version: string;
  borrower: string;
  lender: string;
  protectors: {
    protector: string;
    originalReserve: string;
    remainingReserve: string;
    premiumPaid: string;
  }[];
  originalPrincipal: string;
  originalInterest: string;
  remainingDebt: string;
  remainingCollateralLovelace: string;
  startedAtMs: string;
  maturityMs: string;
  refinanceFrom: string | null;
};

export type TimelineTransition = {
  eventId: string;
  action: string;
  txHash: string;
  blockHeight: number;
  slot: string;
  priorVersion: string | null;
  newVersion: string | null;
  flows?: Record<string, string>;
};

export type TimelineKind =
  | "origination"
  | "protection"
  | "partial"
  | "sale"
  | "refinance"
  | "repayment"
  | "claim"
  | "update"
  | "close";

export type TimelineAmount = {
  label: string;
  /** Lovelace for ADA, base units of the settlement asset otherwise. */
  unit: "lovelace" | "token";
  value: bigint;
};

export type TimelineEntry = {
  id: string;
  kind: TimelineKind;
  title: string;
  detail: string | null;
  atMs: number;
  slot: string;
  blockHeight: number;
  txHash: string;
  /** "0 → 1", "2 → closed"; null for commitments. */
  version: string | null;
  amounts: TimelineAmount[];
  /** Another agreement this step leads from or to (refinance). */
  link: { loanId: string; label: string } | null;
};

export const slotToMs = (slot: string) => SLOT_ZERO_MS + Number(slot) * 1000;

const int = (v: string | undefined): bigint | null => {
  if (v === undefined || !/^-?\d{1,40}$/.test(v)) return null;
  return BigInt(v);
};

/**
 * Collateral locked at origination: the current collateral less every
 * indexed collateral change. Null when a change is not recorded, so the
 * figure is never guessed.
 */
export function originalCollateral(
  loan: Pick<TimelineLoan, "remainingCollateralLovelace">,
  transitions: readonly TimelineTransition[],
): bigint | null {
  let total = BigInt(loan.remainingCollateralLovelace);
  for (const t of transitions) {
    if (t.action !== "agreement-updated") continue;
    const delta = int(t.flows?.collateralDelta);
    if (delta === null) return null;
    total -= delta;
  }
  return total >= 0n ? total : null;
}

/** Positive amounts from tagged flows, in a fixed order, with labels. */
function tagged(
  flows: Record<string, string>,
  wanted: [key: string, label: string][],
): TimelineAmount[] {
  const out: TimelineAmount[] = [];
  for (const [key, label] of wanted) {
    const v = int(flows[key]);
    if (v !== null && v > 0n)
      out.push({
        label,
        unit: key.startsWith("lovelace:") ? "lovelace" : "token",
        value: v,
      });
  }
  return out;
}

const version = (t: TimelineTransition) =>
  `${t.priorVersion ?? "—"} → ${t.newVersion ?? "closed"}`;

/** The agreement's timeline, oldest first. */
export function loanTimeline(
  loan: TimelineLoan,
  transitions: readonly TimelineTransition[],
  successor: string | null,
): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  const at = (t: TimelineTransition) => ({
    atMs: slotToMs(t.slot),
    slot: t.slot,
    blockHeight: t.blockHeight,
    txHash: t.txHash,
  });
  const ordered = [...transitions].sort(
    (a, b) =>
      a.blockHeight - b.blockHeight || Number(BigInt(a.slot) - BigInt(b.slot)),
  );
  for (const t of ordered) {
    const flows = t.flows ?? {};
    if (t.action === "agreement-created") {
      const collateral = originalCollateral(loan, ordered);
      out.push({
        id: t.eventId,
        kind: "origination",
        title: loan.refinanceFrom ? "Opened by refinance" : "Agreement opened",
        detail: `${loan.protectors.length} ${loan.protectors.length === 1 ? "protector" : "protectors"} committed reserves.`,
        ...at(t),
        version: `created at ${t.newVersion ?? "0"}`,
        amounts: [
          {
            label: "Principal",
            unit: "token",
            value: BigInt(loan.originalPrincipal),
          },
          {
            label: "Interest",
            unit: "token",
            value: BigInt(loan.originalInterest),
          },
          ...(collateral === null
            ? []
            : [
                {
                  label: "Collateral locked",
                  unit: "lovelace" as const,
                  value: collateral,
                },
              ]),
        ],
        link: loan.refinanceFrom
          ? { loanId: loan.refinanceFrom, label: "Replaces agreement" }
          : null,
      });
      loan.protectors.forEach((p, i) => {
        out.push({
          id: `${t.eventId}:protector:${i}`,
          kind: "protection",
          title: `Protector ${i + 1} committed`,
          detail: null,
          ...at(t),
          version: null,
          amounts: [
            {
              label: "Reserve",
              unit: "token",
              value: BigInt(p.originalReserve),
            },
            {
              label: "Premium paid",
              unit: "token",
              value: BigInt(p.premiumPaid),
            },
          ],
          link: null,
        });
      });
      continue;
    }
    if (t.action === "agreement-updated") {
      const action = flows.updateAction;
      if (action === "PartialTag") {
        const amounts = tagged(flows, [
          ["tokens:Repayment", "Repaid"],
          ["lovelace:Collateral", "Collateral released"],
          ["tokens:Reserve", "Reserve returned"],
        ]);
        // Without settlement tags, the indexed state deltas say the same.
        if (!amounts.some((a) => a.label === "Repaid")) {
          const debt = int(flows.debtDelta);
          if (debt !== null && debt < 0n)
            amounts.unshift({ label: "Repaid", unit: "token", value: -debt });
        }
        if (!amounts.some((a) => a.label === "Collateral released")) {
          const c = int(flows.collateralDelta);
          if (c !== null && c < 0n)
            amounts.push({
              label: "Collateral released",
              unit: "lovelace",
              value: -c,
            });
        }
        out.push({
          id: t.eventId,
          kind: "partial",
          title: "Partial repayment",
          detail: null,
          ...at(t),
          version: version(t),
          amounts,
          link: null,
        });
      } else if (
        action === "AssignLenderTag" ||
        action === "AssignProtectorTag"
      ) {
        out.push({
          id: t.eventId,
          kind: "sale",
          title:
            action === "AssignLenderTag"
              ? "Lender position sold"
              : "Protector position sold",
          detail:
            "The position moved to a new holder; the terms did not change.",
          ...at(t),
          version: version(t),
          amounts: tagged(flows, [["tokens:Purchase", "Sale price"]]),
          link: null,
        });
      } else
        out.push({
          id: t.eventId,
          kind: "update",
          title: "Agreement updated",
          detail: "The settlement tag did not classify this step.",
          ...at(t),
          version: version(t),
          amounts: [],
          link: null,
        });
      continue;
    }
    if (t.action === "agreement-closed") {
      const action = flows.closeAction;
      const deposit: [string, string] = [
        "lovelace:StateDeposit",
        "State deposit returned",
      ];
      if (action === "RepayTag")
        out.push({
          id: t.eventId,
          kind: "repayment",
          title: "Repaid in full",
          detail: null,
          ...at(t),
          version: version(t),
          amounts: tagged(flows, [
            ["tokens:Repayment", "Repaid"],
            ["lovelace:Collateral", "Collateral returned"],
            ["tokens:Reserve", "Reserve returned"],
            deposit,
          ]),
          link: null,
        });
      else if (action === "DefaultTag")
        out.push({
          id: t.eventId,
          kind: "claim",
          title: "Defaulted and claimed",
          detail: "The lender claimed after maturity.",
          ...at(t),
          version: version(t),
          amounts: tagged(flows, [
            ["lovelace:DefaultProceeds", "Collateral claimed"],
            ["tokens:DefaultProceeds", "Reserves paid to the lender"],
            ["tokens:Reserve", "Reserve returned"],
            deposit,
          ]),
          link: null,
        });
      else if (action === "RefinanceTag")
        out.push({
          id: t.eventId,
          kind: "refinance",
          title: "Refinanced",
          detail: "Repaid in the same transaction that opened its successor.",
          ...at(t),
          version: version(t),
          amounts: tagged(flows, [
            ["tokens:Repayment", "Repaid"],
            ["tokens:Reserve", "Reserve returned"],
            deposit,
          ]),
          link: successor
            ? { loanId: successor, label: "Replaced by agreement" }
            : null,
        });
      else
        out.push({
          id: t.eventId,
          kind: "close",
          title: "Agreement closed",
          detail: "The settlement tag did not classify this step.",
          ...at(t),
          version: version(t),
          amounts: [],
          link: null,
        });
    }
  }
  return out;
}

/** "2026-12-12 09:41:07 UTC". */
export function utcText(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

/** Sums across the timeline for the receipt: repaid, released, claimed. */
export function receiptTotals(entries: readonly TimelineEntry[]) {
  const sum = (labels: string[], unit: "lovelace" | "token") =>
    entries
      .flatMap((e) => e.amounts)
      .filter((a) => a.unit === unit && labels.includes(a.label))
      .reduce((n, a) => n + a.value, 0n);
  return {
    repaid: sum(["Repaid"], "token"),
    collateralReturned: sum(
      ["Collateral released", "Collateral returned"],
      "lovelace",
    ),
    collateralClaimed: sum(["Collateral claimed"], "lovelace"),
    premiums: sum(["Premium paid"], "token"),
    sales: entries.filter((e) => e.kind === "sale").length,
  };
}
