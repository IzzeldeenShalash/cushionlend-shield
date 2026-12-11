import { bytesToHex } from "@cushionlend/shared/xray";
import { DEFAULT_THEME, type Theme, themeFromHex } from "../../lib/theme";
import type { OfferView } from "../market/model";
import { paymentKeyHash } from "../transactions/flow";
import { addressBytes } from "../xray/model";

/** An interface action from the Shield Assistant (validated by the server). */
export type AgentAction = {
  type:
    | "navigate"
    | "search"
    | "theme"
    | "intensity"
    | "motion"
    | "splash"
    | "check"
    | "show"
    | "rank"
    | "draft-offer"
    | "repay"
    | "wallet"
    | "query";
  target: string;
  values?: Partial<
    Record<"amount" | "interest" | "collateral" | "days", string>
  >;
  /** draft-offer: the one borrower allowed (an address the user wrote). */
  address?: string;
  /** query: conditions from a fixed list (checked again in query.ts). */
  filter?: Record<string, string>;
};

/** The same colour table the server validates theme names against. */
export const COLORS: Record<string, Theme> = {
  default: DEFAULT_THEME,
  rose: DEFAULT_THEME,
  red: { hue: 25, intensity: 1.1 },
  crimson: { hue: 15, intensity: 1.1 },
  coral: { hue: 40, intensity: 1 },
  orange: { hue: 52, intensity: 1.05 },
  amber: { hue: 70, intensity: 0.85 },
  gold: { hue: 85, intensity: 0.8 },
  yellow: { hue: 95, intensity: 0.85 },
  lime: { hue: 125, intensity: 0.8 },
  green: { hue: 145, intensity: 0.85 },
  emerald: { hue: 155, intensity: 0.8 },
  mint: { hue: 165, intensity: 0.6 },
  teal: { hue: 185, intensity: 0.8 },
  cyan: { hue: 205, intensity: 0.8 },
  sky: { hue: 225, intensity: 0.75 },
  ocean: { hue: 235, intensity: 0.9 },
  blue: { hue: 245, intensity: 0.95 },
  navy: { hue: 260, intensity: 0.7 },
  indigo: { hue: 275, intensity: 0.95 },
  violet: { hue: 295, intensity: 1 },
  purple: { hue: 305, intensity: 1 },
  orchid: { hue: 320, intensity: 1 },
  magenta: { hue: 335, intensity: 1.1 },
  pink: { hue: 355, intensity: 0.95 },
  graphite: { hue: DEFAULT_THEME.hue, intensity: 0.15 },
  grey: { hue: DEFAULT_THEME.hue, intensity: 0.15 },
  gray: { hue: DEFAULT_THEME.hue, intensity: 0.15 },
  black: { hue: DEFAULT_THEME.hue, intensity: 0.1 },
  silver: { hue: 240, intensity: 0.12 },
};

/** The theme an action asks for, or null when it names nothing known. */
export function themeFor(a: AgentAction, current: Theme): Theme | null {
  if (a.type === "intensity") {
    const k = a.target === "softer" ? 0.7 : 1.3;
    return {
      hue: current.hue,
      intensity: Math.min(1.4, Math.max(0.15, current.intensity * k)),
    };
  }
  if (a.type !== "theme") return null;
  if (/^#[0-9a-f]{6}$/i.test(a.target)) return themeFromHex(a.target);
  return COLORS[a.target] ?? null;
}

export const RANK_LABEL: Record<string, string> = {
  cheapest: "Lowest interest per tUSDM",
  "highest-return": "Highest interest per tUSDM",
  "most-protected": "Most protection allowed",
  shortest: "Shortest term",
  longest: "Longest term",
  largest: "Largest principal",
  smallest: "Smallest principal",
  newest: "Newest",
};

/** Exact comparison of a/b against c/d for positive integers. */
const ratio = (a: bigint, b: bigint, c: bigint, d: bigint) =>
  a * d === c * b ? 0 : a * d < c * b ? -1 : 1;

/**
 * Open offers sorted by one stated rule: a deterministic sort of the live
 * offers, never a judgement. With an amount, only offers that lend at least
 * that much are kept.
 */
export function rankOffers(
  offers: OfferView[],
  rule: string,
  nowMs: number,
  amount?: string,
): { rows: OfferView[]; filteredOut: boolean } {
  const open = offers.filter(
    (o) =>
      o.status === "open" && Number(o.expiryMs) > nowMs && !o.allowedBorrower,
  );
  const min = amount ? BigInt(amount.split(".")[0] ?? "0") : 0n;
  const enough = min ? open.filter((o) => BigInt(o.principal) >= min) : open;
  const list = [...enough];
  const p = (o: OfferView) => BigInt(o.principal);
  const cmp: Record<string, (a: OfferView, b: OfferView) => number> = {
    cheapest: (a, b) =>
      ratio(BigInt(a.interest), p(a), BigInt(b.interest), p(b)),
    "highest-return": (a, b) =>
      ratio(BigInt(b.interest), p(b), BigInt(a.interest), p(a)),
    "most-protected": (a, b) =>
      ratio(BigInt(b.maxProtection), p(b), BigInt(a.maxProtection), p(a)),
    shortest: (a, b) => Number(BigInt(a.durationMs) - BigInt(b.durationMs)),
    longest: (a, b) => Number(BigInt(b.durationMs) - BigInt(a.durationMs)),
    largest: (a, b) => Number(p(b) - p(a)),
    smallest: (a, b) => Number(p(a) - p(b)),
    newest: (a, b) => Number(BigInt(b.createdSlot) - BigInt(a.createdSlot)),
  };
  list.sort(cmp[rule] ?? cmp.newest);
  return {
    rows: list,
    filteredOut: Boolean(min) && enough.length < open.length,
  };
}

/** Interest as a share of principal, two places, exact rounding half-up. */
export function ratePercent(interest: string, principal: string): string {
  const p = BigInt(principal);
  if (p === 0n) return "–";
  const bps = (BigInt(interest) * 1_000_000n + p / 2n) / p; // 1e-4 %
  const whole = bps / 10_000n;
  const frac = ((bps % 10_000n) / 100n).toString().padStart(2, "0");
  return `${whole}.${frac}%`;
}

/** The address of a path the browser opens for an action, if any. */
export function pathFor(a: AgentAction, routes: Record<string, string>) {
  if (a.type === "navigate") return routes[a.target] ?? null;
  if (a.type === "search")
    return `/app/explorer?q=${encodeURIComponent(a.target)}`;
  if (a.type === "draft-offer") {
    const q = new URLSearchParams();
    const v = a.values ?? {};
    if (v.amount) q.set("principal", v.amount);
    if (v.interest) q.set("interest", v.interest);
    if (v.collateral) q.set("collateral", v.collateral);
    if (v.days) q.set("days", v.days);
    const borrower = a.address ? borrowerKey(a.address) : null;
    if (borrower) q.set("borrower", borrower);
    if (completeOffer(a) && (!a.address || borrower)) q.set("go", "1");
    const s = q.toString();
    return `/app/market/new${s ? `?${s}` : ""}`;
  }
  return null;
}

/** All four terms given: the offer can be built without guessing. */
export const completeOffer = (a: AgentAction) =>
  Boolean(
    a.values?.amount &&
      a.values.interest &&
      a.values.collateral &&
      a.values.days,
  );

/** The payment key hash of a Preprod address, or null if it has none. */
export function borrowerKey(address: string): string | null {
  if (!address.startsWith("addr_test1")) return null;
  const bytes = addressBytes(address);
  return bytes ? paymentKeyHash(bytesToHex(bytes)) : null;
}
