/**
 * The guided demo tour: its steps and the pure rules that drive it (step
 * order, routes, the card's placement). Nothing here touches the page, so
 * it is unit-tested on its own (client/test/demo-tour.test.mjs).
 *
 * The tour runs only in demo mode: a made-up account on Preprod testnet.
 * It navigates and highlights; it never builds, signs or submits.
 */

/** The demo records a step's route can point at. */
export type TourRefs = {
  /** An open offer, with protection committed, the demo account can take. */
  offerRef?: string | null;
  /** An active agreement the demo account borrowed. */
  loanId?: string | null;
  /** The demo account's address. */
  address?: string | null;
};

export type TourStep = {
  id: string;
  title: string;
  body: string;
  /** May hold `:offerRef`, `:loanId` or `:address`, filled from TourRefs. */
  route: string;
  /** Where to go when a ref the route needs is missing. */
  fallbackRoute: string;
  /** CSS selectors for the element to highlight; the first visible wins. */
  targets: readonly string[];
};

export const TOUR_START = "/app/market";

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "market",
    title: "The lending market",
    body: "Lenders post fixed-term offers here: a tUSDM loan, its interest and the ADA collateral they ask for. This is a demo account on the Preprod testnet, and every offer in it is made up.",
    route: TOUR_START,
    fallbackRoute: TOUR_START,
    targets: ['[data-testid="offer-list"]', '[aria-labelledby="borrow-title"]'],
  },
  {
    id: "offer",
    title: "One offer, its full cost",
    body: "Opening an offer shows what the borrower repays, the collateral they lock and how much protection the lender wants. Protectors have already committed reserves to this one.",
    route: "/app/market?offer=:offerRef",
    fallbackRoute: TOUR_START,
    targets: ['[data-testid="offer-detail"]', '[data-testid="offer-list"]'],
  },
  {
    id: "borrow",
    title: "Borrow with protection",
    body: "To borrow, you lock ADA collateral and pay a premium to up to three protectors. Their reserves stand behind the loan if it is not repaid.",
    route: "/app/borrow/:offerRef",
    fallbackRoute: TOUR_START,
    targets: [
      '[data-testid="borrow-providers"]',
      '[data-testid="borrow-terms"]',
    ],
  },
  {
    id: "xray",
    title: "Review before you sign",
    body: "Before any signature, Transaction X-Ray decodes the built transaction: every input, output and rule it must meet. In this tour nothing is built, signed or sent.",
    route: "/app/borrow/:offerRef",
    fallbackRoute: TOUR_START,
    targets: ['[aria-labelledby="steps-title"]'],
  },
  {
    id: "protection",
    title: "Protectors and their premiums",
    body: "Protectors commit a reserve behind someone else's loan and earn its premium. If a loan is not repaid by maturity, the lender claims those reserves first, then the collateral.",
    route: "/app/protection",
    fallbackRoute: "/app/protection",
    targets: ["#protection-view", '[aria-label="Protection views"]'],
  },
  {
    id: "repay",
    title: "Repaying a loan",
    body: "Repay in full or in part before maturity. This panel lists every payout the transaction makes: the lender is paid and the collateral comes back to you.",
    route: "/app/loans/:loanId/repay",
    fallbackRoute: "/app/portfolio",
    targets: ['[data-testid="releases"]', '[aria-label="Action"]'],
  },
  {
    id: "positions",
    title: "All your positions",
    body: "Every loan you borrow, lend or protect, with its state and amounts. Each one opens its agreement, with its exact terms and full history.",
    route: "/app/portfolio",
    fallbackRoute: "/app/portfolio",
    targets: ['[aria-labelledby="table-title"]'],
  },
  {
    id: "credit",
    title: "Your credit passport",
    body: "Repaid loans build a credit record that the app derives from the chain. Share passport makes a card and a link that any lender can check for themselves.",
    route: "/app/credit/:address",
    fallbackRoute: "/app/portfolio",
    targets: ['[data-testid="share-passport"]', '[data-testid="credit-grade"]'],
  },
];

