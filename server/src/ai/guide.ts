import type { Fact } from "./facts.js";

/**
 * The app guide's fact base (Shield Assistant). Plain public statements
 * about the app's screens and the protocol's rules, written from the
 * specification; nothing personal, nothing about any wallet. The model
 * answers only from these and from live public figures of the chain index.
 */
export type GuideFact = {
  id: string;
  label: string;
  text: string;
  /** The screen this fact is about, when it has one. */
  route: string | null;
  keywords: string[];
};

/** Screens the assistant may point to, by id. */
export const ROUTES: Record<string, { path: string; label: string }> = {
  dashboard: { path: "/app", label: "Dashboard" },
  portfolio: { path: "/app/portfolio", label: "Portfolio" },
  activity: { path: "/app/activity", label: "Activity" },
  notifications: { path: "/app/notifications", label: "Notifications" },
  lend: { path: "/app/market/new", label: "Lend" },
  borrow: { path: "/app/market", label: "Borrow" },
  protection: { path: "/app/protection", label: "Protection" },
  secondary: { path: "/app/positions", label: "Secondary Market" },
  risk: { path: "/app/risk", label: "Risk Lab" },
  explorer: { path: "/app/explorer", label: "3D Explorer" },
  xray: { path: "/app/xray", label: "Transaction X-Ray" },
  security: { path: "/app/security", label: "Security Inspector" },
  analytics: { path: "/app/analytics", label: "Analytics" },
  docs: { path: "/docs", label: "Documentation" },
  contracts: { path: "/app/contracts", label: "Smart Contracts" },
  status: { path: "/app/status", label: "Protocol Status" },
  settings: { path: "/app/settings", label: "Settings" },
};

const screen = (id: string, text: string, keywords: string[]): GuideFact => ({
  id: `screen-${id}`,
  label: `${ROUTES[id]?.label} screen`,
  text,
  route: id,
  keywords: [id, ...keywords],
});

const concept = (
  id: string,
  label: string,
  text: string,
  keywords: string[],
  route: string | null = null,
): GuideFact => ({ id, label, text, route, keywords });

