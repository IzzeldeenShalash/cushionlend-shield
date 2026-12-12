/**
 * Phone notifications (Web Push) and the weekly digest, pure parts: the
 * exact text a wallet signs for each action, the server's public key as
 * bytes, what the settings rows say in every state, and the digest's
 * wording. Nothing here touches the browser or the network.
 */

export type PushAction =
  | "subscribe"
  | "unsubscribe"
  | "digest-on"
  | "digest-off"
  | "telegram-link";

/** The exact text the wallet signs; the server verifies the same text. */
export function pushMessageText(action: PushAction, nonce: string): string {
  switch (action) {
    case "subscribe":
      return `Send CushionLend alerts for this wallet to this device: ${nonce}`;
    case "unsubscribe":
      return `Stop CushionLend alerts for this wallet on this device: ${nonce}`;
    case "digest-on":
      return `Send me the weekly CushionLend digest: ${nonce}`;
    case "digest-off":
      return `Stop the weekly CushionLend digest: ${nonce}`;
    case "telegram-link":
      return `Link a Telegram chat to my weekly CushionLend digest: ${nonce}`;
  }
}

const NONCE = /^[0-9a-f]{64}$/;

/** Whether a challenge asks for exactly the expected text; else nothing is signed. */
export function isExpectedPushMessage(
  action: PushAction,
  nonce: string,
  message: string,
): boolean {
  return NONCE.test(nonce) && message === pushMessageText(action, nonce);
}

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** base64url (padding optional) to bytes; throws on any other character. */
export function base64UrlToBytes(text: string): Uint8Array {
  const clean = text.replace(/=+$/, "");
  if (!/^[A-Za-z0-9_-]*$/.test(clean) || clean.length % 4 === 1)
    throw new TypeError("Invalid base64url.");
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    value = (value << 6) | ALPHABET.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

export function sameBytes(a: Uint8Array | null, b: Uint8Array): boolean {
  if (!a || a.length !== b.length) return false;
  return a.every((x, i) => x === b[i]);
}

/** GET /api/v1/push/config. */
export type PushConfig = {
  push: { enabled: boolean; publicKey: string | null };
  digest: { enabled: boolean };
  telegram: { enabled: boolean; bot: string | null };
  reason: string | null;
};

export type Permission = "default" | "granted" | "denied";

export type RowView = {
  /** The line under the row's label. */
  note: string;
  checked: boolean;
  disabled: boolean;
};

export const NOT_CONFIGURED = "Not configured on this server";

/** The "Phone notifications" row in every state. */
export function phoneView(i: {
  config: "loading" | "error" | PushConfig;
  supported: boolean;
  permission: Permission;
  wallet: string | null;
  /** This browser's subscription as the server knows it; null: none. */
  device: "loading" | { subscribed: boolean; address: string | null } | null;
  demo: boolean;
}): RowView {
  const off = (note: string): RowView => ({
    note,
    checked: false,
    disabled: true,
  });
  if (i.demo) return off("Demo mode: not available");
  if (i.config === "loading") return off("Checking…");
  if (i.config === "error") return off("Unavailable right now");
  if (!i.config.push.enabled || !i.config.push.publicKey)
    return off(NOT_CONFIGURED);
  if (!i.supported)
    return off(
      "Not supported in this browser. On iPhone, add the app to the Home Screen first.",
    );
  if (i.permission === "denied")
    return off("Blocked: allow notifications in the browser's site settings");
  if (i.device === "loading") return off("Checking…");
  const mine =
    i.device?.subscribed === true &&
    i.wallet !== null &&
    i.device.address === i.wallet;
  if (mine)
    return {
      note: "On for this device: maturity, repayments, claims, reserves",
      checked: true,
      disabled: false,
    };
  if (!i.wallet) return off("Connect a wallet to turn on");
  if (i.device?.subscribed)
    return {
      note: "On for another wallet; switch on to use this one",
      checked: false,
      disabled: false,
    };
  return {
    note: "Off: alerts on this phone or computer",
    checked: false,
    disabled: false,
  };
}

/** The "Weekly digest" row in every state. */
export function digestRowView(i: {
  config: "loading" | "error" | PushConfig;
  wallet: string | null;
  status: "loading" | "error" | { weekly: boolean; telegram: boolean };
  demo: boolean;
}): RowView {
  const off = (note: string): RowView => ({
    note,
    checked: false,
    disabled: true,
  });
  if (i.demo) return off("Demo mode: not available");
  if (i.config === "loading") return off("Checking…");
  if (i.config === "error") return off("Unavailable right now");
  if (!i.config.digest.enabled) return off(NOT_CONFIGURED);
  if (!i.wallet) return off("Connect a wallet to turn on");
  if (i.status === "loading") return off("Checking…");
  if (i.status === "error") return off("Unavailable right now");
  if (i.status.weekly)
    return {
      note: i.status.telegram
        ? "On: every Monday, here and on Telegram"
        : "On: every Monday",
      checked: true,
      disabled: false,
    };
  return {
    note: "Off: loans due, repayments and claims, once a week",
    checked: false,
    disabled: false,
  };
}

/** A t.me link that opens the bot with the code filled in, or null. */
export function telegramLink(bot: string | null, code: string): string | null {
  if (!bot || !/^[A-Za-z0-9_]{5,64}$/.test(bot)) return null;
  const start = code.replace(/[^A-Za-z0-9]/g, "");
  if (!/^[A-Z0-9]{8}$/.test(start)) return null;
  return `https://t.me/${bot}?start=${start}`;
}

/* ------------------------------------------------------------ the digest */

export type Party = "borrower" | "lender" | "protector";

/** GET /api/v1/digest. */
export type Digest = {
  address: string;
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
    amount: string | null;
    asset: string;
  }[];
  claims: { loanId: string; role: Party; txHash: string; atMs: number }[];
  openProtectionOpportunities: number;
  limitations: string[];
};

