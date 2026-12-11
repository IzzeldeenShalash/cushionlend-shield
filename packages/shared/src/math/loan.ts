import { multiplyDivide, quantity } from "./amounts.js";

export const MAX_PROTECTORS = 3;
export const LOVELACE = "lovelace";

export type ProtectorTerms = {
  readonly owner: string;
  readonly reserve: bigint;
  readonly premium: bigint;
};

export type LoanTerms = {
  readonly borrower: string;
  readonly lender: string;
  /** Concatenated lowercase policy ID and asset-name hex. */
  readonly asset: string;
  readonly principal: bigint;
  readonly interest: bigint;
  readonly collateral: bigint;
  readonly minReserve: bigint;
  readonly maxReserve: bigint;
  readonly maxPremium: bigint;
  readonly protectors: readonly ProtectorTerms[];
};

export type Deposit = { readonly owner: string; readonly lovelace: bigint };

export type LoanBalance = {
  readonly terms: LoanTerms;
  readonly initialDebt: bigint;
  readonly debt: bigint;
  readonly collateral: bigint;
  readonly protectors: readonly (ProtectorTerms & {
    readonly remainingReserve: bigint;
  })[];
  readonly totalReserve: bigint;
  readonly totalPremium: bigint;
  readonly deposits: readonly Deposit[];
  readonly lockedLovelace: bigint;
};

type Account =
  | { readonly kind: "wallet"; readonly owner: string }
  | { readonly kind: "offer"; readonly owner: string }
  | { readonly kind: "current-vault" | "successor-vault" };

export type Transfer = {
  readonly from: Account;
  readonly to: Account;
  readonly asset: string;
  readonly amount: bigint;
  readonly purpose:
    | "principal"
    | "repayment"
    | "collateral"
    | "reserve"
    | "premium"
    | "offer-deposit"
    | "state-deposit";
};

type Settlement = {
  readonly transfers: readonly Transfer[];
  readonly successor: LoanBalance | null;
};

const wallet = (owner: string): Account => ({ kind: "wallet", owner });
const offer = (owner: string): Account => ({ kind: "offer", owner });
const currentVault: Account = { kind: "current-vault" };
const successorVault: Account = { kind: "successor-vault" };

function credential(value: string): string {
  if (
    typeof value !== "string" ||
    value.length !== 56 ||
    /[^a-f0-9]/.test(value)
  ) {
    throw new TypeError("Expected a lowercase 28-byte payment credential.");
  }
  return value;
}

function positive(value: bigint, field: string): bigint {
  if (quantity(value, field) === 0n) {
    throw new RangeError(`${field} must be positive.`);
  }
  return value;
}

export function totalDebt(principal: bigint, interest: bigint): bigint {
  return quantity(
    positive(principal, "principal") + quantity(interest, "interest"),
    "initial debt",
  );
}

/** Build a canonical economic balance from original terms and current debt. */
export function loanBalance(
  terms: LoanTerms,
  debt = totalDebt(terms.principal, terms.interest),
  deposits: readonly Deposit[] = [],
): LoanBalance {
  const initialDebt = totalDebt(terms.principal, terms.interest);
  const collateral = multiplyDivide(
    positive(terms.collateral, "collateral"),
    positive(debt, "remaining debt"),
    initialDebt,
    "ceil",
  );
  if (debt > initialDebt) {
    throw new RangeError("Remaining debt exceeds initial debt.");
  }
  if (
    typeof terms.asset !== "string" ||
    terms.asset.length < 56 ||
    terms.asset.length > 120 ||
    terms.asset.length % 2 !== 0 ||
    /[^a-f0-9]/.test(terms.asset)
  ) {
    throw new TypeError(
      "Expected a native settlement asset policy ID and asset name.",
    );
  }
  if (terms.protectors.length > MAX_PROTECTORS) {
    throw new RangeError("At most three protectors are allowed.");
  }
  const owners = new Set([
    credential(terms.borrower),
    credential(terms.lender),
    ...terms.protectors.map((protector) => credential(protector.owner)),
  ]);
  if (owners.size !== terms.protectors.length + 2) {
    throw new RangeError("All role credentials must be distinct.");
  }
  const minReserve = quantity(terms.minReserve, "minimum total reserve");
  const maxReserve = quantity(terms.maxReserve, "maximum total reserve");
  const maxPremium = quantity(terms.maxPremium, "maximum total premium");
  const protectors = terms.protectors
    .map((protector) => ({
      ...protector,
      remainingReserve: multiplyDivide(
        positive(protector.reserve, "reserve"),
        debt,
        initialDebt,
        "floor",
      ),
      premium: quantity(protector.premium, "premium"),
    }))
    .sort((a, b) => (a.owner < b.owner ? -1 : 1));
  const initialReserve = protectors.reduce(
    (sum, protector) => sum + protector.reserve,
    0n,
  );
  const totalPremium = protectors.reduce(
    (sum, protector) => sum + protector.premium,
    0n,
  );
  if (
    minReserve > maxReserve ||
    maxReserve > initialDebt ||
    initialReserve < minReserve ||
    initialReserve > maxReserve ||
    totalPremium > maxPremium
  ) {
    throw new RangeError(
      "Protection falls outside agreed reserve or premium bounds.",
    );
  }
  const refundRights = deposits.map(({ owner, lovelace }) => ({
    owner: credential(owner),
    lovelace: positive(lovelace, "state deposit"),
  }));
  const lockedLovelace = quantity(
    refundRights.reduce((sum, deposit) => sum + deposit.lovelace, collateral),
    "locked lovelace",
  );
  return {
    terms: {
      ...terms,
      protectors: protectors.map(({ owner, reserve, premium }) => ({
        owner,
        reserve,
        premium,
      })),
    },
    debt,
    initialDebt,
    collateral,
    protectors,
    totalPremium,
    totalReserve: protectors.reduce(
      (sum, protector) => sum + protector.remainingReserve,
      0n,
    ),
    deposits: refundRights,
    lockedLovelace,
  };
}