/* ------------------------------------------------------------ step order */

/** A whole step index inside the tour; anything else lands on the first. */
export function clampStep(index: number, total = TOUR_STEPS.length): number {
  if (total <= 0 || !Number.isFinite(index)) return 0;
  return Math.min(Math.max(0, Math.trunc(index)), total - 1);
}

/** The step after this one, or null when the tour is finished. */
export function nextStep(
  index: number,
  total = TOUR_STEPS.length,
): number | null {
  const here = clampStep(index, total);
  return here + 1 < total ? here + 1 : null;
}

/** The step before this one; the first step stays put. */
export function prevStep(index: number, total = TOUR_STEPS.length): number {
  return clampStep(clampStep(index, total) - 1, total);
}

/** A stored step ("3"), or null when nothing valid is stored. */
export function parseStep(
  raw: string | null | undefined,
  total = TOUR_STEPS.length,
): number | null {
  if (raw == null || !/^\d{1,3}$/.test(raw) || total <= 0) return null;
  return clampStep(Number(raw), total);
}

/** "3 of 8" */
export function stepCounter(index: number, total = TOUR_STEPS.length) {
  return `${clampStep(index, total) + 1} of ${total}`;
}

/** What a screen reader hears when the step changes. */
export function announcement(
  index: number,
  steps: readonly TourStep[] = TOUR_STEPS,
): string {
  const i = clampStep(index, steps.length);
  const step = steps[i];
  return step
    ? `Tour step ${i + 1} of ${steps.length}: ${step.title}.`
    : "Tour step.";
}

/* ---------------------------------------------------------------- routes */

const PLACEHOLDER = /:(offerRef|loanId|address)\b/g;

/** The step's route with its refs filled in, or its fallback. */
export function resolveRoute(step: TourStep, refs: TourRefs): string {
  let missing = false;
  const route = step.route.replace(PLACEHOLDER, (_, name: keyof TourRefs) => {
    const value = refs[name];
    if (!value) {
      missing = true;
      return "";
    }
    return encodeURIComponent(value);
  });
  return missing ? step.fallbackRoute : route;
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Whether the browser is already where the route points: the same path and
 * the same query values (so a selected offer is not left selected).
 */
export function routeMatches(
  route: string,
  location: { pathname: string; search: string },
): boolean {
  const cut = route.indexOf("?");
  const path = cut < 0 ? route : route.slice(0, cut);
  const trim = (p: string) => decode(p).replace(/\/+$/, "") || "/";
  if (trim(path) !== trim(location.pathname)) return false;
  const want = query(cut < 0 ? "" : route.slice(cut));
  const have = query(location.search);
  if (want.size !== have.size) return false;
  for (const [key, value] of want) if (have.get(key) !== value) return false;
  return true;
}

/** A query string's values by name (the first of each); no DOM needed. */
function query(search: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of search.replace(/^\?/, "").split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const key = decode((eq < 0 ? pair : pair.slice(0, eq)).replace(/\+/g, " "));
    const value = eq < 0 ? "" : decode(pair.slice(eq + 1).replace(/\+/g, " "));
    if (!out.has(key)) out.set(key, value);
  }
  return out;
}

/* ----------------------------------------------------------- demo records */

export type OfferLike = {
  ref: string;
  lane: string;
  lender: string;
  minProtection: string;
  maxProtection: string;
  allowedBorrower?: string | null;
};

/**
 * The offer to walk through: native lane, not the account's own, open to
 * it, and with the most protection already committed.
 */
