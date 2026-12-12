import { ROUTES } from "./guide.js";
import {
  describeQuery,
  QUERY_SUBJECTS,
  type QueryFilter,
  type QuerySubject,
  queryFor,
  validQuery,
} from "./query.js";

/**
 * What the Shield Assistant can do in the app: a closed list of interface
 * actions the browser carries out and shows as tasks. It can open screens,
 * search, change the look, run the live checks, show data cards the browser
 * fills from the app's own API (the wallet's cards never reach the model),
 * rank open offers by a stated rule, filter loans and offers by conditions
 * the user wrote (the browser fetches the rows), and open the Lend form
 * filled in.
 * None of them builds, signs or submits a transaction: every transaction
 * still goes through the reviewed screens and the user's wallet.
 */
export type ActionType =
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

export type Action = {
  type: ActionType;
  target: string;
  /** Numbers for rank (amount) and draft-offer, as written in the question. */
  values?: Partial<Record<ValueKey, string>>;
  /** draft-offer only: the one borrower allowed, as written in the question. */
  address?: string;
  /** query only: the conditions, from the question (see query.ts). */
  filter?: QueryFilter;
};
export const VALUE_KEYS = ["amount", "interest", "collateral", "days"] as const;
export type ValueKey = (typeof VALUE_KEYS)[number];

/** Theme colours by name: hue in OKLCH degrees and colour intensity. */
export const COLORS: Record<string, { hue: number; intensity: number }> = {
  default: { hue: 22.06, intensity: 1 },
  rose: { hue: 22.06, intensity: 1 },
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
  graphite: { hue: 22.06, intensity: 0.15 },
  grey: { hue: 22.06, intensity: 0.15 },
  gray: { hue: 22.06, intensity: 0.15 },
  black: { hue: 22.06, intensity: 0.1 },
  silver: { hue: 240, intensity: 0.12 },
};

/** Rules the browser can rank open offers by (a sort, never advice). */
export const RANKS = [
  "cheapest",
  "highest-return",
  "most-protected",
  "shortest",
  "longest",
  "largest",
  "smallest",
  "newest",
] as const;

export const ACTION_TARGETS: Record<ActionType, readonly string[] | null> = {
  navigate: Object.keys(ROUTES),
  search: null,
  theme: Object.keys(COLORS),
  intensity: ["softer", "bolder"],
  motion: ["reduce", "allow"],
  splash: ["on", "off"],
  check: ["status", "chain"],
  show: ["protocol", "markets", "portfolio", "loans", "profile", "insights"],
  rank: RANKS,
  "draft-offer": ["lend"],
  repay: ["full", "partial", "claim"],
  wallet: ["connect"],
  query: QUERY_SUBJECTS,
};

const HEX = /#[0-9a-f]{6}\b/gi;
const NUMBER = /\d+(?:[.,]\d+)*/g;
const numbersIn = (s: string) =>
  (s.match(NUMBER) ?? []).map((n) => n.replace(/,/g, ""));

/**
 * An action is valid when its type and target are on the list, a theme hex
 * or a search text is written in the question itself, and every number it
 * carries is a number the user wrote.
 */
export function validAction(a: Action, question: string): boolean {
  if (!(a.type in ACTION_TARGETS)) return false;
  if (a.type === "query")
    return !a.values && !a.address && validQuery(a.target, a.filter, question);
  if (a.filter !== undefined) return false;
  const targets = ACTION_TARGETS[a.type];
  const q = question.toLowerCase();
  const said = numbersIn(question);
  for (const [key, v] of Object.entries(a.values ?? {})) {
    if (!(VALUE_KEYS as readonly string[]).includes(key)) return false;
    if (v === undefined || v === "") continue;
    if (!/^\d+(\.\d+)?$/.test(v) || !said.includes(v)) return false;
  }
  if (a.address !== undefined) {
    if (a.type !== "draft-offer") return false;
    if (!/^addr_test1[0-9a-z]{50,110}$/.test(a.address)) return false;
    if (!q.includes(a.address)) return false;
  }
  if (a.type === "search") {
    const t = a.target.trim().toLowerCase();
    return t.length >= 2 && t.length <= 120 && q.includes(t);
  }
  if (targets?.includes(a.target)) return true;
  return (
    a.type === "theme" &&
    /^#[0-9a-f]{6}$/i.test(a.target) &&
    (question.match(HEX) ?? []).some(
      (h) => h.toLowerCase() === a.target.toLowerCase(),
    )
  );
}

