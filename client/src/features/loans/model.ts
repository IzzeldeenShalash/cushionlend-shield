import {
  checkLoanTx,
  explainLoan,
  type LoanCommon,
  type LoanExpectation,
  type Mismatch,
  type TxSummary,
  type XRay,
} from "@cushionlend/shared/xray";
import { useQuery } from "@tanstack/react-query";
import preprod from "../../../../deployments/preprod.json";
import { ApiFailure, apiGet, apiGetEnvelope, apiPost } from "../../lib/api";
import { type Freshness, useChainScope } from "../../lib/chain";
import { chainKeys } from "../../query-keys";
import {
  type BuildResult,
  common,
  DEFAULT_MAX_FEE,
  NATIVE_LANE,
  type OfferView,
  type ProtectionView,
  refParts,
  summarise,
} from "../market/model";
import type { WalletSnapshot } from "../wallet/proof";

/** LoanAuth policy of the native lane, bundled from the public manifest. */
export const LOAN_AUTH_POLICY = preprod.native.loanAuthPolicy;
/** Preprod slot zero in POSIX milliseconds; one slot per second. */
export const SLOT_ZERO_MS = (1_655_769_600n - 86_400n) * 1_000n;
/** ADA each payout may add to meet the ledger minimum. */
export const MAX_TOP_UP = 2_000_000n;
/** Refundable ADA the borrower locks with the agreement state. */
export const STATE_DEPOSIT = 3_000_000n;

export type LoanView = {
  loanId: string;
  lane: "native" | "programmable";
  status: "active" | "closed";
  currentRef: string;
  version: string;
  borrower: string;
  lender: string;
  protectors: {
    protector: string;
    originalReserve: string;
    remainingReserve: string;
    premiumPaid: string;
  }[];
  principalAsset: string;
  originalPrincipal: string;
  originalInterest: string;
  remainingDebt: string;
  remainingCollateralLovelace: string;
  startedAtMs: string;
  maturityMs: string;
  confirmedSlot: string;
  lastTx: string;
  datumCbor: string;
  refinanceFrom: string | null;
};

export type Transition = {
  eventId: string;
  action: string;
  kind: string;
  txHash: string;
  blockHeight: number;
  slot: string;
  priorVersion: string | null;
  newVersion: string | null;
  /** Decoded settlement tags, e.g. updateAction or closeAction. */
  flows?: Record<string, string>;
};

export type LoanDetail = {
  loan: LoanView;
  transitions: Transition[];
  successor: string | null;
  freshness: Freshness;
};

export type LoanPositions = {
  address: string;
  paymentKeyHash: string;
  borrowing: LoanView[];
  lending: LoanView[];
  protecting: LoanView[];
  openOffers: OfferView[];
  openProtection: ProtectionView[];
  freshness: Freshness;
};

export function useLoan(id: string | undefined) {
  const scope = useChainScope();
  return useQuery({
    queryKey: scope && id ? chainKeys.loan(scope, id) : ["chain", "pending"],
    enabled: Boolean(scope && id),
    queryFn: ({ signal }) =>
      apiGet<LoanDetail>(
        `/api/v1/loans/${encodeURIComponent(id ?? "")}`,
        signal,
      ),
    refetchInterval: 15_000,
  });
}

export function useLoanPositions(address: string | null) {
  const scope = useChainScope();
  return useQuery({
    queryKey:
      scope && address
        ? chainKeys.positions(scope, address)
        : ["chain", "pending"],
    enabled: Boolean(scope && address),
    queryFn: ({ signal }) =>
      apiGet<LoanPositions>(
        `/api/v1/wallet/${encodeURIComponent(address ?? "")}/positions`,
        signal,
      ),
    refetchInterval: 15_000,
  });
}

/** Ledger time from the provider tip, refreshed; never the browser clock. */
export function useChainNow() {
  const scope = useChainScope();
  return useQuery({
    queryKey: scope ? [...chainKeys.all(scope), "now"] : ["chain", "pending"],
    enabled: Boolean(scope),
    queryFn: async () => {
      const params = await apiGetEnvelope<{ tip: { slot: string } }>(
        "/api/v1/protocol-parameters",
      );
      return SLOT_ZERO_MS + BigInt(params.data.tip.slot) * 1_000n;
    },
    refetchInterval: 10_000,
  });
}