export function pickOffer(
  offers: readonly OfferLike[],
  protections: Readonly<Record<string, number>>,
  ownKey: string,
): string | null {
  const open = offers.filter(
    (o) =>
      o.lane === "native" &&
      o.lender !== ownKey &&
      o.maxProtection !== "0" &&
      (!o.allowedBorrower || o.allowedBorrower === ownKey),
  );
  const score = (o: OfferLike) =>
    (protections[o.ref] ?? 0) * 2 + (o.minProtection !== "0" ? 1 : 0);
  const best = [...open].sort((a, b) => score(b) - score(a))[0];
  return best?.ref ?? null;
}

export type LoanLike = { loanId: string; status: string; lane: string };

/** The first active native agreement, or null. */
export function pickLoan(loans: readonly LoanLike[]): string | null {
  return (
    loans.find((l) => l.status === "active" && l.lane === "native")?.loanId ??
    null
  );
}

/* --------------------------------------------------------------- placing */

export type Box = { top: number; left: number; width: number; height: number };
export type Size = { width: number; height: number };
export type Placement =
  | { mode: "docked" }
  | { mode: "center" | "anchored"; top: number; left: number };

/** Below this width the card docks to the bottom of the screen. */
export const DOCK_BELOW = 640;
const MARGIN = 16;
const GAP = 14;

/** The highlight around a target: padded, clipped to the screen. */
export function spotlight(target: Box, view: Size, pad = 8): Box | null {
  const top = Math.max(0, target.top - pad);
  const left = Math.max(0, target.left - pad);
  const bottom = Math.min(view.height, target.top + target.height + pad);
  const right = Math.min(view.width, target.left + target.width + pad);
  if (bottom - top < 4 || right - left < 4) return null;
  return { top, left, width: right - left, height: bottom - top };
}

function overlap(a: Box, b: Box): number {
  const w =
    Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const h =
    Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Where the card goes. Narrow screens dock it to the bottom; with no target
 * it is centered; otherwise beside the highlight where it fits, else in the
 * screen corner that covers the highlight least.
 */
export function placeCard(
  target: Box | null,
  view: Size,
  card: Size,
): Placement {
  if (view.width < DOCK_BELOW) return { mode: "docked" };
  const maxLeft = Math.max(MARGIN, view.width - card.width - MARGIN);
  const maxTop = Math.max(MARGIN, view.height - card.height - MARGIN);
  if (!target)
    return {
      mode: "center",
      top: Math.round(
        Math.min(maxTop, Math.max(MARGIN, (view.height - card.height) / 2)),
      ),
      left: Math.round(
        Math.min(maxLeft, Math.max(MARGIN, (view.width - card.width) / 2)),
      ),
    };
  const clampX = (x: number) => Math.min(maxLeft, Math.max(MARGIN, x));
  const clampY = (y: number) => Math.min(maxTop, Math.max(MARGIN, y));
  const bottom = target.top + target.height;
  const right = target.left + target.width;
  const fits = (top: number, left: number) =>
    top >= MARGIN &&
    left >= MARGIN &&
    top + card.height <= view.height - MARGIN &&
    left + card.width <= view.width - MARGIN;
  const beside: [number, number][] = [
    [bottom + GAP, clampX(target.left)],
    [target.top - GAP - card.height, clampX(target.left)],
    [clampY(target.top), right + GAP],
    [clampY(target.top), target.left - GAP - card.width],
  ];
  for (const [top, left] of beside)
    if (fits(top, left) && overlap({ top, left, ...card }, target) === 0)
      return { mode: "anchored", top: Math.round(top), left: Math.round(left) };
  const corners: [number, number][] = [
    [maxTop, maxLeft],
    [MARGIN, maxLeft],
    [maxTop, MARGIN],
    [MARGIN, MARGIN],
  ];
  let best = corners[0] as [number, number];
  let least = Number.POSITIVE_INFINITY;
  for (const [top, left] of corners) {
    const covered = overlap({ top, left, ...card }, target);
    if (covered < least) {
      least = covered;
      best = [top, left];
    }
  }
  return {
    mode: "anchored",
    top: Math.round(best[0]),
    left: Math.round(best[1]),
  };
}