/** Words that name each screen, for "open …" and "take me to …". */
const SCREEN_WORDS: [string, RegExp][] = [
  ["lend", /\blend(ing)? (page|screen)\b|\bthe lend\b/],
  ["borrow", /\bborrow(ing)? (page|screen)\b|\bthe borrow\b/],
  ["protection", /\bprotection\b/],
  ["secondary", /\bsecondary( market)?\b|\bmarketplace\b/],
  ["analytics", /\banalytics?\b|\bstatistics\b/],
  ["portfolio", /\bportfolio\b/],
  ["activity", /\bactivity\b|\bhistory\b/],
  ["notifications", /\bnotifications?\b|\binbox\b|\balerts?\b/],
  ["risk", /\brisk( lab)?\b/],
  ["explorer", /\b3d\b|\bexplorer\b/],
  ["xray", /\bx-?ray\b/],
  ["security", /\bsecurity\b/],
  ["contracts", /\b(smart )?contracts?\b|\bvalidators?\b/],
  ["status", /\bstatus (page|screen)\b|\bprotocol status\b/],
  ["docs", /\bdocs\b|\bdocumentation\b/],
  ["settings", /\bsettings\b|\bpreferences\b/],
  ["dashboard", /\bdashboard\b|\bhome\b/],
];

/** The number written just before (or after) one of the words. */
function numberNear(q: string, words: string): string | undefined {
  const before = q.match(
    new RegExp(`(\\d+(?:[.,]\\d+)*)\\s*(?:${words})\\b`),
  )?.[1];
  const after = q.match(
    new RegExp(`\\b(?:${words})\\s*(?:of|at|is|:)?\\s*(\\d+(?:[.,]\\d+)*)`),
  )?.[1];
  return (before ?? after)?.replace(/,/g, "");
}

function rankFor(q: string): (typeof RANKS)[number] | null {
  if (
    /\b(most|best|highest|strongest)\s+(protect\w*|cover\w*|safe\w*)|\bsafest\b/.test(
      q,
    )
  )
    return "most-protected";
  if (
    /\b(highest|best|top|most)\s+(return|yield|interest|profit\w*|earning\w*)\b|\bmost profitable\b/.test(
      q,
    )
  )
    return "highest-return";
  if (/\b(shortest|quickest|fastest)\b/.test(q)) return "shortest";
  if (/\blongest\b/.test(q)) return "longest";
  if (/\b(biggest|largest)\b/.test(q)) return "largest";
  if (/\bsmallest\b/.test(q)) return "smallest";
  if (/\b(newest|latest|recent)\b/.test(q)) return "newest";
  if (
    /\b(cheapest|cheap|lowest|best|top|good|recommend\w*|choice|options?)\b/.test(
      q,
    )
  )
    return "cheapest";
  return null;
}

/**
 * The deterministic reading of a request: the actions it plainly asks for.
 * Used when the model is off or proposes none.
 */
