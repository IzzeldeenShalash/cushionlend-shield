/**
 * Proof of reserves: the server's view of every output the protocol's
 * scripts hold, and the pure helpers that name, format and link them.
 * Amounts stay exact (BigInt over decimal strings); nothing is priced.
 */

export type ReserveKind = "offer" | "protection" | "agreement";
export type AssetClass = "ada" | "principal" | "auth" | "other";

export type AssetTotal = {
  /** An asset unit, or the policy ID for agreement auth tokens. */
  unit: string;
  class: AssetClass;
  quantity: string;
  outputs: number;
};

export type ReserveItem = {
  ref: string;
  kind: ReserveKind;
  lane: "native" | "programmable";
  address: string | null;
  loanId: string | null;
  offerRef: string | null;
  slot: string | null;
  blockHeight: number | null;
  value: Record<string, string> | null;
  collateralLovelace: string | null;
  reserve: string | null;
  reserveUnit: string | null;
  principal: string | null;
  principalUnit: string | null;
};

export type ReserveScript = {
  lane: "native" | "programmable";
  vaultAddress: string;
  paymentScriptHash: string | null;
  stakeCredential: string | null;
  loanAuthPolicy: string;
  principalUnit: string | null;
};

export type Reserves = {
  asOf: {
    indexedHeight: number | null;
    tipHeight: number | null;
    slot: string | null;
    blockHash: string | null;
    stale: boolean;
    staleReason: string | null;
    coverageStartHeight: number | null;
  };
  scripts: ReserveScript[];
  truncated: boolean;
  totals: {
    outputs: number;
    unvalued: number;
    byAsset: AssetTotal[];
    byKind: { kind: ReserveKind; outputs: number; assets: AssetTotal[] }[];
    collateralLovelace: string;
    reserves: { unit: string; quantity: string }[];
    offeredPrincipal: { unit: string; quantity: string }[];
  };
  items: ReserveItem[];
  nextCursor: string | null;
};

export const KIND_LABEL: Record<ReserveKind, string> = {
  agreement: "Active agreement",
  protection: "Protection commitment",
  offer: "Lending offer",
};

export const KIND_PLURAL: Record<ReserveKind, string> = {
  agreement: "Active agreements",
  protection: "Protection commitments",
  offer: "Lending offers",
};

/** What each kind of output holds, in one line. */
export const KIND_HOLDS: Record<ReserveKind, string> = {
  agreement:
    "Borrower collateral (ADA), protector reserves and the agreement's token",
  protection: "A protector's reserve and its refundable deposit",
  offer: "A lender's principal and its refundable deposit",
};

const hexText = (hex: string) => {
  if (!/^(?:[0-9a-f]{2})+$/.test(hex)) return null;
  let out = "";
  for (let i = 0; i < hex.length; i += 2) {
    const c = Number.parseInt(hex.slice(i, i + 2), 16);
    if (c < 0x20 || c > 0x7e) return null;
    out += String.fromCharCode(c);
  }
  return out;
};

/**
 * A readable name for a unit: ADA, a known ticker, the agreement token
 * policy, or the printable asset name (a CIP-67 label prefix dropped).
 */
export function unitName(
  unit: string,
  known: Record<string, string> = {},
  authPolicies: readonly string[] = [],
): string {
  if (unit === "lovelace") return "ADA";
  const ticker = known[unit];
  if (ticker) return ticker;
  if (authPolicies.includes(unit.slice(0, 56))) return "Agreement tokens";
  const name = unit.slice(56);
  const label = /^0[0-9a-f]{6}0$/.test(name.slice(0, 8));
  const text = hexText(label ? name.slice(8) : name);
  return text || `${unit.slice(0, 8)}…`;
}

/** Group digits of a non-negative integer string, exactly. */
export function grouped(quantity: string | bigint): string {
  const s = BigInt(quantity).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Lovelace as exact ADA: whole ADA grouped, six decimals. */
export function adaText(lovelace: string | bigint): string {
  const v = BigInt(lovelace);
  const whole = v / 1_000_000n;
  const frac = (v % 1_000_000n).toString().padStart(6, "0");
  return `${grouped(whole)}.${frac} ADA`;
}

/** An exact amount with its unit's name. */
export function amountText(
  unit: string,
  quantity: string | bigint,
  known: Record<string, string> = {},
  authPolicies: readonly string[] = [],
): string {
  if (unit === "lovelace") return adaText(quantity);
  return `${grouped(quantity)} ${unitName(unit, known, authPolicies)}`;
}

/** Sort a value's units: ADA first, then by unit. */
export function valueEntries(value: Record<string, string>) {
  return Object.entries(value).sort(([a], [b]) =>
    a === "lovelace" ? -1 : b === "lovelace" ? 1 : a < b ? -1 : 1,
  );
}

/** Tickers of the deployment's principal units, from its scripts. */
export function knownUnits(
  scripts: readonly ReserveScript[],
  native: { unit: string; ticker: string } | null,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of scripts)
    if (s.principalUnit)
      out[s.principalUnit] =
        native && s.principalUnit === native.unit
          ? native.ticker
          : unitName(s.principalUnit);
  return out;
}

const SCAN = "https://preprod.cardanoscan.io";

/** Cardanoscan (Preprod) and in-app links for one output. */
export function itemLinks(
  item: Pick<ReserveItem, "ref" | "loanId" | "address">,
  network: string,
) {
  const [txHash = "", index = "0"] = item.ref.split("#");
  const scan = network === "preprod";
  return {
    txHash,
    outputIndex: Number(index),
    explorer: scan ? `${SCAN}/transaction/${txHash}?tab=utxo` : null,
    address: scan && item.address ? `${SCAN}/address/${item.address}` : null,
    xray: `/app/xray?tx=${txHash}`,
    agreement: item.loanId ? `/app/loans/${item.loanId}` : null,
  };
}

/** Cardanoscan links for a script's address and hash (Preprod only). */
export function scriptLinks(script: ReserveScript, network: string) {
  if (network !== "preprod") return { address: null, policy: null };
  return {
    address: `${SCAN}/address/${script.vaultAddress}`,
    policy: `${SCAN}/tokenPolicy/${script.loanAuthPolicy}`,
  };
}

/** "abcd1234…ef5678#1": a short, still-identifying output reference. */
export function shortRef(ref: string): string {
  const [tx = "", ix = "0"] = ref.split("#");
  return `${tx.slice(0, 8)}…${tx.slice(-6)}#${ix}`;
}
