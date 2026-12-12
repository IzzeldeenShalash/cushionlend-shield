/**
 * The loan request board (pure parts): a request's shape, the exact text a
 * wallet signs to post or cancel one, form validation, display helpers and
 * the link that opens a lender's private offer prefilled from a request.
 *
 * A request is nonbinding and off chain: a borrower says what they would
 * borrow ("1,000 tUSDM for 30 days, up to 4% for the term"). A lender who
 * wants to answer posts an ordinary lending offer, private to that
 * borrower, and signs it in their own wallet. Every amount is an exact
 * integer; rates are basis points of the principal for the whole term.
 */

export type LoanRequest = {
  requestId: string;
  /** The borrower's payment key hash. */
  borrower: string;
  borrowerAddress: string;
  /** Whole tUSDM. */
  principal: string;
  /** Most interest for the whole term, in basis points of the principal. */
  maxRateBps: number;
  /** floor(principal × maxRateBps ÷ 10,000). */
  maxInterest: string;
  termDays: number;
  maxCollateralLovelace: string;
  wantsProtection: boolean;
  createdAt: string;
  expiresAt: string;
};

export type RequestsPage = { items: LoanRequest[]; nextCursor: string | null };

/** What a borrower signs and posts: whole tUSDM and whole ADA. */
export type RequestTerms = {
  principal: string;
  maxRateBps: number;
  termDays: number;
  maxCollateralAda: string;
  wantsProtection: boolean;
  expiryDays: number;
};

/** The post form's raw values. */
export type RequestInput = {
  principal: string;
  maxRatePct: string;
  termDays: string;
  maxCollateralAda: string;
  wantsProtection: boolean;
  expiryDays: string;
};

export type RequestErrors = Partial<
  Record<Exclude<keyof RequestInput, "wantsProtection">, string>
>;

export type RequestAction = "post" | "cancel";

/** Open requests one wallet may have at a time (the server's cap). */
export const MAX_OPEN_REQUESTS = 3;
/** The longest a request stays open. */
export const MAX_REQUEST_DAYS = 30;
export const MAX_RATE_BPS = 10_000;
export const MAX_TERM_DAYS = 365;
const MAX_PRINCIPAL = 1_000_000_000_000n;
const MIN_COLLATERAL_ADA = 2n;
const MAX_COLLATERAL_ADA = 1_000_000n;
const DAY_MS = 86_400_000;
const LOVELACE = 1_000_000n;

const NONCE = /^[0-9a-f]{64}$/;
const REQUEST_ID = /^[0-9a-f]{32}$/;
const KEY = /^[0-9a-f]{56}$/;
const WHOLE = /^\d{1,15}$/;
const PCT = /^\d{1,3}(?:\.\d{1,2})?$/;

const plural = (n: number | string, one: string, many: string) =>
  `${n} ${String(n) === "1" ? one : many}`;

/** Basis points as a percentage with two decimals, e.g. 450 -> "4.50". */
export const bpsText = (bps: number) =>
  `${Math.floor(bps / 100)}.${String(bps % 100).padStart(2, "0")}`;