/** Additional wallet funding for an individually measured ledger output. */
export function minAdaTopUp(
  economicLovelace: bigint,
  minimumLovelace: bigint,
): bigint {
  const deficit =
    quantity(minimumLovelace, "output minimum lovelace") -
    quantity(economicLovelace, "output lovelace");
  return deficit > 0n ? deficit : 0n;
}

function transfer(
  transfers: Transfer[],
  from: Account,
  to: Account,
  asset: string,
  amount: bigint,
  purpose: Transfer["purpose"],
) {
  if (amount > 0n) {
    transfers.push({ from, to, asset, amount, purpose });
  }
}

function fundNewLoan(
  successor: LoanBalance,
  offerDeposits: readonly Deposit[],
  transfers: Transfer[],
) {
  const { terms } = successor;
  for (const protector of successor.protectors) {
    transfer(
      transfers,
      offer(protector.owner),
      successorVault,
      terms.asset,
      protector.reserve,
      "reserve",
    );
    transfer(
      transfers,
      wallet(terms.borrower),
      wallet(protector.owner),
      terms.asset,
      protector.premium,
      "premium",
    );
  }
  for (const deposit of successor.deposits) {
    transfer(
      transfers,
      wallet(terms.borrower),
      successorVault,
      LOVELACE,
      deposit.lovelace,
      "state-deposit",
    );
  }
  const offerOwners = new Set([
    terms.lender,
    ...successor.protectors.map(({ owner }) => owner),
  ]);
  for (const { owner, lovelace } of offerDeposits) {
    if (!offerOwners.delete(owner)) {
      throw new RangeError(
        "Offer deposit must belong to a distinct consumed offer.",
      );
    }
    transfer(
      transfers,
      offer(owner),
      wallet(owner),
      LOVELACE,
      positive(lovelace, "offer deposit"),
      "offer-deposit",
    );
  }
}

function freshBalance(terms: LoanTerms, deposit: bigint): LoanBalance {
  const lovelace = quantity(deposit, "new state deposit");
  return loanBalance(
    terms,
    undefined,
    lovelace === 0n ? [] : [{ owner: terms.borrower, lovelace }],
  );
}

export function originate(
  terms: LoanTerms,
  stateDeposit: bigint,
  offerDeposits: readonly Deposit[],
) {
  const successor = freshBalance(terms, stateDeposit);
  const transfers: Transfer[] = [];
  transfer(
    transfers,
    offer(terms.lender),
    wallet(terms.borrower),
    terms.asset,
    terms.principal,
    "principal",
  );
  transfer(
    transfers,
    wallet(terms.borrower),
    successorVault,
    LOVELACE,
    terms.collateral,
    "collateral",
  );
  fundNewLoan(successor, offerDeposits, transfers);
  return { successor, transfers };
}

