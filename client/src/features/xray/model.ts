import {
  decodeTransaction,
  readAbi,
  type XRay,
} from "@cushionlend/shared/xray";
import { useQuery } from "@tanstack/react-query";
import { type ApiTx, apiGet } from "../../lib/api";
import { type NetworkInfo, useChainScope } from "../../lib/chain";
import { chainKeys } from "../../query-keys";
import type { Analytics, ExplorerTx } from "../analytics/model";
import { TICKER } from "../dashboard/parts";
import type { LoanDetail } from "../loans/model";

/* ----------------------------------------------------------------- reading */

/**
 * One transaction as the chain and the index know it: the confirmed body
 * from the provider, the protocol events the index derived from it, and the
 * agreement it touched.
 */
export type Raw = {
  chain: ApiTx | null;
  indexed: ExplorerTx | null;
  loan: LoanDetail | null;
};

export function useRawTx(hash: string | null) {
  const scope = useChainScope();
  return useQuery({
    queryKey:
      scope && hash
        ? [...chainKeys.all(scope), "xray", hash]
        : ["chain", "pending"],
    enabled: Boolean(scope && hash),
    retry: false,
    queryFn: async ({ signal }): Promise<Raw> => {
      const [chain, indexed] = await Promise.all([
        apiGet<ApiTx>(`/api/v1/tx/${hash}`, signal).catch(() => null),
        apiGet<ExplorerTx>(`/api/v1/explorer/tx/${hash}`, signal).catch(
          () => null,
        ),
      ]);
      const loanId = indexed?.events.find((e) => e.loanId)?.loanId;
      const loan = loanId
        ? await apiGet<LoanDetail>(`/api/v1/loans/${loanId}`, signal).catch(
            () => null,
          )
        : null;
      return { chain, indexed, loan };
    },
  });
}

/* --------------------------------------------------------------- addresses */

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

