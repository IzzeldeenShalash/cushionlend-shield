import type { Db } from "mongodb";

/** Chain-derived collections: safe to delete, always rebuildable from the ledger. */
export const DERIVED = [
  "offers",
  "protectionOffers",
  "agreements",
  "transitions",
  "txObservations",
  "indexerCheckpoints",
  "analyticsSnapshots",
] as const;

/** Delete one deployment's derived index. Listings and challenges are untouched. */
export async function resetIndex(
  db: Db,
  scope: { network: string; deploymentId: string },
) {
  const removed: Record<string, number> = {};
  for (const name of DERIVED)
    removed[name] = (await db.collection(name).deleteMany(scope)).deletedCount;
  return removed;
}