export const ROLE_LABEL: Record<Party, string> = {
  borrower: "You borrow",
  lender: "You lend",
  protector: "You protect",
};

export const shortId = (hex: string) => `${hex.slice(0, 8)}…${hex.slice(-6)}`;

/** Base units with thousands separators; anything else as a dash. */
export const units = (s: string | null) =>
  s !== null && /^(0|[1-9]\d{0,39})$/.test(s)
    ? BigInt(s).toLocaleString("en-US")
    : "—";

/** "in 3 days", "in 5 hours", "in 40 minutes", or "now". */
export function dueIn(maturityMs: number, nowMs: number): string {
  const left = maturityMs - nowMs;
  if (left <= 60_000) return "now";
  const plural = (n: number, unit: string) =>
    `in ${n} ${unit}${n === 1 ? "" : "s"}`;
  if (left >= 2 * 86_400_000)
    return plural(Math.floor(left / 86_400_000), "day");
  if (left >= 2 * 3_600_000)
    return plural(Math.floor(left / 3_600_000), "hour");
  return plural(Math.max(1, Math.floor(left / 60_000)), "minute");
}

/** The four counts the digest leads with. */
export function digestCounts(d: Digest) {
  return {
    due: d.dueSoon.length,
    repayments: d.repayments.length,
    claims: d.claims.length,
    opportunities: d.openProtectionOpportunities,
  };
}

/** The digest's one-line summary, as the notification says it. */
export function digestSummary(d: Digest): string {
  const n = (x: number, one: string, many: string) =>
    `${x.toLocaleString("en-US")} ${x === 1 ? one : many}`;
  return `${[
    `${n(d.dueSoon.length, "loan", "loans")} due in 7 days`,
    n(d.repayments.length, "repayment", "repayments"),
    n(d.claims.length, "claim", "claims"),
    `${n(d.openProtectionOpportunities, "protection opportunity", "protection opportunities")} open`,
  ].join(" · ")}.`;
}