export function partialRepay(
  balance: LoanBalance,
  payment: bigint,
  minimumPayment: bigint,
  funder = balance.terms.borrower,
) {
  const current = loanBalance(balance.terms, balance.debt, balance.deposits);
  if (
    quantity(payment, "payment") <
      positive(minimumPayment, "minimum payment") ||
    payment >= current.debt
  ) {
    throw new RangeError(
      "Partial payment must meet the minimum and be below remaining debt.",
    );
  }
  const { terms } = current;
  const successor = loanBalance(
    terms,
    current.debt - payment,
    current.deposits,
  );
  const transfers: Transfer[] = [];
  transfer(
    transfers,
    wallet(credential(funder)),
    wallet(terms.lender),
    terms.asset,
    payment,
    "repayment",
  );
  transfer(
    transfers,
    currentVault,
    wallet(terms.borrower),
    LOVELACE,
    current.collateral - successor.collateral,
    "collateral",
  );
  transfer(
    transfers,
    currentVault,
    successorVault,
    LOVELACE,
    successor.collateral,
    "collateral",
  );
  for (const protector of successor.protectors) {
    const prior = multiplyDivide(
      protector.reserve,
      current.debt,
      current.initialDebt,
      "floor",
    );
    transfer(
      transfers,
      currentVault,
      wallet(protector.owner),
      terms.asset,
      prior - protector.remainingReserve,
      "reserve",
    );
    transfer(
      transfers,
      currentVault,
      successorVault,
      terms.asset,
      protector.remainingReserve,
      "reserve",
    );
  }
  for (const deposit of successor.deposits) {
    transfer(
      transfers,
      currentVault,
      successorVault,
      LOVELACE,
      deposit.lovelace,
      "state-deposit",
    );
  }
  return { successor, transfers };
}

function releaseFunds(
  current: LoanBalance,
  transfers: Transfer[],
  beneficiary?: string,
) {
  for (const protector of current.protectors) {
    transfer(
      transfers,
      currentVault,
      wallet(beneficiary ?? protector.owner),
      current.terms.asset,
      protector.remainingReserve,
      "reserve",
    );
  }
  for (const deposit of current.deposits) {
    transfer(
      transfers,
      currentVault,
      wallet(deposit.owner),
      LOVELACE,
      deposit.lovelace,
      "state-deposit",
    );
  }
}

export function fullRepay(
  balance: LoanBalance,
  funder = balance.terms.borrower,
): Settlement {
  const current = loanBalance(balance.terms, balance.debt, balance.deposits);
  const { terms } = current;
  const transfers: Transfer[] = [];
  transfer(
    transfers,
    wallet(credential(funder)),
    wallet(terms.lender),
    terms.asset,
    current.debt,
    "repayment",
  );
  transfer(
    transfers,
    currentVault,
    wallet(terms.borrower),
    LOVELACE,
    current.collateral,
    "collateral",
  );
  releaseFunds(current, transfers);
  return { successor: null, transfers };
}

/** In-kind exposure and settlement when the current lender claims default. */
export function claimDefault(balance: LoanBalance): Settlement {
  const current = loanBalance(balance.terms, balance.debt, balance.deposits);
  const transfers: Transfer[] = [];
  transfer(
    transfers,
    currentVault,
    wallet(current.terms.lender),
    LOVELACE,
    current.collateral,
    "collateral",
  );
  releaseFunds(current, transfers, current.terms.lender);
  return { successor: null, transfers };
}

export function refinance(
  balance: LoanBalance,
  newTerms: LoanTerms,
  newStateDeposit: bigint,
  offerDeposits: readonly Deposit[],
) {
  const current = loanBalance(balance.terms, balance.debt, balance.deposits);
  const successor = freshBalance(newTerms, newStateDeposit);
  if (
    newTerms.asset !== current.terms.asset ||
    newTerms.borrower !== current.terms.borrower ||
    newTerms.principal < current.debt
  ) {
    throw new RangeError(
      "Refinance requires the same borrower and asset and sufficient new principal.",
    );
  }
  const transfers: Transfer[] = [];
  const newLender = offer(newTerms.lender);
  const borrower = wallet(newTerms.borrower);
  const carriedCollateral =
    // biome-ignore lint/complexity/useMathMinMax: Math.min cannot accept bigint.
    current.collateral < successor.collateral
      ? current.collateral
      : successor.collateral;
  transfer(
    transfers,
    newLender,
    wallet(current.terms.lender),
    newTerms.asset,
    current.debt,
    "repayment",
  );
  transfer(
    transfers,
    newLender,
    borrower,
    newTerms.asset,
    newTerms.principal - current.debt,
    "principal",
  );
  transfer(
    transfers,
    currentVault,
    successorVault,
    LOVELACE,
    carriedCollateral,
    "collateral",
  );
  transfer(
    transfers,
    currentVault,
    borrower,
    LOVELACE,
    current.collateral - carriedCollateral,
    "collateral",
  );
  transfer(
    transfers,
    borrower,
    successorVault,
    LOVELACE,
    successor.collateral - carriedCollateral,
    "collateral",
  );
  releaseFunds(current, transfers);
  fundNewLoan(successor, offerDeposits, transfers);
  return { successor, transfers };
}
