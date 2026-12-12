import { grade } from "../credit/grade.js";

/**
 * The opt-in public leaderboard (pure parts): the reply's shape, the exact
 * text a wallet signs to join or leave, display helpers and the demo
 * board. The server ranks from indexed data; only wallets that proved
 * control of their address with a CIP-8 signature appear.
 */

export type LeaderboardAction = "opt-in" | "opt-out";

export type BorrowerEntry = {
  rank: number;
  address: string;
  paymentKeyHash: string;
  agreements: number;
  active: number;
  repaid: number;
  defaulted: number;
  grade: string;
};

export type ProtectorEntry = {
  rank: number;
  address: string;
  paymentKeyHash: string;
  loansProtected: number;
  active: number;
  repaid: number;
  defaulted: number;
  /** tUSDM base units, a canonical decimal string. */
  premiumsEarned: string;
};

export type Board = {
  optedIn: number;
  truncated: boolean;
  borrowers: BorrowerEntry[];
  protectors: ProtectorEntry[];
  limitations: string[];
  /** Made-up entries for the showcase account; never from the server. */
  demo?: true;
};

const NONCE = /^[0-9a-f]{64}$/;

/** The exact text the wallet signs; the server verifies the same text. */
export function leaderboardMessage(
  action: LeaderboardAction,
  nonce: string,
): string {
  return action === "opt-in"
    ? `Show my CushionLend record on the public leaderboard: ${nonce}`
    : `Remove my CushionLend record from the public leaderboard: ${nonce}`;
}

/**
 * Whether the server's challenge asks for exactly the expected text with a
 * well-formed nonce. Anything else is refused before the wallet is asked.
 */
export function isExpectedMessage(
  action: LeaderboardAction,
  nonce: string,
  message: string,
): boolean {
  return NONCE.test(nonce) && message === leaderboardMessage(action, nonce);
}

export const shortAddress = (address: string) =>
  address.length > 24
    ? `${address.slice(0, 14)}…${address.slice(-6)}`
    : address;

export const passportPath = (address: string) =>
  `/app/credit/${encodeURIComponent(address)}`;

/** "5 of 5 repaid", the record behind a grade. */
export function recordText(e: Pick<BorrowerEntry, "repaid" | "defaulted">) {
  const closed = e.repaid + e.defaulted;
  return closed === 0
    ? "No closed loans yet"
    : `${e.repaid.toLocaleString("en-US")} of ${closed.toLocaleString("en-US")} repaid`;
}

/** The passport's grade for an entry, by the client's own rule. */
export const gradeOf = (e: Pick<BorrowerEntry, "repaid" | "defaulted">) =>
  grade(e.repaid, e.defaulted);

export const tokens = (units: string) =>
  /^(0|[1-9]\d*)$/.test(units) ? BigInt(units).toLocaleString("en-US") : "—";

const borrower = (
  rank: number,
  address: string,
  repaid: number,
  defaulted: number,
  active: number,
): BorrowerEntry => ({
  rank,
  address,
  paymentKeyHash: "",
  agreements: repaid + defaulted + active,
  active,
  repaid,
  defaulted,
  grade: grade(repaid, defaulted),
});
const protector = (
  rank: number,
  address: string,
  premiums: number,
  loans: number,
  repaid: number,
  defaulted: number,
): ProtectorEntry => ({
  rank,
  address,
  paymentKeyHash: "",
  loansProtected: loans,
  active: loans - repaid - defaulted,
  repaid,
  defaulted,
  premiumsEarned: String(premiums),
});

/** Made-up entries for demo mode, labelled as such wherever shown. */
export const DEMO_BOARD: Board = {
  demo: true,
  optedIn: 8,
  truncated: false,
  borrowers: [
    borrower(
      1,
      "addr_test1vpx6p6lly9v3f0wkk6kfyq3kqamxxmkdlg0lnf7wd3fnazq4wsq7f",
      14,
      0,
      2,
    ),
    borrower(
      2,
      "addr_test1vrz3ae9cf4n32xzepwpx578e2tzuhkah7eaqmfvv52qwsxgnrfzxj",
      9,
      0,
      1,
    ),
    borrower(
      3,
      "addr_test1vpk05uqy3prqww7ztdr73pdq49cq7cxhtzwknfjcxf8hqwgur4lv4",
      21,
      1,
      0,
    ),
    borrower(
      4,
      "addr_test1vpxwrnp9s7zfn8vwdxd37hce0xgk55633xruh2tsxr8gvxsnlvhct",
      3,
      0,
      1,
    ),
    borrower(
      5,
      "addr_test1vqlu83za6y9u8v4tx3mhdvghdxjwpjc2x3jg6nlwcwd2m0shwyc65",
      7,
      1,
      0,
    ),
  ],
  protectors: [
    protector(
      1,
      "addr_test1vq36pg84u8qw9a53lxsmc228nu6sxc5nvg69dl0czt5hvychhjc9p",
      1_240,
      31,
      26,
      1,
    ),
    protector(
      2,
      "addr_test1vpxcsseelfrcvn9adwu7feejg5jvg3z9p9tll6z3q5wt6rca7exh6",
      865,
      19,
      17,
      0,
    ),
    protector(
      3,
      "addr_test1vqu8739engakrgpncq64rzf94xkxspxrr77lkdatlhsyaecuskhhw",
      402,
      12,
      9,
      1,
    ),
    protector(
      4,
      "addr_test1vrz3ae9cf4n32xzepwpx578e2tzuhkah7eaqmfvv52qwsxgnrfzxj",
      150,
      4,
      3,
      0,
    ),
  ],
  limitations: [
    "Demo data: these wallets and figures are made up for the showcase.",
  ],
};