/** The raw bytes of a bech32 Shelley address (checksum not re-verified). */
export function addressBytes(address: string): Uint8Array | null {
  const sep = address.lastIndexOf("1");
  if (sep < 1 || address.length - sep < 8) return null;
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const c of address.slice(sep + 1, -6)) {
    const v = CHARSET.indexOf(c);
    if (v < 0) return null;
    acc = ((acc << 5) | v) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

const hex = (b: Uint8Array) =>
  Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** The payment credential: whether it is a script, and its 28-byte hash. */
export function payment(
  address: string,
): { script: boolean; hash: string } | null {
  const b = addressBytes(address);
  const type = (b?.[0] ?? 0xff) >> 4;
  if (!b || type > 7 || b.length < 29) return null;
  return { script: type % 2 === 1, hash: hex(b.subarray(1, 29)) };
}

/** "addr_te…t4u0": the design's short form of an address. */
export const shortAddress = (a: string) => `${a.slice(0, 7)}…${a.slice(-4)}`;

/* ---------------------------------------------------------------- analysis */

export type Kind =
  | "Borrow"
  | "Repay"
  | "Lend"
  | "Protect"
  | "Default"
  | "Refinance"
  | "Transfer"
  | "Withdraw"
  | "Update"
  | "Other";

export type Tone = "ok" | "warn" | "bad" | "info";
export type Signal = { label: string; tone: Tone; detail: string };
export type Party = { address: string; role: string };

export type Analysis = {
  hash: string;
  /** Confirmed on chain (the provider found it). */
  confirmed: boolean;
  status: "Success" | "Failed" | "Pending";
  confirmations: number | null;
  blockHeight: number | null;
  slot: string | null;
  /** Protocol events of this deployment indexed in the transaction. */
  events: number;
  kind: Kind;
  amount: bigint | null;
  ticker: string;
  xray: XRay | null;
  size: number | null;
  sender: Party | null;
  receiver: Party | null;
  checks: Signal[];
  signals: Signal[];
  score: number;
  band: "Low" | "Medium" | "High";
  loanId: string | null;
};

/**
 * The score's starting point per action: how much a transaction of that
 * kind can change who bears a loss. A failed check adds 16 and a burst of
 * activity on one agreement adds 8; it is a rule-based score, not a model.
 */
export const BASE: Record<Kind, number> = {
  Lend: 8,
  Protect: 10,
  Repay: 6,
  Withdraw: 6,
  Update: 12,
  Transfer: 14,
  Borrow: 18,
  Refinance: 20,
  Default: 45,
  Other: 30,
};
export const FAILED_CHECK = 16;
export const BURST = 8;
/** Transitions of one agreement within a day that count as a burst. */
export const BURST_COUNT = 3;
/** An amount above this multiple of the asset's average is out of range. */
export const RANGE_MULTIPLE = 2n;

export const band = (score: number) =>
  score < 34 ? "Low" : score < 67 ? "Medium" : "High";

const ORDER = [
  "agreement-closed",
  "agreement-created",
  "agreement-updated",
  "offer-posted",
  "protection-posted",
  "offer-spent",
  "protection-spent",
];

type Event = ExplorerTx["events"][number];

function kindOf(e: Event | undefined): Kind {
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

const SENDER: Record<Kind, string> = {
  Borrow: "Borrower",
  Repay: "Borrower",
  Refinance: "Borrower",
  Lend: "Lender",
  Protect: "Protector",
  Default: "Claimant",
  Transfer: "Buyer",
  Withdraw: "Owner",
  Update: "Signer",
  Other: "Signer",
};

type Plain = Record<string, unknown>;

/** The protocol datum of one of this transaction's outputs, decoded. */
function datumAt(x: XRay | null, ref: string | null): Plain | null {
  if (!x || !ref) return null;
  const d = x.outputs[Number(ref.split("#")[1])]?.datum;
  if (d?.kind !== "inline") return null;
  try {
    return ((readAbi("datum", d.cbor) as Plain).value as Plain) ?? null;
  } catch {
    return null;
  }
}

const big = (v: unknown) =>
  typeof v === "bigint" ? v : typeof v === "string" ? BigInt(v) : null;
const keyOf = (owner: unknown) =>
  (owner as { payment_key_hash?: string } | undefined)?.payment_key_hash ??
  null;
const abs = (n: bigint) => (n < 0n ? -n : n);
const tokensPaid = (flows: Record<string, string>) =>
  Object.entries(flows)
    .filter(([k]) => k.startsWith("tokens:"))
    .reduce((s, [, v]) => s + BigInt(v), 0n);

export type Context = {
  info: NetworkInfo | undefined;
  analytics: Analytics | undefined;
};

/** Everything the X-Ray shows about one transaction, from chain data only. */
export function analyze(hash: string, raw: Raw, ctx: Context): Analysis {
  const { chain, indexed, loan } = raw;
  let xray: XRay | null = null;
  try {
    xray = chain?.cbor ? decodeTransaction(chain.cbor) : null;
  } catch {
    xray = null;
  }
  const events = [...(indexed?.events ?? [])].sort(
    (a, b) => ORDER.indexOf(a.action) - ORDER.indexOf(b.action),
  );
  const primary = events[0];
  const kind = kindOf(primary);
  const datum = datumAt(xray, primary?.outputRef ?? null);
  const lane = ctx.info?.lanes.find((l) => l.lane === primary?.lane);
  const unit = lane?.principalUnit ?? null;
  const ticker = primary?.lane === "programmable" ? "CIP-113" : TICKER;

  let amount: bigint | null = null;
  if (primary) {
    const flows = primary.flows;
    const tag = flows.closeAction ?? flows.updateAction;
    if (primary.action === "agreement-created")
      amount = big(datum?.original_principal);
    else if (primary.action === "offer-posted") amount = big(datum?.principal);
    else if (primary.action === "protection-posted")
      amount = big(datum?.reserve);
    else if (primary.action === "agreement-updated")
      amount =
        tag === "AssignLenderTag" || tag === "AssignProtectorTag"
          ? tokensPaid(flows) || null
          : flows.debtDelta
            ? abs(BigInt(flows.debtDelta))
            : null;
    else if (primary.action === "agreement-closed")
      amount = tokensPaid(flows) || null;
  }

  // Who signed, and where the value went.
  let sender: Party | null = null;
  let receiver: Party | null = null;
  if (xray) {
    const signers = new Set([...xray.witnessSigners, ...xray.requiredSigners]);
    const own = xray.outputs.find((o) => {
      const p = payment(o.address);
      return p && !p.script && signers.has(p.hash);
    });
    if (own) sender = { address: own.address, role: SENDER[kind] };
    const vault = xray.outputs.find((o) => payment(o.address)?.script);
    const paid = xray.outputs.find((o) => {
      const p = payment(o.address);
      return p && !p.script && o.address !== own?.address;
    });
    const locks = ["Borrow", "Lend", "Protect", "Update"].includes(kind);
    if (locks && vault)
      receiver = { address: vault.address, role: "Protocol vault" };
    else if (paid)
      receiver = {
        address: paid.address,
        role:
          kind === "Repay" || kind === "Refinance"
            ? "Lender"
            : kind === "Transfer"
              ? "Seller"
              : "Recipient",
      };
    else if (vault)
      receiver = { address: vault.address, role: "Protocol vault" };
    else if (own) receiver = { address: own.address, role: "Returned" };
  }

  // Rule-based checks, each from the transaction, its agreement or the index.
  const tags = events.map((e) => e.flows.closeAction ?? e.flows.updateAction);
  const classified = events.length > 0 && !tags.includes("unknown");
  const valid = xray ? xray.isValid : chain?.status === "confirmed";
  const created = new Set(
    events.filter((e) => e.action === "agreement-created").map((e) => e.loanId),
  );
  const flash = events.some(
    (e) => e.action === "agreement-closed" && created.has(e.loanId),
  );
  const parties =
    primary?.kind === "Agreement" && datum
      ? {
          borrower: keyOf(datum.borrower),
          lender: keyOf(datum.lender),
          protectors: ((datum.protectors as Plain[] | undefined) ?? []).map(
            (p) => keyOf(p.protector),
          ),
        }
      : loan
        ? {
            borrower: loan.loan.borrower,
            lender: loan.loan.lender,
            protectors: loan.loan.protectors.map((p) => p.protector),
          }
        : null;
  const self = Boolean(
    parties?.borrower &&
      (parties.borrower === parties.lender ||
        parties.protectors.includes(parties.borrower)),
  );
  const asset = ctx.analytics?.assets.find((a) => a.unit === unit);
  const average =
    asset && asset.originated > 0
      ? BigInt(asset.originatedPrincipal) / BigInt(asset.originated)
      : null;
  const deviation =
    amount !== null && average
      ? Number(((amount - average) * 1000n) / average) / 10
      : null;
  const inRange =
    amount === null || !average || amount <= average * RANGE_MULTIPLE;
  const vaults = new Set(
    (ctx.info?.lanes ?? []).map((l) => payment(l.vaultAddress)?.hash),
  );
  const known = xray
    ? xray.outputs.every((o) => {
        const p = payment(o.address);
        return !p?.script || vaults.has(p.hash);
      })
    : true;
  const slot = chain?.slot ?? primary?.slot ?? null;
  const recent =
    loan && slot
      ? loan.transitions.filter(
          (t) =>
            BigInt(t.slot) <= BigInt(slot) &&
            BigInt(t.slot) > BigInt(slot) - 86_400n,
        ).length
      : null;
  const burst = recent !== null && recent >= BURST_COUNT;
  const signed = (d: number) =>
    `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(Math.abs(d) < 10 ? 1 : 0)}%`;

  const checks: Signal[] = [
    !flash && !self
      ? {
          label: "No suspicious pattern",
          tone: "ok",
          detail: "No self-dealing and no loan opened and closed at once.",
        }
      : {
          label: "Suspicious pattern",
          tone: "bad",
          detail: "Self-dealing or a loan opened and closed at once.",
        },
    valid && classified
      ? {
          label: "Valid protocol interaction",
          tone: "ok",
          detail: "Valid on chain, and every event carries its settlement tag.",
        }
      : {
          label: events.length
            ? "Unverified protocol interaction"
            : "No protocol interaction indexed",
          tone: "bad",
          detail: valid
            ? "An event's settlement tag could not be classified."
            : "The transaction failed its scripts or is not indexed.",
        },
    inRange
      ? {
          label: "Within normal amount range",
          tone: "ok",
          detail: average
            ? `At most ${RANGE_MULTIPLE}× the average agreement in this asset.`
            : "No earlier agreements to compare with yet.",
        }
      : {
          label: "Above normal amount range",
          tone: "warn",
          detail: `More than ${RANGE_MULTIPLE}× the average agreement in this asset.`,
        },
    known
      ? {
          label: "Known address (deployment)",
          tone: "ok",
          detail: "Every script output is this deployment's vault.",
        }
      : {
          label: "Unknown script address",
          tone: "bad",
          detail: "A script output is not at this deployment's vaults.",
        },
  ];
  const signals: Signal[] = [
    self
      ? {
          label: "Self-dealing detected",
          tone: "bad",
          detail: "The borrower is also the lender or a protector.",
        }
      : {
          label: "No wash trading detected",
          tone: "ok",
          detail: parties
            ? "Borrower, lender and protectors are different keys."
            : "No agreement with counterparties in this transaction.",
        },
    flash
      ? {
          label: "Opened and closed in one transaction",
          tone: "bad",
          detail: "An agreement was created and settled in the same body.",
        }
      : {
          label: "No flash-loan pattern detected",
          tone: "ok",
          detail: "No agreement is created and settled in the same body.",
        },
    deviation === null
      ? {
          label: "No amount history yet",
          tone: "info",
          detail: "The index holds no earlier agreements in this asset.",
        }
      : {
          label: `Amount ${inRange ? "within" : "above"} historical range (${signed(deviation)})`,
          tone: inRange ? "ok" : "warn",
          detail: `Against the protocol's average agreement of ${average?.toLocaleString("en-US")} ${ticker}.`,
        },
    recent === null
      ? {
          label: "No agreement activity to compare",
          tone: "info",
          detail: "This transaction touches no indexed agreement.",
        }
      : {
          label: `${burst ? "Higher" : "Normal"} frequency (${recent} in 24 h)`,
          tone: burst ? "warn" : "ok",
          detail: `Transitions of this agreement in the day up to this one; ${BURST_COUNT} or more is a burst.`,
        },
  ];
  const failed = checks.filter((c) => c.tone !== "ok").length;
  const score = Math.min(
    100,
    BASE[kind] + FAILED_CHECK * failed + (burst ? BURST : 0),
  );
  const confirmed = chain?.status === "confirmed";
  return {
    hash,
    confirmed,
    status: !confirmed ? "Pending" : valid ? "Success" : "Failed",
    confirmations: chain?.confirmations ?? null,
    blockHeight: chain?.blockHeight ?? primary?.blockHeight ?? null,
    slot,
    events: events.length,
    kind,
    amount,
    ticker,
    xray,
    size: chain?.cbor ? chain.cbor.length / 2 : null,
    sender,
    receiver,
    checks,
    signals,
    score,
    band: band(score),
    loanId: primary?.loanId ?? null,
  };
}