export function intentsFor(question: string): Action[] {
  const q = question.toLowerCase();
  const out: Action[] = [];
  const has = (t: ActionType) => out.some((x) => x.type === t);
  const push = (a: Action) => {
    if (!has(a.type)) out.push(a);
  };

  // Look and feel.
  const themeWords =
    /\b(theme|colou?rs?|palette|accent|make (it|the (app|site|website))|switch to|change (it )?to|paint|turn (it|the (app|site|website)))\b/.test(
      q,
    );
  if (
    /\b(reset|restore|original|default)\b[^.?!]{0,20}\b(theme|colou?rs?|look)\b/.test(
      q,
    )
  )
    push({ type: "theme", target: "default" });
  else if (themeWords) {
    const hex = question.match(HEX)?.[0];
    const name = Object.keys(COLORS)
      .filter((c) => c !== "default")
      .find((c) => new RegExp(`\\b${c}\\b`).test(q));
    if (hex) push({ type: "theme", target: hex.toLowerCase() });
    else if (name) push({ type: "theme", target: name });
  }
  if (
    /\b(softer|muted|calmer|subtle|less (colou?r\w*|saturated|vivid|bright))\b/.test(
      q,
    )
  )
    push({ type: "intensity", target: "softer" });
  else if (
    /\b(bolder|more (colou?r\w*|vivid|saturated)|stronger colou?rs?|more vivid|punchier|brighter)\b/.test(
      q,
    )
  )
    push({ type: "intensity", target: "bolder" });
  const off = /\b(off|stop|disable|reduce|no|without|calm)\b/.test(q);
  const on = /\b(on|enable|allow|bring back|start)\b/.test(q);
  if (/\b(splash|start-?up|intro|opening animation)\b/.test(q)) {
    if (off) push({ type: "splash", target: "off" });
    else if (on) push({ type: "splash", target: "on" });
  } else if (/\b(animations?|motion|effects)\b/.test(q)) {
    if (off) push({ type: "motion", target: "reduce" });
    else if (on) push({ type: "motion", target: "allow" });
  }

  if (/\bconnect\b[^.?!]{0,15}\bwallet\b/.test(q))
    push({ type: "wallet", target: "connect" });

  // Checks.
  if (
    /\b(check|diagnos\w*|health|healthy|operational|online|is (it|everything|the (app|protocol|system|chain)) (up|ok|fine|running|working|synced))\b/.test(
      q,
    )
  )
    push({
      type: "check",
      target: /\b(sync\w*|tip|blocks?|index(er|ed)?|behind|chain)\b/.test(q)
        ? "chain"
        : "status",
    });

  // Money moves: repay, claim. The browser builds; the user signs.
  const payAmount = q
    .match(/\b(?:repay|pay back|pay off|pay)\s+(\d+(?:[.,]\d+)*)/)?.[1]
    ?.replace(/,/g, "");
  if (
    /\b(claim|pay me|collect|get my (money|collateral) back|owed to me)\b/.test(
      q,
    )
  )
    push({ type: "repay", target: "claim" });
  else if (payAmount)
    push({ type: "repay", target: "partial", values: { amount: payAmount } });
  else if (
    /\b(repay|pay back|pay off|settle)\b[^.?!]{0,25}\b(loan|debt|it|everything|all|in full)\b|\bpay (it|my loan|my debt)\b/.test(
      q,
    )
  )
    push({ type: "repay", target: "full" });

  // Advice: suggestions from fixed rules on the user's own data.
  if (
    /\b(advice|advise|suggest\w*|tips?|what should i do|what can i do (now|next)|next steps?|help me (earn|grow|decide)|recommend\w*)\b/.test(
      q,
    ) &&
    !/\b(offers?|deals?)\b/.test(q)
  )
    push({ type: "show", target: "insights" });

  // A question about live data with conditions ("my loans due this week",
  // "offers over 50000 tUSDM"): the browser fetches and filters the rows.
  const lendIntent =
    /\b(i want to lend|lend (out )?\d+|lend (him|her|them|to)\b[^.?!]{0,30}\d+|create (an |a )?(lending )?offer|post (an |a )?offer|make (an |a )?offer|new offer|draft (an |a )?offer)\b/.test(
      q,
    );
  const asked = lendIntent || has("repay") ? null : queryFor(question);
  if (asked)
    push({ type: "query", target: asked.subject, filter: asked.filter });

  // The user's own data (shown in the browser only).
  if (has("show") || has("repay") || has("query")) {
    // Already answered above.
  } else if (
    /\b(profile|credit|reputation|score|track record|upgrade (my ?self|me)|improve (my ?self|me|my))\b/.test(
      q,
    )
  )
    push({ type: "show", target: "profile" });
  else if (
    /\b(repay|pay back|what do i owe|i owe|my debt|due|maturity|my loans?)\b/.test(
      q,
    )
  )
    push({ type: "show", target: "loans" });
  else if (
    /\b(my|mine)\b[^.?!]{0,20}\b(portfolio|positions?|balances?|holdings|agreements|money|funds|earnings)\b|\bhow much (do i have|have i)\b/.test(
      q,
    )
  )
    push({ type: "show", target: "portfolio" });

  // Offers: draft an offer to lend, or rank offers to borrow.
  if (lendIntent) {
    const weeks = numberNear(q, "weeks?");
    const values: Action["values"] = {
      amount:
        numberNear(q, "tusdm|usdm|usd|tokens|dollars") ??
        q
          .match(/\blend (?:out |him |her |them )?(\d+(?:[.,]\d+)*)/)?.[1]
          ?.replace(/,/g, ""),
      interest: numberNear(q, "interest"),
      collateral: numberNear(q, "ada"),
      days:
        numberNear(q, "days?") ??
        (weeks ? String(Number(weeks) * 7) : undefined),
    };
    for (const k of VALUE_KEYS) if (values[k] === undefined) delete values[k];
    const to = question.match(/\baddr_test1[0-9a-z]{50,110}\b/)?.[0];
    push({
      type: "draft-offer",
      target: "lend",
      values,
      ...(to ? { address: to } : {}),
    });
  } else if (!has("query")) {
    const rank = rankFor(q);
    const offerWords =
      /\b(offers?|loans?|deals?|options?|borrow\w*|lenders?|choices?|rates?)\b/.test(
        q,
      );
    const borrowAmount = q
      .match(
        /\b(?:borrow|lend me|loan me|i need|give me a loan of)\s+(\d+(?:[.,]\d+)*)/,
      )?.[1]
      ?.replace(/,/g, "");
    if (
      (rank && offerWords) ||
      borrowAmount ||
      /\b(open|available|all|list( the)?) offers\b/.test(q)
    )
      push({
        type: "rank",
        target: rank ?? (borrowAmount ? "cheapest" : "newest"),
        ...(borrowAmount ? { values: { amount: borrowAmount } } : {}),
      });
  }

  // Protocol-wide figures.
  if (
    !has("show") &&
    /\b(protocol|platform|app|network)\b[^.?!]{0,20}\b(figures|stats|statistics|numbers|data|metrics|overview|tvl)\b|\bhow many (agreements|loans|offers)\b|\bhow much\b[^.?!]{0,20}\b(locked|collateral)\b/.test(
      q,
    )
  )
    push({ type: "show", target: "protocol" });
  else if (
    !has("show") &&
    /\b(markets?|assets?)\b[^.?!]{0,15}\b(table|list|figures|data|stats|overview)\b|\btop markets\b/.test(
      q,
    )
  )
    push({ type: "show", target: "markets" });

  // Search for an identifier or a quoted text.
  const searchMatch = question.match(
    /\b(?:search|find|look ?up|lookup)\b\s+(?:for\s+)?(?:"([^"]{2,120})"|(addr_test1[0-9a-z]+|stake_test1[0-9a-z]+|[0-9a-f]{8,64}(?:#\d+)?))/i,
  );
  const searchTarget = searchMatch?.[1] ?? searchMatch?.[2];
  if (searchTarget) push({ type: "search", target: searchTarget });

  // Screens.
  if (
    /\b(open|go to|goto|take me|bring me|navigate|show me|jump to|visit)\b/.test(
      q,
    )
  ) {
    const hit = SCREEN_WORDS.find(([, re]) => re.test(q));
    if (hit && out.length === 0) push({ type: "navigate", target: hit[0] });
  }
  return out.slice(0, 4);
}

