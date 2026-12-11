import { resolve } from "node:path";
import { ApiError } from "../middleware/envelope.js";

/**
 * Unsigned marketplace and agreement transactions from the verified
 * off-chain builders
 * (MCP §10: the server may supply an unsigned body; the browser inspects it
 * independently and the wallet signs and submits it). Nothing here signs,
 * submits, stores or logs a transaction. The builders load on first use, so
 * the server still starts, and every other endpoint works, when the blueprint
 * or the off-chain build is absent.
 */

type Ref = { txHash: string; outputIndex: number };
type WalletPlan = {
  funding: Ref[];
  collateral: Ref[];
  validity: { lowerSlot: number; upperSlot: number };
  changeAddress: string;
  maxFee: bigint;
  maxCollateral: bigint;
};
type Built = {
  unsignedCbor: string;
  inspection: { bodyHash: string; fee?: bigint };
};
type Vault = {
  address: string;
  buildPost(
    p: unknown,
    w: WalletPlan,
    t: unknown,
  ): Promise<{ transaction: Built; ref: Ref; termsHash?: string }>;
  buildCancel(
    p: unknown,
    w: WalletPlan,
    target: Ref,
    maxTopUp: bigint,
  ): Promise<{ transaction: Built; refundTopUp: bigint }>;
};
type Loans = {
  address: string;
  buildAccept(
    p: unknown,
    w: WalletPlan,
    r: unknown,
  ): Promise<{ transaction: Built; ref: Ref }>;
  buildRepay(
    p: unknown,
    w: WalletPlan,
    r: unknown,
  ): Promise<{ transaction: Built }>;
  buildDefault(
    p: unknown,
    w: WalletPlan,
    r: unknown,
  ): Promise<{ transaction: Built }>;
};
type Partials = {
  address: string;
  buildPartial(
    p: unknown,
    w: WalletPlan,
    r: unknown,
  ): Promise<{ transaction: Built; ref: Ref }>;
};
type Refinances = {
  address: string;
  buildRefinance(
    p: unknown,
    w: WalletPlan,
    r: unknown,
  ): Promise<{ transaction: Built; ref: Ref }>;
};
type Assignments = {
  address: string;
  buildAssignment(
    p: unknown,
    w: WalletPlan,
    r: unknown,
  ): Promise<{ transaction: Built; ref: Ref }>;
};
type Builders = {
  provider: {
    getTip(): Promise<{ slot: number }>;
    verifyIdentity(): Promise<void>;
  };
  lending: Vault;
  protection: Vault;
  loans: Loans;
  partials: Partials;
  refinances: Refinances;
  assignments: Assignments;
  principalUnit: string;
};

/** A protection commitment chosen to fund an agreement, as the user saw it. */
export type ProtectionPick = {
  ref: Ref;
  protector: string;
  reserve: bigint;
  premium: bigint;
};
export type AcceptRequest = {
  offer: Ref;
  termsHash: string;
  stateDeposit: bigint;
  protections: ProtectionPick[];
};
export type LoanTarget = { ref: Ref; loanId: string; version: bigint };

export type WalletRequest = {
  changeAddress: string;
  funding: Ref[];
  collateral: Ref[];
  maxFee: bigint;
};

export type BuildResult = {
  cbor: string;
  bodyHash: string;
  validity: { lowerSlot: number; upperSlot: number };
  vaultAddress: string;
  principalUnit: string;
  ref?: string;
  termsHash?: string;
  refundTopUp?: string;
};

/**
 * Validity windows use the protocol's whole 120 s maximum. The lower bound
 * must be the provider tip (the node's mempool checks a body at the slot
 * after its tip), so the window left after review and signing is the tip
 * plus this width minus the current time. With 90 slots, two Preprod
 * acceptances were accepted by the relay and expired before the next block.
 */
const WINDOW_SLOTS = 120;
const MAX_COLLATERAL = 5_000_000n;
const MAX_TOP_UP = 2_000_000n;
/**
 * Settling an agreement pays up to six parties (lender, borrower, three
 * protectors and the deposit refund), each needing its own minimum ADA. The
 * browser X-Ray holds every payout to MAX_TOP_UP; this bounds their sum.
 */
const MAX_PAYOUT_TOP_UPS = MAX_TOP_UP * 6n;

