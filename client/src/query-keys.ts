/**
 * TanStack Query keys for chain data. Every key starts with the chain
 * identity (network and deployment ID), so data from one network or
 * deployment can never answer a query for another, and index notices
 * invalidate exactly one scope.
 */
export type ChainScope = {
  network: "preprod" | "devnet";
  deploymentId: string;
};

const DEPLOYMENT = /^[a-f0-9]{64}$/;

type Filters = Record<string, string | number | boolean | undefined | null>;

/** Filters as a stable, order-independent key part (absent values dropped). */
function canonical(filters: Filters = {}) {
  return Object.fromEntries(
    Object.keys(filters)
      .filter(
        (k) =>
          filters[k] !== undefined && filters[k] !== null && filters[k] !== "",
      )
      .sort()
      .map((k) => [k, String(filters[k])]),
  );
}

function root(scope: ChainScope) {
  if (scope.network !== "preprod" && scope.network !== "devnet")
    throw new TypeError("Unsupported network.");
  if (!DEPLOYMENT.test(scope.deploymentId))
    throw new TypeError("Invalid deployment ID.");
  return ["chain", scope.network, scope.deploymentId] as const;
}

export const chainKeys = {
  /** Prefix of every chain query in one scope (for invalidation). */
  all: (scope: ChainScope) => root(scope),
  offers: (scope: ChainScope, filters?: Filters) =>
    [...root(scope), "offers", canonical(filters)] as const,
  offer: (scope: ChainScope, ref: string) =>
    [...root(scope), "offer", ref] as const,
  protection: (scope: ChainScope, offerRef: string) =>
    [...root(scope), "protection", offerRef] as const,
  loans: (scope: ChainScope, filters?: Filters) =>
    [...root(scope), "loans", canonical(filters)] as const,
  loan: (scope: ChainScope, loanId: string) =>
    [...root(scope), "loan", loanId] as const,
  positions: (scope: ChainScope, address: string) =>
    [...root(scope), "positions", address] as const,
  utxos: (scope: ChainScope, address: string) =>
    [...root(scope), "utxos", address] as const,
  tx: (scope: ChainScope, hash: string) =>
    [...root(scope), "tx", hash] as const,
};

/** Network discovery comes first; its key carries the client's network. */
export const networkKey = (network: ChainScope["network"]) =>
  ["network", network] as const;