export const GUIDE: GuideFact[] = [
  screen(
    "dashboard",
    "The Dashboard summarises the connected wallet's agreements: portfolio value, lending, borrowing and protection totals, recent activity, quick actions and the protocol's status.",
    ["overview", "home", "summary", "start"],
  ),
  screen(
    "portfolio",
    "Portfolio lists the wallet's positions as lender, borrower and protector, with their allocation and metrics, all read from the chain index.",
    ["positions", "allocation", "holdings"],
  ),
  screen(
    "activity",
    "Activity shows the confirmed transactions of the agreements the wallet takes part in or watches, with a timeline and filters by type.",
    ["history", "transactions", "timeline"],
  ),
  screen(
    "notifications",
    "Notifications is the inbox of maturity reminders and confirmed agreement updates, with read state, type filters and preferences. Delivery is in-app only.",
    ["alerts", "reminders", "inbox"],
  ),
  screen(
    "lend",
    "On Lend you post an offer: the tUSDM principal, the fixed interest, the ADA collateral a borrower must lock, the term, and how much protection you require. Open offers from other lenders are listed to help you price yours.",
    ["lend", "lender", "offer", "post", "create", "interest", "principal"],
  ),
  screen(
    "borrow",
    "On Borrow you choose an open offer and accept it in one transaction: you lock its ADA collateral, receive the principal, and pay the premiums of the protectors you choose.",
    ["borrow", "borrower", "loan", "accept", "collateral"],
  ),
  screen(
    "protection",
    "On Protection you commit a tUSDM reserve to an open offer and earn its premium when a borrower accepts. If the borrower defaults, your remaining reserve goes to the lender.",
    ["protect", "protector", "reserve", "premium", "cover", "insurance"],
  ),
  screen(
    "secondary",
    "The Secondary Market lets holders list lender and protector positions for sale and lets others buy them. A listing holds no funds; the sale is one transaction between seller and buyer.",
    ["secondary", "sell", "buy", "listing", "transfer", "position"],
  ),
  screen(
    "risk",
    "The Risk Lab stress-tests positions with assumed ADA prices, haircuts and default probabilities, shows risk drivers and correlation, and has a scenario explainer. Its inputs are assumptions, not forecasts.",
    ["risk", "stress", "scenario", "simulate", "haircut", "probability"],
  ),
  screen(
    "explorer",
    "The 3D Explorer shows the wallet's agreements as interactive 3D objects, plus a search for agreements, transactions and addresses on the chain index.",
    ["3d", "explorer", "visual", "search"],
  ),
  screen(
    "xray",
    "Transaction X-Ray decodes a transaction: every input and output, its datum, the rules it meets and a safety score, before or after signing.",
    ["xray", "x-ray", "decode", "inspect", "transaction"],
  ),
  screen(
    "security",
    "The Security Inspector shows the protocol's test record: requirement checks, attack transactions rejected by the ledger, execution budgets and the attack catalogue.",
    ["security", "audit", "attack", "tests", "vulnerability"],
  ),
  screen(
    "analytics",
    "Analytics shows counts and sums of indexed agreements: outcomes, transactions per day, reserve coverage and markets by asset. Nothing is estimated, and figures can be exported.",
    ["analytics", "statistics", "figures", "chart", "export"],
  ),
  screen(
    "docs",
    "Documentation holds the specification, operating guides, API reference and release record, each with when it last changed.",
    ["documentation", "docs", "guide", "api", "specification"],
  ),
  screen(
    "contracts",
    "Smart Contracts lists the deployed validators and policies with their script hashes, versions, verification and execution budgets.",
    ["contracts", "validators", "scripts", "aiken", "hash"],
  ),
  screen(
    "status",
    "Protocol Status shows live checks of the API, chain provider, index, deployment, contracts and tests, plus chain sync and protocol metrics.",
    ["status", "health", "sync", "uptime", "operational"],
  ),
  screen(
    "settings",
    "Settings has the colour theme wheel, motion and start-up animation preferences, the local AI switch, network status, wallet connection and clearing local data.",
    ["settings", "theme", "colour", "color", "preferences"],
  ),
  concept(
    "assistant",
    "What the assistant can do",
    "The Shield Assistant can open any screen, search the chain index, change the colour theme and animations, run the live protocol checks, show the protocol figures, markets, your portfolio, loans and on-chain profile, give suggestions from your own data, rank open offers by a rule you choose, and prepare lending offers, repayments and claims for you. Anything that changes something waits for your Allow first, and your wallet signs every transaction; borrowing also needs your own protector choice and risk acknowledgement.",
    ["assistant", "you", "help", "can", "agent", "able"],
  ),
  concept(
    "profile",
    "On-chain profile",
    "Your profile is your public on-chain record as borrower, lender and protector: agreements, repaid, defaulted and refinanced. Repaying in full before maturity builds it; a default stays on the record. Lenders can see it before you borrow.",
    [
      "profile",
      "credit",
      "reputation",
      "record",
      "score",
      "upgrade",
      "improve",
      "better",
    ],
    "portfolio",
  ),
  concept(
    "roles",
    "Roles",
    "An agreement has one borrower, one lender and up to three protectors. The borrower locks ADA and owes the debt; the lender advances tUSDM principal; protectors lock tUSDM reserves for a premium.",
    ["role", "roles", "who", "parties", "protectors"],
  ),
  concept(
    "atomic",
    "One-transaction start",
    "An agreement starts only when principal, collateral, reserves and premiums all settle in a single transaction. Lenders and protectors do not need to be online.",
    ["start", "open", "atomic", "acceptance", "origination"],
    "borrow",
  ),
  concept(
    "repay",
    "Repayment",
    "The borrower may repay in full or in part at any time before maturity. A partial repayment releases a proportional share of collateral and reserves.",
    ["repay", "repayment", "partial", "pay back"],
  ),
  concept(
    "default",
    "Default",
    "From maturity on, if debt remains, the lender can claim all remaining ADA collateral and every remaining reserve. There is no price oracle and no liquidation before maturity.",
    ["default", "maturity", "claim", "liquidation", "late"],
  ),
  concept(
    "refinance",
    "Refinance",
    "Refinancing replaces an agreement with a new offer in one transaction: the new principal pays the old debt and the new agreement records where it came from.",
    ["refinance", "replace", "roll"],
  ),
  concept(
    "premiums",
    "Premiums",
    "The borrower pays each chosen protector's premium at acceptance, from the wallet. Premiums are not refunded on early repayment.",
    ["premium", "premiums", "fee", "refund"],
  ),
  concept(
    "fixed-recovery",
    "Fixed recovery",
    "On default the lender receives fixed collateral and reserves regardless of ADA's price, so recovery can be below or above the debt in value. It is not insurance, and no outcome is promised.",
    ["recovery", "price", "guarantee", "insurance", "loss"],
  ),
  concept(
    "cancel",
    "Cancelling offers",
    "Only an offer's owner can cancel it, at any time until it is used, including after it expires. Nobody else can take expired funds.",
    ["cancel", "withdraw", "expired", "expire"],
  ),
  concept(
    "testnet",
    "Testnet",
    "The app runs on Cardano Preprod, a test network. ADA and tUSDM there have no monetary value; tUSDM is the deployment's test stablecoin.",
    ["testnet", "preprod", "tusdm", "real money", "value", "faucet"],
  ),
  concept(
    "wallet",
    "Wallets",
    "Connect a CIP-30 browser wallet such as Lace or Eternl set to Preprod. Set wallet collateral (about 5 ADA) so the validator can run. Test ADA comes from the Cardano testnet faucet.",
    ["wallet", "connect", "lace", "eternl", "collateral setting", "faucet"],
    "dashboard",
  ),
  concept(
    "custody",
    "Non-custodial",
    "The app never holds keys or funds. Your wallet signs; every transaction is built by the server, shown in full for review, and checked by the on-chain validators.",
    ["keys", "custody", "safe", "non-custodial", "sign"],
  ),
  concept(
    "review",
    "Reviewing a transaction",
    "Every action goes through four steps: build, review in the Transaction X-Ray, sign in your wallet, and confirm on chain.",
    ["review", "steps", "sign", "confirm", "build"],
    "xray",
  ),
];