const SAFE_MESSAGE = /^[A-Za-z0-9 ,.'()-]{1,160}$/;

/** Builder and provider failures as MCP §9.1 envelopes, never raw stacks. */
export function builderError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const e = error as {
    name?: string;
    code?: string;
    status?: number;
    message?: string;
  };
  if (e.name === "ProviderError") {
    if (e.code === "http" && e.status === 429)
      return new ApiError(
        503,
        "PROVIDER_RATE_LIMIT",
        "The chain provider is rate limiting requests.",
        true,
      );
    if (e.code === "script-rejection")
      return new ApiError(
        422,
        "EVALUATION_FAILED",
        "The validator rejected this transaction during evaluation.",
      );
    return new ApiError(
      503,
      "PROVIDER_UNAVAILABLE",
      "The chain provider is unavailable.",
      true,
    );
  }
  const message = typeof e.message === "string" ? e.message : "";
  if (
    /unavailable or spent|spent-or-missing|live, unexpired lender offer/i.test(
      message,
    )
  )
    return new ApiError(
      409,
      "UTXO_SPENT",
      "That offer or input is no longer unspent. Refresh and try again.",
      true,
    );
  if (/position ID or version is stale/i.test(message))
    return new ApiError(
      409,
      "UTXO_SPENT",
      "The agreement changed since you loaded it. Refresh and try again.",
      true,
    );
  if (/distinct payment key|protector slot does not exist/i.test(message))
    return new ApiError(400, "INVALID_INPUT", message);
  if (/cover the old debt/i.test(message))
    return new ApiError(
      422,
      "INSUFFICIENT_FUNDS",
      "The new offer's principal must cover the remaining debt.",
    );
  if (/insufficient/i.test(message))
    return new ApiError(
      422,
      "INSUFFICIENT_FUNDS",
      "Your wallet cannot fund this transaction and its fee.",
    );
  if (/expiry|expired/i.test(message))
    return new ApiError(
      422,
      "OFFER_EXPIRED",
      SAFE_MESSAGE.test(message)
        ? message
        : "The expiry does not fit this transaction.",
    );
  if (/terms hash/i.test(message))
    return new ApiError(
      409,
      "UTXO_SPENT",
      "The offer's terms changed. Refresh and try again.",
      true,
    );
  if (/controlled by the (lender|protector)/i.test(message))
    return new ApiError(403, "INVALID_WITNESS", message);
  if (
    /agreement ID|agreement version|approved live agreement|authenticated live agreement/i.test(
      message,
    )
  )
    return new ApiError(
      409,
      "UTXO_SPENT",
      "The agreement changed since you loaded it. Refresh and try again.",
      true,
    );
  if (/maturity/i.test(message))
    return new ApiError(
      422,
      "MATURITY_BOUNDARY",
      SAFE_MESSAGE.test(message)
        ? message
        : "This action is not allowed at this point of the loan term.",
    );
  if (
    /requires the (lender|borrower) key|exact borrower address/i.test(message)
  )
    return new ApiError(403, "INVALID_WITNESS", message);
  if (
    /protection commitment|funded protection|protection references/i.test(
      message,
    )
  )
    return new ApiError(
      409,
      "UTXO_SPENT",
      "A chosen protection commitment changed or is gone. Refresh and choose again.",
      true,
    );
  if (/min(imum)?[- ]ada/i.test(message))
    return new ApiError(422, "MIN_ADA", "The output needs more ADA.");
  if (error instanceof TypeError || error instanceof RangeError)
    return new ApiError(
      400,
      "INVALID_INPUT",
      SAFE_MESSAGE.test(message)
        ? message
        : "The request is not a valid transaction.",
    );
  return new ApiError(
    500,
    "INTERNAL_ERROR",
    "The transaction could not be built.",
  );
}

/** The builder's acceptance request; top-ups are bounded by the server. */
function acceptance(request: AcceptRequest) {
  return {
    offer: request.offer,
    expectedTermsHash: request.termsHash,
    stateDeposit: request.stateDeposit,
    maxPrincipalTopUp: MAX_TOP_UP,
    maxLenderRefundTopUp: MAX_TOP_UP,
    protections: request.protections.map((p) => ({
      ref: p.ref,
      expectedProtectorKey: p.protector,
      expectedReserve: p.reserve,
      expectedPremium: p.premium,
      maxPremiumTopUp: MAX_TOP_UP,
      maxRefundTopUp: MAX_TOP_UP,
    })),
  };
}

export class BuilderService {
  #loading: Promise<Builders> | null = null;

  constructor(
    readonly root: string,
    readonly manifestPath: string,
  ) {}

