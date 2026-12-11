import { decodeAbi } from "@cushionlend/shared";

/**
 * Numeric features of one indexed protocol transaction, for the learned
 * anomaly check. Each comes from what the index stores for every
 * transaction (its protocol events, their datums, settlement flows and
 * output values, and the agreement's earlier transitions); fee, size and
 * input counts are not indexed, so they are not used.
 */

/** The X-Ray's action types (client/src/features/xray/model.ts). */
export const KINDS = [
  "Borrow",
  "Repay",
  "Lend",
  "Protect",
  "Default",
  "Refinance",
  "Transfer",
  "Withdraw",
  "Update",
  "Other",
] as const;
export type Kind = (typeof KINDS)[number];

/** Feature order of every row; the action type is one-hot. */
export const FEATURES = [
  { key: "amount", label: "Amount (log scale)" },
  { key: "ada", label: "ADA in new protocol outputs (log scale)" },
  { key: "events", label: "Protocol events in the transaction" },
  {
    key: "gap",
    label: "Time since the agreement's previous transition (log scale)",
  },
  { key: "recent", label: "The agreement's transitions in the previous day" },
  { key: "unclassified", label: "Unclassified settlement tag" },
  ...KINDS.map((k) => ({ key: `kind:${k}`, label: `Action type ${k}` })),
] as const;
export const DIMENSIONS = FEATURES.length;
/** The gap feature's value when there is no earlier transition. */
export const NO_GAP = -1;
const DAY = 86_400n;

/** One stored transition, as the index keeps it. */
export type TransitionRow = {
  txHash: string;
  slot: string;
  blockHeight?: number;
  seq?: number;
  action: string;
  loanId: string | null;
  flows: Record<string, string>;
  datumCbor: string | null;
  value: Record<string, string> | null;
};

export type TxFeatures = {
  txHash: string;
  slot: string;
  kind: Kind;
  amount: bigint | null;
  lovelace: bigint;
  events: number;
  gapSeconds: number | null;
  recent: number;
  unclassified: boolean;
  values: number[];
};

/** Which event names the transaction, as in the X-Ray. */
const ORDER = [
  "agreement-closed",
  "agreement-created",
  "agreement-updated",
  "offer-posted",
  "protection-posted",
  "offer-spent",
  "protection-spent",
];

export function kindOf(e: TransitionRow | undefined): Kind {
  if (!e) return "Other";
  const tag = e.flows.closeAction ?? e.flows.updateAction;
  switch (e.action) {
    case "agreement-created":
      return "Borrow";
    case "agreement-closed":
      return tag === "RepayTag"
        ? "Repay"
        : tag === "DefaultTag"
          ? "Default"
          : tag === "RefinanceTag"
            ? "Refinance"
            : "Other";
    case "agreement-updated":
      return tag === "PartialTag"
        ? "Repay"
        : tag === "AssignLenderTag" || tag === "AssignProtectorTag"
          ? "Transfer"
          : "Update";
    case "offer-posted":
      return "Lend";
    case "protection-posted":
      return "Protect";
    case "offer-spent":
    case "protection-spent":
      return "Withdraw";
    default:
      return "Other";
  }
}

const big = (v: unknown): bigint | null => {
  try {
    return typeof v === "bigint"
      ? v
      : typeof v === "string" || typeof v === "number"
        ? BigInt(v)
        : null;
  } catch {
    return null;
  }
};
const abs = (n: bigint) => (n < 0n ? -n : n);
const tokensPaid = (flows: Record<string, string>) =>
  Object.entries(flows)
    .filter(([k]) => k.startsWith("tokens:"))
    .reduce((s, [, v]) => s + (big(v) ?? 0n), 0n);

/** A field of the event's decoded datum, or null. */
function datumField(e: TransitionRow, kind: string, field: string) {
  if (!e.datumCbor) return null;
  try {
    const d = decodeAbi("datum", e.datumCbor, "ledger") as {
      kind: string;
      value: Record<string, unknown>;
    };
    return d.kind === kind ? big(d.value[field]) : null;
  } catch {
    return null;
  }
}

