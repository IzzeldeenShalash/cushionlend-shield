/**
 * Invite links: a short, stable code derived from a member's address, so a
 * friend lands on the home page with a friendly note. There are no rewards
 * or referral payouts; the code only says who sent the link.
 *
 * The code is a 40-bit FNV-1a digest of the address in lowercase base32
 * (8 characters). It is not reversible: the landing page can only name the
 * inviter's record when the link also carries the address (`from`) and the
 * code matches it.
 */

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const CODE = /^[0-9a-hjkmnp-tv-z]{8}$/;
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK = (1n << 64n) - 1n;

/** The 8-character invite code of an address. */
export function inviteCode(address: string): string {
  let h = FNV_OFFSET;
  // Addresses are ASCII; each UTF-16 unit is hashed as one value.
  const text = address.trim();
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * FNV_PRIME) & MASK;
  }
  let v = h >> 24n; // the top 40 bits
  let out = "";
  for (let i = 0; i < 8; i++) {
    out = ALPHABET[Number(v & 31n)] + out;
    v >>= 5n;
  }
  return out;
}

export const isInviteCode = (code: string) => CODE.test(code);

/** Plausible Preprod payment address (bech32 characters only). */
const ADDRESS = /^addr_test1[02-9ac-hj-np-z]{50,110}$/;

/**
 * The invite link to the home page. With `withRecord` the inviter's address
 * rides along, so the page can read their public record and name its grade.
 */
export function inviteLink(
  origin: string,
  address: string,
  withRecord = false,
): string {
  const code = inviteCode(address);
  return withRecord
    ? `${origin}/?invite=${code}&from=${encodeURIComponent(address.trim())}`
    : `${origin}/?invite=${code}`;
}

/** The short message shared with the link. No rewards are implied. */
export const INVITE_MESSAGE =
  "I use CushionLend Shield for protected peer-to-peer lending on Cardano's Preprod testnet. Take a look:";

export type Invite = {
  code: string;
  /** The inviter's address, only when it matches the code. */
  from: string | null;
};

/** One query parameter's first value, decoded; "" when absent or malformed. */
function param(search: string, name: string): string {
  for (const pair of search.replace(/^\?/, "").split("&")) {
    const at = pair.indexOf("=");
    if ((at < 0 ? pair : pair.slice(0, at)) !== name) continue;
    try {
      return decodeURIComponent(
        (at < 0 ? "" : pair.slice(at + 1)).replace(/\+/g, " "),
      );
    } catch {
      return "";
    }
  }
  return "";
}

/** The invite in a page's query string, or null when absent or malformed. */
export function readInvite(search: string): Invite | null {
  const code = param(search, "invite").trim().toLowerCase();
  if (!isInviteCode(code)) return null;
  const from = param(search, "from").trim();
  return {
    code,
    from: ADDRESS.test(from) && inviteCode(from) === code ? from : null,
  };
}

export const INVITE_KEY = "shield.invite";
/** How long a remembered invite is kept: one browsing session's day. */
export const INVITE_TTL_MS = 24 * 60 * 60 * 1000;

type Store = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/** Remember the code (never the address) with the time it was seen. */
export function rememberInvite(store: Store, code: string, now: number) {
  if (!isInviteCode(code)) return;
  try {
    store.setItem(INVITE_KEY, JSON.stringify({ code, at: now }));
  } catch {
    // Storage full or blocked: the invite is only a courtesy.
  }
}

/** The remembered code, while it is fresh. */
export function recallInvite(store: Store, now: number): string | null {
  try {
    const raw = store.getItem(INVITE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { code?: unknown; at?: unknown };
    if (
      typeof v.code === "string" &&
      isInviteCode(v.code) &&
      typeof v.at === "number" &&
      now - v.at >= 0 &&
      now - v.at < INVITE_TTL_MS
    )
      return v.code;
    store.removeItem(INVITE_KEY);
  } catch {
    // Unreadable entry: treat as absent.
  }
  return null;
}
