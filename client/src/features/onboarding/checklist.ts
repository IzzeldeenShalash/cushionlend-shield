/**
 * The dashboard's "Get started" checklist: which first steps a new user has
 * done, read from the connected wallet and the chain index the app already
 * loads. Pure: the caller passes the state; nothing here reads the browser.
 */

export const STEP_IDS = [
  "wallet",
  "ada",
  "tusdm",
  "connect",
  "demo",
  "first",
] as const;

export type StepId = (typeof STEP_IDS)[number];

/** The wallet's network proof (features/wallet/proof.ts), or null. */
export type NetworkState = "ready" | "wrong-network" | "empty" | "unverified";

export type ChecklistInput = {
  /** A CIP-30 wallet was found in this browser. */
  walletFound: boolean;
  connected: boolean;
  /** The connected wallet's network proof; null when disconnected. */
  network: NetworkState | null;
  /** The connected wallet's lovelace; null when unknown. */
  lovelace: bigint | null;
  /** The connected wallet's principal asset (tUSDM) in base units. */
  principal: bigint | null;
  /** Demo mode was opened in this browser. */
  demoSeen: boolean;
  /** Agreements the wallet holds a role in; null while unknown. */
  agreements: number | null;
  /** The wallet's open lending offers and protection commitments. */
  openOffers: number | null;
};

export type Step = { id: StepId; done: boolean };

/** Test ADA that covers fees and a small loan's collateral: 10 ADA. */
export const MIN_TEST_LOVELACE = 10_000_000n;

/** Each step and whether the state shows it done. */
export function checklistSteps(s: ChecklistInput): Step[] {
  const done: Record<StepId, boolean> = {
    // Found or connected, and not proven to be on another network.
    wallet: (s.walletFound || s.connected) && s.network !== "wrong-network",
    ada: s.connected && (s.lovelace ?? 0n) >= MIN_TEST_LOVELACE,
    tusdm: s.connected && (s.principal ?? 0n) > 0n,
    connect: s.connected,
    demo: s.demoSeen,
    first: (s.agreements ?? 0) + (s.openOffers ?? 0) > 0,
  };
  return STEP_IDS.map((id) => ({ id, done: done[id] }));
}

export function progress(steps: readonly Step[]): {
  done: number;
  total: number;
} {
  return {
    done: steps.filter((s) => s.done).length,
    total: steps.length,
  };
}

/** What the user chose for this wallet's checklist. */
export type ChecklistPrefs = { dismissed: boolean; collapsed: boolean };

/**
 * Whether the card shows. It is for new users: hidden once every step is
 * done, once dismissed, in demo mode, while the wallet's positions load and
 * for a wallet that already holds an agreement.
 */
export function checklistVisible(o: {
  steps: readonly Step[];
  prefs: ChecklistPrefs;
  demo: boolean;
  loading: boolean;
  agreements: number | null;
}): boolean {
  if (o.prefs.dismissed || o.demo || o.loading) return false;
  if ((o.agreements ?? 0) > 0) return false;
  const p = progress(o.steps);
  return p.done < p.total;
}

const PREFIX = "shield.onboarding";

/** The demo-mode flag, shared by every wallet in this browser. */
export const DEMO_SEEN_KEY = `${PREFIX}.demo`;

/** The storage key of one wallet's choices; "guest" with no wallet. */
export function prefsKey(address: string | null): string {
  return `${PREFIX}.${address && /^[a-z0-9_]{1,120}$/.test(address) ? address : "guest"}`;
}

/** Stored choices, read defensively: anything unexpected means none. */
export function parsePrefs(raw: string | null): ChecklistPrefs {
  const none = { dismissed: false, collapsed: false };
  if (!raw) return none;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return none;
    const o = v as Record<string, unknown>;
    return { dismissed: o.dismissed === true, collapsed: o.collapsed === true };
  } catch {
    return none;
  }
}

export function serializePrefs(p: ChecklistPrefs): string {
  return JSON.stringify({ dismissed: p.dismissed, collapsed: p.collapsed });
}