/** The amount the X-Ray shows for a transaction's primary event. */
export function amountOf(primary: TransitionRow | undefined): bigint | null {
  if (!primary) return null;
  const flows = primary.flows;
  const tag = flows.closeAction ?? flows.updateAction;
  switch (primary.action) {
    case "agreement-created":
      return datumField(primary, "Agreement", "original_principal");
    case "offer-posted":
      return datumField(primary, "LendingOffer", "principal");
    case "protection-posted":
      return datumField(primary, "ProtectionOffer", "reserve");
    case "agreement-updated":
      if (tag === "AssignLenderTag" || tag === "AssignProtectorTag")
        return tokensPaid(flows) || null;
      return flows.debtDelta ? abs(big(flows.debtDelta) ?? 0n) : null;
    case "agreement-closed":
      return tokensPaid(flows) || null;
    default:
      return null;
  }
}

const log10p = (n: number) => Math.log10(1 + Math.max(0, n));

/**
 * Features of every transaction in `rows`, oldest first. Rows may come in
 * any order; the gap and the previous-day count look only at transitions of
 * the same agreement in earlier transactions among `rows`.
 */
export function transactionFeatures(
  rows: readonly TransitionRow[],
): TxFeatures[] {
  const byTx = new Map<string, TransitionRow[]>();
  for (const r of rows) {
    const list = byTx.get(r.txHash) ?? [];
    list.push(r);
    byTx.set(r.txHash, list);
  }
  const txs = [...byTx.entries()]
    .map(([txHash, events]) => {
      const first = events[0] as TransitionRow;
      return {
        txHash,
        events,
        slot: big(first.slot) ?? 0n,
        height: first.blockHeight ?? 0,
        seq: Math.min(...events.map((e) => e.seq ?? 0)),
      };
    })
    .sort((x, y) =>
      x.slot !== y.slot
        ? x.slot < y.slot
          ? -1
          : 1
        : x.height !== y.height
          ? x.height - y.height
          : x.seq - y.seq,
    );
  // Slots of each agreement's earlier transactions, oldest first.
  const history = new Map<string, bigint[]>();
  return txs.map(({ txHash, events, slot }) => {
    const sorted = [...events].sort(
      (a, b) => ORDER.indexOf(a.action) - ORDER.indexOf(b.action),
    );
    const primary = sorted[0];
    const kind = kindOf(primary);
    const amount = amountOf(primary);
    let lovelace = 0n;
    for (const e of events) lovelace += big(e.value?.lovelace) ?? 0n;
    const loans = [
      ...new Set(events.map((e) => e.loanId).filter((id) => id !== null)),
    ] as string[];
    let previous: bigint | null = null;
    let recent = 0;
    for (const id of loans) {
      const slots = history.get(id) ?? [];
      const last = slots.at(-1);
      if (last !== undefined && (previous === null || last > previous))
        previous = last;
      recent += slots.filter((s) => s > slot - DAY && s <= slot).length;
    }
    for (const id of loans) {
      const slots = history.get(id) ?? [];
      slots.push(slot);
      history.set(id, slots);
    }
    const gapSeconds = previous === null ? null : Number(slot - previous);
    const unclassified = events.some(
      (e) => (e.flows.closeAction ?? e.flows.updateAction) === "unknown",
    );
    const values = [
      log10p(amount === null ? 0 : Number(amount)),
      log10p(Number(lovelace) / 1e6),
      events.length,
      gapSeconds === null ? NO_GAP : log10p(gapSeconds),
      recent,
      unclassified ? 1 : 0,
      ...KINDS.map((k) => (k === kind ? 1 : 0)),
    ];
    return {
      txHash,
      slot: slot.toString(),
      kind,
      amount,
      lovelace,
      events: events.length,
      gapSeconds,
      recent,
      unclassified,
      values,
    };
  });
}

/* ----------------------------------------------------------- explanation */

export type Contribution = {
  /** Feature key, with every action type under "action". */
  feature: string;
  /** What sets this transaction apart, in plain words. */
  detail: string;
  /** How much more the feature isolates it than a typical transaction. */
  weight: number;
};