  #builders(): Promise<Builders> {
    this.#loading ??= (async () => {
      // A variable specifier keeps the server's type check independent of
      // the off-chain build, which may be absent (golden rule 2).
      const specifier = "cushionlend-shield-off-chain/preprod";
      const mod = (await import(specifier)) as {
        verifyDeployment(path: string): Promise<{
          chain: unknown;
          native: {
            config: {
              principal_asset: { policy_id: string; asset_name: string };
            };
            reference: Ref;
            address: string;
          };
        }>;
        PreprodLedgerProvider: new () => Builders["provider"] & {
          chain: unknown;
        };
        LenderOfferVault: new (
          chain: unknown,
          config: unknown,
          ref: Ref,
        ) => Vault;
        ProtectionVault: new (
          chain: unknown,
          config: unknown,
          ref: Ref,
        ) => Vault;
        DefaultVault: new (chain: unknown, config: unknown, ref: Ref) => Loans;
        PartialRepaymentVault: new (
          chain: unknown,
          config: unknown,
          ref: Ref,
        ) => Partials;
        RefinanceVault: new (
          chain: unknown,
          config: unknown,
          ref: Ref,
        ) => Refinances;
        AssignmentVault: new (
          chain: unknown,
          config: unknown,
          ref: Ref,
        ) => Assignments;
      };
      const verified = await mod.verifyDeployment(
        resolve(this.root, this.manifestPath),
      );
      const { config, reference } = verified.native;
      const lending = new mod.LenderOfferVault(
        verified.chain,
        config,
        reference,
      );
      const protection = new mod.ProtectionVault(
        verified.chain,
        config,
        reference,
      );
      const loans = new mod.DefaultVault(verified.chain, config, reference);
      const partials = new mod.PartialRepaymentVault(
        verified.chain,
        config,
        reference,
      );
      const refinances = new mod.RefinanceVault(
        verified.chain,
        config,
        reference,
      );
      const assignments = new mod.AssignmentVault(
        verified.chain,
        config,
        reference,
      );
      if (
        [lending, protection, loans, partials, refinances, assignments].some(
          (v) => v.address !== verified.native.address,
        )
      )
        throw new Error("Builder vault differs from the verified manifest.");
      return {
        provider: new mod.PreprodLedgerProvider(),
        lending,
        protection,
        loans,
        partials,
        refinances,
        assignments,
        principalUnit:
          config.principal_asset.policy_id + config.principal_asset.asset_name,
      };
    })().catch((error) => {
      this.#loading = null;
      throw error;
    });
    return this.#loading;
  }

  async #plan(b: Builders, wallet: WalletRequest): Promise<WalletPlan> {
    const tip = await b.provider.getTip();
    return {
      funding: wallet.funding,
      collateral: wallet.collateral,
      validity: { lowerSlot: tip.slot, upperSlot: tip.slot + WINDOW_SLOTS },
      changeAddress: wallet.changeAddress,
      maxFee: wallet.maxFee,
      maxCollateral: MAX_COLLATERAL,
    };
  }

  async #run<T>(fn: (b: Builders) => Promise<T>): Promise<T> {
    let builders: Builders;
    try {
      builders = await this.#builders();
    } catch (error) {
      const mapped = builderError(error);
      if (mapped.code !== "INTERNAL_ERROR") throw mapped;
      throw new ApiError(
        503,
        "FEATURE_NOT_VERIFIED",
        "Transaction building is unavailable on this server.",
        true,
      );
    }
    try {
      return await fn(builders);
    } catch (error) {
      throw builderError(error);
    }
  }

  postOffer(
    wallet: WalletRequest,
    terms: Record<string, unknown>,
  ): Promise<BuildResult> {
    return this.#run(async (b) => {
      const plan = await this.#plan(b, wallet);
      const built = await b.lending.buildPost(b.provider, plan, terms);
      return this.#result(b, plan, built.transaction, {
        ref: `${built.ref.txHash}#${built.ref.outputIndex}`,
        termsHash: built.termsHash,
      });
    });
  }

  postProtection(
    wallet: WalletRequest,
    request: Record<string, unknown>,
  ): Promise<BuildResult> {
    return this.#run(async (b) => {
      const plan = await this.#plan(b, wallet);
      const built = await b.protection.buildPost(b.provider, plan, request);
      return this.#result(b, plan, built.transaction, {
        ref: `${built.ref.txHash}#${built.ref.outputIndex}`,
      });
    });
  }

  cancel(
    role: "offer" | "protection",
    wallet: WalletRequest,
    target: Ref,
  ): Promise<BuildResult> {
    return this.#run(async (b) => {
      const plan = await this.#plan(b, wallet);
      const vault = role === "offer" ? b.lending : b.protection;
      const built = await vault.buildCancel(
        b.provider,
        plan,
        target,
        MAX_TOP_UP,
      );
      return this.#result(b, plan, built.transaction, {
        refundTopUp: built.refundTopUp.toString(),
      });
    });
  }

  /** Acceptance (origination) with zero to three protection commitments. */
  accept(wallet: WalletRequest, request: AcceptRequest): Promise<BuildResult> {
    return this.#run(async (b) => {
      const plan = await this.#plan(b, wallet);
      const built = await b.loans.buildAccept(
        b.provider,
        plan,
        acceptance(request),
      );
      return this.#result(b, plan, built.transaction, {
        ref: `${built.ref.txHash}#${built.ref.outputIndex}`,
      });
    });
  }

  /** Full repayment by the borrower, before maturity. */
  repay(wallet: WalletRequest, loan: LoanTarget): Promise<BuildResult> {
    return this.#run(async (b) => {
      const plan = await this.#plan(b, wallet);
      const built = await b.loans.buildRepay(b.provider, plan, {
        agreement: loan.ref,
        expectedId: loan.loanId,
        maxPayoutTopUp: MAX_PAYOUT_TOP_UPS,
      });
      return this.#result(b, plan, built.transaction, {});
    });
  }

  /** The lender's claim of collateral and remaining reserves at maturity. */
  claim(wallet: WalletRequest, loan: LoanTarget): Promise<BuildResult> {
    return this.#run(async (b) => {
      const plan = await this.#plan(b, wallet);
      const built = await b.loans.buildDefault(b.provider, plan, {
        agreement: loan.ref,
        expectedId: loan.loanId,
        maxPayoutTopUp: MAX_PAYOUT_TOP_UPS,
      });
      return this.#result(b, plan, built.transaction, {});
    });
  }

  /** A partial repayment that keeps the agreement open at its next version. */
  partial(
    wallet: WalletRequest,
    loan: LoanTarget,
    payment: bigint,
  ): Promise<BuildResult> {
    return this.#run(async (b) => {
      const plan = await this.#plan(b, wallet);
      const built = await b.partials.buildPartial(b.provider, plan, {
        agreement: loan.ref,
        expectedId: loan.loanId,
        expectedVersion: loan.version,
        payment,
        maxPayoutTopUp: MAX_PAYOUT_TOP_UPS,
      });
      return this.#result(b, plan, built.transaction, {
        ref: `${built.ref.txHash}#${built.ref.outputIndex}`,
      });
    });
  }

  /**
   * A lender or protector position sold to the connected wallet (the buyer,
   * who funds the purchase). The body needs the borrower's, the seller's and
   * the buyer's signatures; the server never collects any of them.
   */
  assign(
    wallet: WalletRequest,
    loan: LoanTarget,
    position: { kind: "lender" } | { kind: "protector"; index: number },
    purchase: bigint,
  ): Promise<BuildResult> {
    return this.#run(async (b) => {
      const plan = await this.#plan(b, wallet);
      const built = await b.assignments.buildAssignment(b.provider, plan, {
        ref: loan.ref,
        expectedId: loan.loanId,
        expectedVersion: loan.version,
        position,
        buyerAddress: wallet.changeAddress,
        purchase,
        depositOrdinals: [],
        addedDeposit: 0n,
        maxPayoutTopUp: MAX_TOP_UP,
      });
      return this.#result(b, plan, built.transaction, {
        ref: `${built.ref.txHash}#${built.ref.outputIndex}`,
      });
    });
  }

  /** Atomic refinance: the new offer pays the old debt and opens the successor. */
  refinance(
    wallet: WalletRequest,
    old: LoanTarget,
    request: AcceptRequest,
  ): Promise<BuildResult> {
    return this.#run(async (b) => {
      const plan = await this.#plan(b, wallet);
      const built = await b.refinances.buildRefinance(b.provider, plan, {
        old: {
          ref: old.ref,
          expectedId: old.loanId,
          expectedVersion: old.version,
          maxOldPayoutTopUp: MAX_PAYOUT_TOP_UPS,
        },
        fresh: acceptance(request),
      });
      return this.#result(b, plan, built.transaction, {
        ref: `${built.ref.txHash}#${built.ref.outputIndex}`,
      });
    });
  }

  #result(
    b: Builders,
    plan: WalletPlan,
    tx: Built,
    extra: Partial<BuildResult>,
  ): BuildResult {
    return {
      cbor: tx.unsignedCbor,
      bodyHash: tx.inspection.bodyHash,
      validity: plan.validity,
      vaultAddress: b.lending.address,
      principalUnit: b.principalUnit,
      ...extra,
    };
  }
}
