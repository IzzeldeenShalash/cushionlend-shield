import type { CreditSummary } from "@cushionlend/shared/math";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "../../lib/api";
import { type Freshness, useChainScope } from "../../lib/chain";
import { chainKeys } from "../../query-keys";

/** External explorer for the served network only; devnet has none. */
const EXPLORERS: Record<string, string | undefined> = {
  preprod: "https://preprod.cardanoscan.io",
};

export function explorerLink(
  network: string | undefined,
  kind: "transaction" | "address" | "tokenPolicy",
  id: string,
): string | null {
  const base = network ? EXPLORERS[network] : undefined;
  return base ? `${base}/${kind}/${id}` : null;
}

export type Coverage = Freshness & {
  complete: boolean;
  rollbacks: number;
  lastRollback: { height: number; rejoinHeight: number } | null;
  label: string;
};

export type Outcome =
  | "active"
  | "repaid"
  | "defaulted"
  | "refinanced"
  | "closed-unclassified";

export type TxWindow = {
  total: number;
  flagged: number;
  highRisk: number;
  verified: number;
};

export type Analytics = {
  coverage: Coverage;
  truncated: boolean;
  agreements: {
    originated: number;
    active: number;
    closed: number;
    repaid: number;
    defaulted: number;
    refinanced: number;
    unclassified: number;
    partialRepayments: number;
    assignments: number;
  };
  assets: {
    unit: string;
    originated: number;
    active: number;
    originatedPrincipal: string;
    outstandingDebt: string;
    activeReserves: string;
    reserveCoverageBps: string | null;
  }[];
  activeCollateralLovelace: string;
  /** Protocol transactions per window of chain time; null before indexing. */
  transactions?: {
    days: number;
    current: TxWindow;
    previous: TxWindow;
    /** The index cursor's slot: the windows' and the series' end. */
    endSlot: string;
    /** Per day of chain time, oldest first, the last ending at endSlot. */
    daily: { total: number; flagged: number; highRisk: number }[];
    /** The last day by hour (older servers omit it). */
    hourly?: { total: number; flagged: number; highRisk: number }[];
  } | null;
  openOffers: number;
  openProtection: number;
  recent: {
    txHash: string;
    action: string;
    detail: string | null;
    loanId: string | null;
    newVersion: string | null;
    blockHeight: number;
    slot: string;
  }[];
};

export type RoleHistory = {
  agreements: number;
  active: number;
  repaid: number;
  defaulted: number;
  refinanced: number;
  unclassified: number;
  firstSlot: string | null;
  lastSlot: string | null;
  loans: {
    loanId: string;
    outcome: Outcome;
    asset: string;
    principal: string;
    interest: string;
    partialRepayments: number;
    createdTx: string | null;
    createdSlot: string | null;
    closedTx: string | null;
    closedSlot: string | null;
  }[];
};

export type Credit = {
  address: string;
  paymentKeyHash: string;
  coverage: Coverage;
  truncated: boolean;
  borrower: RoleHistory;
  lender: RoleHistory;
  protector: RoleHistory;
  /** Aggregate counts and amounts of the record (older servers omit it). */
  summary?: CreditSummary;
  limitations: string[];
};

export type ExplorerTx = {
  txHash: string;
  events: {
    eventId: string;
    kind: string;
    action: string;
    lane: string;
    blockHeight: number;
    slot: string;
    inputRef: string | null;
    outputRef: string | null;
    loanId: string | null;
    priorVersion: string | null;
    newVersion: string | null;
    flows: Record<string, string>;
  }[];
  coverage: Coverage;
};

export function useAnalytics() {
  const scope = useChainScope();
  return useQuery({
    queryKey: scope
      ? [...chainKeys.all(scope), "analytics"]
      : ["chain", "pending"],
    enabled: Boolean(scope),
    queryFn: ({ signal }) => apiGet<Analytics>("/api/v1/analytics", signal),
    refetchInterval: 30_000,
    retry: false,
  });
}

export function useCredit(address: string | undefined) {
  const scope = useChainScope();
  return useQuery({
    queryKey:
      scope && address
        ? [...chainKeys.all(scope), "credit", address]
        : ["chain", "pending"],
    enabled: Boolean(scope && address),
    queryFn: ({ signal }) =>
      apiGet<Credit>(
        `/api/v1/credit/${encodeURIComponent(address ?? "")}`,
        signal,
      ),
    retry: false,
  });
}

/** Preprod: Shelley began at slot 86400, unix 1655769600, one-second slots. */
export function slotDate(slot: string | null): string {
  if (slot === null) return "—";
  return new Date((1_655_769_600 + (Number(slot) - 86_400)) * 1000)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");
}

/** Plain-language names for indexed actions and settlement tags. */
export const ACTION_LABEL: Record<string, string> = {
  "agreement-created": "Agreement opened",
  "agreement-updated": "Agreement updated",
  "agreement-closed": "Agreement closed",
  "offer-posted": "Lending offer posted",
  "offer-spent": "Lending offer spent",
  "protection-posted": "Protection committed",
  "protection-spent": "Protection spent",
  RepayTag: "repaid",
  DefaultTag: "defaulted and claimed",
  RefinanceTag: "refinanced",
  PartialTag: "partial repayment",
  AssignLenderTag: "lender position assigned",
  AssignProtectorTag: "protector position assigned",
  unknown: "unclassified",
};

export const OUTCOME_LABEL: Record<Outcome, string> = {
  active: "Active",
  repaid: "Repaid",
  defaulted: "Defaulted (claimed)",
  refinanced: "Refinanced",
  "closed-unclassified": "Closed (unclassified)",
};