/** What the training set looked like, for plain comparisons. */
export type TrainingProfile = {
  size: number;
  medians: number[];
  kindShare: Record<Kind, number>;
};

export function profile(rows: readonly TxFeatures[]): TrainingProfile {
  const medians = Array.from({ length: DIMENSIONS }, (_, f) => {
    const xs = rows.map((r) => r.values[f] as number).sort((a, b) => a - b);
    const mid = Math.floor(xs.length / 2);
    return xs.length === 0
      ? 0
      : xs.length % 2
        ? (xs[mid] as number)
        : ((xs[mid - 1] as number) + (xs[mid] as number)) / 2;
  });
  const kindShare = Object.fromEntries(
    KINDS.map((k) => [
      k,
      rows.length ? rows.filter((r) => r.kind === k).length / rows.length : 0,
    ]),
  ) as Record<Kind, number>;
  return { size: rows.length, medians, kindShare };
}

const number = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 2 : 0 });
const unlog = (v: number) => 10 ** v - 1;
function duration(seconds: number) {
  if (seconds < 120) return `${Math.round(seconds)} s`;
  if (seconds < 7_200) return `${Math.round(seconds / 60)} min`;
  if (seconds < 172_800) return `${Math.round(seconds / 3_600)} h`;
  return `${Math.round(seconds / 86_400)} d`;
}
const percent = (share: number) => `${Math.round(share * 100)}%`;

function describe(
  key: string,
  row: TxFeatures,
  value: number,
  median: number,
  p: TrainingProfile,
): string {
  const side = value > median ? "higher" : "lower";
  switch (key) {
    case "amount":
      return `Amount ${side} than typical: ${number(unlog(value))} against a median of ${number(unlog(median))}.`;
    case "ada":
      return `ADA in new protocol outputs ${side} than typical: ${number(unlog(value))} ADA against a median of ${number(unlog(median))} ADA.`;
    case "events":
      return `${row.events} protocol event${row.events === 1 ? "" : "s"} in one transaction, against a median of ${number(median)}.`;
    case "gap":
      if (row.gapSeconds === null)
        return "No earlier transition of the same agreement, unlike most indexed transactions.";
      if (median === NO_GAP)
        return `Follows the agreement's previous transition after ${duration(row.gapSeconds)}; most indexed transactions have no earlier one.`;
      return `${duration(row.gapSeconds)} since the agreement's previous transition, ${value > median ? "longer" : "shorter"} than the median of ${duration(unlog(median))}.`;
    case "recent":
      return `${row.recent} earlier transition${row.recent === 1 ? "" : "s"} of the same agreement in the previous day, against a median of ${number(median)}.`;
    case "unclassified":
      return row.unclassified
        ? "An event carries an unclassified settlement tag."
        : "No unclassified settlement tag, unlike most indexed transactions.";
    default:
      return `${row.kind} transactions are ${percent(p.kindShare[row.kind])} of the ${p.size} training transactions.`;
  }
}

/**
 * The features that set one transaction apart most, in plain words: those
 * whose contribution ratio exceeds 1, the action type counted once.
 */
export function explain(
  row: TxFeatures,
  contributions: readonly number[],
  p: TrainingProfile,
  top = 3,
): Contribution[] {
  const merged = new Map<string, { weight: number; index: number }>();
  FEATURES.forEach((f, i) => {
    const key = f.key.startsWith("kind:") ? "action" : f.key;
    const weight = contributions[i] ?? 0;
    const seen = merged.get(key);
    if (!seen || weight > seen.weight) merged.set(key, { weight, index: i });
  });
  return [...merged.entries()]
    .filter(([, m]) => m.weight > 1)
    .sort((a, b) => b[1].weight - a[1].weight)
    .slice(0, top)
    .map(([key, m]) => ({
      feature: key,
      detail: describe(
        key,
        row,
        row.values[m.index] as number,
        p.medians[m.index] as number,
        p,
      ),
      weight: Math.round(m.weight * 100) / 100,
    }));
}