/** A plain sentence for each action, for the rule-based reply. */
export function actionText(a: Action): string {
  switch (a.type) {
    case "navigate":
      return `Opening ${ROUTES[a.target]?.label ?? a.target}.`;
    case "search":
      return `Searching the chain index for "${a.target}".`;
    case "theme":
      return a.target === "default"
        ? "Restoring the original Rose theme."
        : `Changing the theme to ${a.target}.`;
    case "intensity":
      return a.target === "softer"
        ? "Making the colours softer."
        : "Making the colours bolder.";
    case "motion":
      return a.target === "reduce"
        ? "Turning animations off."
        : "Turning animations on.";
    case "splash":
      return `Turning the start-up animation ${a.target}.`;
    case "check":
      return a.target === "chain"
        ? "Checking the chain tip and how far the index is behind."
        : "Running the six live protocol checks.";
    case "show":
      return (
        {
          portfolio: "Here are your positions, read from the chain index.",
          loans: "Here are your active loans; each has a Repay button.",
          profile: "Here is your on-chain record and what would strengthen it.",
          markets: "Here are the indexed markets.",
          insights:
            "Here is what stands out in your account and the market right now. These suggestions come from fixed rules on your own data and the live offers, not from the AI's opinion; the choice is yours.",
          protocol: "Here are the protocol's live figures.",
        }[a.target] ?? "Here it is."
      );
    case "rank":
      if (a.target === "cheapest" && a.values?.amount)
        return `Comparing the cheapest open offers that lend at least ${a.values.amount} tUSDM, side by side: interest, total to repay, term, collateral and protection, all from the offers themselves. Pick one to open it on Borrow, where you review the transaction and sign in your wallet; I never sign. This is a comparison, not advice.`;
      return `Ranking the open offers: ${RANK_TEXT[a.target] ?? a.target}. This is a sort by one rule, not advice; check the terms before you borrow.`;
    case "draft-offer":
      return a.values?.amount &&
        a.values.interest &&
        a.values.collateral &&
        a.values.days
        ? `Preparing your lending offer${a.address ? " for that one borrower" : ""}: I'll build it for review; you approve and sign in your wallet.`
        : "Opening Lend with your numbers filled in. Tell me the missing terms or fill them in, then review and sign in your wallet.";
    case "repay":
      return a.target === "claim"
        ? "Looking for loans you lent that are past maturity and unpaid; I'll prepare the claim for you to sign."
        : a.target === "partial"
          ? `Preparing a partial repayment of ${a.values?.amount} tUSDM for you to review and sign.`
          : "Preparing the full repayment for you to review and sign.";
    case "wallet":
      return "Opening the wallet panel; choose your wallet there.";
    case "query":
      return `Filtering ${describeQuery(a.target as QuerySubject, a.filter ?? {})}. The app reads the matching rows from the chain index; the figures never pass through the AI.`;
  }
}

export const RANK_TEXT: Record<string, string> = {
  cheapest: "lowest interest for each tUSDM borrowed first",
  "highest-return": "highest interest for each tUSDM lent first",
  "most-protected": "most protection allowed for each tUSDM first",
  shortest: "shortest term first",
  longest: "longest term first",
  largest: "largest principal first",
  smallest: "smallest principal first",
  newest: "newest first",
};