/** Facts the agreement X-Ray holds on its own, never taken from the server. */
export function loanCommon(
  snapshot: WalletSnapshot,
  maxFee = DEFAULT_MAX_FEE,
): LoanCommon {
  return {
    ...common(snapshot, maxFee),
    authPolicy: LOAN_AUTH_POLICY,
    maxTopUp: MAX_TOP_UP,
    slotZeroMs: SLOT_ZERO_MS,
    slotLengthMs: 1_000n,
  };
}

/** Build on the server, then hand the flow the bytes and an independent check. */
export async function draftLoan(
  path: string,
  body: unknown,
  expectation: LoanExpectation,
): Promise<{
  cbor: string;
  verify: (x: XRay) => Mismatch[];
  summary: TxSummary | null;
  result: BuildResult;
}> {
  const result = await apiPost<BuildResult>(path, body);
  if (
    result.vaultAddress !== NATIVE_LANE.vaultAddress ||
    result.principalUnit !== NATIVE_LANE.principalUnit
  )
    throw new ApiFailure(
      409,
      "WRONG_NETWORK",
      "The server built for a different deployment.",
      false,
    );
  return {
    cbor: result.cbor,
    verify: (x) => checkLoanTx(x, expectation),
    summary: summarise(() =>
      explainLoan(expectation, { ticker: NATIVE_LANE.ticker }),
    ),
    result,
  };
}

/** The X-Ray's view of the offer the user chose. */
export function offerChoice(o: OfferView) {
  return {
    ref: refParts(o.ref),
    termsHash: o.termsHash,
    lender: o.lender,
    principal: BigInt(o.principal),
    interest: BigInt(o.interest),
    collateralAda: BigInt(o.collateralLovelace),
    durationMs: BigInt(o.durationMs),
    expiryMs: BigInt(o.expiryMs),
    depositLovelace: BigInt(o.depositLovelace),
    minProtection: BigInt(o.minProtection),
    maxProtection: BigInt(o.maxProtection),
    maxPremium: BigInt(o.maxPremium),
  };
}

export function protectionChoice(p: ProtectionView) {
  return {
    ref: refParts(p.ref),
    protector: p.protector,
    reserve: BigInt(p.reserve),
    premium: BigInt(p.premium),
    depositLovelace: BigInt(p.depositLovelace),
  };
}

/** The builder request for an acceptance with the chosen commitments. */
export function acceptanceBody(o: OfferView, picks: ProtectionView[]) {
  return {
    offerRef: o.ref,
    termsHash: o.termsHash,
    stateDeposit: STATE_DEPOSIT.toString(),
    protections: picks.map((p) => ({
      ref: p.ref,
      protector: p.protector,
      reserve: p.reserve,
      premium: p.premium,
    })),
  };
}

export function loanTarget(loan: LoanView) {
  return {
    loanRef: loan.currentRef,
    loanId: loan.loanId,
    version: loan.version,
  };
}

export const live = (loan: LoanView) => ({
  ref: refParts(loan.currentRef),
  cbor: loan.datumCbor,
});

/** Which role a payment key holds in an agreement. */
export function roleOf(
  loan: LoanView,
  key: string | null,
): "borrower" | "lender" | "protector" | null {
  if (!key) return null;
  if (loan.borrower === key) return "borrower";
  if (loan.lender === key) return "lender";
  if (loan.protectors.some((p) => p.protector === key)) return "protector";
  return null;
}

export const short = (hex: string) => `${hex.slice(0, 8)}…${hex.slice(-6)}`;

/**
 * What the builder may spend: plain outputs at the change address, excluding
 * collateral (the same filter as the builder request).
 */
export function spendable(snapshot: WalletSnapshot) {
  const collateral = new Set(
    snapshot.collateral.map((u) => `${u.ref.txHash}#${u.ref.outputIndex}`),
  );
  let lovelace = 0n;
  let principal = 0n;
  for (const u of snapshot.utxos) {
    if (
      u.output.address !== snapshot.changeAddress ||
      u.output.datum ||
      u.output.referenceScriptHash ||
      collateral.has(`${u.ref.txHash}#${u.ref.outputIndex}`)
    )
      continue;
    lovelace += BigInt(u.output.lovelace);
    for (const a of u.output.assets)
      if (a.unit === NATIVE_LANE.principalUnit) principal += BigInt(a.quantity);
  }
  return { lovelace, principal };
}

/** A conservative ADA allowance for fees and payout minimum-ADA top-ups. */
export function feeAllowance(payouts: number): bigint {
  return DEFAULT_MAX_FEE + BigInt(payouts) * 1_500_000n;
}