/** A percentage with at most two decimals as exact basis points, or null. */
export function pctToBps(pct: string): number | null {
  const text = pct.trim();
  if (!PCT.test(text)) return null;
  const [whole = "0", frac = ""] = text.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

/**
 * The exact text the wallet signs with CIP-30 signData. The server builds
 * the same text (server/src/services/requests.ts) and verifies the proof
 * over it; a test keeps the two equal.
 */
export function requestMessage(
  action: "post",
  subject: RequestTerms,
  nonce: string,
): string;
export function requestMessage(
  action: "cancel",
  subject: string,
  nonce: string,
): string;
export function requestMessage(
  action: RequestAction,
  subject: RequestTerms | string,
  nonce: string,
): string {
  if (action === "cancel")
    return `Cancel my CushionLend loan request ${subject as string}. One-time code: ${nonce}`;
  const t = subject as RequestTerms;
  return [
    `Post my CushionLend loan request: ${t.principal} tUSDM for ${plural(t.termDays, "day", "days")},`,
    `up to ${bpsText(t.maxRateBps)}% interest for the term,`,
    `up to ${t.maxCollateralAda} ADA collateral,`,
    `protection ${t.wantsProtection ? "wanted" : "not needed"},`,
    `open for ${plural(t.expiryDays, "day", "days")}.`,
    `One-time code: ${nonce}`,
  ].join(" ");
}

/**
 * Whether the server's challenge asks for exactly the expected text with a
 * well-formed nonce. Anything else is refused before the wallet is asked.
 */
export function isExpectedPost(
  terms: RequestTerms,
  nonce: string,
  message: string,
): boolean {
  return NONCE.test(nonce) && message === requestMessage("post", terms, nonce);
}
export function isExpectedCancel(
  requestId: string,
  nonce: string,
  message: string,
): boolean {
  return (
    NONCE.test(nonce) &&
    REQUEST_ID.test(requestId) &&
    message === requestMessage("cancel", requestId, nonce)
  );
}

/** Check the post form; return the terms or the errors by field. */
export function validateRequest(input: RequestInput): {
  errors: RequestErrors;
  terms?: RequestTerms;
} {
  const errors: RequestErrors = {};
  const principal = input.principal.trim();
  const ada = input.maxCollateralAda.trim();
  const term = input.termDays.trim();
  const expiry = input.expiryDays.trim();
  if (
    !WHOLE.test(principal) ||
    BigInt(principal) < 1n ||
    BigInt(principal) > MAX_PRINCIPAL
  )
    errors.principal =
      "Enter a whole amount between 1 and 1,000,000,000,000 tUSDM.";
  const bps = pctToBps(input.maxRatePct);
  if (bps === null || bps < 1 || bps > MAX_RATE_BPS)
    errors.maxRatePct =
      "Enter a rate between 0.01% and 100%, with at most 2 decimals.";
  if (!WHOLE.test(term) || Number(term) < 1 || Number(term) > MAX_TERM_DAYS)
    errors.termDays = `Enter a term between 1 and ${MAX_TERM_DAYS} days.`;
  if (
    !WHOLE.test(ada) ||
    BigInt(ada) < MIN_COLLATERAL_ADA ||
    BigInt(ada) > MAX_COLLATERAL_ADA
  )
    errors.maxCollateralAda = "Enter whole ADA between 2 and 1,000,000 ADA.";
  if (
    !WHOLE.test(expiry) ||
    Number(expiry) < 1 ||
    Number(expiry) > MAX_REQUEST_DAYS
  )
    errors.expiryDays = `A request stays open for 1 to ${MAX_REQUEST_DAYS} days.`;
  if (Object.keys(errors).length || bps === null) return { errors };
  return {
    errors,
    terms: {
      principal: BigInt(principal).toString(),
      maxRateBps: bps,
      termDays: Number(term),
      maxCollateralAda: BigInt(ada).toString(),
      wantsProtection: input.wantsProtection,
      expiryDays: Number(expiry),
    },
  };
}

/** floor(principal × bps ÷ 10,000), exactly. */
export function maxInterest(principal: string, bps: number): string {
  return ((BigInt(principal) * BigInt(bps)) / 10_000n).toString();
}

const whole = (v: string | bigint) => BigInt(v).toLocaleString("en-US");

/** Whole ADA of a lovelace amount, rounded down. */
export const adaOf = (lovelace: string) =>
  (BigInt(lovelace) / LOVELACE).toString();

/** The request in one line, e.g. for a card's accessible name. */
export function describeRequest(r: LoanRequest, ticker = "tUSDM"): string {
  return [
    `${whole(r.principal)} ${ticker} for ${plural(r.termDays, "day", "days")}`,
    `up to ${bpsText(r.maxRateBps)}% for the term`,
    `up to ${whole(adaOf(r.maxCollateralLovelace))} ADA collateral`,
    r.wantsProtection ? "protection wanted" : "no protection needed",
  ].join(" · ");
}

/** "Expires in 6 days", "Expires in 5 hours", "Expired". */
export function expiresText(expiresAt: string, nowMs: number): string {
  const left = Date.parse(expiresAt) - nowMs;
  if (!Number.isFinite(left) || left <= 0) return "Expired";
  if (left >= DAY_MS)
    return `Expires in ${plural(Math.floor(left / DAY_MS), "day", "days")}`;
  const hours = Math.floor(left / 3_600_000);
  if (hours >= 1) return `Expires in ${plural(hours, "hour", "hours")}`;
  return "Expires within the hour";
}

/** Whether a request is still open at nowMs. */
export const isOpen = (r: LoanRequest, nowMs: number) =>
  Date.parse(r.expiresAt) > nowMs;

/**
 * The create-offer form, prefilled from a request for a lender to review
 * and sign: the principal, interest at the borrower's most (floored), the
 * term, collateral at the borrower's most, and the offer private to the
 * borrower's payment key. The address goes along so the form can show the
 * borrower's record.
 */
export function offerPath(r: LoanRequest): string {
  const q: [string, string][] = [
    ["principal", r.principal],
    ["interest", maxInterest(r.principal, r.maxRateBps)],
    ["collateral", adaOf(r.maxCollateralLovelace)],
    ["days", String(r.termDays)],
    ["borrower", r.borrower],
    ["borrowerAddress", r.borrowerAddress],
    ["from", "request"],
    ["request", r.requestId],
  ];
  return `/app/market/new?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

/** The part of URLSearchParams read here (this module has no DOM types). */
export type Params = { get(name: string): string | null };

/** The request board, opened at one request. */
export const boardPath = (requestId: string) =>
  `/app/requests?request=${encodeURIComponent(requestId)}`;

/* ------------------------------------------------------------ addresses */

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i] as number;
  }
  return chk >>> 0;
}

/**
 * The payment key hash of a Preprod key-hash address (bech32, checksum
 * verified); null for a script address, another network or bad text.
 */
export function keyOfAddress(address: string): string | null {
  if (!/^addr_test1[02-9ac-hj-np-z]{50,190}$/.test(address)) return null;
  const hrp = "addr_test";
  const data = [...address.slice(hrp.length + 1)].map((c) =>
    CHARSET.indexOf(c),
  );
  if (data.some((v) => v < 0)) return null;
  const expanded = [
    ...[...hrp].map((c) => c.charCodeAt(0) >> 5),
    0,
    ...[...hrp].map((c) => c.charCodeAt(0) & 31),
    ...data,
  ];
  if (polymod(expanded) !== 1) return null;
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const v of data.slice(0, -6)) {
    acc = ((acc << 5) | v) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  const header = bytes[0];
  if (header === undefined || bytes.length < 29) return null;
  // Testnet (network 0) with a key-hash payment part.
  if ((header & 0x0f) !== 0 || (header >> 4) % 2 === 1 || header >> 4 > 7)
    return null;
  return bytes
    .slice(1, 29)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * The Preprod enterprise address of a payment key hash: the same payment
 * credential, so the credit passport reads the same record.
 */
export function enterpriseAddress(key: string): string {
  if (!KEY.test(key)) throw new RangeError("Invalid payment key hash.");
  const bytes = [0x60, ...(key.match(/../g) ?? []).map((h) => parseInt(h, 16))];
  const data: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = ((acc << 8) | b) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      data.push((acc >> bits) & 31);
    }
  }
  if (bits > 0) data.push((acc << (5 - bits)) & 31);
  const hrp = "addr_test";
  const expanded = [
    ...[...hrp].map((c) => c.charCodeAt(0) >> 5),
    0,
    ...[...hrp].map((c) => c.charCodeAt(0) & 31),
    ...data,
    0,
    0,
    0,
    0,
    0,
    0,
  ];
  const mod = polymod(expanded) ^ 1;
  const checksum = Array.from(
    { length: 6 },
    (_, i) => (mod >>> (5 * (5 - i))) & 31,
  );
  return `${hrp}1${[...data, ...checksum].map((v) => CHARSET[v]).join("")}`;
}

/**
 * The private borrower a prefilled offer names, when the link also carries
 * an address whose payment key is that borrower: the address whose record
 * the form shows. Anything inconsistent gives no address.
 */
export function borrowerFromParams(params: Params): {
  key: string;
  address: string | null;
  requestId: string | null;
} | null {
  const key = params.get("borrower") ?? "";
  if (!KEY.test(key)) return null;
  const address = params.get("borrowerAddress") ?? "";
  const request = params.get("request") ?? "";
  return {
    key,
    address: address && keyOfAddress(address) === key ? address : null,
    requestId:
      params.get("from") === "request" && REQUEST_ID.test(request)
        ? request
        : null,
  };
}