export type LiveFigures = {
  agreementsOpened: number;
  agreementsActive: number;
  agreementsRepaid: number;
  agreementsDefaulted: number;
  agreementsRefinanced: number;
  openOffers: number;
  openProtection: number;
  collateralLockedAda: string;
  indexComplete: boolean;
};

/** Live public figures as facts, in the format the numeric check reads. */
export function figureFacts(f: LiveFigures | null): Fact[] {
  if (!f) return [];
  const count = (id: string, label: string, n: number): Fact => ({
    id,
    label,
    value: String(n),
    unit: "count",
  });
  return [
    count("live-opened", "Agreements opened (indexed)", f.agreementsOpened),
    count("live-active", "Agreements active now", f.agreementsActive),
    count("live-repaid", "Agreements repaid", f.agreementsRepaid),
    count(
      "live-defaulted",
      "Agreements defaulted and claimed",
      f.agreementsDefaulted,
    ),
    count("live-refinanced", "Agreements refinanced", f.agreementsRefinanced),
    count("live-offers", "Open lending offers", f.openOffers),
    count("live-protection", "Open protection commitments", f.openProtection),
    {
      id: "live-collateral",
      label: "ADA collateral locked in active agreements",
      value: f.collateralLockedAda,
      unit: "count",
    },
  ];
}

/** Numbers written in guide text, so the numeric check accepts them. */
export function guideNumberFacts(guide: GuideFact[]): Fact[] {
  return guide.flatMap((g) =>
    (g.text.match(/\d+(?:\.\d+)?/g) ?? []).map((value, i) => ({
      id: `${g.id}#${i}`,
      label: g.label,
      value,
      unit: "count" as const,
    })),
  );
}

const words = (s: string) => s.toLowerCase().match(/[a-z0-9-]+/g) ?? [];
const stem = (w: string) =>
  w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w;

/** How well one fact's keywords match the question's words. */
function score(g: GuideFact, q: string[], text: string) {
  let total = 0;
  for (const w of q) {
    let best = 0;
    for (const raw of g.keywords) {
      const k = raw.toLowerCase();
      if (k.includes(" ")) continue;
      if (w === k || stem(w) === k) best = 3;
      else if (k.length >= 4 && w.startsWith(k)) best = Math.max(best, 1);
    }
    total += best;
  }
  for (const k of g.keywords)
    if (k.includes(" ") && text.includes(k.toLowerCase())) total += 3;
  return total;
}

/**
 * The rule-based guide: the facts whose keywords best match the question.
 * On a tie, how-it-works facts come before screens, then the screen the
 * user is on; with no match, the current screen's fact.
 */
export function guideAnswer(question: string, page: string | null) {
  const q = [...new Set(words(question))];
  const text = q.join(" ");
  const scored = GUIDE.map((g, i) => ({
    g,
    i,
    score: score(g, q, text),
    rank:
      (g.id.startsWith("screen-") ? 0 : 1) +
      (page && g.route === page ? 0.5 : 0),
  }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.rank - a.rank || a.i - b.i);
  const top = scored.slice(0, 2).map((x) => x.g);
  if (!top.length) {
    const here = GUIDE.find((g) => g.id === `screen-${page}`);
    const pick = here ? [here] : [GUIDE[0] as GuideFact];
    return { facts: pick, route: pick[0]?.route ?? null, matched: false };
  }
  return { facts: top, route: top[0]?.route ?? null, matched: true };
}
